-- Phase 03 — Gedeelde kern: strict deny-by-default RLS on all 7 new tables
-- and SECURITY DEFINER CRUD RPCs for services, resources, opening hours,
-- closures, staff availability/absences, and customer addresses.
-- Spec references: PRIMO_SPEC.md §1, §3.2, §3.3, §3.4, §3.8.

-- ---------------------------------------------------------------------------
-- 1. Enable and force RLS on every Phase 03 table (deny by default).
-- ---------------------------------------------------------------------------
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services FORCE ROW LEVEL SECURITY;

ALTER TABLE public.resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resources FORCE ROW LEVEL SECURITY;

ALTER TABLE public.opening_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opening_hours FORCE ROW LEVEL SECURITY;

ALTER TABLE public.closures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.closures FORCE ROW LEVEL SECURITY;

ALTER TABLE public.staff_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_availability FORCE ROW LEVEL SECURITY;

ALTER TABLE public.staff_absences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_absences FORCE ROW LEVEL SECURITY;

ALTER TABLE public.customer_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_addresses FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 2. Role helper: venue editor (owner or staff, excludes read-only viewer).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_venue_editor(p_venue_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.venue_staff vs
    WHERE vs.venue_id = p_venue_id
      AND vs.user_id = auth.uid()
      AND vs.role IN ('owner', 'staff')
      AND vs.active = true
  );
$$;

-- ---------------------------------------------------------------------------
-- 3. RLS Policies (strict multi-tenant isolation, writes via RPCs only).
-- ---------------------------------------------------------------------------

-- services: public reads active rows of published venues; staff reads all rows of own venue.
CREATE POLICY services_select_published ON public.services
  FOR SELECT TO anon, authenticated
  USING (
    active = true
    AND EXISTS (
      SELECT 1 FROM public.venues v
      WHERE v.id = services.venue_id AND v.status = 'published'
    )
  );

CREATE POLICY services_select_staff ON public.services
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- resources: public reads active rows of published venues; staff reads all rows of own venue.
CREATE POLICY resources_select_published ON public.resources
  FOR SELECT TO anon, authenticated
  USING (
    active = true
    AND EXISTS (
      SELECT 1 FROM public.venues v
      WHERE v.id = resources.venue_id AND v.status = 'published'
    )
  );

CREATE POLICY resources_select_staff ON public.resources
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- opening_hours: public for published venues; staff for own venue.
CREATE POLICY opening_hours_select_published ON public.opening_hours
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.venues v
      WHERE v.id = opening_hours.venue_id AND v.status = 'published'
    )
  );

CREATE POLICY opening_hours_select_staff ON public.opening_hours
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- closures: public for published venues; staff for own venue.
CREATE POLICY closures_select_published ON public.closures
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.venues v
      WHERE v.id = closures.venue_id AND v.status = 'published'
    )
  );

CREATE POLICY closures_select_staff ON public.closures
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- staff_availability: venue staff of that venue only (customers use available_slots RPC).
CREATE POLICY staff_availability_select_staff ON public.staff_availability
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- staff_absences: venue staff of that venue only (contains private absence reasons).
CREATE POLICY staff_absences_select_staff ON public.staff_absences
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- customer_addresses: own addresses only, plus venue staff ONLY when linked to a booking at their venue.
CREATE POLICY customer_addresses_select_own ON public.customer_addresses
  FOR SELECT TO authenticated
  USING (customer_id = auth.uid());

CREATE POLICY customer_addresses_select_booking_venue ON public.customer_addresses
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.bookings b
      WHERE b.address_id = customer_addresses.id
        AND b.status NOT IN ('cancelled', 'skipped')
        AND public.is_venue_member(b.venue_id)
    )
  );

-- ---------------------------------------------------------------------------
-- 4. SECURITY DEFINER CRUD RPCs for Phase 03 tables
-- ---------------------------------------------------------------------------

-- Services
CREATE OR REPLACE FUNCTION public.save_service(
  p_venue_id uuid,
  p_id uuid DEFAULT NULL,
  p_name text DEFAULT '',
  p_description text DEFAULT '',
  p_duration_min integer DEFAULT 30,
  p_buffer_min integer DEFAULT 0,
  p_price_cents integer DEFAULT 0,
  p_price_from boolean DEFAULT false,
  p_staff_ids uuid[] DEFAULT NULL,
  p_resource_type text DEFAULT NULL,
  p_location_mode text DEFAULT 'at_venue',
  p_active boolean DEFAULT true,
  p_sort_order integer DEFAULT 0,
  p_extra_fields_schema jsonb DEFAULT '{}'::jsonb
)
RETURNS public.services
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.services;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.services (
      venue_id, name, description, duration_min, buffer_min, price_cents, price_from,
      staff_ids, resource_type, location_mode, active, sort_order, extra_fields_schema
    )
    VALUES (
      p_venue_id, btrim(p_name), coalesce(p_description, ''), p_duration_min, p_buffer_min,
      p_price_cents, coalesce(p_price_from, false), p_staff_ids, p_resource_type,
      coalesce(p_location_mode, 'at_venue'), coalesce(p_active, true), coalesce(p_sort_order, 0),
      coalesce(p_extra_fields_schema, '{}'::jsonb)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.services
    SET
      name = btrim(p_name),
      description = coalesce(p_description, ''),
      duration_min = p_duration_min,
      buffer_min = p_buffer_min,
      price_cents = p_price_cents,
      price_from = coalesce(p_price_from, false),
      staff_ids = p_staff_ids,
      resource_type = p_resource_type,
      location_mode = coalesce(p_location_mode, 'at_venue'),
      active = coalesce(p_active, true),
      sort_order = coalesce(p_sort_order, 0),
      extra_fields_schema = coalesce(p_extra_fields_schema, '{}'::jsonb)
    WHERE id = p_id AND venue_id = p_venue_id
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'SERVICE_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  PERFORM public.write_audit_log(p_venue_id, 'save_service', 'services', v_row.id::text, jsonb_build_object('name', v_row.name));
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_service(
  uuid, uuid, text, text, integer, integer, integer, boolean, uuid[], text, text, boolean, integer, jsonb
) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_service(p_service_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue_id uuid;
BEGIN
  SELECT venue_id INTO v_venue_id FROM public.services WHERE id = p_service_id;
  IF v_venue_id IS NULL THEN
    RETURN false;
  END IF;
  IF NOT public.is_venue_editor(v_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.services WHERE id = p_service_id;
  PERFORM public.write_audit_log(v_venue_id, 'delete_service', 'services', p_service_id::text, '{}'::jsonb);
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_service(uuid) TO authenticated;

-- Resources
CREATE OR REPLACE FUNCTION public.save_resource(
  p_venue_id uuid,
  p_id uuid DEFAULT NULL,
  p_kind text DEFAULT 'table',
  p_name text DEFAULT '',
  p_capacity integer DEFAULT 2,
  p_active boolean DEFAULT true,
  p_rentable_to_starters boolean DEFAULT false,
  p_sort_order integer DEFAULT 0
)
RETURNS public.resources
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.resources;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.resources (
      venue_id, kind, name, capacity, active, rentable_to_starters, sort_order
    )
    VALUES (
      p_venue_id, p_kind, btrim(p_name), p_capacity, coalesce(p_active, true),
      coalesce(p_rentable_to_starters, false), coalesce(p_sort_order, 0)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.resources
    SET
      kind = p_kind,
      name = btrim(p_name),
      capacity = p_capacity,
      active = coalesce(p_active, true),
      rentable_to_starters = coalesce(p_rentable_to_starters, false),
      sort_order = coalesce(p_sort_order, 0)
    WHERE id = p_id AND venue_id = p_venue_id
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'RESOURCE_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  PERFORM public.write_audit_log(p_venue_id, 'save_resource', 'resources', v_row.id::text, jsonb_build_object('kind', v_row.kind, 'capacity', v_row.capacity));
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_resource(uuid, uuid, text, text, integer, boolean, boolean, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_resource(p_resource_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue_id uuid;
BEGIN
  SELECT venue_id INTO v_venue_id FROM public.resources WHERE id = p_resource_id;
  IF v_venue_id IS NULL THEN
    RETURN false;
  END IF;
  IF NOT public.is_venue_editor(v_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.resources WHERE id = p_resource_id;
  PERFORM public.write_audit_log(v_venue_id, 'delete_resource', 'resources', p_resource_id::text, '{}'::jsonb);
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_resource(uuid) TO authenticated;

-- Opening hours (atomic replace for a venue)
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
    INSERT INTO public.opening_hours (venue_id, weekday, opens, closes)
    VALUES (
      p_venue_id,
      (v_item ->> 'weekday')::smallint,
      (v_item ->> 'opens')::time,
      (v_item ->> 'closes')::time
    );
    v_count := v_count + 1;
  END LOOP;

  PERFORM public.write_audit_log(p_venue_id, 'save_opening_hours', 'opening_hours', p_venue_id::text, jsonb_build_object('count', v_count));
  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_opening_hours(uuid, jsonb) TO authenticated;

-- Closures
CREATE OR REPLACE FUNCTION public.save_closure(
  p_venue_id uuid,
  p_date_from date,
  p_date_to date,
  p_reason text DEFAULT ''
)
RETURNS public.closures
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.closures;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.closures (venue_id, date_from, date_to, reason)
  VALUES (p_venue_id, p_date_from, p_date_to, btrim(coalesce(p_reason, '')))
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(p_venue_id, 'save_closure', 'closures', v_row.id::text, jsonb_build_object('date_from', p_date_from, 'date_to', p_date_to));
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_closure(uuid, date, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_closure(p_closure_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue_id uuid;
BEGIN
  SELECT venue_id INTO v_venue_id FROM public.closures WHERE id = p_closure_id;
  IF v_venue_id IS NULL THEN
    RETURN false;
  END IF;
  IF NOT public.is_venue_editor(v_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.closures WHERE id = p_closure_id;
  PERFORM public.write_audit_log(v_venue_id, 'delete_closure', 'closures', p_closure_id::text, '{}'::jsonb);
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_closure(uuid) TO authenticated;

-- Staff availability (atomic replace for one staff member)
CREATE OR REPLACE FUNCTION public.save_staff_availability(
  p_venue_id uuid,
  p_staff_id uuid,
  p_windows jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item jsonb;
  v_count integer := 0;
BEGIN
  IF NOT (
    public.is_venue_owner(p_venue_id)
    OR (public.is_venue_editor(p_venue_id) AND p_staff_id = auth.uid())
  ) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_windows IS NULL OR jsonb_typeof(p_windows) <> 'array' THEN
    RAISE EXCEPTION 'Staff availability must be a JSON array' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.staff_availability
  WHERE venue_id = p_venue_id AND staff_id = p_staff_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_windows) LOOP
    INSERT INTO public.staff_availability (venue_id, staff_id, weekday, start_time, end_time)
    VALUES (
      p_venue_id,
      p_staff_id,
      (v_item ->> 'weekday')::smallint,
      (v_item ->> 'start_time')::time,
      (v_item ->> 'end_time')::time
    );
    v_count := v_count + 1;
  END LOOP;

  PERFORM public.write_audit_log(p_venue_id, 'save_staff_availability', 'staff_availability', p_staff_id::text, jsonb_build_object('count', v_count));
  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_staff_availability(uuid, uuid, jsonb) TO authenticated;

-- Staff absences
CREATE OR REPLACE FUNCTION public.save_staff_absence(
  p_venue_id uuid,
  p_staff_id uuid,
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_reason text DEFAULT ''
)
RETURNS public.staff_absences
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.staff_absences;
BEGIN
  IF NOT (
    public.is_venue_owner(p_venue_id)
    OR (public.is_venue_editor(p_venue_id) AND p_staff_id = auth.uid())
  ) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.staff_absences (venue_id, staff_id, start_at, end_at, reason)
  VALUES (p_venue_id, p_staff_id, p_start_at, p_end_at, btrim(coalesce(p_reason, '')))
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(p_venue_id, 'save_staff_absence', 'staff_absences', v_row.id::text, jsonb_build_object('staff_id', p_staff_id));
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_staff_absence(uuid, uuid, timestamptz, timestamptz, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_staff_absence(p_absence_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.staff_absences;
BEGIN
  SELECT * INTO v_row FROM public.staff_absences WHERE id = p_absence_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF NOT (
    public.is_venue_owner(v_row.venue_id)
    OR (public.is_venue_editor(v_row.venue_id) AND v_row.staff_id = auth.uid())
  ) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.staff_absences WHERE id = p_absence_id;
  PERFORM public.write_audit_log(v_row.venue_id, 'delete_staff_absence', 'staff_absences', p_absence_id::text, '{}'::jsonb);
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_staff_absence(uuid) TO authenticated;

-- Customer addresses (strictly scoped to auth.uid())
CREATE OR REPLACE FUNCTION public.save_customer_address(
  p_id uuid DEFAULT NULL,
  p_label text DEFAULT '',
  p_street text DEFAULT '',
  p_number text DEFAULT '',
  p_postcode text DEFAULT '',
  p_city text DEFAULT '',
  p_lat double precision DEFAULT NULL,
  p_lng double precision DEFAULT NULL,
  p_access_notes text DEFAULT ''
)
RETURNS public.customer_addresses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.customer_addresses;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.customer_addresses (
      customer_id, label, street, number, postcode, city, lat, lng, access_notes
    )
    VALUES (
      v_uid, btrim(coalesce(p_label, '')), btrim(p_street), btrim(p_number),
      btrim(p_postcode), btrim(p_city), p_lat, p_lng, btrim(coalesce(p_access_notes, ''))
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.customer_addresses
    SET
      label = btrim(coalesce(p_label, '')),
      street = btrim(p_street),
      number = btrim(p_number),
      postcode = btrim(p_postcode),
      city = btrim(p_city),
      lat = p_lat,
      lng = p_lng,
      access_notes = btrim(coalesce(p_access_notes, ''))
    WHERE id = p_id AND customer_id = v_uid
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'ADDRESS_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_customer_address(
  uuid, text, text, text, text, text, double precision, double precision, text
) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_customer_address(p_address_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_deleted integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.customer_addresses
  WHERE id = p_address_id AND customer_id = v_uid;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted > 0;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_customer_address(uuid) TO authenticated;
