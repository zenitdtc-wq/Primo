-- Fix fail-open opening_hours check in create_booking() and reschedule_booking().
-- Previously, venues with 0 opening_hours rows bypassed OUTSIDE_HOURS/OUTSIDE_GRID even though
-- available_slots() and day_availability() treat them as closed, allowing 03:00 bookings.
-- Preserves CLOSURE_DAY and Phase 04b booking_window_for() / OUTSIDE_BOOKING_WINDOW checks.
-- Strictly additive migration (never edits 0001-0018).

CREATE OR REPLACE FUNCTION public.create_booking(
  p_venue_id uuid,
  p_kind text,
  p_start_at timestamptz,
  p_end_at timestamptz DEFAULT NULL,
  p_party_size integer DEFAULT NULL,
  p_service_name text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_service_id uuid DEFAULT NULL,
  p_staff_id uuid DEFAULT NULL,
  p_resource_id uuid DEFAULT NULL,
  p_address_id uuid DEFAULT NULL,
  p_recurrence_id uuid DEFAULT NULL,
  p_source text DEFAULT 'hub',
  p_extra_fields jsonb DEFAULT '{}'::jsonb,
  p_price_cents integer DEFAULT NULL,
  p_customer_name text DEFAULT NULL,
  p_place_preference text DEFAULT NULL,
  p_wishes text[] DEFAULT '{}'::text[],
  p_is_group_request boolean DEFAULT false,
  p_series_id uuid DEFAULT NULL,
  p_duo_booking boolean DEFAULT false,
  p_recurrence_rule text DEFAULT NULL,
  p_postcode text DEFAULT NULL
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_venue public.venues;
  v_service public.services;
  v_settings jsonb;
  v_series public.customer_series;
  v_tz text;
  v_today date;
  v_local_date date;
  v_dow smallint;
  v_effective_kind text;
  v_window_days integer;
  v_lead_min integer;
  v_step_min integer;
  v_max_party integer;
  v_max_per_slot integer;
  v_no_show_threshold integer;
  v_no_show_count integer;
  v_end_at timestamptz;
  v_eff_end_at timestamptz;
  v_buffer_min integer := 0;
  v_service_name text := nullif(btrim(coalesce(p_service_name, '')), '');
  v_price_cents integer := coalesce(p_price_cents, 0);
  v_staff_id uuid := p_staff_id;
  v_resource_id uuid := p_resource_id;
  v_resource_type text;
  v_party integer := greatest(
    coalesce(
      p_party_size,
      CASE
        WHEN p_kind IN ('appointment', 'model_slot') THEN CASE WHEN coalesce(p_duo_booking, false) THEN 2 ELSE 1 END
        ELSE 2
      END
    ),
    1
  );
  v_initial_status text;
  v_customer_name text;
  v_row public.bookings;
  v_is_staff_actor boolean := false;
  v_on_grid boolean := false;
  v_auto_confirm boolean;
  v_postcodes jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.hit('booking:' || v_uid::text, 20, 3600) THEN
    RAISE EXCEPTION 'Rate limit exceeded' USING ERRCODE = 'P0001';
  END IF;

  v_is_staff_actor := public.is_venue_member(p_venue_id);

  SELECT * INTO v_venue
  FROM public.venues
  WHERE id = p_venue_id
    AND (status = 'published' OR v_is_staff_actor);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  v_settings := public.get_effective_booking_settings(p_venue_id);
  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_today := (now() AT TIME ZONE v_tz)::date;

  v_effective_kind := CASE
    WHEN coalesce(p_is_group_request, false) THEN 'group'
    WHEN p_kind = 'appointment' AND nullif(btrim(coalesce(p_postcode, '')), '') IS NOT NULL THEN 'home'
    WHEN p_kind = 'visit' THEN 'quote_visit'
    ELSE coalesce(public.normalize_booking_window_kind(p_kind), p_kind)
  END;

  SELECT bw.max_days_ahead, bw.min_lead_minutes
  INTO v_window_days, v_lead_min
  FROM public.booking_window_for(p_venue_id, v_effective_kind) bw;

  v_window_days := coalesce(v_window_days, 30);
  v_lead_min := greatest(0, coalesce(v_lead_min, 0));
  v_step_min := greatest(5, least(120, coalesce((v_settings ->> 'slot_step_min')::integer, CASE WHEN p_kind = 'appointment' THEN 15 ELSE 30 END)));
  v_max_party := greatest(1, least(50, coalesce((v_settings ->> 'max_party_size')::integer, 8)));
  v_max_per_slot := NULLIF(btrim(coalesce(v_settings ->> 'max_per_slot', '')), '')::integer;
  v_no_show_threshold := greatest(0, coalesce((v_settings ->> 'no_show_block_threshold')::integer, 2));
  v_auto_confirm := coalesce((v_settings ->> 'auto_confirm')::boolean, true);

  IF p_start_at IS NULL OR p_start_at <= now() THEN
    RAISE EXCEPTION 'IN_PAST' USING ERRCODE = '22023';
  END IF;

  IF NOT v_is_staff_actor AND p_start_at < now() + make_interval(mins => v_lead_min) THEN
    RAISE EXCEPTION 'IN_PAST' USING ERRCODE = '22023';
  END IF;

  v_local_date := (p_start_at AT TIME ZONE v_tz)::date;
  v_dow := EXTRACT(DOW FROM v_local_date)::smallint;

  IF NOT v_is_staff_actor AND v_local_date > v_today + v_window_days THEN
    RAISE EXCEPTION 'OUTSIDE_BOOKING_WINDOW' USING ERRCODE = '22023';
  END IF;

  IF NOT v_is_staff_actor THEN
    IF p_kind = 'table' AND NOT p_is_group_request AND coalesce((v_settings ->> 'table_reservations_enabled')::boolean, true) = false THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;

    IF p_kind = 'table' AND NOT p_is_group_request AND v_party > v_max_party THEN
      RAISE EXCEPTION 'MAX_PARTY_EXCEEDED' USING ERRCODE = '22023';
    END IF;

    IF p_kind = 'appointment' AND coalesce((v_settings ->> 'returning_customers_only')::boolean, false) = true THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.customer_id = v_uid
          AND b.status IN ('done', 'checked_in', 'seated', 'confirmed', 'booked')
      ) THEN
        RAISE EXCEPTION 'RETURNING_ONLY' USING ERRCODE = '42501';
      END IF;
    END IF;

    IF v_no_show_threshold > 0 THEN
      SELECT count(*)::integer INTO v_no_show_count
      FROM public.bookings b
      WHERE b.venue_id = p_venue_id
        AND b.customer_id = v_uid
        AND b.status = 'no_show';

      IF v_no_show_count >= v_no_show_threshold THEN
        RAISE EXCEPTION 'NO_SHOW_LIMIT' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('booking:venue:' || p_venue_id::text, 0));

  IF p_service_id IS NOT NULL THEN
    SELECT * INTO v_service
    FROM public.services
    WHERE id = p_service_id
      AND venue_id = p_venue_id
      AND active = true;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'SERVICE_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_service.location_mode = 'at_customer'
       OR (v_service.location_mode = 'both' AND nullif(btrim(coalesce(p_postcode, '')), '') IS NOT NULL)
    THEN
      v_postcodes := v_settings -> 'home_service_postcodes';
      IF v_postcodes IS NOT NULL AND jsonb_typeof(v_postcodes) = 'array' AND jsonb_array_length(v_postcodes) > 0 THEN
        IF nullif(btrim(coalesce(p_postcode, '')), '') IS NULL
           OR NOT EXISTS (
             SELECT 1 FROM jsonb_array_elements_text(v_postcodes) pc
             WHERE btrim(pc) = btrim(p_postcode)
           )
        THEN
          RAISE EXCEPTION 'OUTSIDE_SERVICE_AREA' USING ERRCODE = '22023';
        END IF;
      END IF;
    END IF;

    v_end_at := coalesce(p_end_at, p_start_at + make_interval(mins => v_service.duration_min));
    v_buffer_min := v_service.buffer_min;
    v_service_name := coalesce(v_service_name, v_service.name);
    v_price_cents := coalesce(p_price_cents, v_service.price_cents);
    v_resource_type := v_service.resource_type;
  ELSE
    IF p_kind = 'table' THEN
      v_end_at := coalesce(
        p_end_at,
        p_start_at + make_interval(mins => public.resolve_horeca_slot_duration(v_settings, v_party))
      );
      v_resource_type := CASE WHEN p_is_group_request THEN NULL ELSE 'table' END;
    ELSE
      v_end_at := coalesce(p_end_at, p_start_at + interval '60 minutes');
      v_resource_type := NULL;
    END IF;
  END IF;

  IF v_end_at <= p_start_at THEN
    RAISE EXCEPTION 'Invalid booking duration' USING ERRCODE = '22023';
  END IF;

  v_eff_end_at := v_end_at + make_interval(mins => v_buffer_min);

  IF EXISTS (
    SELECT 1 FROM public.closures c
    WHERE c.venue_id = p_venue_id
      AND v_local_date BETWEEN c.date_from AND c.date_to
  ) THEN
    RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
  END IF;

  -- Fail-closed: venues with no opening_hours (or outside hours for v_dow) always reject with OUTSIDE_HOURS.
  IF NOT EXISTS (
    SELECT 1 FROM public.opening_hours oh
    WHERE oh.venue_id = p_venue_id
      AND oh.weekday = v_dow
      AND public.local_date_time_to_tz(v_local_date, oh.opens, v_tz) <= p_start_at
      AND public.local_date_time_to_tz(v_local_date, oh.closes, v_tz) >= v_end_at
  ) THEN
    RAISE EXCEPTION 'OUTSIDE_HOURS' USING ERRCODE = '22023';
  END IF;

  IF NOT v_is_staff_actor AND p_kind = 'table' AND NOT p_is_group_request THEN
    SELECT EXISTS (
      SELECT 1 FROM public.opening_hours oh
      WHERE oh.venue_id = p_venue_id
        AND oh.weekday = v_dow
        AND public.local_date_time_to_tz(v_local_date, oh.opens, v_tz) <= p_start_at
        AND public.local_date_time_to_tz(v_local_date, oh.closes, v_tz) >= v_end_at
        AND (EXTRACT(EPOCH FROM (p_start_at - public.local_date_time_to_tz(v_local_date, oh.opens, v_tz)))::bigint % (v_step_min * 60)) = 0
    ) INTO v_on_grid;

    IF NOT v_on_grid THEN
      RAISE EXCEPTION 'OUTSIDE_GRID' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF NOT v_is_staff_actor AND v_max_per_slot IS NOT NULL AND v_max_per_slot > 0 THEN
    IF (
      SELECT count(*)::integer
      FROM public.bookings b
      WHERE b.venue_id = p_venue_id
        AND b.start_at = p_start_at
        AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
    ) >= v_max_per_slot THEN
      RAISE EXCEPTION 'CAPACITY_FULL' USING ERRCODE = '23P01';
    END IF;
  END IF;

  IF p_service_id IS NOT NULL THEN
    IF v_staff_id IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.venue_staff vs
        WHERE vs.venue_id = p_venue_id
          AND vs.user_id = v_staff_id
          AND vs.active = true
          AND vs.role IN ('owner', 'staff')
          AND (
            v_service.staff_ids IS NULL
            OR cardinality(v_service.staff_ids) = 0
            OR vs.user_id = ANY (v_service.staff_ids)
          )
      ) THEN
        RAISE EXCEPTION 'STAFF_UNAVAILABLE' USING ERRCODE = '22023';
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.staff_absences ab
        WHERE ab.venue_id = p_venue_id
          AND ab.staff_id = v_staff_id
          AND tstzrange(ab.start_at, ab.end_at, '[)') && tstzrange(p_start_at, v_eff_end_at, '[)')
      ) THEN
        RAISE EXCEPTION 'STAFF_ABSENT' USING ERRCODE = '22023';
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.staff_availability sa0
        WHERE sa0.venue_id = p_venue_id AND sa0.staff_id = v_staff_id
      ) AND NOT EXISTS (
        SELECT 1 FROM public.staff_availability sa
        WHERE sa.venue_id = p_venue_id
          AND sa.staff_id = v_staff_id
          AND sa.weekday = v_dow
          AND public.local_date_time_to_tz(v_local_date, sa.start_time, v_tz) <= p_start_at
          AND public.local_date_time_to_tz(v_local_date, sa.end_time, v_tz) >= v_eff_end_at
      ) THEN
        RAISE EXCEPTION 'OUTSIDE_HOURS' USING ERRCODE = '22023';
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.staff_id = v_staff_id
          AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
          AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_start_at, v_eff_end_at, '[)')
      ) THEN
        RAISE EXCEPTION 'STAFF_SLOT_TAKEN' USING ERRCODE = '23P01';
      END IF;
    ELSIF (v_service.staff_ids IS NOT NULL AND cardinality(v_service.staff_ids) > 0)
       OR EXISTS (SELECT 1 FROM public.staff_availability sa WHERE sa.venue_id = p_venue_id)
    THEN
      SELECT vs.user_id
      INTO v_staff_id
      FROM public.venue_staff vs
      WHERE vs.venue_id = p_venue_id
        AND vs.active = true
        AND vs.role IN ('owner', 'staff')
        AND (
          v_service.staff_ids IS NULL
          OR cardinality(v_service.staff_ids) = 0
          OR vs.user_id = ANY (v_service.staff_ids)
        )
        AND (
          NOT EXISTS (
            SELECT 1 FROM public.staff_availability sa0
            WHERE sa0.venue_id = p_venue_id AND sa0.staff_id = vs.user_id
          )
          OR EXISTS (
            SELECT 1 FROM public.staff_availability sa
            WHERE sa.venue_id = p_venue_id
              AND sa.staff_id = vs.user_id
              AND sa.weekday = v_dow
              AND public.local_date_time_to_tz(v_local_date, sa.start_time, v_tz) <= p_start_at
              AND public.local_date_time_to_tz(v_local_date, sa.end_time, v_tz) >= v_eff_end_at
          )
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.staff_absences ab
          WHERE ab.venue_id = p_venue_id
            AND ab.staff_id = vs.user_id
            AND tstzrange(ab.start_at, ab.end_at, '[)') && tstzrange(p_start_at, v_eff_end_at, '[)')
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.bookings b
          WHERE b.venue_id = p_venue_id
            AND b.staff_id = vs.user_id
            AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
            AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_start_at, v_eff_end_at, '[)')
        )
      ORDER BY vs.display_name ASC, vs.user_id ASC
      LIMIT 1;

      IF v_staff_id IS NULL THEN
        RAISE EXCEPTION 'STAFF_SLOT_TAKEN' USING ERRCODE = '23P01';
      END IF;
    END IF;
  END IF;

  IF v_resource_type IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.resources r0
    WHERE r0.venue_id = p_venue_id AND r0.kind = v_resource_type AND r0.active = true
  ) THEN
    IF v_resource_id IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.resources r
        WHERE r.id = v_resource_id
          AND r.venue_id = p_venue_id
          AND r.active = true
          AND r.kind = v_resource_type
          AND r.capacity >= v_party
      ) THEN
        RAISE EXCEPTION 'CAPACITY_FULL' USING ERRCODE = '23P01';
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.resource_id = v_resource_id
          AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
          AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_start_at, v_eff_end_at, '[)')
      ) THEN
        RAISE EXCEPTION 'RESOURCE_SLOT_TAKEN' USING ERRCODE = '23P01';
      END IF;
    ELSE
      SELECT r.id
      INTO v_resource_id
      FROM public.resources r
      WHERE r.venue_id = p_venue_id
        AND r.active = true
        AND r.kind = v_resource_type
        AND r.capacity >= v_party
        AND NOT EXISTS (
          SELECT 1 FROM public.bookings b
          WHERE b.venue_id = p_venue_id
            AND b.resource_id = r.id
            AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
            AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_start_at, v_eff_end_at, '[)')
        )
      ORDER BY r.capacity ASC, r.sort_order ASC, r.id ASC
      LIMIT 1;

      IF v_resource_id IS NULL THEN
        RAISE EXCEPTION 'CAPACITY_FULL' USING ERRCODE = '23P01';
      END IF;
    END IF;
  END IF;

  IF p_series_id IS NOT NULL THEN
    SELECT * INTO v_series
    FROM public.customer_series cs
    WHERE cs.id = p_series_id
      AND cs.venue_id = p_venue_id
      AND (cs.customer_id = v_uid OR v_is_staff_actor)
    FOR UPDATE;

    IF NOT FOUND
       OR v_series.status <> 'active'
       OR v_series.remaining_sessions <= 0
       OR (v_series.expires_at IS NOT NULL AND v_series.expires_at < now())
    THEN
      RAISE EXCEPTION 'SERIES_EXHAUSTED' USING ERRCODE = '22023';
    END IF;

    UPDATE public.customer_series
    SET remaining_sessions = remaining_sessions - 1,
        status = CASE WHEN remaining_sessions - 1 <= 0 THEN 'completed' ELSE 'active' END,
        updated_at = now()
    WHERE id = v_series.id;

    v_price_cents := 0;
  END IF;

  IF p_is_group_request THEN
    v_initial_status := 'requested';
  ELSE
    v_initial_status := CASE p_kind
      WHEN 'appointment' THEN CASE WHEN v_auto_confirm THEN 'booked' ELSE 'requested' END
      WHEN 'model_slot' THEN 'booked'
      WHEN 'session' THEN 'reserved'
      WHEN 'rental' THEN 'reserved'
      WHEN 'visit' THEN 'proposed'
      WHEN 'table' THEN CASE WHEN v_auto_confirm THEN 'confirmed' ELSE 'requested' END
      ELSE 'requested'
    END;
  END IF;

  SELECT coalesce(nullif(btrim(coalesce(p_customer_name, '')), ''), p.display_name, '')
  INTO v_customer_name
  FROM public.profiles p
  WHERE p.id = v_uid;

  INSERT INTO public.bookings (
    venue_id, customer_id, customer_name, kind, service_id, staff_id, resource_id,
    address_id, recurrence_id, series_id, start_at, end_at, buffer_min, party_size,
    service_name, source, notes, extra_fields, price_cents, status,
    place_preference, wishes, is_group_request, duo_booking, recurrence_rule
  )
  VALUES (
    p_venue_id,
    v_uid,
    coalesce(v_customer_name, ''),
    p_kind,
    p_service_id,
    v_staff_id,
    v_resource_id,
    p_address_id,
    p_recurrence_id,
    p_series_id,
    p_start_at,
    v_end_at,
    v_buffer_min,
    v_party,
    v_service_name,
    coalesce(nullif(btrim(p_source), ''), 'hub'),
    nullif(btrim(coalesce(p_notes, '')), ''),
    coalesce(p_extra_fields, '{}'::jsonb)
      || CASE WHEN nullif(btrim(coalesce(p_postcode, '')), '') IS NOT NULL
              THEN jsonb_build_object('postcode', btrim(p_postcode))
              ELSE '{}'::jsonb END,
    greatest(v_price_cents, 0),
    v_initial_status,
    nullif(btrim(coalesce(p_place_preference, '')), ''),
    coalesce(p_wishes, '{}'::text[]),
    coalesce(p_is_group_request, false),
    coalesce(p_duo_booking, false),
    nullif(btrim(coalesce(p_recurrence_rule, '')), '')
  )
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(
    p_venue_id,
    'create_booking',
    'bookings',
    v_row.id::text,
    jsonb_build_object(
      'kind', p_kind,
      'status', v_initial_status,
      'service_id', v_row.service_id,
      'staff_id', v_row.staff_id,
      'resource_id', v_row.resource_id,
      'series_id', v_row.series_id,
      'is_group_request', v_row.is_group_request
    )
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.reschedule_booking(
  p_booking_id uuid,
  p_new_start_at timestamptz,
  p_new_end_at timestamptz DEFAULT NULL,
  p_staff_id uuid DEFAULT NULL,
  p_resource_id uuid DEFAULT NULL
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_old public.bookings;
  v_venue public.venues;
  v_service public.services;
  v_settings jsonb;
  v_tz text;
  v_today date;
  v_local_date date;
  v_dow smallint;
  v_is_staff boolean;
  v_effective_kind text;
  v_window_days integer;
  v_lead_min integer;
  v_duration interval;
  v_end_at timestamptz;
  v_eff_end_at timestamptz;
  v_staff_id uuid;
  v_resource_id uuid;
  v_resource_type text;
  v_row public.bookings;
  v_rendered jsonb;
  v_payload jsonb;
  v_owner record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_old FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found' USING ERRCODE = 'P0002';
  END IF;

  v_is_staff := public.is_venue_member(v_old.venue_id);
  IF NOT v_is_staff AND v_old.customer_id <> v_uid THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_old.status IN ('cancelled', 'no_show', 'done', 'skipped') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_new_start_at IS NULL OR p_new_start_at <= now() THEN
    RAISE EXCEPTION 'IN_PAST' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = v_old.venue_id;
  v_settings := public.get_effective_booking_settings(v_old.venue_id);
  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_today := (now() AT TIME ZONE v_tz)::date;

  v_effective_kind := CASE
    WHEN v_old.is_group_request THEN 'group'
    WHEN v_old.kind = 'visit' THEN 'quote_visit'
    ELSE coalesce(public.normalize_booking_window_kind(v_old.kind), v_old.kind)
  END;

  SELECT bw.max_days_ahead, bw.min_lead_minutes
  INTO v_window_days, v_lead_min
  FROM public.booking_window_for(v_old.venue_id, v_effective_kind) bw;

  v_window_days := coalesce(v_window_days, 30);
  v_lead_min := greatest(0, coalesce(v_lead_min, 0));

  v_local_date := (p_new_start_at AT TIME ZONE v_tz)::date;
  v_dow := EXTRACT(DOW FROM v_local_date)::smallint;

  IF NOT v_is_staff AND p_new_start_at < now() + make_interval(mins => v_lead_min) THEN
    RAISE EXCEPTION 'IN_PAST' USING ERRCODE = '22023';
  END IF;

  IF NOT v_is_staff AND v_local_date > v_today + v_window_days THEN
    RAISE EXCEPTION 'OUTSIDE_BOOKING_WINDOW' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('booking:venue:' || v_old.venue_id::text, 0));

  v_duration := v_old.end_at - v_old.start_at;
  v_end_at := coalesce(p_new_end_at, p_new_start_at + v_duration);
  v_eff_end_at := v_end_at + make_interval(mins => v_old.buffer_min);

  IF EXISTS (
    SELECT 1 FROM public.closures c
    WHERE c.venue_id = v_old.venue_id AND v_local_date BETWEEN c.date_from AND c.date_to
  ) THEN
    RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
  END IF;

  -- Fail-closed: venues with no opening_hours (or outside hours for v_dow) always reject with OUTSIDE_HOURS.
  IF NOT EXISTS (
    SELECT 1 FROM public.opening_hours oh
    WHERE oh.venue_id = v_old.venue_id AND oh.weekday = v_dow
      AND public.local_date_time_to_tz(v_local_date, oh.opens, v_tz) <= p_new_start_at
      AND public.local_date_time_to_tz(v_local_date, oh.closes, v_tz) >= v_end_at
  ) THEN
    RAISE EXCEPTION 'OUTSIDE_HOURS' USING ERRCODE = '22023';
  END IF;

  v_staff_id := coalesce(p_staff_id, v_old.staff_id);
  v_resource_id := CASE WHEN v_old.is_group_request THEN NULL ELSE p_resource_id END;

  IF v_old.service_id IS NOT NULL THEN
    SELECT * INTO v_service FROM public.services WHERE id = v_old.service_id;
    v_resource_type := v_service.resource_type;

    IF v_staff_id IS NOT NULL THEN
      IF EXISTS (
        SELECT 1 FROM public.staff_absences ab
        WHERE ab.venue_id = v_old.venue_id AND ab.staff_id = v_staff_id
          AND tstzrange(ab.start_at, ab.end_at, '[)') && tstzrange(p_new_start_at, v_eff_end_at, '[)')
      ) THEN
        RAISE EXCEPTION 'STAFF_ABSENT' USING ERRCODE = '22023';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.venue_id = v_old.venue_id AND b.staff_id = v_staff_id AND b.id <> v_old.id
          AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
          AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_new_start_at, v_eff_end_at, '[)')
      ) THEN
        RAISE EXCEPTION 'STAFF_SLOT_TAKEN' USING ERRCODE = '23P01';
      END IF;
    END IF;
  ELSIF v_old.kind = 'table' AND NOT v_old.is_group_request THEN
    v_resource_type := 'table';
  END IF;

  IF v_resource_type IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.resources r0
    WHERE r0.venue_id = v_old.venue_id AND r0.kind = v_resource_type AND r0.active = true
  ) THEN
    IF v_resource_id IS NOT NULL THEN
      IF EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.venue_id = v_old.venue_id AND b.resource_id = v_resource_id AND b.id <> v_old.id
          AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
          AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_new_start_at, v_eff_end_at, '[)')
      ) THEN
        RAISE EXCEPTION 'RESOURCE_SLOT_TAKEN' USING ERRCODE = '23P01';
      END IF;
    ELSE
      SELECT r.id INTO v_resource_id
      FROM public.resources r
      WHERE r.venue_id = v_old.venue_id
        AND r.active = true
        AND r.kind = v_resource_type
        AND r.capacity >= v_old.party_size
        AND NOT EXISTS (
          SELECT 1 FROM public.bookings b
          WHERE b.venue_id = v_old.venue_id AND b.resource_id = r.id AND b.id <> v_old.id
            AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
            AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_new_start_at, v_eff_end_at, '[)')
        )
      ORDER BY r.capacity ASC, r.sort_order ASC, r.id ASC
      LIMIT 1;

      IF v_resource_id IS NULL THEN
        RAISE EXCEPTION 'CAPACITY_FULL' USING ERRCODE = '23P01';
      END IF;
    END IF;
  END IF;

  UPDATE public.bookings
  SET start_at = p_new_start_at,
      end_at = v_end_at,
      staff_id = v_staff_id,
      resource_id = v_resource_id
  WHERE id = v_old.id
  RETURNING * INTO v_row;

  DELETE FROM public.notifications
  WHERE status = 'queued'
    AND template = 'booking.reminder_24h'
    AND payload ->> 'booking_id' = v_row.id::text;

  v_payload := jsonb_build_object(
    'booking_id', v_row.id,
    'venue_id', v_row.venue_id,
    'venue_name', v_venue.name,
    'date', to_char(v_row.start_at AT TIME ZONE v_tz, 'DD/MM/YYYY'),
    'time', to_char(v_row.start_at AT TIME ZONE v_tz, 'HH24:MI'),
    'customer_name', v_row.customer_name
  );

  IF coalesce((v_settings ->> 'reminder_24h_enabled')::boolean, true)
     AND v_row.customer_id IS NOT NULL
     AND v_row.start_at > now() + interval '24 hours'
  THEN
    v_rendered := public.render_booking_notification('booking.reminder_24h', 'nl-BE', v_payload);
    PERFORM public.enqueue_notification(
      v_row.customer_id, NULL, v_row.venue_id, 'booking.reminder_24h',
      v_payload || v_rendered, 'in_app', v_row.start_at - interval '24 hours'
    );
  END IF;

  IF NOT v_is_staff THEN
    FOR v_owner IN
      SELECT vs.user_id, coalesce(p.locale, 'nl-BE') AS owner_locale
      FROM public.venue_staff vs
      LEFT JOIN public.profiles p ON p.id = vs.user_id
      WHERE vs.venue_id = v_row.venue_id AND vs.role = 'owner' AND vs.active = true
    LOOP
      v_rendered := public.render_booking_notification('booking.rescheduled', v_owner.owner_locale, v_payload);
      PERFORM public.enqueue_notification(
        v_owner.user_id, NULL, v_row.venue_id, 'booking.rescheduled',
        v_payload || v_rendered, 'in_app', now()
      );
    END LOOP;
  END IF;

  PERFORM public.write_audit_log(
    v_row.venue_id,
    'reschedule_booking',
    'bookings',
    v_row.id::text,
    jsonb_build_object('old_start', v_old.start_at, 'new_start', v_row.start_at)
  );

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.reschedule_booking(uuid, timestamptz, timestamptz, uuid, uuid) TO authenticated;
