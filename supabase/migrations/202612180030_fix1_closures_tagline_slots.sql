-- FIX1 — Openingsuren, vakantie/sluitingsperiodes (repeat_yearly, custom_hours, na middernacht),
-- gecentraliseerde helper effective_hours_for(), conflict-check (owner + aal2, read-only),
-- onderscheid 'unavailable' vs 'full' in day_slots_with_status(), en klantgerichte tagline-opschoning.
-- Strikt additief (wijzigt 0001–0029 niet).

-- ---------------------------------------------------------------------------
-- 1. Schema-uitbreidingen: opening_hours (na middernacht) & closures (repeat_yearly, custom_hours)
-- ---------------------------------------------------------------------------
ALTER TABLE public.opening_hours
  DROP CONSTRAINT IF EXISTS chk_opening_hours_order;

ALTER TABLE public.opening_hours
  ADD CONSTRAINT chk_opening_hours_order CHECK (closes <> opens) NOT VALID;

ALTER TABLE public.opening_hours
  VALIDATE CONSTRAINT chk_opening_hours_order;

ALTER TABLE public.closures
  ADD COLUMN IF NOT EXISTS repeat_yearly boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'closed',
  ADD COLUMN IF NOT EXISTS opens time NULL,
  ADD COLUMN IF NOT EXISTS closes time NULL;

ALTER TABLE public.closures
  DROP CONSTRAINT IF EXISTS chk_closures_kind_value;

ALTER TABLE public.closures
  ADD CONSTRAINT chk_closures_kind_value CHECK (kind IN ('closed', 'custom_hours')) NOT VALID;

ALTER TABLE public.closures
  VALIDATE CONSTRAINT chk_closures_kind_value;

ALTER TABLE public.closures
  DROP CONSTRAINT IF EXISTS chk_closures_kind_hours;

ALTER TABLE public.closures
  ADD CONSTRAINT chk_closures_kind_hours CHECK (
    (kind = 'closed' AND opens IS NULL AND closes IS NULL)
    OR (
      kind = 'custom_hours'
      AND date_to = date_from
      AND opens IS NOT NULL
      AND closes IS NOT NULL
      AND closes <> opens
    )
  ) NOT VALID;

ALTER TABLE public.closures
  VALIDATE CONSTRAINT chk_closures_kind_hours;

-- Publieke RLS op closures: klanten zien enkel huidige, toekomstige of jaarlijks herhalende sluitingen
-- (nooit verlopen sluitingen uit het verleden). Medewerkers blijven alles zien via closures_select_staff.
DROP POLICY IF EXISTS closures_select_published ON public.closures;
CREATE POLICY closures_select_published ON public.closures
  FOR SELECT TO anon, authenticated
  USING (
    (
      closures.repeat_yearly = true
      OR closures.date_to >= (now() AT TIME ZONE 'Europe/Brussels')::date
    )
    AND EXISTS (
      SELECT 1 FROM public.venues v
      WHERE v.id = closures.venue_id AND v.status = 'published'
    )
  );

-- Realtime / wiring-trigger op closures (W19: hours entity)
DROP TRIGGER IF EXISTS trg_venue_event_closures ON public.closures;
CREATE TRIGGER trg_venue_event_closures
  AFTER INSERT OR UPDATE OR DELETE ON public.closures
  FOR EACH ROW EXECUTE FUNCTION public.trg_emit_venue_event_generic('hours');

-- ---------------------------------------------------------------------------
-- 2. Tagline-opschoning (exacte match met categories.pitch_nl / pitch_en) + auditrapport
--    Eigen teksten van uitbaters blijven altijd onaangeroerd.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_cleaned integer := 0;
  v_audit_count integer := 0;
  v_rec record;
BEGIN
  UPDATE public.venues v
  SET tagline = ''
  WHERE v.is_demo = false
    AND btrim(coalesce(v.tagline, '')) <> ''
    AND EXISTS (
      SELECT 1
      FROM public.categories c
      WHERE btrim(v.tagline) = btrim(coalesce(c.pitch_nl, ''))
         OR (
           nullif(btrim(coalesce(c.pitch_en, '')), '') IS NOT NULL
           AND btrim(v.tagline) = btrim(c.pitch_en)
         )
    );

  GET DIAGNOSTICS v_cleaned = ROW_COUNT;
  RAISE NOTICE 'FIX1 tagline cleanup: % row(s) cleared (exact match with categories.pitch_nl/pitch_en).', v_cleaned;

  FOR v_rec IN
    SELECT v.slug, v.tagline
    FROM public.venues v
    WHERE v.is_demo = false
      AND btrim(coalesce(v.tagline, '')) <> ''
      AND v.tagline ~* '(op primo|on primo|stempelkaart|primeurs|afspraken|vooraf aanvragen|cadeaubonnen)'
    ORDER BY v.slug
  LOOP
    v_audit_count := v_audit_count + 1;
    RAISE NOTICE 'FIX1 tagline audit (untouched, pitch-like): slug=% | tagline=%', v_rec.slug, v_rec.tagline;
  END LOOP;

  IF v_audit_count = 0 THEN
    RAISE NOTICE 'FIX1 tagline audit: 0 untouched pitch-like taglines found.';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Gecentraliseerde helper: effective_hours_for(venue_id, date, tz)
--    Combineert opening_hours, closures, repeat_yearly (incl. jaargrens & 29 feb),
--    custom_hours en sluiten na middernacht (closes < opens -> date + 1).
--    STABLE, SECURITY INVOKER (geen SECURITY DEFINER nodig), search_path vast.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.effective_hours_for(
  p_venue_id uuid,
  p_date date,
  p_tz text DEFAULT 'Europe/Brussels'
)
RETURNS TABLE (
  is_closed boolean,
  is_custom boolean,
  win_start timestamptz,
  win_end timestamptz
)
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tz text := coalesce(nullif(btrim(p_tz), ''), 'Europe/Brussels');
  v_target_year integer := EXTRACT(YEAR FROM p_date)::integer;
  v_dow smallint := EXTRACT(DOW FROM p_date)::smallint;
  v_c record;
  v_oh record;
  v_span integer;
  v_m integer;
  v_d integer;
  v_y integer;
  v_last_day integer;
  v_occ_start date;
  v_matches boolean;
  v_has_custom boolean := false;
BEGIN
  IF p_venue_id IS NULL OR p_date IS NULL THEN
    RETURN;
  END IF;

  -- Stap 1: expliciete sluiting (kind = 'closed') wint altijd
  FOR v_c IN
    SELECT c.date_from, c.date_to, c.repeat_yearly
    FROM public.closures c
    WHERE c.venue_id = p_venue_id
      AND c.kind = 'closed'
  LOOP
    v_matches := false;
    IF NOT coalesce(v_c.repeat_yearly, false) THEN
      v_matches := (p_date BETWEEN v_c.date_from AND v_c.date_to);
    ELSE
      v_span := v_c.date_to - v_c.date_from;
      IF v_span >= 365 THEN
        v_matches := (p_date >= v_c.date_from);
      ELSIF v_span >= 0 THEN
        v_m := EXTRACT(MONTH FROM v_c.date_from)::integer;
        v_d := EXTRACT(DAY FROM v_c.date_from)::integer;
        FOREACH v_y IN ARRAY ARRAY[v_target_year, v_target_year - 1] LOOP
          IF v_y >= EXTRACT(YEAR FROM v_c.date_from)::integer THEN
            v_last_day := EXTRACT(DAY FROM (make_date(v_y, v_m, 1) + interval '1 month - 1 day'))::integer;
            v_occ_start := make_date(v_y, v_m, least(v_d, v_last_day));
            IF v_occ_start >= v_c.date_from AND p_date BETWEEN v_occ_start AND (v_occ_start + v_span) THEN
              v_matches := true;
              EXIT;
            END IF;
          END IF;
        END LOOP;
      END IF;
    END IF;

    IF v_matches THEN
      is_closed := true;
      is_custom := false;
      win_start := NULL;
      win_end := NULL;
      RETURN NEXT;
      RETURN;
    END IF;
  END LOOP;

  -- Stap 2: uitzonderlijke uren (kind = 'custom_hours') overschrijven reguliere weekdag-uren
  FOR v_c IN
    SELECT c.date_from, c.date_to, c.repeat_yearly, c.opens, c.closes
    FROM public.closures c
    WHERE c.venue_id = p_venue_id
      AND c.kind = 'custom_hours'
      AND c.opens IS NOT NULL
      AND c.closes IS NOT NULL
      AND c.closes <> c.opens
    ORDER BY c.opens ASC
  LOOP
    v_matches := false;
    IF NOT coalesce(v_c.repeat_yearly, false) THEN
      v_matches := (p_date = v_c.date_from);
    ELSE
      v_m := EXTRACT(MONTH FROM v_c.date_from)::integer;
      v_d := EXTRACT(DAY FROM v_c.date_from)::integer;
      IF v_target_year >= EXTRACT(YEAR FROM v_c.date_from)::integer THEN
        v_last_day := EXTRACT(DAY FROM (make_date(v_target_year, v_m, 1) + interval '1 month - 1 day'))::integer;
        v_occ_start := make_date(v_target_year, v_m, least(v_d, v_last_day));
        IF v_occ_start >= v_c.date_from AND p_date = v_occ_start THEN
          v_matches := true;
        END IF;
      END IF;
    END IF;

    IF v_matches THEN
      v_has_custom := true;
      is_closed := false;
      is_custom := true;
      win_start := public.local_date_time_to_tz(p_date, v_c.opens, v_tz);
      win_end := CASE
        WHEN v_c.closes < v_c.opens THEN public.local_date_time_to_tz(p_date + 1, v_c.closes, v_tz)
        ELSE public.local_date_time_to_tz(p_date, v_c.closes, v_tz)
      END;
      RETURN NEXT;
    END IF;
  END LOOP;

  IF v_has_custom THEN
    RETURN;
  END IF;

  -- Stap 3: reguliere weekdag-openingsuren (inclusief sluiten na middernacht)
  FOR v_oh IN
    SELECT oh.opens, oh.closes
    FROM public.opening_hours oh
    WHERE oh.venue_id = p_venue_id
      AND oh.weekday = v_dow
      AND oh.closes <> oh.opens
    ORDER BY oh.opens ASC
  LOOP
    is_closed := false;
    is_custom := false;
    win_start := public.local_date_time_to_tz(p_date, v_oh.opens, v_tz);
    win_end := CASE
      WHEN v_oh.closes < v_oh.opens THEN public.local_date_time_to_tz(p_date + 1, v_oh.closes, v_tz)
      ELSE public.local_date_time_to_tz(p_date, v_oh.closes, v_tz)
    END;
    RETURN NEXT;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.effective_hours_for(uuid, date, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Conflict-check vóór opslaan van sluiting/uitzonderlijke uren (read-only, owner + aal2)
--    Bestaande boekingen en bestellingen worden nooit automatisch geannuleerd of gemaild.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_closure_conflicts(
  p_venue_id uuid,
  p_date_from date,
  p_date_to date,
  p_kind text DEFAULT 'closed',
  p_opens time DEFAULT NULL,
  p_closes time DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_tz text;
  v_kind text := coalesce(nullif(btrim(p_kind), ''), 'closed');
  v_win_start timestamptz := NULL;
  v_win_end timestamptz := NULL;
  v_bookings jsonb := '[]'::jsonb;
  v_orders jsonb := '[]'::jsonb;
BEGIN
  IF NOT (public.is_venue_member(p_venue_id) OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF NOT (public.is_venue_owner_aal2(p_venue_id) OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Owner with 2FA (aal2) required' USING ERRCODE = '42501';
  END IF;

  IF p_date_from IS NULL OR p_date_to IS NULL OR p_date_to < p_date_from THEN
    RAISE EXCEPTION 'Invalid date range' USING ERRCODE = '22023';
  END IF;

  IF v_kind NOT IN ('closed', 'custom_hours') THEN
    RAISE EXCEPTION 'Invalid closure kind' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');

  IF v_kind = 'custom_hours' THEN
    IF p_date_to <> p_date_from OR p_opens IS NULL OR p_closes IS NULL OR p_closes = p_opens THEN
      RAISE EXCEPTION 'Invalid custom hours' USING ERRCODE = '22023';
    END IF;
    v_win_start := public.local_date_time_to_tz(p_date_from, p_opens, v_tz);
    v_win_end := CASE
      WHEN p_closes < p_opens THEN public.local_date_time_to_tz(p_date_from + 1, p_closes, v_tz)
      ELSE public.local_date_time_to_tz(p_date_from, p_closes, v_tz)
    END;
  END IF;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', b.id,
      'start_at', b.start_at,
      'end_at', b.end_at,
      'customer_name', coalesce(nullif(btrim(b.customer_name), ''), p.display_name, ''),
      'party_size', b.party_size,
      'service_name', b.service_name,
      'kind', b.kind,
      'status', b.status
    )
    ORDER BY b.start_at ASC
  ), '[]'::jsonb)
  INTO v_bookings
  FROM public.bookings b
  LEFT JOIN public.profiles p ON p.id = b.customer_id
  WHERE b.venue_id = p_venue_id
    AND b.status NOT IN ('cancelled', 'no_show', 'skipped', 'done')
    AND (b.start_at AT TIME ZONE v_tz)::date BETWEEN p_date_from AND p_date_to
    AND (
      v_kind = 'closed'
      OR NOT (b.start_at >= v_win_start AND b.end_at <= v_win_end)
    );

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', o.id,
      'order_code', o.order_code,
      'fulfilment', o.fulfilment,
      'slot_start', coalesce(o.slot_start, o.arrive_at),
      'delivery_date', o.delivery_date,
      'customer_name', coalesce(nullif(btrim(o.customer_name), ''), p.display_name, ''),
      'status', o.status
    )
    ORDER BY coalesce(o.slot_start, o.arrive_at, o.created_at) ASC
  ), '[]'::jsonb)
  INTO v_orders
  FROM public.orders o
  LEFT JOIN public.profiles p ON p.id = o.customer_id
  WHERE o.venue_id = p_venue_id
    AND o.status NOT IN ('completed', 'cancelled', 'rejected')
    AND (
      (o.delivery_date IS NOT NULL AND o.delivery_date BETWEEN p_date_from AND p_date_to AND v_kind = 'closed')
      OR (
        coalesce(o.slot_start, o.arrive_at) IS NOT NULL
        AND (coalesce(o.slot_start, o.arrive_at) AT TIME ZONE v_tz)::date BETWEEN p_date_from AND p_date_to
        AND (
          v_kind = 'closed'
          OR NOT (
            coalesce(o.slot_start, o.arrive_at) >= v_win_start
            AND coalesce(o.slot_start, o.arrive_at) < v_win_end
          )
        )
      )
    );

  RETURN jsonb_build_object(
    'bookings', v_bookings,
    'orders', v_orders,
    'total_conflicts', jsonb_array_length(v_bookings) + jsonb_array_length(v_orders)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_closure_conflicts(uuid, date, date, text, time, time) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.check_closure_conflicts(uuid, date, date, text, time, time) FROM anon;
GRANT EXECUTE ON FUNCTION public.check_closure_conflicts(uuid, date, date, text, time, time) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Functies 1–16 herdefiniëren (alle slot/beschikbaarheid/boeking/order/CRUD/public_state)
--    Elke functie gebruikt effective_hours_for() — nul gekopieerde sluitingslogica.
-- ---------------------------------------------------------------------------

-- [1/16] available_slots_at (vorige versie: 0012 l. 431)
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
  v_effective_kind text;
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

  v_effective_kind := CASE
    WHEN p_location = 'at_customer' THEN 'home'
    WHEN p_service_id IS NOT NULL OR v_venue.business_type = 'appointment' THEN 'appointment'
    ELSE 'table'
  END;

  SELECT bw.max_days_ahead, bw.min_lead_minutes
  INTO v_window_days, v_lead_min
  FROM public.booking_window_for(p_venue_id, v_effective_kind) bw;

  v_window_days := coalesce(v_window_days, 30);
  v_lead_min := greatest(0, coalesce(v_lead_min, 0));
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

  IF v_date_from < v_today THEN
    v_date_from := v_today;
  END IF;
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
    v_step_min := greatest(5, coalesce(p_slot_step_min, (v_settings ->> 'slot_step_min')::integer, 15));
    v_resource_type := v_service.resource_type;
    v_service_staff_ids := v_service.staff_ids;
    v_use_staff := true;
    v_use_resources := (v_resource_type IS NOT NULL);
  ELSE
    v_duration_min := coalesce(p_duration_min, public.resolve_horeca_slot_duration(v_settings, v_party));
    v_buffer_min := 0;
    v_step_min := greatest(5, coalesce(p_slot_step_min, (v_settings ->> 'slot_step_min')::integer, 30));
    v_resource_type := CASE WHEN v_venue.business_type = 'horeca' THEN 'table' ELSE NULL END;
    v_use_staff := (p_staff_id IS NOT NULL);
    v_use_resources := (v_resource_type IS NOT NULL);
  END IF;

  v_day := v_date_from;
  WHILE v_day <= v_date_to LOOP
    v_dow := EXTRACT(DOW FROM v_day)::smallint;

    FOR v_win IN
      SELECT eh.win_start, eh.win_end
      FROM public.effective_hours_for(p_venue_id, v_day, v_tz) eh
      WHERE eh.is_closed = false
        AND eh.win_start IS NOT NULL
        AND eh.win_end > eh.win_start
    LOOP
      v_cursor := v_win.win_start;
      WHILE v_cursor + make_interval(mins => v_duration_min) <= v_win.win_end LOOP
        v_cand_end := v_cursor + make_interval(mins => v_duration_min);
        v_cand_eff_end := v_cand_end + make_interval(mins => v_buffer_min);

        IF v_cursor < v_now + make_interval(mins => v_lead_min) THEN
          v_cursor := v_cursor + make_interval(mins => v_step_min);
          CONTINUE;
        END IF;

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
          SELECT coalesce(array_agg(vs.user_id ORDER BY vs.user_id), '{}'::uuid[])
          INTO v_free_staff
          FROM public.venue_staff vs
          WHERE vs.venue_id = p_venue_id
            AND vs.active = true
            AND vs.role IN ('owner', 'staff')
            AND (p_staff_id IS NULL OR vs.user_id = p_staff_id)
            AND (
              v_service_staff_ids IS NULL
              OR cardinality(v_service_staff_ids) = 0
              OR vs.user_id = ANY (v_service_staff_ids)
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
                  AND public.local_date_time_to_tz(v_day, sa.start_time, v_tz) <= v_cursor
                  AND public.local_date_time_to_tz(v_day, sa.end_time, v_tz) >= v_cand_eff_end
              )
            )
            AND NOT EXISTS (
              SELECT 1 FROM public.staff_absences ab
              WHERE ab.venue_id = p_venue_id
                AND ab.staff_id = vs.user_id
                AND tstzrange(ab.start_at, ab.end_at, '[)') && tstzrange(v_cursor, v_cand_eff_end, '[)')
            )
            AND NOT EXISTS (
              SELECT 1 FROM public.bookings b
              WHERE b.venue_id = p_venue_id
                AND b.staff_id = vs.user_id
                AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
                AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(v_cursor, v_cand_eff_end, '[)')
            );

          IF cardinality(v_free_staff) = 0 THEN
            v_cursor := v_cursor + make_interval(mins => v_step_min);
            CONTINUE;
          END IF;
        END IF;

        IF v_use_resources THEN
          SELECT coalesce(array_agg(r.id ORDER BY r.capacity ASC, r.sort_order ASC, r.id ASC), '{}'::uuid[])
          INTO v_free_resources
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
                AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(v_cursor, v_cand_eff_end, '[)')
            );

          IF cardinality(v_free_resources) = 0 THEN
            v_cursor := v_cursor + make_interval(mins => v_step_min);
            CONTINUE;
          END IF;
        END IF;

        IF v_use_staff AND v_use_resources THEN
          v_cap := least(cardinality(v_free_staff), cardinality(v_free_resources));
        ELSIF v_use_staff THEN
          v_cap := cardinality(v_free_staff);
        ELSIF v_use_resources THEN
          v_cap := cardinality(v_free_resources);
        ELSE
          v_cap := 1;
        END IF;

        IF v_max_per_slot IS NOT NULL AND v_max_per_slot > 0 THEN
          v_cap := least(v_cap, greatest(0, v_max_per_slot - coalesce(v_slot_booked, 0)));
          IF v_cap <= 0 THEN
            v_cursor := v_cursor + make_interval(mins => v_step_min);
            CONTINUE;
          END IF;
        END IF;

        slot_start := v_cursor;
        slot_end := v_cand_end;
        available_staff_ids := v_free_staff;
        recommended_staff_id := CASE WHEN cardinality(v_free_staff) > 0 THEN v_free_staff[1] ELSE NULL END;
        available_resource_ids := v_free_resources;
        recommended_resource_id := CASE WHEN cardinality(v_free_resources) > 0 THEN v_free_resources[1] ELSE NULL END;
        remaining_capacity := v_cap;
        RETURN NEXT;

        v_cursor := v_cursor + make_interval(mins => v_step_min);
      END LOOP;
    END LOOP;

    v_day := v_day + 1;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.available_slots_at(uuid, uuid, date, date, integer, uuid, text, integer, integer, timestamptz)
  FROM PUBLIC, anon, authenticated;

-- [2/16] day_slots_with_status (vorige versie: 0012 l. 742)
-- Onderscheidt 'unavailable' (geen passende tafel/personeel) vs 'full' (bezet).
CREATE OR REPLACE FUNCTION public.day_slots_with_status(
  p_venue_id uuid,
  p_date date,
  p_service_id uuid DEFAULT NULL,
  p_party_size integer DEFAULT 1,
  p_staff_id uuid DEFAULT NULL,
  p_location text DEFAULT NULL,
  p_kind text DEFAULT NULL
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
  v_today date;
  v_effective_kind text;
  v_window_days integer;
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
  v_cursor timestamptz;
  v_cand_end timestamptz;
  v_cand_eff_end timestamptz;
  v_free_staff uuid[];
  v_free_resources uuid[];
  v_eligible_resources_total integer := 0;
  v_eligible_staff_scheduled integer := 0;
  v_cap integer;
  v_slot_booked integer;
  v_noon timestamptz;
  v_four_pm timestamptz;
  v_five_pm timestamptz;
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

  v_effective_kind := coalesce(
    public.normalize_booking_window_kind(p_kind),
    CASE
      WHEN p_location = 'at_customer' THEN 'home'
      WHEN p_service_id IS NOT NULL OR v_venue.business_type = 'appointment' THEN 'appointment'
      ELSE 'table'
    END
  );

  SELECT bw.max_days_ahead, bw.min_lead_minutes
  INTO v_window_days, v_lead_min
  FROM public.booking_window_for(p_venue_id, v_effective_kind) bw;

  v_window_days := coalesce(v_window_days, 30);
  v_lead_min := greatest(0, coalesce(v_lead_min, 0));

  IF p_date IS NULL OR p_date < v_today OR p_date > v_today + v_window_days THEN
    RETURN;
  END IF;

  v_max_per_slot := NULLIF(btrim(coalesce(v_settings ->> 'max_per_slot', '')), '')::integer;

  IF v_venue.business_type = 'horeca'
     AND p_service_id IS NULL
     AND v_effective_kind = 'table'
     AND coalesce((v_settings ->> 'table_reservations_enabled')::boolean, true) = false
  THEN
    RETURN;
  END IF;

  IF p_service_id IS NOT NULL THEN
    SELECT * INTO v_service
    FROM public.services
    WHERE id = p_service_id AND venue_id = p_venue_id AND active = true;
    IF NOT FOUND THEN
      RETURN;
    END IF;
    IF p_location IS NOT NULL AND v_service.location_mode <> 'both' AND v_service.location_mode <> p_location THEN
      RETURN;
    END IF;
    v_duration_min := v_service.duration_min;
    v_buffer_min := v_service.buffer_min;
    v_step_min := greatest(5, coalesce((v_settings ->> 'slot_step_min')::integer, 15));
    v_resource_type := v_service.resource_type;
    v_service_staff_ids := v_service.staff_ids;
    v_use_staff := true;
    v_use_resources := (v_resource_type IS NOT NULL);
  ELSE
    v_duration_min := public.resolve_horeca_slot_duration(v_settings, v_party);
    v_buffer_min := 0;
    v_step_min := greatest(5, coalesce((v_settings ->> 'slot_step_min')::integer, 30));
    v_resource_type := CASE WHEN v_venue.business_type = 'horeca' AND v_effective_kind <> 'group' THEN 'table' ELSE NULL END;
    v_use_staff := (p_staff_id IS NOT NULL);
    v_use_resources := (v_resource_type IS NOT NULL);
  END IF;

  IF v_use_resources THEN
    SELECT count(*)::integer INTO v_eligible_resources_total
    FROM public.resources r
    WHERE r.venue_id = p_venue_id
      AND r.active = true
      AND r.kind = v_resource_type
      AND r.capacity >= v_party;
  END IF;

  v_dow := EXTRACT(DOW FROM p_date)::smallint;
  v_noon := public.local_date_time_to_tz(p_date, '12:00:00'::time, v_tz);
  v_four_pm := public.local_date_time_to_tz(p_date, '16:00:00'::time, v_tz);
  v_five_pm := public.local_date_time_to_tz(p_date, '17:00:00'::time, v_tz);

  FOR v_win IN
    SELECT eh.win_start, eh.win_end
    FROM public.effective_hours_for(p_venue_id, p_date, v_tz) eh
    WHERE eh.is_closed = false
      AND eh.win_start IS NOT NULL
      AND eh.win_end > eh.win_start
  LOOP
    v_cursor := v_win.win_start;
    WHILE v_cursor + make_interval(mins => v_duration_min) <= v_win.win_end LOOP
      v_cand_end := v_cursor + make_interval(mins => v_duration_min);
      v_cand_eff_end := v_cand_end + make_interval(mins => v_buffer_min);

      IF p_service_id IS NOT NULL OR v_venue.business_type = 'appointment' THEN
        day_part := CASE
          WHEN v_cursor < v_noon THEN 'morning'
          WHEN v_cursor < v_five_pm THEN 'afternoon'
          ELSE 'evening'
        END;
      ELSE
        day_part := CASE
          WHEN v_cursor < v_four_pm THEN 'lunch'
          ELSE 'evening'
        END;
      END IF;

      IF v_cursor < v_now + make_interval(mins => v_lead_min) THEN
        slot_start := v_cursor;
        slot_end := v_cand_end;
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

      v_slot_booked := 0;
      IF v_max_per_slot IS NOT NULL AND v_max_per_slot > 0 THEN
        SELECT count(*)::integer INTO v_slot_booked
        FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.start_at = v_cursor
          AND b.status NOT IN ('cancelled', 'no_show', 'skipped');
      END IF;

      v_free_staff := '{}'::uuid[];
      v_free_resources := '{}'::uuid[];
      v_eligible_staff_scheduled := 0;

      IF v_use_staff THEN
        SELECT count(*)::integer INTO v_eligible_staff_scheduled
        FROM public.venue_staff vs
        WHERE vs.venue_id = p_venue_id
          AND vs.active = true
          AND vs.role IN ('owner', 'staff')
          AND (p_staff_id IS NULL OR vs.user_id = p_staff_id)
          AND (
            v_service_staff_ids IS NULL
            OR cardinality(v_service_staff_ids) = 0
            OR vs.user_id = ANY (v_service_staff_ids)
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
                AND public.local_date_time_to_tz(p_date, sa.start_time, v_tz) <= v_cursor
                AND public.local_date_time_to_tz(p_date, sa.end_time, v_tz) >= v_cand_eff_end
            )
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.staff_absences ab
            WHERE ab.venue_id = p_venue_id
              AND ab.staff_id = vs.user_id
              AND tstzrange(ab.start_at, ab.end_at, '[)') && tstzrange(v_cursor, v_cand_eff_end, '[)')
          );

        SELECT coalesce(array_agg(vs.user_id ORDER BY vs.user_id), '{}'::uuid[])
        INTO v_free_staff
        FROM public.venue_staff vs
        WHERE vs.venue_id = p_venue_id
          AND vs.active = true
          AND vs.role IN ('owner', 'staff')
          AND (p_staff_id IS NULL OR vs.user_id = p_staff_id)
          AND (
            v_service_staff_ids IS NULL
            OR cardinality(v_service_staff_ids) = 0
            OR vs.user_id = ANY (v_service_staff_ids)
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
                AND public.local_date_time_to_tz(p_date, sa.start_time, v_tz) <= v_cursor
                AND public.local_date_time_to_tz(p_date, sa.end_time, v_tz) >= v_cand_eff_end
            )
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.staff_absences ab
            WHERE ab.venue_id = p_venue_id
              AND ab.staff_id = vs.user_id
              AND tstzrange(ab.start_at, ab.end_at, '[)') && tstzrange(v_cursor, v_cand_eff_end, '[)')
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.bookings b
            WHERE b.venue_id = p_venue_id
              AND b.staff_id = vs.user_id
              AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
              AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(v_cursor, v_cand_eff_end, '[)')
          );
      END IF;

      IF v_use_resources THEN
        SELECT coalesce(array_agg(r.id ORDER BY r.capacity ASC, r.sort_order ASC, r.id ASC), '{}'::uuid[])
        INTO v_free_resources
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
              AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(v_cursor, v_cand_eff_end, '[)')
          );
      END IF;

      IF v_use_staff AND v_use_resources THEN
        v_cap := least(cardinality(v_free_staff), cardinality(v_free_resources));
      ELSIF v_use_staff THEN
        v_cap := cardinality(v_free_staff);
      ELSIF v_use_resources THEN
        v_cap := cardinality(v_free_resources);
      ELSE
        v_cap := 1;
      END IF;

      IF v_max_per_slot IS NOT NULL AND v_max_per_slot > 0 THEN
        v_cap := least(v_cap, greatest(0, v_max_per_slot - v_slot_booked));
      END IF;

      slot_start := v_cursor;
      slot_end := v_cand_end;
      remaining_capacity := greatest(0, v_cap);
      available_staff_ids := v_free_staff;
      recommended_staff_id := CASE WHEN cardinality(v_free_staff) > 0 THEN v_free_staff[1] ELSE NULL END;
      available_resource_ids := v_free_resources;
      recommended_resource_id := CASE WHEN cardinality(v_free_resources) > 0 THEN v_free_resources[1] ELSE NULL END;
      slot_status := CASE
        WHEN (v_use_resources AND v_eligible_resources_total = 0)
          OR (v_use_staff AND v_eligible_staff_scheduled = 0) THEN 'unavailable'
        WHEN v_cap <= 0 THEN 'full'
        WHEN v_cap = 1 AND (v_use_resources OR v_use_staff) THEN 'last'
        ELSE 'free'
      END;
      RETURN NEXT;

      v_cursor := v_cursor + make_interval(mins => v_step_min);
    END LOOP;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.day_slots_with_status(uuid, date, uuid, integer, uuid, text, text) TO anon, authenticated;

-- [3/16] day_availability (vorige versie: 0012 l. 1038; gebruikt door maandweergave & available_days_summary)
CREATE OR REPLACE FUNCTION public.day_availability(
  p_venue_id uuid,
  p_kind text,
  p_from date,
  p_to date,
  p_service_id uuid DEFAULT NULL,
  p_party_size integer DEFAULT 1,
  p_staff_id uuid DEFAULT NULL,
  p_location text DEFAULT NULL
)
RETURNS TABLE (
  "date" date,
  status text,
  total_slots integer,
  free_slots integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_tz text;
  v_now timestamptz := now();
  v_today date;
  v_max_date date;
  v_norm_kind text;
  v_window_days integer;
  v_lead_min integer;
  v_d date;
  v_closed boolean;
  v_total integer;
  v_free integer;
  v_ratio numeric;
  v_has_future_window boolean;
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN
    RAISE EXCEPTION 'Invalid date range' USING ERRCODE = '22023';
  END IF;

  IF (p_to - p_from) + 1 > 42 THEN
    RAISE EXCEPTION 'RANGE_TOO_LARGE' USING ERRCODE = '22023';
  END IF;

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

  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_today := (v_now AT TIME ZONE v_tz)::date;
  v_norm_kind := coalesce(
    public.normalize_booking_window_kind(p_kind),
    CASE WHEN v_venue.business_type = 'appointment' THEN 'appointment' ELSE 'table' END
  );

  SELECT bw.max_days_ahead, bw.min_lead_minutes
  INTO v_window_days, v_lead_min
  FROM public.booking_window_for(p_venue_id, v_norm_kind) bw;

  v_window_days := coalesce(v_window_days, 30);
  v_lead_min := greatest(0, coalesce(v_lead_min, 0));
  v_max_date := v_today + v_window_days;

  FOR v_d IN SELECT generate_series(p_from, p_to, interval '1 day')::date
  LOOP
    "date" := v_d;

    IF v_d < v_today OR v_d > v_max_date THEN
      status := 'outside_window';
      total_slots := 0;
      free_slots := 0;
      RETURN NEXT;
      CONTINUE;
    END IF;

    v_closed := NOT EXISTS (
      SELECT 1
      FROM public.effective_hours_for(p_venue_id, v_d, v_tz) eh
      WHERE eh.is_closed = false
        AND eh.win_start IS NOT NULL
        AND eh.win_end > eh.win_start
    );

    IF v_closed THEN
      status := 'closed';
      total_slots := 0;
      free_slots := 0;
      RETURN NEXT;
      CONTINUE;
    END IF;

    IF v_norm_kind IN ('group', 'event', 'rental', 'multi_day', 'quote_visit') THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.effective_hours_for(p_venue_id, v_d, v_tz) eh
        WHERE eh.is_closed = false
          AND eh.win_end > v_now + make_interval(mins => v_lead_min)
      ) INTO v_has_future_window;

      IF v_has_future_window THEN
        status := 'plenty';
        total_slots := 1;
        free_slots := 1;
      ELSE
        status := 'full';
        total_slots := 0;
        free_slots := 0;
      END IF;
      RETURN NEXT;
      CONTINUE;
    END IF;

    SELECT
      count(*) FILTER (WHERE s.slot_status NOT IN ('past', 'unavailable'))::integer,
      count(*) FILTER (WHERE s.slot_status IN ('free', 'last'))::integer
    INTO v_total, v_free
    FROM public.day_slots_with_status(
      p_venue_id,
      v_d,
      p_service_id,
      p_party_size,
      p_staff_id,
      p_location,
      v_norm_kind
    ) s;

    total_slots := coalesce(v_total, 0);
    free_slots := coalesce(v_free, 0);

    IF total_slots = 0 OR free_slots = 0 THEN
      status := 'full';
    ELSE
      v_ratio := free_slots::numeric / total_slots::numeric;
      IF v_ratio <= 0.6 OR free_slots <= 2 THEN
        status := 'busy';
      ELSE
        status := 'plenty';
      END IF;
    END IF;

    RETURN NEXT;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.day_availability(uuid, text, date, date, uuid, integer, uuid, text) TO anon, authenticated;

-- [4/16] create_booking (vorige versie: 0019 l. 7)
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
  v_in_hours boolean := false;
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

  -- Gecentraliseerde uren- & sluitingscontrole (incl. repeat_yearly, custom_hours en na middernacht)
  SELECT EXISTS (
    SELECT 1
    FROM (
      SELECT eh.win_start, eh.win_end
      FROM public.effective_hours_for(p_venue_id, v_local_date, v_tz) eh
      WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
      UNION ALL
      SELECT eh.win_start, eh.win_end
      FROM public.effective_hours_for(p_venue_id, v_local_date - 1, v_tz) eh
      WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
    ) w
    WHERE w.win_start <= p_start_at AND w.win_end >= v_end_at
  ) INTO v_in_hours;

  IF NOT v_in_hours THEN
    IF EXISTS (
      SELECT 1 FROM public.effective_hours_for(p_venue_id, v_local_date, v_tz) eh
      WHERE eh.is_closed = true
    ) THEN
      RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
    END IF;
    RAISE EXCEPTION 'OUTSIDE_HOURS' USING ERRCODE = '22023';
  END IF;

  IF NOT v_is_staff_actor AND p_kind = 'table' AND NOT p_is_group_request THEN
    SELECT EXISTS (
      SELECT 1
      FROM (
        SELECT eh.win_start, eh.win_end
        FROM public.effective_hours_for(p_venue_id, v_local_date, v_tz) eh
        WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
        UNION ALL
        SELECT eh.win_start, eh.win_end
        FROM public.effective_hours_for(p_venue_id, v_local_date - 1, v_tz) eh
        WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
      ) w
      WHERE w.win_start <= p_start_at
        AND w.win_end >= v_end_at
        AND (EXTRACT(EPOCH FROM (p_start_at - w.win_start))::bigint % (v_step_min * 60)) = 0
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

GRANT EXECUTE ON FUNCTION public.create_booking(
  uuid, text, timestamptz, timestamptz, integer, text, text, uuid, uuid, uuid, uuid, uuid, text, jsonb, integer, text, text, text[], boolean, uuid, boolean, text, text
) TO authenticated;

-- [5/16] reschedule_booking (vorige versie: 0019 l. 520)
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
  v_in_hours boolean := false;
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

  SELECT EXISTS (
    SELECT 1
    FROM (
      SELECT eh.win_start, eh.win_end
      FROM public.effective_hours_for(v_old.venue_id, v_local_date, v_tz) eh
      WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
      UNION ALL
      SELECT eh.win_start, eh.win_end
      FROM public.effective_hours_for(v_old.venue_id, v_local_date - 1, v_tz) eh
      WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
    ) w
    WHERE w.win_start <= p_new_start_at AND w.win_end >= v_end_at
  ) INTO v_in_hours;

  IF NOT v_in_hours THEN
    IF EXISTS (
      SELECT 1 FROM public.effective_hours_for(v_old.venue_id, v_local_date, v_tz) eh
      WHERE eh.is_closed = true
    ) THEN
      RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
    END IF;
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

-- [6/16] available_pickup_slots (vorige versie: 0010 l. 881 — horeca afhalen)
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
  v_win record;
  v_cursor timestamptz;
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

  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_lead_min := greatest(5, least(240, coalesce((v_settings ->> 'pickup_lead_time_min')::integer, 20)));
  v_step_min := greatest(5, least(60, coalesce((v_settings ->> 'pickup_slot_step_min')::integer, 15)));

  FOR v_win IN
    SELECT eh.win_start, eh.win_end
    FROM public.effective_hours_for(p_venue_id, p_date, v_tz) eh
    WHERE eh.is_closed = false
      AND eh.win_start IS NOT NULL
      AND eh.win_end > eh.win_start
  LOOP
    v_cursor := v_win.win_start;
    WHILE v_cursor + make_interval(mins => v_step_min) <= v_win.win_end LOOP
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

-- [7/16] available_shop_pickup_slots (vorige versie: 0021 l. 809 — shop afhalen)
CREATE OR REPLACE FUNCTION public.available_shop_pickup_slots(
  p_venue_id uuid,
  p_date date DEFAULT (now() AT TIME ZONE 'Europe/Brussels')::date,
  p_extra_lead_days integer DEFAULT 0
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
  v_shop jsonb;
  v_tz text;
  v_now timestamptz := now();
  v_today date;
  v_now_time time;
  v_lead_min integer;
  v_step_min integer;
  v_cutoff text;
  v_offset integer;
  v_earliest_date date;
  v_win record;
  v_cursor timestamptz;
BEGIN
  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;
  IF NOT FOUND THEN RETURN; END IF;

  IF v_venue.status <> 'published'
     AND coalesce(auth.role(), '') IN ('anon', 'authenticated')
     AND NOT public.is_venue_member(p_venue_id)
  THEN
    RETURN;
  END IF;

  v_shop := public.get_effective_shop_settings(p_venue_id);
  IF coalesce((v_shop ->> 'pickup_enabled')::boolean, true) = false THEN
    RETURN;
  END IF;

  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_today := (v_now AT TIME ZONE v_tz)::date;
  v_now_time := (v_now AT TIME ZONE v_tz)::time;
  v_lead_min := greatest(5, least(1440, coalesce((v_shop ->> 'pickup_lead_time_min')::integer, 30)));
  v_step_min := greatest(5, least(120, coalesce((v_shop ->> 'pickup_slot_step_min')::integer, 15)));
  v_cutoff := btrim(coalesce(v_shop ->> 'order_before_time', ''));
  v_offset := greatest(0, least(7, coalesce((v_shop ->> 'order_before_next_day_offset')::integer, 1)));

  v_earliest_date := v_today + greatest(0, least(60, coalesce(p_extra_lead_days, 0)));
  IF v_cutoff <> '' AND v_cutoff ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    IF v_now_time <= (v_cutoff || ':00')::time THEN
      v_earliest_date := greatest(v_earliest_date, v_today + v_offset);
    ELSE
      v_earliest_date := greatest(v_earliest_date, v_today + v_offset + 1);
    END IF;
  END IF;

  IF p_date < v_earliest_date THEN
    RETURN;
  END IF;

  FOR v_win IN
    SELECT eh.win_start, eh.win_end
    FROM public.effective_hours_for(p_venue_id, p_date, v_tz) eh
    WHERE eh.is_closed = false
      AND eh.win_start IS NOT NULL
      AND eh.win_end > eh.win_start
  LOOP
    v_cursor := v_win.win_start;
    WHILE v_cursor + make_interval(mins => v_step_min) <= v_win.win_end LOOP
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

GRANT EXECUTE ON FUNCTION public.available_shop_pickup_slots(uuid, date, integer) TO anon, authenticated;

-- [8/16] available_shop_delivery_days (vorige versie: 0021 l. 903 — shop leverdagen)
CREATE OR REPLACE FUNCTION public.available_shop_delivery_days(
  p_venue_id uuid,
  p_postcode text,
  p_extra_lead_days integer DEFAULT 0
)
RETURNS TABLE (
  delivery_day date,
  weekday smallint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_shop jsonb;
  v_tz text;
  v_now timestamptz := now();
  v_today date;
  v_now_time time;
  v_pc text := upper(regexp_replace(coalesce(p_postcode, ''), '\s+', '', 'g'));
  v_postcodes jsonb;
  v_weekdays jsonb;
  v_wd_map jsonb;
  v_lead_days integer;
  v_cutoff text;
  v_earliest date;
  v_d date;
  v_dow smallint;
  v_day_pcs jsonb;
  v_found integer := 0;
BEGIN
  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;
  IF NOT FOUND THEN RETURN; END IF;

  IF v_venue.status <> 'published'
     AND coalesce(auth.role(), '') IN ('anon', 'authenticated')
     AND NOT public.is_venue_member(p_venue_id)
  THEN
    RETURN;
  END IF;

  v_shop := public.get_effective_shop_settings(p_venue_id);
  IF coalesce((v_shop ->> 'delivery_enabled')::boolean, false) = false THEN
    RETURN;
  END IF;

  v_postcodes := coalesce(v_shop -> 'delivery_postcodes', '[]'::jsonb);
  IF v_pc = '' OR NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(v_postcodes) AS elem
    WHERE upper(regexp_replace(elem, '\s+', '', 'g')) = v_pc
  ) THEN
    RETURN;
  END IF;

  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_today := (v_now AT TIME ZONE v_tz)::date;
  v_now_time := (v_now AT TIME ZONE v_tz)::time;
  v_lead_days := greatest(0, least(30, coalesce((v_shop ->> 'delivery_lead_days')::integer, 1)))
    + greatest(0, least(60, coalesce(p_extra_lead_days, 0)));
  v_cutoff := btrim(coalesce(v_shop ->> 'delivery_order_before_time', ''));

  v_earliest := v_today + v_lead_days;
  IF v_cutoff <> '' AND v_cutoff ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND v_now_time > (v_cutoff || ':00')::time THEN
    v_earliest := v_earliest + 1;
  END IF;

  v_weekdays := coalesce(v_shop -> 'delivery_weekdays', '[2,4,6]'::jsonb);
  v_wd_map := coalesce(v_shop -> 'delivery_weekday_postcodes', '{}'::jsonb);

  FOR v_d IN SELECT generate_series(v_earliest, v_earliest + 45, interval '1 day')::date LOOP
    EXIT WHEN v_found >= 14;
    v_dow := EXTRACT(DOW FROM v_d)::smallint;

    IF NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(v_weekdays) AS w WHERE w::integer = v_dow
    ) THEN
      CONTINUE;
    END IF;

    v_day_pcs := v_wd_map -> (v_dow::text);
    IF v_day_pcs IS NOT NULL AND jsonb_typeof(v_day_pcs) = 'array' AND jsonb_array_length(v_day_pcs) > 0 THEN
      IF NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(v_day_pcs) AS dpc
        WHERE upper(regexp_replace(dpc, '\s+', '', 'g')) = v_pc
      ) THEN
        CONTINUE;
      END IF;
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.effective_hours_for(p_venue_id, v_d, v_tz) eh
      WHERE eh.is_closed = true
    ) THEN
      CONTINUE;
    END IF;

    delivery_day := v_d;
    weekday := v_dow;
    v_found := v_found + 1;
    RETURN NEXT;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.available_shop_delivery_days(uuid, text, integer) TO anon, authenticated;

-- [9/16] available_preorder_slots (vorige versie: 0022 l. 354 — horeca & shop voorbestellen)
CREATE OR REPLACE FUNCTION public.available_preorder_slots(
  p_venue_id uuid
)
RETURNS TABLE (
  arrive_at timestamptz,
  remaining integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_ord jsonb;
  v_tz text;
  v_now timestamptz := now();
  v_today date;
  v_lead integer;
  v_cap integer;
  v_pause timestamptz;
  v_win record;
  v_cursor timestamptz;
  v_booked integer;
BEGIN
  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;
  IF NOT FOUND THEN RETURN; END IF;

  IF v_venue.status <> 'published'
     AND coalesce(auth.role(), '') IN ('anon', 'authenticated')
     AND NOT public.is_venue_member(p_venue_id)
  THEN
    RETURN;
  END IF;

  v_ord := public.get_effective_ordering_settings(p_venue_id);
  IF coalesce((v_ord ->> 'preorder_enabled')::boolean, false) = false THEN
    RETURN;
  END IF;

  v_pause := NULLIF(btrim(coalesce(v_ord ->> 'pause_until', '')), '')::timestamptz;
  IF v_pause IS NOT NULL AND v_pause > v_now THEN
    RETURN;
  END IF;

  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_today := (v_now AT TIME ZONE v_tz)::date;
  v_lead := greatest(5, least(240, coalesce((v_ord ->> 'min_lead_min')::integer, 15)));
  v_cap := greatest(1, least(100, coalesce((v_ord ->> 'max_per_slot')::integer, 8)));

  FOR v_win IN
    SELECT eh.win_start, eh.win_end
    FROM public.effective_hours_for(p_venue_id, v_today, v_tz) eh
    WHERE eh.is_closed = false
      AND eh.win_start IS NOT NULL
      AND eh.win_end > eh.win_start
  LOOP
    v_cursor := v_win.win_start;
    WHILE v_cursor + interval '15 minutes' <= v_win.win_end LOOP
      IF v_cursor >= v_now + make_interval(mins => v_lead) THEN
        SELECT count(*)::integer INTO v_booked
        FROM public.orders o
        WHERE o.venue_id = p_venue_id
          AND o.arrive_at >= v_cursor
          AND o.arrive_at < v_cursor + interval '15 minutes'
          AND o.status NOT IN ('rejected', 'cancelled');

        IF v_booked < v_cap THEN
          arrive_at := v_cursor;
          remaining := v_cap - v_booked;
          RETURN NEXT;
        END IF;
      END IF;
      v_cursor := v_cursor + interval '15 minutes';
    END LOOP;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.available_preorder_slots(uuid) TO anon, authenticated;

-- [10/16] create_order (vorige versie: 0021 l. 1018 — horeca & shop afhalen/levering)
CREATE OR REPLACE FUNCTION public.create_order(
  p_venue_id uuid,
  p_items jsonb,
  p_slot_start timestamptz DEFAULT NULL,
  p_age_confirmed boolean DEFAULT false,
  p_customer_name text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_fulfilment text DEFAULT 'pickup',
  p_delivery_date date DEFAULT NULL,
  p_address_id uuid DEFAULT NULL,
  p_gift_message text DEFAULT NULL,
  p_booking_payload jsonb DEFAULT NULL
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_venue public.venues;
  v_booking_settings jsonb;
  v_shop_settings jsonb;
  v_tz text;
  v_today date;
  v_fulfilment text := coalesce(nullif(btrim(p_fulfilment), ''), 'pickup');
  v_lead_min integer;
  v_step_min integer;
  v_slot_date date;
  v_in_hours boolean := false;
  v_item jsonb;
  v_prod public.products;
  v_var public.product_variants;
  v_bundle public.bundles;
  v_bitem record;
  v_bprod public.products;
  v_bvar public.product_variants;
  v_qty numeric(10,3);
  v_unit_cents integer;
  v_line_cents integer;
  v_subtotal_cents integer := 0;
  v_delivery_fee_cents integer := 0;
  v_total_cents integer := 0;
  v_req_age text := 'none';
  v_max_lead_days integer := 0;
  v_addr public.customer_addresses;
  v_addr_snap text := NULL;
  v_del_pc text := NULL;
  v_del_min integer := 0;
  v_code text;
  v_cust_name text;
  v_order public.orders;
  v_linked_booking public.bookings;
  v_linked_booking_id uuid := NULL;
  v_stock_changed boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.hit('order:' || v_uid::text, 20, 3600) THEN
    RAISE EXCEPTION 'Rate limit exceeded' USING ERRCODE = 'P0001';
  END IF;

  IF v_fulfilment NOT IN ('pickup', 'delivery') THEN
    RAISE EXCEPTION 'Invalid fulfilment mode' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_venue
  FROM public.venues
  WHERE id = p_venue_id
    AND (status = 'published' OR public.is_venue_member(p_venue_id));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  v_booking_settings := public.get_effective_booking_settings(p_venue_id);
  v_shop_settings := public.get_effective_shop_settings(p_venue_id);
  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_today := (now() AT TIME ZONE v_tz)::date;

  IF v_venue.business_type = 'shop' THEN
    IF v_fulfilment = 'pickup' AND coalesce((v_shop_settings ->> 'pickup_enabled')::boolean, true) = false THEN
      RAISE EXCEPTION 'ORDER_COLLECT_DISABLED' USING ERRCODE = '42501';
    END IF;
    IF v_fulfilment = 'delivery' AND coalesce((v_shop_settings ->> 'delivery_enabled')::boolean, false) = false THEN
      RAISE EXCEPTION 'DELIVERY_DISABLED' USING ERRCODE = '42501';
    END IF;
    v_lead_min := greatest(5, least(1440, coalesce((v_shop_settings ->> 'pickup_lead_time_min')::integer, 30)));
    v_step_min := greatest(5, least(120, coalesce((v_shop_settings ->> 'pickup_slot_step_min')::integer, 15)));
  ELSE
    IF coalesce((v_booking_settings ->> 'order_collect_enabled')::boolean, true) = false THEN
      RAISE EXCEPTION 'ORDER_COLLECT_DISABLED' USING ERRCODE = '42501';
    END IF;
    v_lead_min := greatest(5, least(240, coalesce((v_booking_settings ->> 'pickup_lead_time_min')::integer, 20)));
    v_step_min := greatest(5, least(60, coalesce((v_booking_settings ->> 'pickup_slot_step_min')::integer, 15)));
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Cart is empty' USING ERRCODE = '22023';
  END IF;

  -- Pass 1: validate products, variants, bundles, min_order_qty, tracked stock (FOR UPDATE), subtotal, age
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := round(greatest(0.001, least(100000, coalesce((v_item ->> 'quantity')::numeric, 1))), 3);

    IF nullif(btrim(coalesce(v_item ->> 'bundle_id', '')), '') IS NOT NULL THEN
      SELECT * INTO v_bundle
      FROM public.bundles
      WHERE id = (v_item ->> 'bundle_id')::uuid
        AND venue_id = p_venue_id
        AND active = true;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'BUNDLE_NOT_FOUND' USING ERRCODE = 'P0002';
      END IF;

      FOR v_bitem IN
        SELECT bi.product_id, bi.variant_id, bi.quantity
        FROM public.bundle_items bi
        WHERE bi.bundle_id = v_bundle.id AND bi.product_id IS NOT NULL
      LOOP
        SELECT * INTO v_bprod FROM public.products WHERE id = v_bitem.product_id AND venue_id = p_venue_id FOR UPDATE;
        IF NOT FOUND OR v_bprod.active = false THEN
          RAISE EXCEPTION 'PRODUCT_NOT_FOUND' USING ERRCODE = 'P0002';
        END IF;

        IF v_bprod.made_to_order AND v_bprod.lead_time_days > v_max_lead_days THEN
          v_max_lead_days := v_bprod.lead_time_days;
        END IF;

        IF v_bprod.stock_mode = 'tracked' THEN
          IF v_bitem.variant_id IS NOT NULL THEN
            SELECT * INTO v_bvar FROM public.product_variants
            WHERE id = v_bitem.variant_id AND product_id = v_bprod.id AND venue_id = p_venue_id AND active = true FOR UPDATE;
            IF NOT FOUND OR v_bvar.stock_qty < ceil(v_bitem.quantity * v_qty) THEN
              RAISE EXCEPTION 'OUT_OF_STOCK' USING ERRCODE = '22023';
            END IF;
          ELSIF v_bprod.stock_qty < ceil(v_bitem.quantity * v_qty) THEN
            RAISE EXCEPTION 'OUT_OF_STOCK' USING ERRCODE = '22023';
          END IF;
        END IF;

        IF v_bprod.age_restricted = '18' THEN
          v_req_age := '18';
        ELSIF v_bprod.age_restricted = '16' AND v_req_age <> '18' THEN
          v_req_age := '16';
        END IF;
      END LOOP;

      v_line_cents := round(v_bundle.price_cents * v_qty)::integer;
      v_subtotal_cents := v_subtotal_cents + v_line_cents;
    ELSE
      SELECT * INTO v_prod
      FROM public.products
      WHERE id = (v_item ->> 'product_id')::uuid
        AND venue_id = p_venue_id
        AND active = true
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'PRODUCT_NOT_FOUND' USING ERRCODE = 'P0002';
      END IF;

      IF v_qty < v_prod.min_order_qty THEN
        RAISE EXCEPTION 'MIN_QTY_NOT_MET' USING ERRCODE = '22023';
      END IF;

      IF v_prod.made_to_order AND v_prod.lead_time_days > v_max_lead_days THEN
        v_max_lead_days := v_prod.lead_time_days;
      END IF;

      v_unit_cents := v_prod.base_price_cents;
      v_var := NULL;

      IF nullif(btrim(coalesce(v_item ->> 'variant_id', '')), '') IS NOT NULL THEN
        SELECT * INTO v_var
        FROM public.product_variants
        WHERE id = (v_item ->> 'variant_id')::uuid
          AND product_id = v_prod.id
          AND venue_id = p_venue_id
          AND active = true
        FOR UPDATE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'VARIANT_NOT_FOUND' USING ERRCODE = 'P0002';
        END IF;

        IF v_prod.stock_mode = 'tracked' AND v_var.stock_qty < ceil(v_qty) THEN
          RAISE EXCEPTION 'OUT_OF_STOCK' USING ERRCODE = '22023';
        END IF;

        v_unit_cents := greatest(0, v_prod.base_price_cents + v_var.price_delta_cents);
      ELSE
        IF v_prod.stock_mode = 'tracked' AND v_prod.stock_qty < ceil(v_qty) THEN
          RAISE EXCEPTION 'OUT_OF_STOCK' USING ERRCODE = '22023';
        END IF;
      END IF;

      v_line_cents := round(v_unit_cents * v_qty)::integer;
      v_subtotal_cents := v_subtotal_cents + v_line_cents;

      IF v_prod.age_restricted = '18' THEN
        v_req_age := '18';
      ELSIF v_prod.age_restricted = '16' AND v_req_age <> '18' THEN
        v_req_age := '16';
      END IF;
    END IF;
  END LOOP;

  IF v_req_age IN ('16', '18') AND coalesce(p_age_confirmed, false) = false THEN
    RAISE EXCEPTION 'AGE_CONFIRMATION_REQUIRED' USING ERRCODE = '22023';
  END IF;

  IF v_fulfilment = 'delivery' THEN
    IF p_address_id IS NULL THEN
      RAISE EXCEPTION 'ADDRESS_REQUIRED' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_addr
    FROM public.customer_addresses a
    WHERE a.id = p_address_id AND a.customer_id = v_uid;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ADDRESS_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    v_del_pc := upper(regexp_replace(v_addr.postcode, '\s+', '', 'g'));
    IF NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(coalesce(v_shop_settings -> 'delivery_postcodes', '[]'::jsonb)) AS elem
      WHERE upper(regexp_replace(elem, '\s+', '', 'g')) = v_del_pc
    ) THEN
      RAISE EXCEPTION 'POSTCODE_NOT_IN_AREA' USING ERRCODE = '22023';
    END IF;

    v_del_min := greatest(0, coalesce((v_shop_settings ->> 'delivery_min_order_cents')::integer, 0));
    IF v_subtotal_cents < v_del_min THEN
      RAISE EXCEPTION 'BELOW_DELIVERY_MINIMUM' USING ERRCODE = '22023';
    END IF;

    IF p_delivery_date IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.effective_hours_for(p_venue_id, p_delivery_date, v_tz) eh
      WHERE eh.is_closed = true
    ) THEN
      RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
    END IF;

    IF p_delivery_date IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.available_shop_delivery_days(p_venue_id, v_addr.postcode, v_max_lead_days) d
      WHERE d.delivery_day = p_delivery_date
    ) THEN
      RAISE EXCEPTION 'INVALID_DELIVERY_DAY' USING ERRCODE = '22023';
    END IF;

    v_delivery_fee_cents := greatest(0, coalesce((v_shop_settings ->> 'delivery_fee_cents')::integer, 0));
    v_addr_snap := btrim(
      v_addr.street || ' ' || v_addr.number || ', ' || v_addr.postcode || ' ' || v_addr.city
      || CASE WHEN btrim(v_addr.access_notes) <> '' THEN ' (' || btrim(v_addr.access_notes) || ')' ELSE '' END
    );
  ELSE
    IF p_slot_start IS NOT NULL THEN
      IF p_slot_start < now() + make_interval(mins => v_lead_min - 2) THEN
        RAISE EXCEPTION 'IN_PAST' USING ERRCODE = '22023';
      END IF;
      v_slot_date := (p_slot_start AT TIME ZONE v_tz)::date;

      SELECT EXISTS (
        SELECT 1
        FROM (
          SELECT eh.win_start, eh.win_end
          FROM public.effective_hours_for(p_venue_id, v_slot_date, v_tz) eh
          WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
          UNION ALL
          SELECT eh.win_start, eh.win_end
          FROM public.effective_hours_for(p_venue_id, v_slot_date - 1, v_tz) eh
          WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
        ) w
        WHERE w.win_start <= p_slot_start
          AND w.win_end >= p_slot_start + make_interval(mins => v_step_min)
      ) INTO v_in_hours;

      IF NOT v_in_hours THEN
        IF EXISTS (
          SELECT 1 FROM public.effective_hours_for(p_venue_id, v_slot_date, v_tz) eh
          WHERE eh.is_closed = true
        ) THEN
          RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
        END IF;

        IF EXISTS (SELECT 1 FROM public.opening_hours WHERE venue_id = p_venue_id)
           OR EXISTS (
             SELECT 1 FROM public.effective_hours_for(p_venue_id, v_slot_date, v_tz) eh
             WHERE eh.is_custom = true
           )
        THEN
          RAISE EXCEPTION 'OUTSIDE_HOURS' USING ERRCODE = '22023';
        END IF;
      END IF;
    ELSE
      IF EXISTS (
        SELECT 1 FROM public.effective_hours_for(p_venue_id, v_today, v_tz) eh
        WHERE eh.is_closed = true
      ) THEN
        RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  IF p_booking_payload IS NOT NULL AND jsonb_typeof(p_booking_payload) = 'object' AND (p_booking_payload ->> 'start_at') IS NOT NULL THEN
    v_linked_booking := public.create_booking(
      p_venue_id := p_venue_id,
      p_kind := 'appointment',
      p_start_at := (p_booking_payload ->> 'start_at')::timestamptz,
      p_service_id := NULLIF(btrim(coalesce(p_booking_payload ->> 'service_id', '')), '')::uuid,
      p_staff_id := NULLIF(btrim(coalesce(p_booking_payload ->> 'staff_id', '')), '')::uuid,
      p_customer_name := p_customer_name,
      p_notes := coalesce(p_booking_payload ->> 'notes', p_notes),
      p_extra_fields := coalesce(p_booking_payload -> 'extra_fields', '{}'::jsonb)
    );
    v_linked_booking_id := v_linked_booking.id;
  END IF;

  v_total_cents := v_subtotal_cents + v_delivery_fee_cents;
  v_code := lpad((floor(random() * 9000)::integer + 1000)::text, 4, '0');
  SELECT coalesce(nullif(btrim(coalesce(p_customer_name, '')), ''), p.display_name, '')
  INTO v_cust_name
  FROM public.profiles p WHERE p.id = v_uid;

  INSERT INTO public.orders (
    venue_id, customer_id, customer_name, order_code, fulfilment,
    slot_start, slot_end, delivery_date, address_id,
    delivery_postcode, delivery_address_snapshot,
    subtotal_cents, delivery_fee_cents, total_cents,
    requires_age, age_confirmed, status, notes, gift_message, linked_booking_id
  )
  VALUES (
    p_venue_id, v_uid, coalesce(v_cust_name, ''), v_code, v_fulfilment,
    CASE WHEN v_fulfilment = 'pickup' THEN p_slot_start ELSE NULL END,
    CASE WHEN v_fulfilment = 'pickup' AND p_slot_start IS NOT NULL THEN p_slot_start + make_interval(mins => v_step_min) ELSE NULL END,
    CASE WHEN v_fulfilment = 'delivery' THEN p_delivery_date ELSE NULL END,
    CASE WHEN v_fulfilment = 'delivery' THEN p_address_id ELSE NULL END,
    v_del_pc,
    v_addr_snap,
    v_subtotal_cents, v_delivery_fee_cents, v_total_cents,
    v_req_age, coalesce(p_age_confirmed, false), 'placed',
    nullif(btrim(coalesce(p_notes, '')), ''),
    nullif(btrim(coalesce(p_gift_message, '')), ''),
    v_linked_booking_id
  )
  RETURNING * INTO v_order;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := round(greatest(0.001, least(100000, coalesce((v_item ->> 'quantity')::numeric, 1))), 3);

    IF nullif(btrim(coalesce(v_item ->> 'bundle_id', '')), '') IS NOT NULL THEN
      SELECT * INTO v_bundle FROM public.bundles WHERE id = (v_item ->> 'bundle_id')::uuid AND venue_id = p_venue_id;

      INSERT INTO public.order_items (
        order_id, venue_id, bundle_id, product_name, quantity, unit, unit_price_cents, age_restricted
      )
      VALUES (
        v_order.id, p_venue_id, v_bundle.id, v_bundle.name, v_qty, 'bundle', v_bundle.price_cents, v_req_age
      );

      FOR v_bitem IN
        SELECT bi.product_id, bi.variant_id, bi.quantity
        FROM public.bundle_items bi
        WHERE bi.bundle_id = v_bundle.id AND bi.product_id IS NOT NULL
      LOOP
        SELECT * INTO v_bprod FROM public.products WHERE id = v_bitem.product_id AND venue_id = p_venue_id;
        IF v_bprod.stock_mode = 'tracked' THEN
          v_stock_changed := true;
          IF v_bitem.variant_id IS NOT NULL THEN
            UPDATE public.product_variants
            SET stock_qty = greatest(0, stock_qty - ceil(v_bitem.quantity * v_qty)::integer)
            WHERE id = v_bitem.variant_id;
          ELSE
            UPDATE public.products
            SET stock_qty = greatest(0, stock_qty - ceil(v_bitem.quantity * v_qty)::integer)
            WHERE id = v_bprod.id;
          END IF;
        END IF;
      END LOOP;
    ELSE
      SELECT * INTO v_prod FROM public.products WHERE id = (v_item ->> 'product_id')::uuid AND venue_id = p_venue_id;
      v_unit_cents := v_prod.base_price_cents;
      v_var := NULL;

      IF nullif(btrim(coalesce(v_item ->> 'variant_id', '')), '') IS NOT NULL THEN
        SELECT * INTO v_var FROM public.product_variants
        WHERE id = (v_item ->> 'variant_id')::uuid AND product_id = v_prod.id AND venue_id = p_venue_id AND active = true;
        IF FOUND THEN
          v_unit_cents := greatest(0, v_prod.base_price_cents + v_var.price_delta_cents);
        END IF;
      END IF;

      INSERT INTO public.order_items (
        order_id, venue_id, product_id, variant_id, product_name, quantity, unit, unit_price_cents, age_restricted
      )
      VALUES (
        v_order.id, p_venue_id, v_prod.id,
        CASE WHEN v_var.id IS NOT NULL THEN v_var.id ELSE NULL END,
        CASE WHEN v_var.id IS NOT NULL THEN v_prod.name || ' (' || v_var.name || ')' ELSE v_prod.name END,
        v_qty, v_prod.unit, v_unit_cents, v_prod.age_restricted
      );

      IF v_prod.stock_mode = 'tracked' THEN
        v_stock_changed := true;
        IF v_var.id IS NOT NULL THEN
          UPDATE public.product_variants
          SET stock_qty = greatest(0, stock_qty - ceil(v_qty)::integer)
          WHERE id = v_var.id;
        ELSE
          UPDATE public.products
          SET stock_qty = greatest(0, stock_qty - ceil(v_qty)::integer)
          WHERE id = v_prod.id;
        END IF;
      END IF;
    END IF;
  END LOOP;

  IF v_stock_changed THEN
    PERFORM public.emit_venue_event(p_venue_id, 'product', p_venue_id::text, 'stock_updated');
  END IF;

  PERFORM public.write_audit_log(
    p_venue_id, 'create_order', 'orders', v_order.id::text,
    jsonb_build_object(
      'order_code', v_order.order_code,
      'fulfilment', v_fulfilment,
      'total_cents', v_total_cents,
      'requires_age', v_req_age,
      'linked_booking_id', v_linked_booking_id
    )
  );

  RETURN v_order;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_order(
  uuid, jsonb, timestamptz, boolean, text, text, text, date, uuid, text, jsonb
) TO authenticated;

-- [11/16] create_order_code (vorige versie: 0022 l. 451 — bestelcode & voorbestellen)
CREATE OR REPLACE FUNCTION public.create_order_code(
  p_venue_id uuid,
  p_items jsonb,
  p_arrive_at timestamptz DEFAULT NULL,
  p_age_confirmed boolean DEFAULT false,
  p_customer_name text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_venue public.venues;
  v_tz text;
  v_check_date date;
  v_in_hours boolean := false;
  v_ord jsonb;
  v_pause timestamptz;
  v_lead integer;
  v_cap integer;
  v_exp_min integer;
  v_slot_bucket timestamptz;
  v_slot_count integer;
  v_item jsonb;
  v_prod public.products;
  v_var public.product_variants;
  v_bundle public.bundles;
  v_qty numeric(10,3);
  v_unit_cents integer;
  v_subtotal_cents integer := 0;
  v_req_age text := 'none';
  v_cust_name text;
  v_token text;
  v_token_hash text;
  v_short text;
  v_attempt integer := 0;
  v_expires_at timestamptz;
  v_order public.orders;
  v_code_row public.order_codes;
  v_items_out jsonb := '[]'::jsonb;
  v_label text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.hit('order_code:' || v_uid::text, 30, 3600) THEN
    RAISE EXCEPTION 'Rate limit exceeded' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_venue
  FROM public.venues
  WHERE id = p_venue_id AND (status = 'published' OR public.is_venue_member(p_venue_id));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Cart is empty' USING ERRCODE = '22023';
  END IF;

  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_check_date := coalesce((p_arrive_at AT TIME ZONE v_tz)::date, (now() AT TIME ZONE v_tz)::date);

  IF p_arrive_at IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM (
        SELECT eh.win_start, eh.win_end
        FROM public.effective_hours_for(p_venue_id, v_check_date, v_tz) eh
        WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
        UNION ALL
        SELECT eh.win_start, eh.win_end
        FROM public.effective_hours_for(p_venue_id, v_check_date - 1, v_tz) eh
        WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
      ) w
      WHERE w.win_start <= p_arrive_at
        AND w.win_end >= p_arrive_at + interval '15 minutes'
    ) INTO v_in_hours;

    IF NOT v_in_hours THEN
      IF EXISTS (
        SELECT 1 FROM public.effective_hours_for(p_venue_id, v_check_date, v_tz) eh
        WHERE eh.is_closed = true
      ) THEN
        RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
      END IF;
      IF EXISTS (SELECT 1 FROM public.opening_hours WHERE venue_id = p_venue_id)
         OR EXISTS (
           SELECT 1 FROM public.effective_hours_for(p_venue_id, v_check_date, v_tz) eh
           WHERE eh.is_custom = true
         )
      THEN
        RAISE EXCEPTION 'OUTSIDE_HOURS' USING ERRCODE = '22023';
      END IF;
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM public.effective_hours_for(p_venue_id, v_check_date, v_tz) eh
      WHERE eh.is_closed = true
    ) THEN
      RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_ord := public.get_effective_ordering_settings(p_venue_id);
  v_exp_min := greatest(5, least(60, coalesce((v_ord ->> 'code_expiry_min')::integer, 15)));

  IF p_arrive_at IS NOT NULL THEN
    IF coalesce((v_ord ->> 'preorder_enabled')::boolean, false) = false THEN
      RAISE EXCEPTION 'PREORDER_DISABLED' USING ERRCODE = '42501';
    END IF;

    v_pause := NULLIF(btrim(coalesce(v_ord ->> 'pause_until', '')), '')::timestamptz;
    IF v_pause IS NOT NULL AND v_pause > now() THEN
      RAISE EXCEPTION 'PREORDER_PAUSED' USING ERRCODE = '22023';
    END IF;

    v_lead := greatest(5, least(240, coalesce((v_ord ->> 'min_lead_min')::integer, 15)));
    IF p_arrive_at < now() + make_interval(mins => v_lead - 2) THEN
      RAISE EXCEPTION 'PREORDER_LEAD_TIME' USING ERRCODE = '22023';
    END IF;

    v_cap := greatest(1, least(100, coalesce((v_ord ->> 'max_per_slot')::integer, 8)));
    v_slot_bucket := date_trunc('hour', p_arrive_at) + make_interval(mins => (floor(extract(minute FROM p_arrive_at) / 15)::integer * 15));
    PERFORM pg_advisory_xact_lock(hashtext(p_venue_id::text || ':' || v_slot_bucket::text));

    SELECT count(*)::integer INTO v_slot_count
    FROM public.orders o
    WHERE o.venue_id = p_venue_id
      AND o.arrive_at >= v_slot_bucket
      AND o.arrive_at < v_slot_bucket + interval '15 minutes'
      AND o.status NOT IN ('rejected', 'cancelled');

    IF v_slot_count >= v_cap THEN
      RAISE EXCEPTION 'PREORDER_SLOT_FULL' USING ERRCODE = '22023';
    END IF;
  END IF;

  UPDATE public.order_codes
  SET status = 'expired'
  WHERE venue_id = p_venue_id AND status = 'active' AND expires_at < now();

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := round(greatest(0.001, least(100000, coalesce((v_item ->> 'quantity')::numeric, 1))), 3);

    IF nullif(btrim(coalesce(v_item ->> 'bundle_id', '')), '') IS NOT NULL THEN
      SELECT * INTO v_bundle
      FROM public.bundles
      WHERE id = (v_item ->> 'bundle_id')::uuid AND venue_id = p_venue_id AND active = true;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'BUNDLE_NOT_FOUND' USING ERRCODE = 'P0002';
      END IF;
      v_subtotal_cents := v_subtotal_cents + round(v_bundle.price_cents * v_qty)::integer;
    ELSE
      SELECT * INTO v_prod
      FROM public.products
      WHERE id = (v_item ->> 'product_id')::uuid AND venue_id = p_venue_id AND active = true;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'PRODUCT_NOT_FOUND' USING ERRCODE = 'P0002';
      END IF;

      IF v_qty < v_prod.min_order_qty THEN
        RAISE EXCEPTION 'MIN_QTY_NOT_MET' USING ERRCODE = '22023';
      END IF;

      v_unit_cents := v_prod.base_price_cents;
      IF nullif(btrim(coalesce(v_item ->> 'variant_id', '')), '') IS NOT NULL THEN
        SELECT * INTO v_var
        FROM public.product_variants
        WHERE id = (v_item ->> 'variant_id')::uuid AND product_id = v_prod.id AND venue_id = p_venue_id AND active = true;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'VARIANT_NOT_FOUND' USING ERRCODE = 'P0002';
        END IF;
        IF v_prod.stock_mode = 'tracked' AND v_var.stock_qty < ceil(v_qty) THEN
          RAISE EXCEPTION 'OUT_OF_STOCK' USING ERRCODE = '22023';
        END IF;
        v_unit_cents := greatest(0, v_prod.base_price_cents + v_var.price_delta_cents);
      ELSIF v_prod.stock_mode = 'tracked' AND v_prod.stock_qty < ceil(v_qty) THEN
        RAISE EXCEPTION 'OUT_OF_STOCK' USING ERRCODE = '22023';
      END IF;

      v_subtotal_cents := v_subtotal_cents + round(v_unit_cents * v_qty)::integer;

      IF v_prod.age_restricted = '18' THEN
        v_req_age := '18';
      ELSIF v_prod.age_restricted = '16' AND v_req_age <> '18' THEN
        v_req_age := '16';
      END IF;
    END IF;
  END LOOP;

  IF v_req_age IN ('16', '18') AND coalesce(p_age_confirmed, false) = false THEN
    RAISE EXCEPTION 'AGE_CONFIRMATION_REQUIRED' USING ERRCODE = '22023';
  END IF;

  v_token := encode(gen_random_bytes(16), 'hex');
  v_token_hash := encode(digest(v_token, 'sha256'), 'hex');
  v_expires_at := CASE
    WHEN p_arrive_at IS NOT NULL THEN greatest(now() + make_interval(mins => v_exp_min), p_arrive_at + interval '30 minutes')
    ELSE now() + make_interval(mins => v_exp_min)
  END;

  LOOP
    v_attempt := v_attempt + 1;
    v_short := lpad((floor(random() * 9000)::integer + 1000)::text, 4, '0');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.order_codes oc
      WHERE oc.venue_id = p_venue_id AND oc.status = 'active' AND oc.short_code = v_short
    );
    IF v_attempt > 40 THEN
      RAISE EXCEPTION 'Could not allocate order code' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  SELECT coalesce(nullif(btrim(coalesce(p_customer_name, '')), ''), p.display_name, '')
  INTO v_cust_name
  FROM public.profiles p WHERE p.id = v_uid;

  INSERT INTO public.orders (
    venue_id, customer_id, customer_name, order_code, fulfilment, order_mode,
    slot_start, arrive_at, subtotal_cents, delivery_fee_cents, total_cents,
    requires_age, age_confirmed, status, notes
  )
  VALUES (
    p_venue_id, v_uid, coalesce(v_cust_name, ''), v_short, 'pickup',
    CASE WHEN p_arrive_at IS NOT NULL THEN 'pickup' ELSE 'counter' END,
    p_arrive_at, p_arrive_at, v_subtotal_cents, 0, v_subtotal_cents,
    v_req_age, coalesce(p_age_confirmed, false), 'draft',
    nullif(btrim(coalesce(p_notes, '')), '')
  )
  RETURNING * INTO v_order;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := round(greatest(0.001, least(100000, coalesce((v_item ->> 'quantity')::numeric, 1))), 3);

    IF nullif(btrim(coalesce(v_item ->> 'bundle_id', '')), '') IS NOT NULL THEN
      SELECT * INTO v_bundle FROM public.bundles WHERE id = (v_item ->> 'bundle_id')::uuid AND venue_id = p_venue_id;
      INSERT INTO public.order_items (
        order_id, venue_id, bundle_id, product_name, quantity, unit, unit_price_cents, age_restricted
      )
      VALUES (v_order.id, p_venue_id, v_bundle.id, v_bundle.name, v_qty, 'bundle', v_bundle.price_cents, v_req_age);
      v_items_out := v_items_out || jsonb_build_array(jsonb_build_object(
        'name', v_bundle.name, 'quantity', v_qty, 'unit', 'bundle', 'unit_price_cents', v_bundle.price_cents
      ));
    ELSE
      SELECT * INTO v_prod FROM public.products WHERE id = (v_item ->> 'product_id')::uuid AND venue_id = p_venue_id;
      v_unit_cents := v_prod.base_price_cents;
      v_var := NULL;
      IF nullif(btrim(coalesce(v_item ->> 'variant_id', '')), '') IS NOT NULL THEN
        SELECT * INTO v_var FROM public.product_variants
        WHERE id = (v_item ->> 'variant_id')::uuid AND product_id = v_prod.id AND venue_id = p_venue_id;
        IF FOUND THEN
          v_unit_cents := greatest(0, v_prod.base_price_cents + v_var.price_delta_cents);
        END IF;
      END IF;
      v_label := CASE WHEN v_var.id IS NOT NULL THEN v_prod.name || ' (' || v_var.name || ')' ELSE v_prod.name END;
      INSERT INTO public.order_items (
        order_id, venue_id, product_id, variant_id, product_name, quantity, unit, unit_price_cents, age_restricted
      )
      VALUES (
        v_order.id, p_venue_id, v_prod.id,
        CASE WHEN v_var.id IS NOT NULL THEN v_var.id ELSE NULL END,
        v_label, v_qty, v_prod.unit, v_unit_cents, v_prod.age_restricted
      );
      v_items_out := v_items_out || jsonb_build_array(jsonb_build_object(
        'name', v_label, 'quantity', v_qty, 'unit', v_prod.unit, 'unit_price_cents', v_unit_cents
      ));
    END IF;
  END LOOP;

  INSERT INTO public.order_codes (
    venue_id, basket_id, customer_id, token_hash, short_code, expires_at, status
  )
  VALUES (
    p_venue_id, v_order.id, v_uid, v_token_hash, v_short, v_expires_at, 'active'
  )
  RETURNING * INTO v_code_row;

  PERFORM public.write_audit_log(
    p_venue_id, 'create_order_code', 'order_codes', v_code_row.id::text,
    jsonb_build_object('order_id', v_order.id, 'short_code', v_short, 'arrive_at', p_arrive_at)
  );

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'order_code_id', v_code_row.id,
    'venue_id', p_venue_id,
    'token', v_token,
    'short_code', v_short,
    'expires_at', v_expires_at,
    'arrive_at', p_arrive_at,
    'total_cents', v_subtotal_cents,
    'requires_age', v_req_age,
    'items', v_items_out
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_order_code(uuid, jsonb, timestamptz, boolean, text, text) TO authenticated;

-- [12/16] save_opening_hours (vorige versie: 0008 l. 323 — valideert opens <> closes, incl. na middernacht)
CREATE OR REPLACE FUNCTION public.save_opening_hours(
  p_venue_id uuid,
  p_hours jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item jsonb;
  v_weekday smallint;
  v_opens time;
  v_closes time;
  v_count integer := 0;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_hours IS NULL OR jsonb_typeof(p_hours) <> 'array' THEN
    RAISE EXCEPTION 'Opening hours must be a JSON array' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.opening_hours WHERE venue_id = p_venue_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_hours) LOOP
    v_weekday := (v_item ->> 'weekday')::smallint;
    v_opens := (v_item ->> 'opens')::time;
    v_closes := (v_item ->> 'closes')::time;

    IF v_weekday IS NULL OR v_weekday < 0 OR v_weekday > 6 THEN
      RAISE EXCEPTION 'Invalid weekday' USING ERRCODE = '22023';
    END IF;
    IF v_opens IS NULL OR v_closes IS NULL OR v_closes = v_opens THEN
      RAISE EXCEPTION 'Opening and closing times must differ' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.opening_hours (venue_id, weekday, opens, closes)
    VALUES (p_venue_id, v_weekday, v_opens, v_closes);
    v_count := v_count + 1;
  END LOOP;

  PERFORM public.write_audit_log(p_venue_id, 'save_opening_hours', 'opening_hours', p_venue_id::text, jsonb_build_object('count', v_count));
  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_opening_hours(uuid, jsonb) TO authenticated;

-- [13/16] save_closure (vorige versie: 0008 l. 365 — repeat_yearly & custom_hours, geen auto-cancel/mail)
DROP FUNCTION IF EXISTS public.save_closure(uuid, date, date, text);

CREATE OR REPLACE FUNCTION public.save_closure(
  p_venue_id uuid,
  p_date_from date,
  p_date_to date,
  p_reason text DEFAULT '',
  p_repeat_yearly boolean DEFAULT false,
  p_kind text DEFAULT 'closed',
  p_opens time DEFAULT NULL,
  p_closes time DEFAULT NULL
)
RETURNS public.closures
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kind text := coalesce(nullif(btrim(p_kind), ''), 'closed');
  v_date_to date := coalesce(p_date_to, p_date_from);
  v_row public.closures;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_date_from IS NULL OR v_date_to IS NULL OR v_date_to < p_date_from THEN
    RAISE EXCEPTION 'Invalid date range' USING ERRCODE = '22023';
  END IF;

  IF v_kind NOT IN ('closed', 'custom_hours') THEN
    RAISE EXCEPTION 'Invalid closure kind' USING ERRCODE = '22023';
  END IF;

  IF v_kind = 'custom_hours' THEN
    IF v_date_to <> p_date_from THEN
      RAISE EXCEPTION 'Custom hours apply to a single date' USING ERRCODE = '22023';
    END IF;
    IF p_opens IS NULL OR p_closes IS NULL OR p_closes = p_opens THEN
      RAISE EXCEPTION 'Opening and closing times must differ' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF p_opens IS NOT NULL OR p_closes IS NOT NULL THEN
      RAISE EXCEPTION 'Closed periods must not set opening times' USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.closures (venue_id, date_from, date_to, reason, repeat_yearly, kind, opens, closes)
  VALUES (
    p_venue_id,
    p_date_from,
    v_date_to,
    left(btrim(coalesce(p_reason, '')), 120),
    coalesce(p_repeat_yearly, false),
    v_kind,
    CASE WHEN v_kind = 'custom_hours' THEN p_opens ELSE NULL END,
    CASE WHEN v_kind = 'custom_hours' THEN p_closes ELSE NULL END
  )
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(
    p_venue_id,
    'save_closure',
    'closures',
    v_row.id::text,
    jsonb_build_object(
      'date_from', p_date_from,
      'date_to', v_date_to,
      'repeat_yearly', v_row.repeat_yearly,
      'kind', v_row.kind,
      'opens', v_row.opens,
      'closes', v_row.closes
    )
  );
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_closure(uuid, date, date, text, boolean, text, time, time) TO authenticated;

-- [14/16] venue_public_state (vorige versie: 0029 l. 319 — voegt 'closures' toe)
CREATE OR REPLACE FUNCTION public.venue_public_state(
  p_venue_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_live public.venue_live;
  v_look public.looks;
  v_host public.venue_hosts;
  v_host_json jsonb := NULL;
  v_look_settings jsonb;
  v_settings jsonb;
  v_shop_settings jsonb;
  v_ordering_settings jsonb;
  v_checkin jsonb;
  v_hours jsonb;
  v_closures jsonb;
  v_windows jsonb;
  v_posts jsonb;
  v_products jsonb;
  v_bundles jsonb;
  v_services jsonb;
  v_program jsonb;
  v_crowd_level integer;
  v_crowd_label text;
  v_show_primeurs boolean;
  v_effective_look text;
BEGIN
  SELECT * INTO v_venue
  FROM public.venues v
  WHERE v.id = p_venue_id
    AND (v.status = 'published' OR public.is_venue_member(v.id));

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  v_effective_look := coalesce(nullif(v_venue.look_slug, ''), 'cartoon');

  SELECT * INTO v_look
  FROM public.looks l
  WHERE l.slug = v_effective_look;

  SELECT coalesce(vs.look, '{}'::jsonb)
  INTO v_look_settings
  FROM public.venue_settings vs
  WHERE vs.venue_id = p_venue_id;

  SELECT * INTO v_host
  FROM public.venue_hosts vh
  WHERE vh.venue_id = p_venue_id
    AND vh.published = true;

  IF FOUND THEN
    v_host_json := jsonb_build_object(
      'name', v_host.name,
      'role', v_host.role,
      'since', v_host.since,
      'hello', v_host.hello,
      'pick', v_host.pick,
      'pick_why', v_host.pick_why,
      'why', v_host.why,
      'note', v_host.note,
      'facts', to_jsonb(v_host.facts),
      'avatar_mode', v_host.avatar_mode,
      'avatar_config', v_host.avatar_config,
      'avatar_url', v_host.avatar_url,
      'avatar_popart_grid_url', v_host.avatar_popart_grid_url,
      'show_popart_grid', v_host.show_popart_grid
    );
  END IF;

  v_show_primeurs := coalesce((v_look.rules ->> 'show_primeurs')::boolean, true)
    AND coalesce(v_venue.tone, 'normal') <> 'sober';

  SELECT * INTO v_live
  FROM public.venue_live vl
  WHERE vl.venue_id = p_venue_id;

  v_crowd_level := coalesce(v_live.crowd_level, 1);
  v_crowd_label := CASE v_crowd_level
    WHEN 0 THEN 'Rustig'
    WHEN 1 THEN 'Gezellig'
    WHEN 2 THEN 'Druk'
    ELSE 'Vol'
  END;

  v_settings := public.get_effective_booking_settings(p_venue_id);
  v_shop_settings := public.get_effective_shop_settings(p_venue_id);
  v_ordering_settings := public.get_effective_ordering_settings(p_venue_id);

  SELECT coalesce(vs.checkin, '{"session_hours":3,"checkin_via_code_paused":false,"table_numbers_enabled":false}'::jsonb)
  INTO v_checkin
  FROM public.venue_settings vs
  WHERE vs.venue_id = p_venue_id;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object('weekday', oh.weekday, 'opens', oh.opens, 'closes', oh.closes)
    ORDER BY oh.weekday, oh.opens
  ), '[]'::jsonb)
  INTO v_hours
  FROM public.opening_hours oh
  WHERE oh.venue_id = p_venue_id;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', c.id,
      'date_from', c.date_from,
      'date_to', c.date_to,
      'reason', c.reason,
      'repeat_yearly', c.repeat_yearly,
      'kind', c.kind,
      'opens', c.opens,
      'closes', c.closes
    )
    ORDER BY c.date_from ASC
  ), '[]'::jsonb)
  INTO v_closures
  FROM public.closures c
  WHERE c.venue_id = p_venue_id
    AND (
      c.repeat_yearly = true
      OR c.date_to >= (now() AT TIME ZONE 'Europe/Brussels')::date
    );

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', bw.id,
      'venue_id', bw.venue_id,
      'kind', bw.kind,
      'max_days_ahead', bw.max_days_ahead,
      'min_lead_minutes', bw.min_lead_minutes
    )
  ), '[]'::jsonb)
  INTO v_windows
  FROM public.venue_booking_windows bw
  WHERE bw.venue_id = p_venue_id;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', p.id,
      'type', p.type,
      'title', p.title,
      'body', p.body,
      'image_url', p.image_url,
      'valid_until', p.valid_until,
      'is_sample', p.is_sample,
      'created_at', p.created_at
    )
    ORDER BY p.created_at DESC
  ), '[]'::jsonb)
  INTO v_posts
  FROM (
    SELECT * FROM public.posts
    WHERE venue_id = p_venue_id
      AND (v_show_primeurs OR type NOT IN ('offer', 'primeur'))
    ORDER BY created_at DESC
    LIMIT 12
  ) p;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', pr.id,
      'name', pr.name,
      'description', pr.description,
      'image_url', pr.image_url,
      'category', pr.category,
      'base_price_cents', pr.base_price_cents,
      'unit', pr.unit,
      'stock_mode', pr.stock_mode,
      'stock_qty', pr.stock_qty,
      'allergens', pr.allergens,
      'age_restricted', pr.age_restricted,
      'allow_prerequest', pr.allow_prerequest,
      'product_kind', pr.product_kind,
      'supplement_claim_code', pr.supplement_claim_code,
      'featured', pr.featured,
      'made_to_order', pr.made_to_order,
      'lead_time_days', pr.lead_time_days,
      'min_order_qty', pr.min_order_qty,
      'qty_step', pr.qty_step,
      'is_sample', pr.is_sample,
      'active', pr.active
    )
    ORDER BY pr.sort_order, pr.name
  ), '[]'::jsonb)
  INTO v_products
  FROM (
    SELECT * FROM public.products
    WHERE venue_id = p_venue_id AND active = true
    ORDER BY sort_order, name
    LIMIT 100
  ) pr;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', b.id,
      'name', b.name,
      'description', b.description,
      'image_url', b.image_url,
      'price_cents', b.price_cents,
      'is_sample', b.is_sample
    )
    ORDER BY b.sort_order, b.name
  ), '[]'::jsonb)
  INTO v_bundles
  FROM public.bundles b
  WHERE b.venue_id = p_venue_id AND b.active = true;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', s.id,
      'name', s.name,
      'duration_min', s.duration_min,
      'buffer_min', s.buffer_min,
      'price_cents', s.price_cents,
      'price_from', s.price_from
    )
    ORDER BY s.sort_order, s.name
  ), '[]'::jsonb)
  INTO v_services
  FROM public.services s
  WHERE s.venue_id = p_venue_id AND s.active = true;

  IF v_show_primeurs THEN
    SELECT jsonb_build_object(
      'stamps_required', lp.stamps_required,
      'reward_text', lp.reward_text
    )
    INTO v_program
    FROM public.loyalty_programs lp
    WHERE lp.venue_id = p_venue_id AND lp.active = true
    LIMIT 1;
  ELSE
    v_program := NULL;
  END IF;

  RETURN jsonb_build_object(
    'venue', jsonb_build_object(
      'id', v_venue.id,
      'slug', v_venue.slug,
      'name', v_venue.name,
      'tagline', coalesce(v_venue.tagline, ''),
      'address', CASE WHEN v_venue.show_address THEN v_venue.address ELSE NULL END,
      'postcode', CASE WHEN v_venue.show_address THEN v_venue.postcode ELSE NULL END,
      'city', v_venue.city,
      'show_address', v_venue.show_address,
      'business_type', v_venue.business_type,
      'look_slug', v_effective_look,
      'accent_color', coalesce(v_venue.accent_color, '#FFCB21'),
      'cover_url', v_venue.cover_url,
      'cover_focal_x', coalesce(v_venue.cover_focal_x, 0.5),
      'cover_focal_y', coalesce(v_venue.cover_focal_y, 0.5),
      'tone', coalesce(v_venue.tone, 'normal'),
      'primo_code', btrim(v_venue.primo_code),
      'is_demo', v_venue.is_demo
    ),
    'look', jsonb_build_object(
      'slug', v_effective_look,
      'accent_color', coalesce(v_venue.accent_color, '#FFCB21'),
      'scheme', v_look_settings ->> 'scheme',
      'glare', coalesce(v_look_settings ->> 'glare', 'random'),
      'background', coalesce(v_look_settings ->> 'background', 'foto'),
      'edges', coalesce(v_look_settings ->> 'edges', 'spin'),
      'motifs', coalesce((v_look_settings ->> 'motifs')::boolean, true),
      'premium', coalesce(v_look.premium, false),
      'no_cartoon', coalesce(v_look.no_cartoon, false),
      'show_primeurs', v_show_primeurs,
      'starter_badge', coalesce((v_look.rules ->> 'starter_badge')::boolean, false)
    ),
    'host', v_host_json,
    'crowd', jsonb_build_object(
      'level', v_crowd_level,
      'label', v_crowd_label,
      'bubble', coalesce(v_live.bubble, ''),
      'updated_at', coalesce(v_live.updated_at, v_venue.created_at, now())
    ),
    'opening_hours', v_hours,
    'closures', v_closures,
    'booking_settings', v_settings,
    'shop_settings', v_shop_settings,
    'booking_windows', v_windows,
    'checkin_settings', coalesce(v_checkin, '{"session_hours":3,"checkin_via_code_paused":false,"table_numbers_enabled":false}'::jsonb),
    'posts', v_posts,
    'products', v_products,
    'bundles', v_bundles,
    'services', v_services,
    'loyalty_program', v_program,
    'spotlight', NULL,
    'promos', '[]'::jsonb,
    'live_moments', '[]'::jsonb,
    'portal_messages', '[]'::jsonb,
    'gigs', '[]'::jsonb,
    'features', '[]'::jsonb,
    'gallery', '[]'::jsonb,
    'story', coalesce(nullif(v_host.why, ''), v_venue.tagline, ''),
    'reel_prefs', '{}'::jsonb,
    'popup_texts', '{}'::jsonb,
    'ordering', jsonb_build_object(
      'counter', true,
      'venue', false,
      'preorder', coalesce((v_ordering_settings ->> 'preorder_enabled')::boolean, false),
      'min_lead_min', coalesce((v_ordering_settings ->> 'min_lead_min')::integer, 15),
      'max_per_slot', coalesce((v_ordering_settings ->> 'max_per_slot')::integer, 8),
      'paused_until', v_ordering_settings ->> 'pause_until',
      'code_expiry_min', coalesce((v_ordering_settings ->> 'code_expiry_min')::integer, 15)
    ),
    'server_time', now()
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.venue_public_state(uuid) TO anon, authenticated;

-- [15/16] create_venue_onboarding (vorige versie: 0027 l. 153 — nieuwe zaken krijgen lege tagline '')
CREATE OR REPLACE FUNCTION public.create_venue_onboarding(
  p_category_id uuid,
  p_name text,
  p_city text,
  p_kbo_number text DEFAULT NULL,
  p_is_starter boolean DEFAULT false,
  p_licence_note text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_public_email text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_whatsapp text DEFAULT NULL,
  p_primo_email text DEFAULT NULL,
  p_billing_email text DEFAULT NULL,
  p_legal_name text DEFAULT NULL,
  p_billing_address text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_user_email text;
  v_cat public.categories;
  v_name text := btrim(coalesce(p_name, ''));
  v_city text := btrim(coalesce(p_city, ''));
  v_kbo text := public.normalize_kbo(p_kbo_number);
  v_licence text := nullif(btrim(coalesce(p_licence_note, '')), '');
  v_idem_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_public_email text := nullif(lower(btrim(coalesce(p_public_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_whatsapp text := nullif(btrim(coalesce(p_whatsapp, '')), '');
  v_primo_email text := nullif(lower(btrim(coalesce(p_primo_email, ''))), '');
  v_billing_email text := nullif(lower(btrim(coalesce(p_billing_email, ''))), '');
  v_legal_name text := nullif(btrim(coalesce(p_legal_name, '')), '');
  v_billing_address text := nullif(btrim(coalesce(p_billing_address, '')), '');
  v_existing public.venues;
  v_base_slug text;
  v_slug text;
  v_suffix integer := 0;
  v_venue public.venues;
  v_draft_cfg jsonb;
  v_code char(6);
  v_attempt integer := 0;
  v_reminder_day integer;
  v_initial_look text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('create_venue_onboarding:' || v_uid::text, 0));

  IF v_idem_key IS NOT NULL THEN
    SELECT v.* INTO v_existing
    FROM public.venues v
    JOIN public.venue_staff vs ON vs.venue_id = v.id
    WHERE v.idempotency_key = v_idem_key
      AND vs.user_id = v_uid
      AND vs.active = true
    ORDER BY v.created_at ASC
    LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'id', v_existing.id,
        'slug', v_existing.slug,
        'name', v_existing.name,
        'primo_code', coalesce(btrim(v_existing.primo_code), ''),
        'business_type', v_existing.business_type,
        'status', v_existing.status,
        'existing', true
      );
    END IF;
  END IF;

  SELECT * INTO v_cat FROM public.categories WHERE id = p_category_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Category not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_cat.status <> 'live' THEN
    RAISE EXCEPTION 'Only live categories can start onboarding' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_name) < 2 OR char_length(v_city) < 2 THEN
    RAISE EXCEPTION 'Business name and city are required' USING ERRCODE = '22023';
  END IF;

  IF v_kbo IS NOT NULL AND NOT public.is_valid_kbo(v_kbo) THEN
    RAISE EXCEPTION 'Invalid KBO number' USING ERRCODE = '22023';
  END IF;

  IF v_public_email IS NOT NULL AND v_public_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Invalid public email' USING ERRCODE = '22023';
  END IF;

  IF v_primo_email IS NOT NULL AND v_primo_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Invalid Primo contact email' USING ERRCODE = '22023';
  END IF;

  IF v_billing_email IS NOT NULL AND v_billing_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Invalid billing email' USING ERRCODE = '22023';
  END IF;

  IF NOT public.is_valid_belgian_phone(v_phone) THEN
    RAISE EXCEPTION 'Invalid Belgian phone number' USING ERRCODE = '22023';
  END IF;

  IF NOT public.is_valid_belgian_phone(v_whatsapp) THEN
    RAISE EXCEPTION 'Invalid Belgian WhatsApp number' USING ERRCODE = '22023';
  END IF;

  SELECT nullif(lower(btrim(coalesce(u.email, ''))), '')
  INTO v_user_email
  FROM auth.users u
  WHERE u.id = v_uid;

  IF v_primo_email IS NULL THEN
    v_primo_email := v_user_email;
  END IF;

  SELECT v.* INTO v_existing
  FROM public.venues v
  JOIN public.venue_staff vs ON vs.venue_id = v.id
  WHERE vs.user_id = v_uid
    AND vs.role = 'owner'
    AND vs.active = true
    AND lower(btrim(v.name)) = lower(v_name)
    AND v.created_at >= now() - interval '24 hours'
  ORDER BY v.created_at ASC
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'id', v_existing.id,
      'slug', v_existing.slug,
      'name', v_existing.name,
      'primo_code', coalesce(btrim(v_existing.primo_code), ''),
      'business_type', v_existing.business_type,
      'status', v_existing.status,
      'existing', true
    );
  END IF;

  v_base_slug := lower(regexp_replace(v_name, '[^a-zA-Z0-9]+', '-', 'g'));
  v_base_slug := btrim(v_base_slug, '-');
  IF char_length(v_base_slug) < 2 THEN
    v_base_slug := v_cat.slug;
  END IF;
  v_slug := v_base_slug;

  WHILE EXISTS (SELECT 1 FROM public.venues WHERE slug = v_slug) LOOP
    v_suffix := v_suffix + 1;
    v_slug := v_base_slug || '-' || v_suffix::text;
  END LOOP;

  v_initial_look := CASE
    WHEN coalesce(v_cat.tone, 'normal') = 'sober' THEN
      CASE WHEN v_cat.look_slug = 'atelier' THEN 'atelier' ELSE 'sereen' END
    WHEN coalesce(p_is_starter, false) AND v_cat.starter_allowed THEN 'start'
    ELSE 'cartoon'
  END;

  v_draft_cfg := jsonb_build_object(
    'is_starter', coalesce(p_is_starter, false) AND v_cat.starter_allowed,
    'regulated', v_cat.regulated,
    'licence_note', v_licence,
    'preorder_default', v_cat.preorder_default,
    'extra_capabilities', to_jsonb(v_cat.extra_capabilities)
  );

  LOOP
    v_attempt := v_attempt + 1;
    IF v_attempt > 16 THEN
      RAISE EXCEPTION 'Could not allocate unique Primo-code' USING ERRCODE = 'P0001';
    END IF;

    v_code := public.allocate_unique_primo_code();

    BEGIN
      INSERT INTO public.venues (
        slug,
        name,
        category_id,
        business_type,
        look_slug,
        accent_color,
        tagline,
        draft_config,
        city,
        email,
        phone,
        whatsapp,
        kbo_number,
        kbo_status,
        tone,
        plan,
        status,
        is_demo,
        primo_code,
        idempotency_key
      )
      VALUES (
        v_slug,
        v_name,
        v_cat.id,
        v_cat.business_type,
        v_initial_look,
        v_cat.accent_color,
        '',
        v_draft_cfg,
        v_city,
        v_public_email,
        v_phone,
        v_whatsapp,
        v_kbo,
        'unverified',
        v_cat.tone,
        CASE WHEN coalesce(p_is_starter, false) AND v_cat.starter_allowed THEN 'start' ELSE 'basis' END,
        'draft',
        false,
        v_code,
        v_idem_key
      )
      RETURNING * INTO v_venue;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF v_idem_key IS NOT NULL THEN
        SELECT v.* INTO v_existing
        FROM public.venues v
        JOIN public.venue_staff vs ON vs.venue_id = v.id
        WHERE v.idempotency_key = v_idem_key
          AND vs.user_id = v_uid
          AND vs.active = true
        LIMIT 1;
        IF FOUND THEN
          RETURN jsonb_build_object(
            'id', v_existing.id,
            'slug', v_existing.slug,
            'name', v_existing.name,
            'primo_code', coalesce(btrim(v_existing.primo_code), ''),
            'business_type', v_existing.business_type,
            'status', v_existing.status,
            'existing', true
          );
        END IF;
      END IF;
      CONTINUE;
    END;
  END LOOP;

  INSERT INTO public.venue_staff (venue_id, user_id, role, active, display_name)
  VALUES (
    v_venue.id,
    v_uid,
    'owner',
    true,
    coalesce((SELECT display_name FROM public.profiles WHERE id = v_uid), '')
  );

  INSERT INTO public.venue_billing (
    venue_id,
    contact_email,
    billing_email,
    legal_name,
    billing_address
  )
  VALUES (
    v_venue.id,
    v_primo_email,
    v_billing_email,
    v_legal_name,
    v_billing_address
  )
  ON CONFLICT (venue_id) DO UPDATE
    SET contact_email = EXCLUDED.contact_email,
        billing_email = EXCLUDED.billing_email,
        legal_name = EXCLUDED.legal_name,
        billing_address = EXCLUDED.billing_address;

  IF v_kbo IS NULL THEN
    FOREACH v_reminder_day IN ARRAY ARRAY[21, 27, 30] LOOP
      PERFORM public.enqueue_notification(
        v_uid,
        NULL,
        v_venue.id,
        'trial.kbo_reminder',
        jsonb_build_object(
          'trial_day', v_reminder_day,
          'venue_slug', v_venue.slug,
          'venue_name', v_venue.name
        ),
        'in_app',
        v_venue.created_at + make_interval(days => v_reminder_day)
      );
    END LOOP;
  END IF;

  PERFORM public.write_audit_log(
    v_venue.id,
    'create_venue_onboarding',
    'venues',
    v_venue.id::text,
    jsonb_build_object(
      'category_slug', v_cat.slug,
      'business_type', v_cat.business_type,
      'look_slug', v_venue.look_slug,
      'primo_code', v_venue.primo_code,
      'is_starter', coalesce(p_is_starter, false),
      'kbo_filled', (v_kbo IS NOT NULL)
    )
  );

  RETURN jsonb_build_object(
    'id', v_venue.id,
    'slug', v_venue.slug,
    'name', v_venue.name,
    'primo_code', coalesce(btrim(v_venue.primo_code), ''),
    'business_type', v_venue.business_type,
    'status', v_venue.status,
    'kbo_filled', (v_kbo IS NOT NULL),
    'existing', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_venue_onboarding(
  uuid, text, text, text, boolean, text, text, text, text, text, text, text, text, text
) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_venue_onboarding(
  uuid, text, text, text, boolean, text, text, text, text, text, text, text, text, text
) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_venue_onboarding(
  uuid, text, text, text, boolean, text, text, text, text, text, text, text, text, text
) TO authenticated;

-- [16/16] get_venue_business_details & update_venue_business_details (vorige versie: 0026 l. 564 & 625)
CREATE OR REPLACE FUNCTION public.get_venue_business_details(p_venue_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_billing public.venue_billing;
  v_can_view_billing boolean;
  v_fallback_email text;
BEGIN
  IF NOT (public.is_venue_member(p_venue_id) OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  v_can_view_billing := public.is_venue_owner(p_venue_id) OR public.is_platform_admin();

  IF v_can_view_billing THEN
    SELECT * INTO v_billing FROM public.venue_billing WHERE venue_id = p_venue_id;
    IF v_billing.contact_email IS NULL THEN
      SELECT nullif(lower(btrim(coalesce(u.email, ''))), '')
      INTO v_fallback_email
      FROM auth.users u
      WHERE u.id = auth.uid();
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'venue_id', v_venue.id,
    'tagline', coalesce(v_venue.tagline, ''),
    'public_email', v_venue.email,
    'phone', v_venue.phone,
    'whatsapp', v_venue.whatsapp,
    'address', v_venue.address,
    'postcode', v_venue.postcode,
    'city', v_venue.city,
    'kbo_number', v_venue.kbo_number,
    'kbo_status', v_venue.kbo_status,
    'pilot_status', v_venue.pilot_status,
    'plan', v_venue.plan,
    'is_demo', v_venue.is_demo,
    'created_at', v_venue.created_at,
    'can_view_billing', v_can_view_billing,
    'primo_email', CASE WHEN v_can_view_billing THEN coalesce(v_billing.contact_email, v_fallback_email) ELSE NULL END,
    'billing_email', CASE WHEN v_can_view_billing THEN v_billing.billing_email ELSE NULL END,
    'legal_name', CASE WHEN v_can_view_billing THEN v_billing.legal_name ELSE NULL END,
    'billing_address', CASE WHEN v_can_view_billing THEN v_billing.billing_address ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_venue_business_details(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_venue_business_details(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_venue_business_details(uuid) TO authenticated;

DROP FUNCTION IF EXISTS public.update_venue_business_details(
  uuid, text, text, text, text, text, text, text, text, text, text, text, boolean
);

CREATE OR REPLACE FUNCTION public.update_venue_business_details(
  p_venue_id uuid,
  p_public_email text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_whatsapp text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_postcode text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_kbo_number text DEFAULT NULL,
  p_primo_email text DEFAULT NULL,
  p_billing_email text DEFAULT NULL,
  p_legal_name text DEFAULT NULL,
  p_billing_address text DEFAULT NULL,
  p_update_billing boolean DEFAULT false,
  p_tagline text DEFAULT NULL,
  p_update_tagline boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_billing public.venue_billing;
  v_public_email text := nullif(lower(btrim(coalesce(p_public_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_whatsapp text := nullif(btrim(coalesce(p_whatsapp, '')), '');
  v_address text := nullif(btrim(coalesce(p_address, '')), '');
  v_postcode text := nullif(btrim(coalesce(p_postcode, '')), '');
  v_city text := nullif(btrim(coalesce(p_city, '')), '');
  v_tagline text := left(btrim(coalesce(p_tagline, '')), 80);
  v_new_kbo text := public.normalize_kbo(p_kbo_number);
  v_primo_email text := nullif(lower(btrim(coalesce(p_primo_email, ''))), '');
  v_billing_email text := nullif(lower(btrim(coalesce(p_billing_email, ''))), '');
  v_legal_name text := nullif(btrim(coalesce(p_legal_name, '')), '');
  v_billing_address text := nullif(btrim(coalesce(p_billing_address, '')), '');
  v_kbo_changed boolean := false;
  v_billing_changed boolean := false;
  v_final_kbo text;
BEGIN
  IF NOT (public.is_venue_owner(p_venue_id) OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_billing FROM public.venue_billing WHERE venue_id = p_venue_id;

  IF p_update_billing THEN
    v_kbo_changed := v_new_kbo IS DISTINCT FROM v_venue.kbo_number;
    v_billing_changed :=
      v_primo_email IS DISTINCT FROM v_billing.contact_email
      OR v_billing_email IS DISTINCT FROM v_billing.billing_email
      OR v_legal_name IS DISTINCT FROM v_billing.legal_name
      OR v_billing_address IS DISTINCT FROM v_billing.billing_address;
  END IF;

  IF v_kbo_changed OR v_billing_changed THEN
    IF NOT (public.is_venue_owner_aal2(p_venue_id) OR public.is_platform_admin()) THEN
      RAISE EXCEPTION 'Owner with 2FA (aal2) required' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_public_email IS NOT NULL AND v_public_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Invalid public email' USING ERRCODE = '22023';
  END IF;

  IF NOT public.is_valid_belgian_phone(v_phone) THEN
    RAISE EXCEPTION 'Invalid Belgian phone number' USING ERRCODE = '22023';
  END IF;

  IF NOT public.is_valid_belgian_phone(v_whatsapp) THEN
    RAISE EXCEPTION 'Invalid Belgian WhatsApp number' USING ERRCODE = '22023';
  END IF;

  IF p_update_billing THEN
    IF v_new_kbo IS NOT NULL AND NOT public.is_valid_kbo(v_new_kbo) THEN
      RAISE EXCEPTION 'Invalid KBO number' USING ERRCODE = '22023';
    END IF;

    IF v_primo_email IS NOT NULL AND v_primo_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
      RAISE EXCEPTION 'Invalid Primo contact email' USING ERRCODE = '22023';
    END IF;

    IF v_billing_email IS NOT NULL AND v_billing_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
      RAISE EXCEPTION 'Invalid billing email' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_final_kbo := CASE WHEN p_update_billing THEN v_new_kbo ELSE v_venue.kbo_number END;

  UPDATE public.venues
  SET
    tagline = CASE WHEN p_update_tagline THEN v_tagline ELSE v_venue.tagline END,
    email = v_public_email,
    phone = v_phone,
    whatsapp = v_whatsapp,
    address = v_address,
    postcode = v_postcode,
    city = coalesce(v_city, v_venue.city),
    kbo_number = v_final_kbo,
    kbo_status = CASE WHEN v_kbo_changed THEN 'unverified' ELSE v_venue.kbo_status END
  WHERE id = p_venue_id;

  IF p_update_billing AND (v_billing_changed OR v_billing.venue_id IS NULL) THEN
    INSERT INTO public.venue_billing (
      venue_id,
      contact_email,
      billing_email,
      legal_name,
      billing_address
    )
    VALUES (
      p_venue_id,
      v_primo_email,
      v_billing_email,
      v_legal_name,
      v_billing_address
    )
    ON CONFLICT (venue_id) DO UPDATE
      SET contact_email = EXCLUDED.contact_email,
          billing_email = EXCLUDED.billing_email,
          legal_name = EXCLUDED.legal_name,
          billing_address = EXCLUDED.billing_address;
  END IF;

  IF v_final_kbo IS NOT NULL THEN
    DELETE FROM public.notifications
    WHERE venue_id = p_venue_id
      AND template = 'trial.kbo_reminder'
      AND status = 'queued';
  END IF;

  PERFORM public.emit_venue_event(p_venue_id, 'page', p_venue_id::text, 'updated');

  PERFORM public.write_audit_log(
    p_venue_id,
    'update_venue_business_details',
    'venues',
    p_venue_id::text,
    jsonb_build_object(
      'kbo_changed', v_kbo_changed,
      'billing_changed', v_billing_changed,
      'tagline_updated', p_update_tagline,
      'kbo_filled', (v_final_kbo IS NOT NULL)
    )
  );

  RETURN public.get_venue_business_details(p_venue_id);
END;
$$;

REVOKE ALL ON FUNCTION public.update_venue_business_details(
  uuid, text, text, text, text, text, text, text, text, text, text, text, boolean, text, boolean
) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_venue_business_details(
  uuid, text, text, text, text, text, text, text, text, text, text, text, boolean, text, boolean
) FROM anon;
GRANT EXECUTE ON FUNCTION public.update_venue_business_details(
  uuid, text, text, text, text, text, text, text, text, text, text, text, boolean, text, boolean
) TO authenticated;
