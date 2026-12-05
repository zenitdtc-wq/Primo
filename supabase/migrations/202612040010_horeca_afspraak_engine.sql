-- Phase 04 — Horeca + Afspraak: upgraded availability engine (§5.0/§5.1/§5.2),
-- 14-day summary, slot grid with status (free/last/full/past), first available slot,
-- pickup slots, upgraded create_booking with series/returning-only/no-show/grid guards,
-- atomic reschedule_booking, 24h reminder scheduling, order notification triggers, and GDPR updates.
-- Spec references: PRIMO_SPEC.md §3.3, §3.4, §3.5, §3.6, §5.0, §5.1, §5.2, §9, §17.8.

-- ---------------------------------------------------------------------------
-- 1. Effective booking settings helper (defaults by business_type merged with venue_settings.booking)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_effective_booking_settings(p_venue_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_type text;
  v_saved jsonb;
  v_defaults jsonb;
BEGIN
  SELECT business_type INTO v_type FROM public.venues WHERE id = p_venue_id;
  SELECT booking INTO v_saved FROM public.venue_settings WHERE venue_id = p_venue_id;

  IF v_type = 'appointment' THEN
    v_defaults := jsonb_build_object(
      'enabled_kinds', jsonb_build_array('appointment'),
      'booking_window_days', 30,
      'lead_time_min', 60,
      'free_cancel_hours', 24,
      'auto_confirm', true,
      'max_per_slot', NULL,
      'waitlist_enabled', true,
      'reminder_24h_enabled', true,
      'no_show_block_threshold', 2,
      'table_reservations_enabled', false,
      'max_party_size', 2,
      'slot_step_min', 15,
      'slot_length_by_party', jsonb_build_array(),
      'deposit_enabled', false,
      'order_collect_enabled', false,
      'pickup_lead_time_min', 20,
      'pickup_slot_step_min', 15,
      'live_menu_enabled', false,
      'show_allergens', false,
      'age_confirm_enabled', false,
      'safe_home_partner_url', '',
      'allow_staff_choice', true,
      'series_enabled', true,
      'extra_fields_enabled', true,
      'portfolio_enabled', true,
      'returning_customers_only', false,
      'allow_duo_booking', false,
      'allow_recurrence', true,
      'home_service_postcodes', jsonb_build_array()
    );
  ELSE
    v_defaults := jsonb_build_object(
      'enabled_kinds', jsonb_build_array('table', 'group'),
      'booking_window_days', 14,
      'lead_time_min', 30,
      'free_cancel_hours', 24,
      'auto_confirm', true,
      'max_per_slot', NULL,
      'waitlist_enabled', true,
      'reminder_24h_enabled', true,
      'no_show_block_threshold', 2,
      'table_reservations_enabled', true,
      'max_party_size', 8,
      'slot_step_min', 30,
      'slot_length_by_party', jsonb_build_array(
        jsonb_build_object('max_party', 2, 'duration_min', 90),
        jsonb_build_object('max_party', 4, 'duration_min', 120),
        jsonb_build_object('max_party', 8, 'duration_min', 150)
      ),
      'deposit_enabled', false,
      'order_collect_enabled', true,
      'pickup_lead_time_min', 20,
      'pickup_slot_step_min', 15,
      'live_menu_enabled', true,
      'show_allergens', true,
      'age_confirm_enabled', true,
      'safe_home_partner_url', '',
      'allow_staff_choice', false,
      'series_enabled', false,
      'extra_fields_enabled', false,
      'portfolio_enabled', false,
      'returning_customers_only', false,
      'allow_duo_booking', false,
      'allow_recurrence', false,
      'home_service_postcodes', jsonb_build_array()
    );
  END IF;

  RETURN v_defaults || coalesce(v_saved, '{}'::jsonb);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_effective_booking_settings(uuid) TO anon, authenticated;

-- Helper: resolve Horeca slot length (minutes) for a given party size from slot_length_by_party
CREATE OR REPLACE FUNCTION public.resolve_horeca_slot_duration(
  p_settings jsonb,
  p_party_size integer
)
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rules jsonb := p_settings -> 'slot_length_by_party';
  v_rule jsonb;
  v_best integer := NULL;
BEGIN
  IF v_rules IS NOT NULL AND jsonb_typeof(v_rules) = 'array' THEN
    FOR v_rule IN
      SELECT elem
      FROM jsonb_array_elements(v_rules) AS elem
      ORDER BY coalesce((elem ->> 'max_party')::integer, 999) ASC
    LOOP
      IF p_party_size <= coalesce((v_rule ->> 'max_party')::integer, 999) THEN
        v_best := greatest(30, least(360, coalesce((v_rule ->> 'duration_min')::integer, 90)));
        EXIT;
      END IF;
      v_best := greatest(30, least(360, coalesce((v_rule ->> 'duration_min')::integer, 90)));
    END LOOP;
  END IF;

  RETURN coalesce(v_best, 90);
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Upgraded available_slots_at() honoring lead_time, booking_window, slot_length_by_party, max_per_slot
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.available_slots_at(
  p_venue_id uuid,
  p_service_id uuid DEFAULT NULL,
  p_date_from date DEFAULT (now() AT TIME ZONE 'Europe/Brussels')::date,
  p_date_to date DEFAULT (now() AT TIME ZONE 'Europe/Brussels')::date,
  p_party_size integer DEFAULT 1,
  p_staff_id uuid DEFAULT NULL,
  p_location text DEFAULT NULL,
  p_slot_step_min integer DEFAULT NULL,
  p_duration_min integer DEFAULT NULL,
  p_now timestamptz DEFAULT now()
)
RETURNS TABLE (
  slot_start timestamptz,
  slot_end timestamptz,
  available_staff_ids uuid[],
  recommended_staff_id uuid,
  available_resource_ids uuid[],
  recommended_resource_id uuid,
  remaining_capacity integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_service public.services;
  v_settings jsonb;
  v_tz text;
  v_now timestamptz := coalesce(p_now, now());
  v_today date;
  v_date_from date;
  v_date_to date;
  v_window_days integer;
  v_lead_min integer;
  v_max_per_slot integer;
  v_slot_booked integer;
  v_party integer := greatest(coalesce(p_party_size, 1), 1);
  v_duration_min integer;
  v_buffer_min integer := 0;
  v_step_min integer;
  v_resource_type text;
  v_service_staff_ids uuid[];
  v_use_staff boolean := false;
  v_use_resources boolean := false;
  v_day date;
  v_dow smallint;
  v_win record;
  v_win_start timestamptz;
  v_win_end timestamptz;
  v_cursor timestamptz;
  v_cand_end timestamptz;
  v_cand_eff_end timestamptz;
  v_free_staff uuid[];
  v_free_resources uuid[];
  v_cap integer;
BEGIN
  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_venue.status <> 'published'
     AND coalesce(auth.role(), '') IN ('anon', 'authenticated')
     AND NOT public.is_venue_member(p_venue_id)
  THEN
    RETURN;
  END IF;

  v_settings := public.get_effective_booking_settings(p_venue_id);
  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_today := (v_now AT TIME ZONE v_tz)::date;
  v_window_days := greatest(1, least(90, coalesce((v_settings ->> 'booking_window_days')::integer, 30)));
  v_lead_min := greatest(0, least(1440, coalesce((v_settings ->> 'lead_time_min')::integer, 0)));
  v_max_per_slot := NULLIF(btrim(coalesce(v_settings ->> 'max_per_slot', '')), '')::integer;

  IF v_venue.business_type = 'horeca'
     AND p_service_id IS NULL
     AND coalesce((v_settings ->> 'table_reservations_enabled')::boolean, true) = false
  THEN
    RETURN;
  END IF;

  v_date_from := coalesce(p_date_from, v_today);
  v_date_to := coalesce(p_date_to, v_date_from);

  IF v_date_to < v_date_from THEN
    RETURN;
  END IF;

  -- Clamp max date to venue booking window (max 90 days)
  IF v_date_to > v_today + v_window_days THEN
    v_date_to := v_today + v_window_days;
  END IF;
  IF v_date_to < v_date_from THEN
    RETURN;
  END IF;

  IF p_service_id IS NOT NULL THEN
    SELECT * INTO v_service
    FROM public.services
    WHERE id = p_service_id
      AND venue_id = p_venue_id
      AND active = true;

    IF NOT FOUND THEN
      RETURN;
    END IF;

    IF p_location IS NOT NULL
       AND v_service.location_mode <> 'both'
       AND v_service.location_mode <> p_location
    THEN
      RETURN;
    END IF;

    v_duration_min := coalesce(p_duration_min, v_service.duration_min);
    v_buffer_min := v_service.buffer_min;
    v_resource_type := v_service.resource_type;
    v_service_staff_ids := v_service.staff_ids;
    v_step_min := greatest(5, least(120, coalesce(p_slot_step_min, (v_settings ->> 'slot_step_min')::integer, 15)));
  ELSE
    v_duration_min := greatest(
      5,
      least(
        1440,
        coalesce(
          p_duration_min,
          CASE WHEN v_venue.business_type = 'horeca'
            THEN public.resolve_horeca_slot_duration(v_settings, v_party)
            ELSE 60
          END
        )
      )
    );
    v_buffer_min := 0;
    v_resource_type := CASE WHEN v_venue.business_type = 'horeca' THEN 'table' ELSE NULL END;
    v_service_staff_ids := NULL;
    v_step_min := greatest(5, least(120, coalesce(p_slot_step_min, (v_settings ->> 'slot_step_min')::integer, 30)));
  END IF;

  v_use_staff := (p_staff_id IS NOT NULL)
    OR (
      (p_service_id IS NOT NULL OR v_venue.business_type = 'appointment')
      AND (
        (v_service_staff_ids IS NOT NULL AND cardinality(v_service_staff_ids) > 0)
        OR EXISTS (SELECT 1 FROM public.staff_availability sa WHERE sa.venue_id = p_venue_id)
        OR EXISTS (SELECT 1 FROM public.staff_absences ab WHERE ab.venue_id = p_venue_id)
      )
    );

  IF p_service_id IS NOT NULL AND v_resource_type IS NOT NULL THEN
    v_use_resources := true;
  ELSIF p_service_id IS NULL AND v_resource_type IS NOT NULL THEN
    v_use_resources := EXISTS (
      SELECT 1 FROM public.resources r
      WHERE r.venue_id = p_venue_id AND r.kind = v_resource_type AND r.active = true
    );
  END IF;

  FOR v_day IN SELECT generate_series(v_date_from, v_date_to, interval '1 day')::date
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.closures c
      WHERE c.venue_id = p_venue_id
        AND v_day BETWEEN c.date_from AND c.date_to
    ) THEN
      CONTINUE;
    END IF;

    v_dow := EXTRACT(DOW FROM v_day)::smallint;

    FOR v_win IN
      SELECT oh.opens, oh.closes
      FROM public.opening_hours oh
      WHERE oh.venue_id = p_venue_id
        AND oh.weekday = v_dow
      ORDER BY oh.opens ASC
    LOOP
      v_win_start := public.local_date_time_to_tz(v_day, v_win.opens, v_tz);
      v_win_end := public.local_date_time_to_tz(v_day, v_win.closes, v_tz);
      v_cursor := v_win_start;

      WHILE v_cursor + make_interval(mins => v_duration_min) <= v_win_end LOOP
        v_cand_end := v_cursor + make_interval(mins => v_duration_min);
        v_cand_eff_end := v_cand_end + make_interval(mins => v_buffer_min);

        IF v_cursor >= v_now + make_interval(mins => v_lead_min) THEN
          -- Check optional max_per_slot cap
          IF v_max_per_slot IS NOT NULL AND v_max_per_slot > 0 THEN
            SELECT count(*)::integer INTO v_slot_booked
            FROM public.bookings b
            WHERE b.venue_id = p_venue_id
              AND b.start_at = v_cursor
              AND b.status NOT IN ('cancelled', 'no_show', 'skipped');

            IF v_slot_booked >= v_max_per_slot THEN
              v_cursor := v_cursor + make_interval(mins => v_step_min);
              CONTINUE;
            END IF;
          END IF;

          v_free_staff := '{}'::uuid[];
          v_free_resources := '{}'::uuid[];

          IF v_use_staff THEN
            SELECT coalesce(array_agg(vs.user_id ORDER BY vs.display_name ASC, vs.user_id ASC), '{}'::uuid[])
            INTO v_free_staff
            FROM public.venue_staff vs
            WHERE vs.venue_id = p_venue_id
              AND vs.active = true
              AND vs.role IN ('owner', 'staff')
              AND (p_staff_id IS NULL OR vs.user_id = p_staff_id)
              AND (
                v_service_staff_ids IS NULL
                OR cardinality(v_service_staff_ids) = 0
                OR vs.user_id = ANY(v_service_staff_ids)
              )
              AND (
                NOT EXISTS (
                  SELECT 1 FROM public.staff_availability sa_any
                  WHERE sa_any.venue_id = p_venue_id AND sa_any.staff_id = vs.user_id
                )
                OR EXISTS (
                  SELECT 1 FROM public.staff_availability sa
                  WHERE sa.venue_id = p_venue_id
                    AND sa.staff_id = vs.user_id
                    AND sa.weekday = v_dow
                    AND public.local_date_time_to_tz(v_day, sa.start_time, v_tz) <= v_cursor
                    AND public.local_date_time_to_tz(v_day, sa.end_time, v_tz) >= v_cand_end
                )
              )
              AND NOT EXISTS (
                SELECT 1 FROM public.staff_absences ab
                WHERE ab.venue_id = p_venue_id
                  AND ab.staff_id = vs.user_id
                  AND tstzrange(ab.start_at, ab.end_at, '[)')
                      && tstzrange(v_cursor, v_cand_end, '[)')
              )
              AND NOT EXISTS (
                SELECT 1 FROM public.bookings b
                WHERE b.venue_id = p_venue_id
                  AND b.staff_id = vs.user_id
                  AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
                  AND tstzrange(b.start_at, b.effective_end_at, '[)')
                      && tstzrange(v_cursor, v_cand_eff_end, '[)')
              );

            IF cardinality(v_free_staff) = 0 THEN
              v_cursor := v_cursor + make_interval(mins => v_step_min);
              CONTINUE;
            END IF;
          END IF;

          IF v_use_resources THEN
            SELECT coalesce(array_agg(r.id ORDER BY r.capacity ASC, r.sort_order ASC, r.name ASC), '{}'::uuid[])
            INTO v_free_resources
            FROM public.resources r
            WHERE r.venue_id = p_venue_id
              AND r.kind = v_resource_type
              AND r.active = true
              AND r.capacity >= v_party
              AND NOT EXISTS (
                SELECT 1 FROM public.bookings b
                WHERE b.venue_id = p_venue_id
                  AND b.resource_id = r.id
                  AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
                  AND tstzrange(b.start_at, b.effective_end_at, '[)')
                      && tstzrange(v_cursor, v_cand_eff_end, '[)')
              );

            IF cardinality(v_free_resources) = 0 THEN
              v_cursor := v_cursor + make_interval(mins => v_step_min);
              CONTINUE;
            END IF;
          END IF;

          IF v_use_staff AND v_use_resources THEN
            v_cap := least(cardinality(v_free_staff), cardinality(v_free_resources));
          ELSIF v_use_resources THEN
            v_cap := cardinality(v_free_resources);
          ELSIF v_use_staff THEN
            v_cap := cardinality(v_free_staff);
          ELSE
            v_cap := 1;
          END IF;

          IF v_max_per_slot IS NOT NULL AND v_max_per_slot > 0 THEN
            v_cap := least(v_cap, greatest(0, v_max_per_slot - v_slot_booked));
          END IF;

          slot_start := v_cursor;
          slot_end := v_cand_end;
          available_staff_ids := v_free_staff;
          recommended_staff_id := CASE WHEN cardinality(v_free_staff) > 0 THEN v_free_staff[1] ELSE NULL END;
          available_resource_ids := v_free_resources;
          recommended_resource_id := CASE WHEN cardinality(v_free_resources) > 0 THEN v_free_resources[1] ELSE NULL END;
          remaining_capacity := v_cap;
          RETURN NEXT;
        END IF;

        v_cursor := v_cursor + make_interval(mins => v_step_min);
      END LOOP;
    END LOOP;
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. day_slots_with_status(): returns EVERY grid slot on p_date with status
-- ('free' | 'last' | 'full' | 'past') and day_part ('morning'|'lunch'|'afternoon'|'evening')
-- for §5.0 grouped time picker.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.day_slots_with_status(
  p_venue_id uuid,
  p_date date,
  p_service_id uuid DEFAULT NULL,
  p_party_size integer DEFAULT 1,
  p_staff_id uuid DEFAULT NULL,
  p_location text DEFAULT NULL
)
RETURNS TABLE (
  slot_start timestamptz,
  slot_end timestamptz,
  slot_status text,
  day_part text,
  remaining_capacity integer,
  available_staff_ids uuid[],
  recommended_staff_id uuid,
  available_resource_ids uuid[],
  recommended_resource_id uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_service public.services;
  v_settings jsonb;
  v_tz text;
  v_now timestamptz := now();
  v_lead_min integer;
  v_max_per_slot integer;
  v_party integer := greatest(coalesce(p_party_size, 1), 1);
  v_duration_min integer;
  v_buffer_min integer := 0;
  v_step_min integer;
  v_resource_type text;
  v_service_staff_ids uuid[];
  v_use_staff boolean := false;
  v_use_resources boolean := false;
  v_dow smallint;
  v_win record;
  v_win_start timestamptz;
  v_win_end timestamptz;
  v_cursor timestamptz;
  v_cand_end timestamptz;
  v_cand_eff_end timestamptz;
  v_free_staff uuid[];
  v_free_resources uuid[];
  v_cap integer;
  v_slot_booked integer;
  v_local_hour integer;
BEGIN
  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_venue.status <> 'published'
     AND coalesce(auth.role(), '') IN ('anon', 'authenticated')
     AND NOT public.is_venue_member(p_venue_id)
  THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.closures c
    WHERE c.venue_id = p_venue_id AND p_date BETWEEN c.date_from AND c.date_to
  ) THEN
    RETURN;
  END IF;

  v_settings := public.get_effective_booking_settings(p_venue_id);
  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_lead_min := greatest(0, least(1440, coalesce((v_settings ->> 'lead_time_min')::integer, 0)));
  v_max_per_slot := NULLIF(btrim(coalesce(v_settings ->> 'max_per_slot', '')), '')::integer;

  IF p_service_id IS NOT NULL THEN
    SELECT * INTO v_service
    FROM public.services
    WHERE id = p_service_id AND venue_id = p_venue_id AND active = true;
    IF NOT FOUND THEN RETURN; END IF;
    IF p_location IS NOT NULL AND v_service.location_mode <> 'both' AND v_service.location_mode <> p_location THEN
      RETURN;
    END IF;
    v_duration_min := v_service.duration_min;
    v_buffer_min := v_service.buffer_min;
    v_resource_type := v_service.resource_type;
    v_service_staff_ids := v_service.staff_ids;
    v_step_min := greatest(5, least(120, coalesce((v_settings ->> 'slot_step_min')::integer, 15)));
  ELSE
    v_duration_min := CASE WHEN v_venue.business_type = 'horeca'
      THEN public.resolve_horeca_slot_duration(v_settings, v_party)
      ELSE 60
    END;
    v_resource_type := CASE WHEN v_venue.business_type = 'horeca' THEN 'table' ELSE NULL END;
    v_step_min := greatest(5, least(120, coalesce((v_settings ->> 'slot_step_min')::integer, 30)));
  END IF;

  v_use_staff := (p_staff_id IS NOT NULL)
    OR (
      (p_service_id IS NOT NULL OR v_venue.business_type = 'appointment')
      AND (
        (v_service_staff_ids IS NOT NULL AND cardinality(v_service_staff_ids) > 0)
        OR EXISTS (SELECT 1 FROM public.staff_availability sa WHERE sa.venue_id = p_venue_id)
        OR EXISTS (SELECT 1 FROM public.staff_absences ab WHERE ab.venue_id = p_venue_id)
      )
    );

  IF p_service_id IS NOT NULL AND v_resource_type IS NOT NULL THEN
    v_use_resources := true;
  ELSIF p_service_id IS NULL AND v_resource_type IS NOT NULL THEN
    v_use_resources := EXISTS (
      SELECT 1 FROM public.resources r
      WHERE r.venue_id = p_venue_id AND r.kind = v_resource_type AND r.active = true
    );
  END IF;

  v_dow := EXTRACT(DOW FROM p_date)::smallint;

  FOR v_win IN
    SELECT oh.opens, oh.closes
    FROM public.opening_hours oh
    WHERE oh.venue_id = p_venue_id AND oh.weekday = v_dow
    ORDER BY oh.opens ASC
  LOOP
    v_win_start := public.local_date_time_to_tz(p_date, v_win.opens, v_tz);
    v_win_end := public.local_date_time_to_tz(p_date, v_win.closes, v_tz);
    v_cursor := v_win_start;

    WHILE v_cursor + make_interval(mins => v_duration_min) <= v_win_end LOOP
      v_cand_end := v_cursor + make_interval(mins => v_duration_min);
      v_cand_eff_end := v_cand_end + make_interval(mins => v_buffer_min);
      v_local_hour := EXTRACT(HOUR FROM (v_cursor AT TIME ZONE v_tz))::integer;

      IF v_venue.business_type = 'horeca' AND p_service_id IS NULL THEN
        day_part := CASE WHEN v_local_hour < 16 THEN 'lunch' ELSE 'evening' END;
      ELSE
        day_part := CASE
          WHEN v_local_hour < 12 THEN 'morning'
          WHEN v_local_hour < 17 THEN 'afternoon'
          ELSE 'evening'
        END;
      END IF;

      slot_start := v_cursor;
      slot_end := v_cand_end;

      IF v_cursor < v_now + make_interval(mins => v_lead_min) THEN
        slot_status := 'past';
        remaining_capacity := 0;
        available_staff_ids := '{}'::uuid[];
        recommended_staff_id := NULL;
        available_resource_ids := '{}'::uuid[];
        recommended_resource_id := NULL;
        RETURN NEXT;
        v_cursor := v_cursor + make_interval(mins => v_step_min);
        CONTINUE;
      END IF;

      v_free_staff := '{}'::uuid[];
      v_free_resources := '{}'::uuid[];

      IF v_use_staff THEN
        SELECT coalesce(array_agg(vs.user_id ORDER BY vs.display_name ASC, vs.user_id ASC), '{}'::uuid[])
        INTO v_free_staff
        FROM public.venue_staff vs
        WHERE vs.venue_id = p_venue_id
          AND vs.active = true
          AND vs.role IN ('owner', 'staff')
          AND (p_staff_id IS NULL OR vs.user_id = p_staff_id)
          AND (v_service_staff_ids IS NULL OR cardinality(v_service_staff_ids) = 0 OR vs.user_id = ANY(v_service_staff_ids))
          AND (
            NOT EXISTS (SELECT 1 FROM public.staff_availability sa_any WHERE sa_any.venue_id = p_venue_id AND sa_any.staff_id = vs.user_id)
            OR EXISTS (
              SELECT 1 FROM public.staff_availability sa
              WHERE sa.venue_id = p_venue_id AND sa.staff_id = vs.user_id AND sa.weekday = v_dow
                AND public.local_date_time_to_tz(p_date, sa.start_time, v_tz) <= v_cursor
                AND public.local_date_time_to_tz(p_date, sa.end_time, v_tz) >= v_cand_end
            )
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.staff_absences ab
            WHERE ab.venue_id = p_venue_id AND ab.staff_id = vs.user_id
              AND tstzrange(ab.start_at, ab.end_at, '[)') && tstzrange(v_cursor, v_cand_end, '[)')
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.bookings b
            WHERE b.venue_id = p_venue_id AND b.staff_id = vs.user_id
              AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
              AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(v_cursor, v_cand_eff_end, '[)')
          );
      END IF;

      IF v_use_resources THEN
        SELECT coalesce(array_agg(r.id ORDER BY r.capacity ASC, r.sort_order ASC, r.name ASC), '{}'::uuid[])
        INTO v_free_resources
        FROM public.resources r
        WHERE r.venue_id = p_venue_id
          AND r.kind = v_resource_type
          AND r.active = true
          AND r.capacity >= v_party
          AND NOT EXISTS (
            SELECT 1 FROM public.bookings b
            WHERE b.venue_id = p_venue_id AND b.resource_id = r.id
              AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
              AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(v_cursor, v_cand_eff_end, '[)')
          );
      END IF;

      IF v_use_staff AND v_use_resources THEN
        v_cap := least(cardinality(v_free_staff), cardinality(v_free_resources));
      ELSIF v_use_resources THEN
        v_cap := cardinality(v_free_resources);
      ELSIF v_use_staff THEN
        v_cap := cardinality(v_free_staff);
      ELSE
        v_cap := 1;
      END IF;

      IF v_max_per_slot IS NOT NULL AND v_max_per_slot > 0 THEN
        SELECT count(*)::integer INTO v_slot_booked
        FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.start_at = v_cursor
          AND b.status NOT IN ('cancelled', 'no_show', 'skipped');
        v_cap := least(v_cap, greatest(0, v_max_per_slot - v_slot_booked));
      END IF;

      remaining_capacity := v_cap;
      available_staff_ids := v_free_staff;
      recommended_staff_id := CASE WHEN cardinality(v_free_staff) > 0 THEN v_free_staff[1] ELSE NULL END;
      available_resource_ids := v_free_resources;
      recommended_resource_id := CASE WHEN cardinality(v_free_resources) > 0 THEN v_free_resources[1] ELSE NULL END;

      IF v_cap <= 0 THEN
        slot_status := 'full';
      ELSIF v_cap = 1 AND (v_use_staff OR v_use_resources OR v_max_per_slot IS NOT NULL) THEN
        slot_status := 'last';
      ELSE
        slot_status := 'free';
      END IF;

      RETURN NEXT;
      v_cursor := v_cursor + make_interval(mins => v_step_min);
    END LOOP;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.day_slots_with_status(uuid, date, uuid, integer, uuid, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. available_days_summary(): 14/30/90-day strip with availability tier (§5.0)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.available_days_summary(
  p_venue_id uuid,
  p_date_from date DEFAULT (now() AT TIME ZONE 'Europe/Brussels')::date,
  p_days integer DEFAULT 14,
  p_service_id uuid DEFAULT NULL,
  p_party_size integer DEFAULT 1,
  p_staff_id uuid DEFAULT NULL,
  p_location text DEFAULT NULL
)
RETURNS TABLE (
  day date,
  is_closed boolean,
  total_slots integer,
  free_slots integer,
  availability_tier text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_settings jsonb;
  v_tz text;
  v_today date;
  v_start date;
  v_days integer;
  v_window integer;
  v_d date;
  v_dow smallint;
  v_closed boolean;
  v_total integer;
  v_free integer;
  v_ratio numeric;
BEGIN
  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;
  IF NOT FOUND THEN RETURN; END IF;

  IF v_venue.status <> 'published'
     AND coalesce(auth.role(), '') IN ('anon', 'authenticated')
     AND NOT public.is_venue_member(p_venue_id)
  THEN
    RETURN;
  END IF;

  v_settings := public.get_effective_booking_settings(p_venue_id);
  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_today := (now() AT TIME ZONE v_tz)::date;
  v_window := greatest(1, least(90, coalesce((v_settings ->> 'booking_window_days')::integer, 14)));
  v_start := greatest(coalesce(p_date_from, v_today), v_today);
  v_days := greatest(1, least(v_window, coalesce(p_days, 14)));

  FOR v_d IN SELECT generate_series(v_start, v_start + (v_days - 1), interval '1 day')::date
  LOOP
    v_dow := EXTRACT(DOW FROM v_d)::smallint;
    v_closed := EXISTS (
      SELECT 1 FROM public.closures c
      WHERE c.venue_id = p_venue_id AND v_d BETWEEN c.date_from AND c.date_to
    ) OR NOT EXISTS (
      SELECT 1 FROM public.opening_hours oh
      WHERE oh.venue_id = p_venue_id AND oh.weekday = v_dow
    );

    IF v_closed THEN
      day := v_d;
      is_closed := true;
      total_slots := 0;
      free_slots := 0;
      availability_tier := 'closed';
      RETURN NEXT;
      CONTINUE;
    END IF;

    SELECT
      count(*) FILTER (WHERE s.slot_status <> 'past')::integer,
      count(*) FILTER (WHERE s.slot_status IN ('free', 'last'))::integer
    INTO v_total, v_free
    FROM public.day_slots_with_status(
      p_venue_id, v_d, p_service_id, p_party_size, p_staff_id, p_location
    ) s;

    day := v_d;
    is_closed := false;
    total_slots := coalesce(v_total, 0);
    free_slots := coalesce(v_free, 0);

    IF total_slots = 0 OR free_slots = 0 THEN
      availability_tier := 'full';
    ELSE
      v_ratio := free_slots::numeric / total_slots::numeric;
      IF v_ratio <= 0.25 OR free_slots <= 2 THEN
        availability_tier := 'almost_full';
      ELSIF v_ratio <= 0.6 THEN
        availability_tier := 'busy';
      ELSE
        availability_tier := 'plenty';
      END IF;
    END IF;

    RETURN NEXT;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.available_days_summary(uuid, date, integer, uuid, integer, uuid, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. first_available_slot(): "Geef me de eerste vrije plek" (§5.0)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.first_available_slot(
  p_venue_id uuid,
  p_service_id uuid DEFAULT NULL,
  p_party_size integer DEFAULT 1,
  p_staff_id uuid DEFAULT NULL,
  p_location text DEFAULT NULL
)
RETURNS TABLE (
  slot_date date,
  slot_start timestamptz,
  slot_end timestamptz,
  recommended_staff_id uuid,
  recommended_resource_id uuid,
  remaining_capacity integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_settings jsonb;
  v_tz text;
  v_today date;
  v_window integer;
BEGIN
  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;
  IF NOT FOUND THEN RETURN; END IF;

  v_settings := public.get_effective_booking_settings(p_venue_id);
  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_today := (now() AT TIME ZONE v_tz)::date;
  v_window := greatest(1, least(90, coalesce((v_settings ->> 'booking_window_days')::integer, 30)));

  RETURN QUERY
  SELECT
    (s.slot_start AT TIME ZONE v_tz)::date AS slot_date,
    s.slot_start,
    s.slot_end,
    s.recommended_staff_id,
    s.recommended_resource_id,
    s.remaining_capacity
  FROM public.available_slots(
    p_venue_id,
    p_service_id,
    v_today,
    v_today + v_window,
    p_party_size,
    p_staff_id,
    p_location,
    NULL,
    NULL
  ) s
  ORDER BY s.slot_start ASC
  LIMIT 1;
END;
$$;

GRANT EXECUTE ON FUNCTION public.first_available_slot(uuid, uuid, integer, uuid, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. available_pickup_slots(): Horeca Order & Collect pickup grid (§5.1)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.available_pickup_slots(
  p_venue_id uuid,
  p_date date DEFAULT (now() AT TIME ZONE 'Europe/Brussels')::date
)
RETURNS TABLE (
  slot_start timestamptz,
  slot_end timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_settings jsonb;
  v_tz text;
  v_now timestamptz := now();
  v_lead_min integer;
  v_step_min integer;
  v_dow smallint;
  v_win record;
  v_cursor timestamptz;
  v_win_end timestamptz;
BEGIN
  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;
  IF NOT FOUND THEN RETURN; END IF;

  IF v_venue.status <> 'published'
     AND coalesce(auth.role(), '') IN ('anon', 'authenticated')
     AND NOT public.is_venue_member(p_venue_id)
  THEN
    RETURN;
  END IF;

  v_settings := public.get_effective_booking_settings(p_venue_id);
  IF coalesce((v_settings ->> 'order_collect_enabled')::boolean, true) = false THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.closures c
    WHERE c.venue_id = p_venue_id AND p_date BETWEEN c.date_from AND c.date_to
  ) THEN
    RETURN;
  END IF;

  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_lead_min := greatest(5, least(240, coalesce((v_settings ->> 'pickup_lead_time_min')::integer, 20)));
  v_step_min := greatest(5, least(60, coalesce((v_settings ->> 'pickup_slot_step_min')::integer, 15)));
  v_dow := EXTRACT(DOW FROM p_date)::smallint;

  FOR v_win IN
    SELECT oh.opens, oh.closes
    FROM public.opening_hours oh
    WHERE oh.venue_id = p_venue_id AND oh.weekday = v_dow
    ORDER BY oh.opens ASC
  LOOP
    v_cursor := public.local_date_time_to_tz(p_date, v_win.opens, v_tz);
    v_win_end := public.local_date_time_to_tz(p_date, v_win.closes, v_tz);

    WHILE v_cursor + make_interval(mins => v_step_min) <= v_win_end LOOP
      IF v_cursor >= v_now + make_interval(mins => v_lead_min) THEN
        slot_start := v_cursor;
        slot_end := v_cursor + make_interval(mins => v_step_min);
        RETURN NEXT;
      END IF;
      v_cursor := v_cursor + make_interval(mins => v_step_min);
    END LOOP;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.available_pickup_slots(uuid, date) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. Upgraded create_booking() RPC (§5.0, §5.1, §5.2)
-- Drops Phase 03 15-arg signature and replaces with backwards-compatible superset.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.create_booking(
  uuid, text, timestamptz, timestamptz, integer, text, text,
  uuid, uuid, uuid, uuid, uuid, text, jsonb, integer
);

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
  v_window_days := greatest(1, least(90, coalesce((v_settings ->> 'booking_window_days')::integer, 30)));
  v_lead_min := greatest(0, least(1440, coalesce((v_settings ->> 'lead_time_min')::integer, 0)));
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

  -- Customer-side policy gates (returning-customers-only & no-show block threshold)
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

  -- Serialize venue-level auto-assignment & availability checks inside this transaction.
  PERFORM pg_advisory_xact_lock(hashtextextended('booking:venue:' || p_venue_id::text, 0));

  -- Resolve optional service offering.
  IF p_service_id IS NOT NULL THEN
    SELECT * INTO v_service
    FROM public.services
    WHERE id = p_service_id
      AND venue_id = p_venue_id
      AND active = true;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'SERVICE_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    -- Optional at-home postcode validation (§5.2 / §5.5)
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
    v_end_at := coalesce(
      p_end_at,
      p_start_at + make_interval(
        mins => CASE WHEN p_kind = 'table'
          THEN public.resolve_horeca_slot_duration(v_settings, v_party)
          ELSE 60
        END
      )
    );
    v_resource_type := CASE WHEN p_kind = 'table' THEN 'table' ELSE NULL END;
  END IF;

  IF v_end_at <= p_start_at THEN
    RAISE EXCEPTION 'End time must be after start time' USING ERRCODE = '22023';
  END IF;

  v_eff_end_at := v_end_at + make_interval(mins => v_buffer_min);

  -- 1) Venue closure check.
  IF EXISTS (
    SELECT 1 FROM public.closures c
    WHERE c.venue_id = p_venue_id
      AND v_local_date BETWEEN c.date_from AND c.date_to
  ) THEN
    RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
  END IF;

  -- 2) Opening hours & slot-grid alignment check (§5.1: reject times outside hours or off slot grid).
  IF EXISTS (SELECT 1 FROM public.opening_hours WHERE venue_id = p_venue_id) THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.opening_hours oh
      WHERE oh.venue_id = p_venue_id
        AND oh.weekday = v_dow
        AND public.local_date_time_to_tz(v_local_date, oh.opens, v_tz) <= p_start_at
        AND public.local_date_time_to_tz(v_local_date, oh.closes, v_tz) >= v_end_at
    ) THEN
      RAISE EXCEPTION 'OUTSIDE_HOURS' USING ERRCODE = '22023';
    END IF;

    IF NOT v_is_staff_actor AND NOT p_is_group_request THEN
      SELECT EXISTS (
        SELECT 1 FROM public.opening_hours oh
        WHERE oh.venue_id = p_venue_id
          AND oh.weekday = v_dow
          AND public.local_date_time_to_tz(v_local_date, oh.opens, v_tz) <= p_start_at
          AND public.local_date_time_to_tz(v_local_date, oh.closes, v_tz) >= v_end_at
          AND EXTRACT(EPOCH FROM (p_start_at - public.local_date_time_to_tz(v_local_date, oh.opens, v_tz)))::bigint >= 0
          AND (EXTRACT(EPOCH FROM (p_start_at - public.local_date_time_to_tz(v_local_date, oh.opens, v_tz)))::bigint % (v_step_min * 60)) = 0
      ) INTO v_on_grid;

      IF NOT v_on_grid THEN
        RAISE EXCEPTION 'OUTSIDE_GRID' USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  -- 2b) Max bookings per slot check
  IF NOT v_is_staff_actor AND v_max_per_slot IS NOT NULL AND v_max_per_slot > 0 THEN
    IF (
      SELECT count(*)
      FROM public.bookings b
      WHERE b.venue_id = p_venue_id
        AND b.start_at = p_start_at
        AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
    ) >= v_max_per_slot THEN
      RAISE EXCEPTION 'CAPACITY_FULL' USING ERRCODE = '23P01';
    END IF;
  END IF;

  -- 3) Staff checks & optional auto-assignment.
  IF v_staff_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.venue_staff vs
      WHERE vs.venue_id = p_venue_id AND vs.user_id = v_staff_id AND vs.active = true
    ) THEN
      RAISE EXCEPTION 'STAFF_ABSENT' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.staff_availability sa_any
      WHERE sa_any.venue_id = p_venue_id AND sa_any.staff_id = v_staff_id
    ) AND NOT EXISTS (
      SELECT 1 FROM public.staff_availability sa
      WHERE sa.venue_id = p_venue_id
        AND sa.staff_id = v_staff_id
        AND sa.weekday = v_dow
        AND public.local_date_time_to_tz(v_local_date, sa.start_time, v_tz) <= p_start_at
        AND public.local_date_time_to_tz(v_local_date, sa.end_time, v_tz) >= v_end_at
    ) THEN
      RAISE EXCEPTION 'STAFF_ABSENT' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.staff_absences ab
      WHERE ab.venue_id = p_venue_id
        AND ab.staff_id = v_staff_id
        AND tstzrange(ab.start_at, ab.end_at, '[)') && tstzrange(p_start_at, v_end_at, '[)')
    ) THEN
      RAISE EXCEPTION 'STAFF_ABSENT' USING ERRCODE = '22023';
    END IF;
  ELSIF p_service_id IS NOT NULL AND (
    (v_service.staff_ids IS NOT NULL AND cardinality(v_service.staff_ids) > 0)
    OR EXISTS (SELECT 1 FROM public.staff_availability sa WHERE sa.venue_id = p_venue_id)
  ) THEN
    SELECT vs.user_id INTO v_staff_id
    FROM public.venue_staff vs
    WHERE vs.venue_id = p_venue_id
      AND vs.active = true
      AND vs.role IN ('owner', 'staff')
      AND (v_service.staff_ids IS NULL OR cardinality(v_service.staff_ids) = 0 OR vs.user_id = ANY(v_service.staff_ids))
      AND (
        NOT EXISTS (SELECT 1 FROM public.staff_availability sa_any WHERE sa_any.venue_id = p_venue_id AND sa_any.staff_id = vs.user_id)
        OR EXISTS (
          SELECT 1 FROM public.staff_availability sa
          WHERE sa.venue_id = p_venue_id AND sa.staff_id = vs.user_id AND sa.weekday = v_dow
            AND public.local_date_time_to_tz(v_local_date, sa.start_time, v_tz) <= p_start_at
            AND public.local_date_time_to_tz(v_local_date, sa.end_time, v_tz) >= v_end_at
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.staff_absences ab
        WHERE ab.venue_id = p_venue_id AND ab.staff_id = vs.user_id
          AND tstzrange(ab.start_at, ab.end_at, '[)') && tstzrange(p_start_at, v_end_at, '[)')
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.venue_id = p_venue_id AND b.staff_id = vs.user_id
          AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
          AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_start_at, v_eff_end_at, '[)')
      )
    ORDER BY vs.display_name ASC, vs.user_id ASC
    LIMIT 1;

    IF v_staff_id IS NULL THEN
      RAISE EXCEPTION 'STAFF_SLOT_TAKEN' USING ERRCODE = '23P01';
    END IF;
  END IF;

  -- 4) Resource validation or best-fit auto-assignment (skip exclusive table lock for group requests).
  IF v_resource_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.resources r
      WHERE r.id = v_resource_id AND r.venue_id = p_venue_id AND r.active = true
    ) THEN
      RAISE EXCEPTION 'RESOURCE_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
  ELSIF NOT p_is_group_request AND v_resource_type IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.resources r
    WHERE r.venue_id = p_venue_id AND r.kind = v_resource_type AND r.active = true
  ) THEN
    SELECT r.id INTO v_resource_id
    FROM public.resources r
    WHERE r.venue_id = p_venue_id
      AND r.kind = v_resource_type
      AND r.active = true
      AND r.capacity >= v_party
      AND NOT EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.resource_id = r.id
          AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
          AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_start_at, v_eff_end_at, '[)')
      )
    ORDER BY r.capacity ASC, r.sort_order ASC, r.name ASC
    LIMIT 1;

    IF v_resource_id IS NULL THEN
      RAISE EXCEPTION 'CAPACITY_FULL' USING ERRCODE = '23P01';
    END IF;
  END IF;

  -- 5) Optional customer_series transactional decrement (§5.2 acceptance test).
  IF p_series_id IS NOT NULL THEN
    SELECT * INTO v_series
    FROM public.customer_series cs
    WHERE cs.id = p_series_id
      AND cs.venue_id = p_venue_id
      AND (cs.customer_id = v_uid OR v_is_staff_actor)
    FOR UPDATE;

    IF NOT FOUND OR v_series.status <> 'active' OR v_series.remaining_sessions <= 0
       OR (v_series.expires_at IS NOT NULL AND v_series.expires_at < now())
    THEN
      RAISE EXCEPTION 'SERIES_EXHAUSTED' USING ERRCODE = '22023';
    END IF;

    UPDATE public.customer_series
    SET
      remaining_sessions = remaining_sessions - 1,
      status = CASE WHEN remaining_sessions - 1 = 0 THEN 'exhausted' ELSE 'active' END
    WHERE id = v_series.id;

    v_price_cents := 0;
  END IF;

  -- 6) Determine initial status (§5.0: request kinds are NEVER confirmed before owner approves).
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
    p_venue_id, v_uid, coalesce(v_customer_name, ''), p_kind, p_service_id, v_staff_id, v_resource_id,
    p_address_id, p_recurrence_id, p_series_id, p_start_at, v_end_at, v_buffer_min, v_party,
    v_service_name,
    coalesce(nullif(btrim(p_source), ''), 'hub'),
    nullif(btrim(coalesce(p_notes, '')), ''),
    coalesce(p_extra_fields, '{}'::jsonb),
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

GRANT EXECUTE ON FUNCTION public.create_booking(
  uuid, text, timestamptz, timestamptz, integer, text, text,
  uuid, uuid, uuid, uuid, uuid, text, jsonb, integer,
  text, text, text[], boolean, uuid, boolean, text, text
) TO authenticated;

-- ---------------------------------------------------------------------------
-- 8. Atomic reschedule_booking() (§5.0: verzetten never leaves two bookings)
-- ---------------------------------------------------------------------------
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
  v_local_date date;
  v_dow smallint;
  v_is_staff boolean;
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

  PERFORM pg_advisory_xact_lock(hashtextextended('booking:venue:' || v_old.venue_id::text, 0));

  v_duration := v_old.end_at - v_old.start_at;
  v_end_at := coalesce(p_new_end_at, p_new_start_at + v_duration);
  v_eff_end_at := v_end_at + make_interval(mins => v_old.buffer_min);
  v_local_date := (p_new_start_at AT TIME ZONE v_tz)::date;
  v_dow := EXTRACT(DOW FROM v_local_date)::smallint;

  IF EXISTS (
    SELECT 1 FROM public.closures c
    WHERE c.venue_id = v_old.venue_id AND v_local_date BETWEEN c.date_from AND c.date_to
  ) THEN
    RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (SELECT 1 FROM public.opening_hours WHERE venue_id = v_old.venue_id) THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.opening_hours oh
      WHERE oh.venue_id = v_old.venue_id AND oh.weekday = v_dow
        AND public.local_date_time_to_tz(v_local_date, oh.opens, v_tz) <= p_new_start_at
        AND public.local_date_time_to_tz(v_local_date, oh.closes, v_tz) >= v_end_at
    ) THEN
      RAISE EXCEPTION 'OUTSIDE_HOURS' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_staff_id := coalesce(p_staff_id, v_old.staff_id);
  v_resource_id := CASE WHEN v_old.is_group_request THEN NULL ELSE p_resource_id END;

  IF v_old.service_id IS NOT NULL THEN
    SELECT * INTO v_service FROM public.services WHERE id = v_old.service_id;
    v_resource_type := v_service.resource_type;
  ELSIF v_old.kind = 'table' AND NOT v_old.is_group_request THEN
    v_resource_type := 'table';
  END IF;

  IF v_resource_id IS NULL AND v_resource_type IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.resources r
    WHERE r.venue_id = v_old.venue_id AND r.kind = v_resource_type AND r.active = true
  ) THEN
    SELECT r.id INTO v_resource_id
    FROM public.resources r
    WHERE r.venue_id = v_old.venue_id
      AND r.kind = v_resource_type
      AND r.active = true
      AND r.capacity >= v_old.party_size
      AND NOT EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.venue_id = v_old.venue_id
          AND b.resource_id = r.id
          AND b.id <> v_old.id
          AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
          AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_new_start_at, v_eff_end_at, '[)')
      )
    ORDER BY r.capacity ASC, r.sort_order ASC, r.name ASC
    LIMIT 1;

    IF v_resource_id IS NULL THEN
      RAISE EXCEPTION 'CAPACITY_FULL' USING ERRCODE = '23P01';
    END IF;
  END IF;

  -- In-place update guarantees there are NEVER two bookings after rescheduling.
  UPDATE public.bookings
  SET
    start_at = p_new_start_at,
    end_at = v_end_at,
    staff_id = v_staff_id,
    resource_id = v_resource_id
  WHERE id = v_old.id
  RETURNING * INTO v_row;

  -- Cancel stale queued 24h reminders and re-schedule if > 24h away.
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

  -- Notify venue owners of customer reschedule.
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

-- ---------------------------------------------------------------------------
-- 9. Upgraded update_booking_status(): restore customer_series on cancel + clear stale 24h reminders
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_booking_status(
  p_booking_id uuid,
  p_status text,
  p_reason text DEFAULT NULL
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_old public.bookings;
  v_row public.bookings;
  v_is_staff boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_old FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF v_old.id IS NULL THEN
    RAISE EXCEPTION 'Booking not found' USING ERRCODE = 'P0002';
  END IF;

  v_is_staff := public.is_venue_member(v_old.venue_id);

  IF NOT v_is_staff THEN
    IF v_old.customer_id = v_uid AND p_status = 'cancelled' THEN
      NULL;
    ELSE
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.bookings
  SET
    status = p_status,
    cancelled_reason = coalesce(nullif(btrim(coalesce(p_reason, '')), ''), cancelled_reason)
  WHERE id = p_booking_id
  RETURNING * INTO v_row;

  -- Restore +1 series session when a non-cancelled booking is cancelled (never on no_show or done).
  IF v_old.series_id IS NOT NULL
     AND v_old.status <> 'cancelled'
     AND p_status = 'cancelled'
  THEN
    UPDATE public.customer_series
    SET
      remaining_sessions = least(total_sessions, remaining_sessions + 1),
      status = CASE
        WHEN status = 'exhausted' AND (expires_at IS NULL OR expires_at > now()) THEN 'active'
        ELSE status
      END
    WHERE id = v_old.series_id;
  END IF;

  IF p_status IN ('cancelled', 'no_show', 'skipped', 'done') THEN
    DELETE FROM public.notifications
    WHERE status = 'queued'
      AND template = 'booking.reminder_24h'
      AND payload ->> 'booking_id' = v_row.id::text;
  END IF;

  PERFORM public.write_audit_log(
    v_row.venue_id,
    'status_change',
    'bookings',
    v_row.id::text,
    jsonb_build_object('old_status', v_old.status, 'status', p_status, 'reason', p_reason)
  );

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_booking_status(uuid, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 10. Upgraded booking notifications (adds rescheduled, reminder_24h, waitlist_offered)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.render_booking_notification(
  p_template text,
  p_locale text,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_en boolean := (coalesce(p_locale, 'nl-BE') = 'en');
  v_venue text := coalesce(p_payload ->> 'venue_name', '');
  v_date text := coalesce(p_payload ->> 'date', '');
  v_time text := coalesce(p_payload ->> 'time', '');
  v_name text := coalesce(nullif(btrim(p_payload ->> 'customer_name'), ''), CASE WHEN v_en THEN 'a customer' ELSE 'een klant' END);
  v_reason text := nullif(btrim(coalesce(p_payload ->> 'cancelled_reason', '')), '');
  v_subject text;
  v_body text;
  v_footer text;
BEGIN
  v_footer := CASE
    WHEN v_en THEN format('You receive this email via Primo on behalf of %s.', v_venue)
    ELSE format('Je krijgt deze e-mail via Primo namens %s.', v_venue)
  END;

  CASE p_template
    WHEN 'booking.confirmed' THEN
      v_subject := CASE
        WHEN v_en THEN format('Confirmed: %s, %s at %s', v_venue, v_date, v_time)
        ELSE format('Bevestigd: %s, %s om %s', v_venue, v_date, v_time)
      END;
      v_body := CASE
        WHEN v_en THEN 'See you then! Need to change something? Use the link below.'
        ELSE 'Tot dan! Wil je iets wijzigen? Gebruik de link hieronder.'
      END;

    WHEN 'booking.requested' THEN
      v_subject := CASE
        WHEN v_en THEN format('Request received: %s, %s at %s', v_venue, v_date, v_time)
        ELSE format('Aanvraag ontvangen: %s, %s om %s', v_venue, v_date, v_time)
      END;
      v_body := CASE
        WHEN v_en THEN 'Your request has been sent. The business will confirm as soon as possible.'
        ELSE 'Je aanvraag is verstuurd. De zaak bevestigt zo snel mogelijk.'
      END;

    WHEN 'booking.rescheduled' THEN
      v_subject := CASE
        WHEN v_en THEN format('Rescheduled: %s, %s at %s', v_venue, v_date, v_time)
        ELSE format('Verzet: %s, %s om %s', v_venue, v_date, v_time)
      END;
      v_body := CASE
        WHEN v_en THEN format('%s moved their booking to %s at %s.', v_name, v_date, v_time)
        ELSE format('%s heeft de reservatie verzet naar %s om %s.', v_name, v_date, v_time)
      END;

    WHEN 'booking.reminder_24h' THEN
      v_subject := CASE
        WHEN v_en THEN format('Reminder: tomorrow at %s at %s', v_time, v_venue)
        ELSE format('Herinnering: morgen om %s bij %s', v_time, v_venue)
      END;
      v_body := CASE
        WHEN v_en THEN format('See you tomorrow (%s) at %s at %s.', v_date, v_time, v_venue)
        ELSE format('Tot morgen (%s) om %s bij %s.', v_date, v_time, v_venue)
      END;

    WHEN 'booking.waitlist_offered' THEN
      v_subject := CASE
        WHEN v_en THEN format('A spot opened at %s (%s)', v_venue, v_date)
        ELSE format('Er is een plek vrijgekomen bij %s (%s)', v_venue, v_date)
      END;
      v_body := CASE
        WHEN v_en THEN 'A place opened up on your waitlisted date. Open Primo to book it.'
        ELSE 'Er kwam een plaats vrij op jouw datum op de wachtlijst. Open Primo om te reserveren.'
      END;

    WHEN 'booking.cancelled' THEN
      v_subject := CASE
        WHEN v_en THEN format('Cancelled: %s, %s', v_venue, v_date)
        ELSE format('Geannuleerd: %s, %s', v_venue, v_date)
      END;
      v_body := CASE
        WHEN v_en THEN coalesce('Your booking was cancelled. Reason: ' || v_reason, 'Your booking was cancelled.')
        ELSE coalesce('Je reservatie is geannuleerd. Reden: ' || v_reason, 'Je reservatie is geannuleerd.')
      END;

    WHEN 'booking.cancelled_by_customer' THEN
      v_subject := CASE
        WHEN v_en THEN format('Booking cancelled by %s (%s at %s)', v_name, v_date, v_time)
        ELSE format('Reservatie geannuleerd door %s (%s om %s)', v_name, v_date, v_time)
      END;
      v_body := CASE
        WHEN v_en THEN coalesce('The customer cancelled their booking. Reason: ' || v_reason, 'The customer cancelled their booking. The slot is free again.')
        ELSE coalesce('De klant heeft de reservatie geannuleerd. Reden: ' || v_reason, 'De klant heeft de reservatie geannuleerd. Het moment is weer vrij.')
      END;

    WHEN 'booking.new_for_venue' THEN
      v_subject := CASE
        WHEN v_en THEN format('New request from %s', v_name)
        ELSE format('Nieuwe aanvraag van %s', v_name)
      END;
      v_body := CASE
        WHEN v_en THEN format('New booking for %s at %s.', v_date, v_time)
        ELSE format('Nieuwe reservatie voor %s om %s.', v_date, v_time)
      END;

    WHEN 'booking.no_show' THEN
      v_subject := CASE
        WHEN v_en THEN format('Missed booking: %s, %s', v_venue, v_date)
        ELSE format('Niet opgedaagd: %s, %s', v_venue, v_date)
      END;
      v_body := CASE
        WHEN v_en THEN format('Your booking on %s at %s was marked as no-show.', v_date, v_time)
        ELSE format('Je reservatie op %s om %s werd aangeduid als niet opgedaagd.', v_date, v_time)
      END;

    WHEN 'booking.done' THEN
      v_subject := CASE
        WHEN v_en THEN format('Thanks for visiting %s', v_venue)
        ELSE format('Bedankt voor je bezoek bij %s', v_venue)
      END;
      v_body := CASE
        WHEN v_en THEN format('Your booking on %s at %s is completed.', v_date, v_time)
        ELSE format('Je reservatie op %s om %s is afgerond.', v_date, v_time)
      END;

    ELSE
      v_subject := CASE
        WHEN v_en THEN format('Booking update: %s, %s at %s', v_venue, v_date, v_time)
        ELSE format('Update reservatie: %s, %s om %s', v_venue, v_date, v_time)
      END;
      v_body := CASE
        WHEN v_en THEN format('Status updated to %s.', coalesce(p_payload ->> 'new_status', ''))
        ELSE format('Status bijgewerkt naar %s.', coalesce(p_payload ->> 'new_status', ''))
      END;
  END CASE;

  RETURN jsonb_build_object(
    'locale', CASE WHEN v_en THEN 'en' ELSE 'nl-BE' END,
    'subject', v_subject,
    'body', v_body,
    'footer', v_footer
  );
END;
$$;

-- Upgrade booking trigger to also schedule 24h reminders when reminder_24h_enabled = true.
CREATE OR REPLACE FUNCTION public.notify_booking_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_settings jsonb;
  v_tz text;
  v_local_date text;
  v_local_time text;
  v_cust_locale text := 'nl-BE';
  v_cust_name text := '';
  v_cust_email text;
  v_base_payload jsonb;
  v_rendered jsonb;
  v_template text;
  v_actor uuid := auth.uid();
  v_actor_is_staff boolean := false;
  v_owner record;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = NEW.venue_id;
  IF NOT FOUND THEN RETURN NEW; END IF;

  v_settings := public.get_effective_booking_settings(NEW.venue_id);
  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_local_date := to_char(NEW.start_at AT TIME ZONE v_tz, 'DD/MM/YYYY');
  v_local_time := to_char(NEW.start_at AT TIME ZONE v_tz, 'HH24:MI');

  IF NEW.customer_id IS NOT NULL THEN
    SELECT coalesce(p.locale, 'nl-BE'), coalesce(nullif(btrim(NEW.customer_name), ''), p.display_name, '')
    INTO v_cust_locale, v_cust_name
    FROM public.profiles p
    WHERE p.id = NEW.customer_id;

    SELECT u.email INTO v_cust_email FROM auth.users u WHERE u.id = NEW.customer_id;
  ELSE
    v_cust_name := coalesce(NEW.customer_name, '');
  END IF;

  IF v_actor IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.venue_staff vs
      WHERE vs.venue_id = NEW.venue_id AND vs.user_id = v_actor AND vs.active = true
    ) INTO v_actor_is_staff;
  END IF;

  v_base_payload := jsonb_build_object(
    'booking_id', NEW.id,
    'venue_id', NEW.venue_id,
    'venue_name', v_venue.name,
    'kind', NEW.kind,
    'old_status', CASE WHEN TG_OP = 'UPDATE' THEN OLD.status ELSE NULL END,
    'new_status', NEW.status,
    'start_at', NEW.start_at,
    'end_at', NEW.end_at,
    'date', v_local_date,
    'time', v_local_time,
    'party_size', NEW.party_size,
    'service_name', NEW.service_name,
    'customer_name', v_cust_name,
    'cancelled_reason', NEW.cancelled_reason
  );

  IF TG_OP = 'INSERT' THEN
    IF NEW.customer_id IS NOT NULL THEN
      v_template := CASE
        WHEN NEW.status IN ('confirmed', 'booked', 'reserved') THEN 'booking.confirmed'
        ELSE 'booking.requested'
      END;
      v_rendered := public.render_booking_notification(v_template, v_cust_locale, v_base_payload);

      PERFORM public.enqueue_notification(
        NEW.customer_id, NULL, NEW.venue_id, v_template,
        v_base_payload || v_rendered, 'in_app', now()
      );
      IF v_cust_email IS NOT NULL THEN
        PERFORM public.enqueue_notification(
          NEW.customer_id, v_cust_email, NEW.venue_id, v_template,
          v_base_payload || v_rendered, 'email', now()
        );
      END IF;

      -- Schedule 24h reminder (§5.0, §5.2) when confirmed/booked and > 24h away.
      IF NEW.status IN ('confirmed', 'booked', 'reserved')
         AND coalesce((v_settings ->> 'reminder_24h_enabled')::boolean, true)
         AND NEW.start_at > now() + interval '24 hours'
      THEN
        v_rendered := public.render_booking_notification('booking.reminder_24h', v_cust_locale, v_base_payload);
        PERFORM public.enqueue_notification(
          NEW.customer_id, NULL, NEW.venue_id, 'booking.reminder_24h',
          v_base_payload || v_rendered, 'in_app', NEW.start_at - interval '24 hours'
        );
        IF v_cust_email IS NOT NULL THEN
          PERFORM public.enqueue_notification(
            NEW.customer_id, v_cust_email, NEW.venue_id, 'booking.reminder_24h',
            v_base_payload || v_rendered, 'email', NEW.start_at - interval '24 hours'
          );
        END IF;
      END IF;
    END IF;

    IF NOT v_actor_is_staff AND NEW.source <> 'staff' THEN
      FOR v_owner IN
        SELECT vs.user_id, coalesce(p.locale, 'nl-BE') AS owner_locale
        FROM public.venue_staff vs
        LEFT JOIN public.profiles p ON p.id = vs.user_id
        WHERE vs.venue_id = NEW.venue_id AND vs.role = 'owner' AND vs.active = true
      LOOP
        v_rendered := public.render_booking_notification('booking.new_for_venue', v_owner.owner_locale, v_base_payload);
        PERFORM public.enqueue_notification(
          v_owner.user_id, NULL, NEW.venue_id, 'booking.new_for_venue',
          v_base_payload || v_rendered, 'in_app', now()
        );
      END LOOP;

      IF nullif(btrim(coalesce(v_venue.email, '')), '') IS NOT NULL THEN
        v_rendered := public.render_booking_notification('booking.new_for_venue', 'nl-BE', v_base_payload);
        PERFORM public.enqueue_notification(
          NULL, v_venue.email, NEW.venue_id, 'booking.new_for_venue',
          v_base_payload || v_rendered, 'email', now()
        );
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.status = 'cancelled' THEN
    IF NOT v_actor_is_staff AND v_actor IS NOT NULL AND v_actor = NEW.customer_id THEN
      FOR v_owner IN
        SELECT vs.user_id, coalesce(p.locale, 'nl-BE') AS owner_locale
        FROM public.venue_staff vs
        LEFT JOIN public.profiles p ON p.id = vs.user_id
        WHERE vs.venue_id = NEW.venue_id AND vs.role = 'owner' AND vs.active = true
      LOOP
        v_rendered := public.render_booking_notification('booking.cancelled_by_customer', v_owner.owner_locale, v_base_payload);
        PERFORM public.enqueue_notification(
          v_owner.user_id, NULL, NEW.venue_id, 'booking.cancelled_by_customer',
          v_base_payload || v_rendered, 'in_app', now()
        );
      END LOOP;
      IF nullif(btrim(coalesce(v_venue.email, '')), '') IS NOT NULL THEN
        v_rendered := public.render_booking_notification('booking.cancelled_by_customer', 'nl-BE', v_base_payload);
        PERFORM public.enqueue_notification(
          NULL, v_venue.email, NEW.venue_id, 'booking.cancelled_by_customer',
          v_base_payload || v_rendered, 'email', now()
        );
      END IF;
    ELSIF NEW.customer_id IS NOT NULL THEN
      v_rendered := public.render_booking_notification('booking.cancelled', v_cust_locale, v_base_payload);
      PERFORM public.enqueue_notification(
        NEW.customer_id, NULL, NEW.venue_id, 'booking.cancelled',
        v_base_payload || v_rendered, 'in_app', now()
      );
      IF v_cust_email IS NOT NULL THEN
        PERFORM public.enqueue_notification(
          NEW.customer_id, v_cust_email, NEW.venue_id, 'booking.cancelled',
          v_base_payload || v_rendered, 'email', now()
        );
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.customer_id IS NOT NULL THEN
    v_template := CASE
      WHEN NEW.status IN ('confirmed', 'booked', 'reserved') THEN 'booking.confirmed'
      ELSE 'booking.' || NEW.status
    END;
    v_rendered := public.render_booking_notification(v_template, v_cust_locale, v_base_payload);
    PERFORM public.enqueue_notification(
      NEW.customer_id, NULL, NEW.venue_id, v_template,
      v_base_payload || v_rendered, 'in_app', now()
    );
    IF NEW.status IN ('confirmed', 'booked', 'reserved') AND v_cust_email IS NOT NULL THEN
      PERFORM public.enqueue_notification(
        NEW.customer_id, v_cust_email, NEW.venue_id, v_template,
        v_base_payload || v_rendered, 'email', now()
      );
    END IF;

    -- Schedule 24h reminder when an owner approves a requested booking.
    IF OLD.status = 'requested'
       AND NEW.status IN ('confirmed', 'booked')
       AND coalesce((v_settings ->> 'reminder_24h_enabled')::boolean, true)
       AND NEW.start_at > now() + interval '24 hours'
    THEN
      v_rendered := public.render_booking_notification('booking.reminder_24h', v_cust_locale, v_base_payload);
      PERFORM public.enqueue_notification(
        NEW.customer_id, NULL, NEW.venue_id, 'booking.reminder_24h',
        v_base_payload || v_rendered, 'in_app', NEW.start_at - interval '24 hours'
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 11. Order notification renderer & trigger on public.orders (§3.6, §5.1)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.render_order_notification(
  p_template text,
  p_locale text,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_en boolean := (coalesce(p_locale, 'nl-BE') = 'en');
  v_venue text := coalesce(p_payload ->> 'venue_name', '');
  v_code text := coalesce(p_payload ->> 'order_code', '');
  v_time text := coalesce(p_payload ->> 'slot_time', '');
  v_subject text;
  v_body text;
BEGIN
  CASE p_template
    WHEN 'order.placed' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s received at %s', v_code, v_venue) ELSE format('Bestelling #%s ontvangen bij %s', v_code, v_venue) END;
      v_body := CASE WHEN v_en THEN format('Pickup around %s. We will notify you when it is ready.', v_time) ELSE format('Afhaling rond %s. Je krijgt bericht zodra het klaarstaat.', v_time) END;
    WHEN 'order.new_for_venue' THEN
      v_subject := CASE WHEN v_en THEN format('New pickup order #%s', v_code) ELSE format('Nieuwe afhaalbestelling #%s', v_code) END;
      v_body := CASE WHEN v_en THEN format('Order #%s for pickup at %s.', v_code, v_time) ELSE format('Bestelling #%s voor afhaling om %s.', v_code, v_time) END;
    WHEN 'order.accepted' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s accepted by %s', v_code, v_venue) ELSE format('Bestelling #%s aanvaard door %s', v_code, v_venue) END;
      v_body := CASE WHEN v_en THEN 'Your order is confirmed.' ELSE 'Je bestelling is aanvaard.' END;
    WHEN 'order.preparing' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s is being prepared', v_code) ELSE format('Bestelling #%s is in voorbereiding', v_code) END;
      v_body := CASE WHEN v_en THEN 'Your order is now being prepared.' ELSE 'We zijn bezig met je bestelling.' END;
    WHEN 'order.ready' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s is ready for pickup!', v_code) ELSE format('Bestelling #%s staat klaar om af te halen!', v_code) END;
      v_body := CASE WHEN v_en THEN format('Pick up order #%s at %s.', v_code, v_venue) ELSE format('Haal bestelling #%s af bij %s.', v_code, v_venue) END;
    WHEN 'order.rejected' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s could not be accepted', v_code) ELSE format('Bestelling #%s geweigerd', v_code) END;
      v_body := CASE WHEN v_en THEN coalesce(p_payload ->> 'rejected_reason', 'The venue could not accept this order.') ELSE coalesce(p_payload ->> 'rejected_reason', 'De zaak kon deze bestelling niet aanvaarden.') END;
    ELSE
      v_subject := CASE WHEN v_en THEN format('Order #%s updated', v_code) ELSE format('Update voor bestelling #%s', v_code) END;
      v_body := CASE WHEN v_en THEN format('Status: %s', coalesce(p_payload ->> 'new_status', '')) ELSE format('Status: %s', coalesce(p_payload ->> 'new_status', '')) END;
  END CASE;

  RETURN jsonb_build_object(
    'locale', CASE WHEN v_en THEN 'en' ELSE 'nl-BE' END,
    'subject', v_subject,
    'body', v_body
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_order_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_tz text;
  v_slot_time text;
  v_cust_locale text := 'nl-BE';
  v_payload jsonb;
  v_rendered jsonb;
  v_owner record;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = NEW.venue_id;
  IF NOT FOUND THEN RETURN NEW; END IF;

  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_slot_time := CASE
    WHEN NEW.slot_start IS NOT NULL THEN to_char(NEW.slot_start AT TIME ZONE v_tz, 'HH24:MI')
    ELSE ''
  END;

  IF NEW.customer_id IS NOT NULL THEN
    SELECT coalesce(p.locale, 'nl-BE') INTO v_cust_locale
    FROM public.profiles p WHERE p.id = NEW.customer_id;
  END IF;

  v_payload := jsonb_build_object(
    'order_id', NEW.id,
    'order_code', NEW.order_code,
    'venue_id', NEW.venue_id,
    'venue_name', v_venue.name,
    'new_status', NEW.status,
    'slot_time', v_slot_time,
    'rejected_reason', NEW.rejected_reason
  );

  IF TG_OP = 'INSERT' THEN
    IF NEW.customer_id IS NOT NULL THEN
      v_rendered := public.render_order_notification('order.placed', v_cust_locale, v_payload);
      PERFORM public.enqueue_notification(
        NEW.customer_id, NULL, NEW.venue_id, 'order.placed',
        v_payload || v_rendered, 'in_app', now()
      );
    END IF;

    FOR v_owner IN
      SELECT vs.user_id, coalesce(p.locale, 'nl-BE') AS owner_locale
      FROM public.venue_staff vs
      LEFT JOIN public.profiles p ON p.id = vs.user_id
      WHERE vs.venue_id = NEW.venue_id AND vs.role IN ('owner', 'staff') AND vs.active = true
    LOOP
      v_rendered := public.render_order_notification('order.new_for_venue', v_owner.owner_locale, v_payload);
      PERFORM public.enqueue_notification(
        v_owner.user_id, NULL, NEW.venue_id, 'order.new_for_venue',
        v_payload || v_rendered, 'in_app', now()
      );
    END LOOP;

    RETURN NEW;
  END IF;

  IF NEW.customer_id IS NOT NULL THEN
    v_rendered := public.render_order_notification('order.' || NEW.status, v_cust_locale, v_payload);
    PERFORM public.enqueue_notification(
      NEW.customer_id, NULL, NEW.venue_id, 'order.' || NEW.status,
      v_payload || v_rendered, 'in_app', now()
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_status_notify ON public.orders;
CREATE TRIGGER trg_orders_status_notify
  AFTER INSERT OR UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.notify_order_status_change();

-- ---------------------------------------------------------------------------
-- 12. Update GDPR export & anonymize RPCs for Phase 04 customer tables (§17.8)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.export_my_data()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  PERFORM public.write_audit_log(NULL, 'export_own_data', 'profiles', v_uid::text, '{}'::jsonb);

  RETURN jsonb_build_object(
    'exported_at', now(),
    'profile', (SELECT to_jsonb(p.*) FROM public.profiles p WHERE p.id = v_uid),
    'addresses', coalesce((
      SELECT jsonb_agg(to_jsonb(a.*) ORDER BY a.created_at DESC)
      FROM public.customer_addresses a WHERE a.customer_id = v_uid
    ), '[]'::jsonb),
    'follows', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'venue_id', f.venue_id, 'venue_name', v.name,
        'push_enabled', f.push_enabled, 'created_at', f.created_at
      ))
      FROM public.follows f JOIN public.venues v ON v.id = f.venue_id
      WHERE f.customer_id = v_uid
    ), '[]'::jsonb),
    'bookings', coalesce((
      SELECT jsonb_agg(to_jsonb(b.*) ORDER BY b.start_at DESC)
      FROM public.bookings b WHERE b.customer_id = v_uid
    ), '[]'::jsonb),
    'orders', coalesce((
      SELECT jsonb_agg(to_jsonb(o.*) ORDER BY o.created_at DESC)
      FROM public.orders o WHERE o.customer_id = v_uid
    ), '[]'::jsonb),
    'waitlist', coalesce((
      SELECT jsonb_agg(to_jsonb(w.*) ORDER BY w.created_at DESC)
      FROM public.booking_waitlist w WHERE w.customer_id = v_uid
    ), '[]'::jsonb),
    'series', coalesce((
      SELECT jsonb_agg(to_jsonb(s.*) ORDER BY s.created_at DESC)
      FROM public.customer_series s WHERE s.customer_id = v_uid
    ), '[]'::jsonb),
    'loyalty_cards', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'venue_id', lc.venue_id, 'venue_name', v.name,
        'stamps', lc.stamps, 'redeemed_count', lc.redeemed_count
      ))
      FROM public.loyalty_cards lc JOIN public.venues v ON v.id = lc.venue_id
      WHERE lc.customer_id = v_uid
    ), '[]'::jsonb),
    'push_subscriptions', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', ps.id, 'user_agent', ps.user_agent,
        'created_at', ps.created_at, 'last_ok_at', ps.last_ok_at
      ))
      FROM public.push_subscriptions ps WHERE ps.user_id = v_uid
    ), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.anonymize_my_account()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.bookings
  SET customer_id = NULL, customer_name = '', address_id = NULL, notes = NULL, extra_fields = '{}'::jsonb
  WHERE customer_id = v_uid;

  UPDATE public.orders
  SET customer_id = NULL, customer_name = '', address_id = NULL, notes = NULL
  WHERE customer_id = v_uid;

  DELETE FROM public.booking_waitlist WHERE customer_id = v_uid;
  DELETE FROM public.customer_series WHERE customer_id = v_uid;
  DELETE FROM public.customer_addresses WHERE customer_id = v_uid;
  DELETE FROM public.follows WHERE customer_id = v_uid;
  DELETE FROM public.loyalty_cards WHERE customer_id = v_uid;
  DELETE FROM public.push_subscriptions WHERE user_id = v_uid;

  PERFORM public.write_audit_log(NULL, 'delete_own_account', 'profiles', v_uid::text, '{}'::jsonb);

  DELETE FROM public.profiles WHERE id = v_uid;
  RETURN true;
END;
$$;
