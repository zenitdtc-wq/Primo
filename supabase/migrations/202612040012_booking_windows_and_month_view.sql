-- Phase 04b — Booking window per kind (14–365 days) + "Kies een datum" day_availability RPC (§5.0)
-- Strictly additive migration (never edits 0001–0011).

-- ---------------------------------------------------------------------------
-- 1. venue_booking_windows table + RLS + audit_log trigger
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.venue_booking_windows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  kind text NULL CHECK (
    kind IS NULL OR kind IN (
      'table',
      'group',
      'event',
      'appointment',
      'session',
      'home',
      'rental',
      'multi_day',
      'quote_visit',
      'model_slot'
    )
  ),
  max_days_ahead integer NOT NULL CHECK (max_days_ahead IN (14, 30, 90, 180, 365)),
  min_lead_minutes integer NOT NULL DEFAULT 0 CHECK (min_lead_minutes >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_venue_booking_windows_venue_kind UNIQUE (venue_id, kind)
);

-- Enforce a single venue-wide default row (kind IS NULL) per venue across all Postgres versions
CREATE UNIQUE INDEX IF NOT EXISTS uq_venue_booking_windows_default
  ON public.venue_booking_windows (venue_id)
  WHERE kind IS NULL;

CREATE INDEX IF NOT EXISTS idx_venue_booking_windows_venue
  ON public.venue_booking_windows (venue_id);

DROP TRIGGER IF EXISTS trg_touch_venue_booking_windows_updated_at ON public.venue_booking_windows;
CREATE TRIGGER trg_touch_venue_booking_windows_updated_at
  BEFORE UPDATE ON public.venue_booking_windows
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.venue_booking_windows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_booking_windows FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS venue_booking_windows_select ON public.venue_booking_windows;
CREATE POLICY venue_booking_windows_select
  ON public.venue_booking_windows
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.venues v
      WHERE v.id = venue_id
        AND (v.status = 'published' OR public.is_venue_member(v.id))
    )
  );

DROP POLICY IF EXISTS venue_booking_windows_insert ON public.venue_booking_windows;
CREATE POLICY venue_booking_windows_insert
  ON public.venue_booking_windows
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_venue_editor(venue_id));

DROP POLICY IF EXISTS venue_booking_windows_update ON public.venue_booking_windows;
CREATE POLICY venue_booking_windows_update
  ON public.venue_booking_windows
  FOR UPDATE
  TO authenticated
  USING (public.is_venue_editor(venue_id))
  WITH CHECK (public.is_venue_editor(venue_id));

DROP POLICY IF EXISTS venue_booking_windows_delete ON public.venue_booking_windows;
CREATE POLICY venue_booking_windows_delete
  ON public.venue_booking_windows
  FOR DELETE
  TO authenticated
  USING (public.is_venue_editor(venue_id));

CREATE OR REPLACE FUNCTION public.audit_venue_booking_windows()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.venue_booking_windows;
BEGIN
  v_row := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  PERFORM public.write_audit_log(
    v_row.venue_id,
    'venue_booking_windows_' || lower(TG_OP),
    'venue_booking_windows',
    v_row.id::text,
    jsonb_build_object(
      'kind', v_row.kind,
      'max_days_ahead', v_row.max_days_ahead,
      'min_lead_minutes', v_row.min_lead_minutes
    )
  );
  RETURN v_row;
END;
$$;

DROP TRIGGER IF EXISTS trg_venue_booking_windows_audit ON public.venue_booking_windows;
CREATE TRIGGER trg_venue_booking_windows_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.venue_booking_windows
  FOR EACH ROW EXECUTE FUNCTION public.audit_venue_booking_windows();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'venue_booking_windows'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.venue_booking_windows;
    END IF;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Kind normalization + booking_window_for(venue_id, kind) (§5.0)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_booking_window_kind(p_kind text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE lower(btrim(coalesce(p_kind, '')))
    WHEN 'table' THEN 'table'
    WHEN 'tafel' THEN 'table'
    WHEN 'group' THEN 'group'
    WHEN 'groep' THEN 'group'
    WHEN 'groep_feest' THEN 'group'
    WHEN 'groep of feest' THEN 'group'
    WHEN 'feest' THEN 'group'
    WHEN 'event' THEN 'event'
    WHEN 'evenement' THEN 'event'
    WHEN 'appointment' THEN 'appointment'
    WHEN 'afspraak' THEN 'appointment'
    WHEN 'session' THEN 'session'
    WHEN 'sessie' THEN 'session'
    WHEN 'les' THEN 'session'
    WHEN 'home' THEN 'home'
    WHEN 'aan_huis' THEN 'home'
    WHEN 'aan huis' THEN 'home'
    WHEN 'rental' THEN 'rental'
    WHEN 'huren' THEN 'rental'
    WHEN 'multi_day' THEN 'multi_day'
    WHEN 'meerdaags' THEN 'multi_day'
    WHEN 'meerdere dagen' THEN 'multi_day'
    WHEN 'quote_visit' THEN 'quote_visit'
    WHEN 'visit' THEN 'quote_visit'
    WHEN 'offerte-bezoek' THEN 'quote_visit'
    WHEN 'offerte_bezoek' THEN 'quote_visit'
    WHEN 'offerte' THEN 'quote_visit'
    WHEN 'model_slot' THEN 'model_slot'
    WHEN 'modelplek' THEN 'model_slot'
    ELSE NULL
  END;
$$;

CREATE OR REPLACE FUNCTION public.booking_window_for(
  p_venue_id uuid,
  p_kind text
)
RETURNS TABLE (
  max_days_ahead integer,
  min_lead_minutes integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_norm text := public.normalize_booking_window_kind(p_kind);
  v_override public.venue_booking_windows;
  v_default public.venue_booking_windows;
  v_settings_lead integer;
  v_spec_days integer;
BEGIN
  -- 1. Kind-specific override
  IF v_norm IS NOT NULL THEN
    SELECT * INTO v_override
    FROM public.venue_booking_windows w
    WHERE w.venue_id = p_venue_id
      AND w.kind = v_norm
    LIMIT 1;

    IF FOUND THEN
      max_days_ahead := v_override.max_days_ahead;
      min_lead_minutes := v_override.min_lead_minutes;
      RETURN NEXT;
      RETURN;
    END IF;
  END IF;

  -- 2. Venue-wide default (kind IS NULL)
  SELECT * INTO v_default
  FROM public.venue_booking_windows w
  WHERE w.venue_id = p_venue_id
    AND w.kind IS NULL
  LIMIT 1;

  IF FOUND THEN
    max_days_ahead := v_default.max_days_ahead;
    min_lead_minutes := v_default.min_lead_minutes;
    RETURN NEXT;
    RETURN;
  END IF;

  -- 3. Spec defaults (§5.0)
  v_spec_days := CASE v_norm
    WHEN 'table' THEN 30
    WHEN 'group' THEN 365
    WHEN 'event' THEN 180
    WHEN 'appointment' THEN 60
    WHEN 'session' THEN 90
    WHEN 'home' THEN 90
    WHEN 'rental' THEN 180
    WHEN 'multi_day' THEN 365
    WHEN 'quote_visit' THEN 60
    WHEN 'model_slot' THEN 60
    ELSE 30
  END;

  SELECT greatest(0, coalesce((vs.booking ->> 'lead_time_min')::integer, 0))
  INTO v_settings_lead
  FROM public.venue_settings vs
  WHERE vs.venue_id = p_venue_id;

  max_days_ahead := v_spec_days;
  min_lead_minutes := coalesce(v_settings_lead, 0);
  RETURN NEXT;
END;
$$;

GRANT EXECUTE ON FUNCTION public.normalize_booking_window_kind(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.booking_window_for(uuid, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Owner RPCs to manage venue_booking_windows + updated save_venue_booking_settings
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_venue_booking_window(
  p_venue_id uuid,
  p_kind text,
  p_max_days_ahead integer,
  p_min_lead_minutes integer DEFAULT 0
)
RETURNS public.venue_booking_windows
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_norm text;
  v_row public.venue_booking_windows;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_max_days_ahead IS NULL OR p_max_days_ahead NOT IN (14, 30, 90, 180, 365) THEN
    RAISE EXCEPTION 'max_days_ahead must be one of 14, 30, 90, 180, 365' USING ERRCODE = '22023';
  END IF;

  IF p_min_lead_minutes IS NULL OR p_min_lead_minutes < 0 THEN
    RAISE EXCEPTION 'min_lead_minutes must be >= 0' USING ERRCODE = '22023';
  END IF;

  IF p_kind IS NULL OR btrim(p_kind) = '' THEN
    v_norm := NULL;
  ELSE
    v_norm := public.normalize_booking_window_kind(p_kind);
    IF v_norm IS NULL THEN
      RAISE EXCEPTION 'Invalid booking kind' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_norm IS NULL THEN
    UPDATE public.venue_booking_windows
    SET max_days_ahead = p_max_days_ahead,
        min_lead_minutes = p_min_lead_minutes,
        updated_at = now()
    WHERE venue_id = p_venue_id
      AND kind IS NULL
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      INSERT INTO public.venue_booking_windows (venue_id, kind, max_days_ahead, min_lead_minutes)
      VALUES (p_venue_id, NULL, p_max_days_ahead, p_min_lead_minutes)
      RETURNING * INTO v_row;
    END IF;
  ELSE
    INSERT INTO public.venue_booking_windows (venue_id, kind, max_days_ahead, min_lead_minutes)
    VALUES (p_venue_id, v_norm, p_max_days_ahead, p_min_lead_minutes)
    ON CONFLICT (venue_id, kind) DO UPDATE
      SET max_days_ahead = EXCLUDED.max_days_ahead,
          min_lead_minutes = EXCLUDED.min_lead_minutes,
          updated_at = now()
    RETURNING * INTO v_row;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_venue_booking_window(
  p_venue_id uuid,
  p_kind text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_norm text;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_kind IS NULL OR btrim(p_kind) = '' THEN
    DELETE FROM public.venue_booking_windows
    WHERE venue_id = p_venue_id AND kind IS NULL;
  ELSE
    v_norm := public.normalize_booking_window_kind(p_kind);
    IF v_norm IS NULL THEN
      RAISE EXCEPTION 'Invalid booking kind' USING ERRCODE = '22023';
    END IF;
    DELETE FROM public.venue_booking_windows
    WHERE venue_id = p_venue_id AND kind = v_norm;
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_venue_booking_window(uuid, text, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_venue_booking_window(uuid, text) TO authenticated;

-- Upgrade save_venue_booking_settings() to allow 14/30/90/180/365 and sync venue default row
CREATE OR REPLACE FUNCTION public.save_venue_booking_settings(
  p_venue_id uuid,
  p_booking jsonb
)
RETURNS public.venue_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.venue_settings;
  v_merged jsonb;
  v_window integer;
  v_lead integer;
  v_cancel integer;
  v_max_party integer;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_booking IS NULL OR jsonb_typeof(p_booking) <> 'object' THEN
    RAISE EXCEPTION 'Settings must be a JSON object' USING ERRCODE = '22023';
  END IF;

  v_window := coalesce((p_booking ->> 'booking_window_days')::integer, 30);
  IF v_window NOT IN (14, 30, 90, 180, 365) THEN
    v_window := CASE
      WHEN v_window <= 14 THEN 14
      WHEN v_window <= 30 THEN 30
      WHEN v_window <= 90 THEN 90
      WHEN v_window <= 180 THEN 180
      ELSE 365
    END;
  END IF;

  v_lead := greatest(0, coalesce((p_booking ->> 'lead_time_min')::integer, 0));

  v_cancel := coalesce((p_booking ->> 'free_cancel_hours')::integer, 24);
  IF v_cancel NOT IN (2, 24, 48) THEN
    v_cancel := greatest(0, least(168, v_cancel));
  END IF;

  v_max_party := greatest(1, least(50, coalesce((p_booking ->> 'max_party_size')::integer, 8)));

  v_merged := p_booking || jsonb_build_object(
    'booking_window_days', v_window,
    'lead_time_min', v_lead,
    'free_cancel_hours', v_cancel,
    'max_party_size', v_max_party,
    'deposit_enabled', false
  );

  INSERT INTO public.venue_settings (venue_id, booking)
  VALUES (p_venue_id, v_merged)
  ON CONFLICT (venue_id) DO UPDATE
    SET booking = public.venue_settings.booking || EXCLUDED.booking,
        updated_at = now()
  RETURNING * INTO v_row;

  -- Keep venue-wide default row in venue_booking_windows in sync
  PERFORM public.save_venue_booking_window(p_venue_id, NULL, v_window, v_lead);

  PERFORM public.write_audit_log(
    p_venue_id,
    'save_venue_booking_settings',
    'venue_settings',
    p_venue_id::text,
    jsonb_build_object(
      'booking_window_days', v_window,
      'lead_time_min', v_lead,
      'free_cancel_hours', v_cancel
    )
  );

  RETURN v_row;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Upgrade available_slots_at() & available_slots() to enforce booking_window_for()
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

  -- Enforce booking window [today, today + max_days_ahead] in Europe/Brussels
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
    IF EXISTS (
      SELECT 1 FROM public.closures c
      WHERE c.venue_id = p_venue_id
        AND v_day BETWEEN c.date_from AND c.date_to
    ) THEN
      v_day := v_day + 1;
      CONTINUE;
    END IF;

    v_dow := EXTRACT(DOW FROM v_day)::smallint;

    FOR v_win IN
      SELECT oh.opens, oh.closes
      FROM public.opening_hours oh
      WHERE oh.venue_id = p_venue_id
        AND oh.weekday = v_dow
      ORDER BY oh.opens
    LOOP
      v_win_start := public.local_date_time_to_tz(v_day, v_win.opens, v_tz);
      v_win_end := public.local_date_time_to_tz(v_day, v_win.closes, v_tz);

      IF v_win_end <= v_win_start THEN
        CONTINUE;
      END IF;

      v_cursor := v_win_start;
      WHILE v_cursor + make_interval(mins => v_duration_min) <= v_win_end LOOP
        v_cand_end := v_cursor + make_interval(mins => v_duration_min);
        v_cand_eff_end := v_cand_end + make_interval(mins => v_buffer_min);

        -- Enforce minimum lead time (refuse slots before now + min_lead_minutes)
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

-- ---------------------------------------------------------------------------
-- 5. Upgrade day_slots_with_status() to respect booking_window_for()
-- ---------------------------------------------------------------------------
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

  -- Refuse days outside the venue/kind booking window
  IF p_date IS NULL OR p_date < v_today OR p_date > v_today + v_window_days THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.closures c
    WHERE c.venue_id = p_venue_id AND p_date BETWEEN c.date_from AND c.date_to
  ) THEN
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

  v_dow := EXTRACT(DOW FROM p_date)::smallint;

  FOR v_win IN
    SELECT oh.opens, oh.closes
    FROM public.opening_hours oh
    WHERE oh.venue_id = p_venue_id AND oh.weekday = v_dow
    ORDER BY oh.opens
  LOOP
    v_win_start := public.local_date_time_to_tz(p_date, v_win.opens, v_tz);
    v_win_end := public.local_date_time_to_tz(p_date, v_win.closes, v_tz);
    IF v_win_end <= v_win_start THEN
      CONTINUE;
    END IF;

    v_cursor := v_win_start;
    WHILE v_cursor + make_interval(mins => v_duration_min) <= v_win_end LOOP
      v_cand_end := v_cursor + make_interval(mins => v_duration_min);
      v_cand_eff_end := v_cand_end + make_interval(mins => v_buffer_min);
      v_local_hour := EXTRACT(HOUR FROM (v_cursor AT TIME ZONE v_tz))::integer;

      IF p_service_id IS NOT NULL OR v_venue.business_type = 'appointment' THEN
        day_part := CASE
          WHEN v_local_hour < 12 THEN 'morning'
          WHEN v_local_hour < 17 THEN 'afternoon'
          ELSE 'evening'
        END;
      ELSE
        day_part := CASE
          WHEN v_local_hour < 16 THEN 'lunch'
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

-- Keep 6-arg overload wrapper for backwards compatibility with existing callers
DROP FUNCTION IF EXISTS public.day_slots_with_status(uuid, date, uuid, integer, uuid, text);
GRANT EXECUTE ON FUNCTION public.day_slots_with_status(uuid, date, uuid, integer, uuid, text, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. RPC day_availability(venue_id, kind, from, to) — max 42 days, 1 call/month (§5.0)
-- ---------------------------------------------------------------------------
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
  v_dow smallint;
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

    -- 1. Outside booking window (past or beyond today + max_days_ahead)
    IF v_d < v_today OR v_d > v_max_date THEN
      status := 'outside_window';
      total_slots := 0;
      free_slots := 0;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- 2. Closed day or closure date range
    v_dow := EXTRACT(DOW FROM v_d)::smallint;
    v_closed := EXISTS (
      SELECT 1 FROM public.closures c
      WHERE c.venue_id = p_venue_id AND v_d BETWEEN c.date_from AND c.date_to
    ) OR NOT EXISTS (
      SELECT 1 FROM public.opening_hours oh
      WHERE oh.venue_id = p_venue_id AND oh.weekday = v_dow
    );

    IF v_closed THEN
      status := 'closed';
      total_slots := 0;
      free_slots := 0;
      RETURN NEXT;
      CONTINUE;
    END IF;

    -- 3. Non-slot-grid / request / multi-day kinds check opening hours + lead time
    IF v_norm_kind IN ('group', 'event', 'rental', 'multi_day', 'quote_visit') THEN
      SELECT EXISTS (
        SELECT 1 FROM public.opening_hours oh
        WHERE oh.venue_id = p_venue_id
          AND oh.weekday = v_dow
          AND public.local_date_time_to_tz(v_d, oh.closes, v_tz) > v_now + make_interval(mins => v_lead_min)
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

    -- 4. Slot-based kinds compute exact free vs total non-past slots
    SELECT
      count(*) FILTER (WHERE s.slot_status <> 'past')::integer,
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

-- ---------------------------------------------------------------------------
-- 7. Update available_days_summary() & first_available_slot() to use booking_window_for()
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.available_days_summary(
  p_venue_id uuid,
  p_date_from date DEFAULT (now() AT TIME ZONE 'Europe/Brussels')::date,
  p_days integer DEFAULT 14,
  p_service_id uuid DEFAULT NULL,
  p_party_size integer DEFAULT 1,
  p_staff_id uuid DEFAULT NULL,
  p_location text DEFAULT NULL,
  p_kind text DEFAULT NULL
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
  v_tz text;
  v_today date;
  v_start date;
  v_days integer;
  v_effective_kind text;
  v_window integer;
  v_rec record;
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

  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_today := (now() AT TIME ZONE v_tz)::date;
  v_effective_kind := coalesce(
    public.normalize_booking_window_kind(p_kind),
    CASE
      WHEN p_location = 'at_customer' THEN 'home'
      WHEN p_service_id IS NOT NULL OR v_venue.business_type = 'appointment' THEN 'appointment'
      ELSE 'table'
    END
  );

  SELECT bw.max_days_ahead INTO v_window
  FROM public.booking_window_for(p_venue_id, v_effective_kind) bw;

  v_window := greatest(1, least(365, coalesce(v_window, 30)));
  v_start := greatest(coalesce(p_date_from, v_today), v_today);
  v_days := greatest(1, least(42, least(v_window, coalesce(p_days, 14))));

  FOR v_rec IN
    SELECT * FROM public.day_availability(
      p_venue_id,
      v_effective_kind,
      v_start,
      v_start + (v_days - 1),
      p_service_id,
      p_party_size,
      p_staff_id,
      p_location
    )
  LOOP
    day := v_rec."date";
    is_closed := (v_rec.status IN ('closed', 'outside_window'));
    total_slots := v_rec.total_slots;
    free_slots := v_rec.free_slots;

    IF v_rec.status IN ('closed', 'outside_window') THEN
      availability_tier := 'closed';
    ELSIF v_rec.status = 'full' THEN
      availability_tier := 'full';
    ELSIF v_rec.status = 'busy' THEN
      v_ratio := CASE WHEN total_slots > 0 THEN free_slots::numeric / total_slots::numeric ELSE 0 END;
      IF v_ratio <= 0.25 OR free_slots <= 2 THEN
        availability_tier := 'almost_full';
      ELSE
        availability_tier := 'busy';
      END IF;
    ELSE
      availability_tier := 'plenty';
    END IF;

    RETURN NEXT;
  END LOOP;
END;
$$;

DROP FUNCTION IF EXISTS public.available_days_summary(uuid, date, integer, uuid, integer, uuid, text);
GRANT EXECUTE ON FUNCTION public.available_days_summary(uuid, date, integer, uuid, integer, uuid, text, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.first_available_slot(
  p_venue_id uuid,
  p_service_id uuid DEFAULT NULL,
  p_party_size integer DEFAULT 1,
  p_staff_id uuid DEFAULT NULL,
  p_location text DEFAULT NULL,
  p_kind text DEFAULT NULL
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
  v_tz text;
  v_today date;
  v_effective_kind text;
  v_window integer;
  v_chunk_start date;
  v_chunk_end date;
  v_max_date date;
  v_rec record;
BEGIN
  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;
  IF NOT FOUND THEN RETURN; END IF;

  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_today := (now() AT TIME ZONE v_tz)::date;
  v_effective_kind := coalesce(
    public.normalize_booking_window_kind(p_kind),
    CASE
      WHEN p_location = 'at_customer' THEN 'home'
      WHEN p_service_id IS NOT NULL OR v_venue.business_type = 'appointment' THEN 'appointment'
      ELSE 'table'
    END
  );

  SELECT bw.max_days_ahead INTO v_window
  FROM public.booking_window_for(p_venue_id, v_effective_kind) bw;

  v_window := greatest(1, least(365, coalesce(v_window, 30)));
  v_max_date := v_today + v_window;
  v_chunk_start := v_today;

  -- Search in 14-day chunks so 365-day windows still return immediately on the first free slot
  WHILE v_chunk_start <= v_max_date LOOP
    v_chunk_end := least(v_max_date, v_chunk_start + 13);

    SELECT
      (s.slot_start AT TIME ZONE v_tz)::date AS slot_date,
      s.slot_start,
      s.slot_end,
      s.recommended_staff_id,
      s.recommended_resource_id,
      s.remaining_capacity
    INTO v_rec
    FROM public.available_slots(
      p_venue_id,
      p_service_id,
      v_chunk_start,
      v_chunk_end,
      p_party_size,
      p_staff_id,
      p_location,
      NULL,
      NULL
    ) s
    ORDER BY s.slot_start ASC
    LIMIT 1;

    IF FOUND THEN
      slot_date := v_rec.slot_date;
      slot_start := v_rec.slot_start;
      slot_end := v_rec.slot_end;
      recommended_staff_id := v_rec.recommended_staff_id;
      recommended_resource_id := v_rec.recommended_resource_id;
      remaining_capacity := v_rec.remaining_capacity;
      RETURN NEXT;
      RETURN;
    END IF;

    v_chunk_start := v_chunk_end + 1;
  END LOOP;
END;
$$;

DROP FUNCTION IF EXISTS public.first_available_slot(uuid, uuid, integer, uuid, text);
GRANT EXECUTE ON FUNCTION public.first_available_slot(uuid, uuid, integer, uuid, text, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8. Upgrade create_booking() & reschedule_booking() to enforce booking_window_for()
-- ---------------------------------------------------------------------------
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
