-- Phase 04 — Horeca + Afspraak: strict deny-by-default RLS on all 10 new tables,
-- storage RLS on venue-media, and SECURITY DEFINER CRUD/workflow RPCs.
-- Spec references: PRIMO_SPEC.md §1, §3.2, §3.5, §3.8, §5.0, §5.1, §5.2, §9.

-- ---------------------------------------------------------------------------
-- 1. Enable and force RLS on every Phase 04 table (deny by default).
-- ---------------------------------------------------------------------------
ALTER TABLE public.venue_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_settings FORCE ROW LEVEL SECURITY;

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products FORCE ROW LEVEL SECURITY;

ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variants FORCE ROW LEVEL SECURITY;

ALTER TABLE public.bundles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bundles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.bundle_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bundle_items FORCE ROW LEVEL SECURITY;

ALTER TABLE public.customer_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_series FORCE ROW LEVEL SECURITY;

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders FORCE ROW LEVEL SECURITY;

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items FORCE ROW LEVEL SECURITY;

ALTER TABLE public.booking_waitlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_waitlist FORCE ROW LEVEL SECURITY;

ALTER TABLE public.venue_portfolio_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_portfolio_items FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 2. RLS SELECT Policies (writes strictly via SECURITY DEFINER RPCs)
-- ---------------------------------------------------------------------------

-- venue_settings: public for published venues; venue members for own venue.
CREATE POLICY venue_settings_select_published ON public.venue_settings
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (SELECT 1 FROM public.venues v WHERE v.id = venue_settings.venue_id AND v.status = 'published')
  );

CREATE POLICY venue_settings_select_staff ON public.venue_settings
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- products: active rows of published venues publicly; all rows to venue members.
CREATE POLICY products_select_published ON public.products
  FOR SELECT TO anon, authenticated
  USING (
    active = true
    AND EXISTS (SELECT 1 FROM public.venues v WHERE v.id = products.venue_id AND v.status = 'published')
  );

CREATE POLICY products_select_staff ON public.products
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- product_variants
CREATE POLICY product_variants_select_published ON public.product_variants
  FOR SELECT TO anon, authenticated
  USING (
    active = true
    AND EXISTS (SELECT 1 FROM public.venues v WHERE v.id = product_variants.venue_id AND v.status = 'published')
  );

CREATE POLICY product_variants_select_staff ON public.product_variants
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- bundles & bundle_items
CREATE POLICY bundles_select_published ON public.bundles
  FOR SELECT TO anon, authenticated
  USING (
    active = true
    AND EXISTS (SELECT 1 FROM public.venues v WHERE v.id = bundles.venue_id AND v.status = 'published')
  );

CREATE POLICY bundles_select_staff ON public.bundles
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

CREATE POLICY bundle_items_select_published ON public.bundle_items
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bundles b
      JOIN public.venues v ON v.id = b.venue_id
      WHERE b.id = bundle_items.bundle_id AND b.active = true AND v.status = 'published'
    )
  );

CREATE POLICY bundle_items_select_staff ON public.bundle_items
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- customer_series: own customer rows or active staff of that venue only.
CREATE POLICY customer_series_select_own ON public.customer_series
  FOR SELECT TO authenticated
  USING (customer_id = auth.uid());

CREATE POLICY customer_series_select_staff ON public.customer_series
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- orders & order_items: own customer rows or active staff of that venue only.
CREATE POLICY orders_select_own ON public.orders
  FOR SELECT TO authenticated
  USING (customer_id = auth.uid());

CREATE POLICY orders_select_staff ON public.orders
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

CREATE POLICY order_items_select_own ON public.order_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_items.order_id AND o.customer_id = auth.uid())
  );

CREATE POLICY order_items_select_staff ON public.order_items
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- booking_waitlist: own customer rows or active staff of that venue only.
CREATE POLICY booking_waitlist_select_own ON public.booking_waitlist
  FOR SELECT TO authenticated
  USING (customer_id = auth.uid());

CREATE POLICY booking_waitlist_select_staff ON public.booking_waitlist
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- venue_portfolio_items: active items of published venues publicly; all items to venue members.
CREATE POLICY venue_portfolio_select_published ON public.venue_portfolio_items
  FOR SELECT TO anon, authenticated
  USING (
    active = true
    AND EXISTS (SELECT 1 FROM public.venues v WHERE v.id = venue_portfolio_items.venue_id AND v.status = 'published')
  );

CREATE POLICY venue_portfolio_select_staff ON public.venue_portfolio_items
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- Storage RLS for venue-media bucket (path pattern: <venue_id>/<filename>)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects') THEN
    DROP POLICY IF EXISTS venue_media_select_public ON storage.objects;
    CREATE POLICY venue_media_select_public ON storage.objects
      FOR SELECT TO anon, authenticated
      USING (bucket_id = 'venue-media');

    DROP POLICY IF EXISTS venue_media_insert_editor ON storage.objects;
    CREATE POLICY venue_media_insert_editor ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'venue-media'
        AND split_part(name, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
        AND public.is_venue_editor(split_part(name, '/', 1)::uuid)
      );

    DROP POLICY IF EXISTS venue_media_delete_editor ON storage.objects;
    CREATE POLICY venue_media_delete_editor ON storage.objects
      FOR DELETE TO authenticated
      USING (
        bucket_id = 'venue-media'
        AND split_part(name, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
        AND public.is_venue_editor(split_part(name, '/', 1)::uuid)
      );
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Venue settings RPC (W25)
-- ---------------------------------------------------------------------------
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
  v_cancel integer;
  v_max_party integer;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_booking IS NULL OR jsonb_typeof(p_booking) <> 'object' THEN
    RAISE EXCEPTION 'Settings must be a JSON object' USING ERRCODE = '22023';
  END IF;

  -- Enforce bounded domain constraints on critical settings
  v_window := coalesce((p_booking ->> 'booking_window_days')::integer, 14);
  IF v_window NOT IN (14, 30, 90) THEN
    v_window := greatest(1, least(90, v_window));
  END IF;

  v_cancel := coalesce((p_booking ->> 'free_cancel_hours')::integer, 24);
  IF v_cancel NOT IN (2, 24, 48) THEN
    v_cancel := greatest(0, least(168, v_cancel));
  END IF;

  v_max_party := greatest(1, least(50, coalesce((p_booking ->> 'max_party_size')::integer, 8)));

  v_merged := p_booking || jsonb_build_object(
    'booking_window_days', v_window,
    'free_cancel_hours', v_cancel,
    'max_party_size', v_max_party,
    'deposit_enabled', false -- Deposits require online payments (Phase 13 / Later)
  );

  INSERT INTO public.venue_settings (venue_id, booking)
  VALUES (p_venue_id, v_merged)
  ON CONFLICT (venue_id) DO UPDATE
    SET booking = public.venue_settings.booking || EXCLUDED.booking,
        updated_at = now()
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(
    p_venue_id,
    'save_venue_booking_settings',
    'venue_settings',
    p_venue_id::text,
    jsonb_build_object('booking_window_days', v_window, 'free_cancel_hours', v_cancel)
  );

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_venue_booking_settings(uuid, jsonb) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Products & variants CRUD RPCs (§3.2, §5.1 live menu, §9 alcohol)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_product(
  p_venue_id uuid,
  p_id uuid DEFAULT NULL,
  p_name text DEFAULT '',
  p_description text DEFAULT '',
  p_image_url text DEFAULT NULL,
  p_category text DEFAULT '',
  p_base_price_cents integer DEFAULT 0,
  p_unit text DEFAULT 'piece',
  p_stock_mode text DEFAULT 'none',
  p_stock_qty integer DEFAULT 0,
  p_allergens text[] DEFAULT '{}'::text[],
  p_age_restricted text DEFAULT 'none',
  p_allow_prerequest boolean DEFAULT false,
  p_active boolean DEFAULT true,
  p_sort_order integer DEFAULT 0
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.products;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.products (
      venue_id, name, description, image_url, category, base_price_cents, unit,
      stock_mode, stock_qty, allergens, age_restricted, allow_prerequest, active, sort_order
    )
    VALUES (
      p_venue_id, btrim(p_name), coalesce(p_description, ''), nullif(btrim(coalesce(p_image_url, '')), ''),
      btrim(coalesce(p_category, '')), greatest(0, coalesce(p_base_price_cents, 0)),
      coalesce(nullif(btrim(p_unit), ''), 'piece'),
      coalesce(nullif(btrim(p_stock_mode), ''), 'none'),
      greatest(0, coalesce(p_stock_qty, 0)),
      coalesce(p_allergens, '{}'::text[]),
      coalesce(nullif(btrim(p_age_restricted), ''), 'none'),
      coalesce(p_allow_prerequest, false),
      coalesce(p_active, true),
      coalesce(p_sort_order, 0)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.products
    SET
      name = btrim(p_name),
      description = coalesce(p_description, ''),
      image_url = nullif(btrim(coalesce(p_image_url, '')), ''),
      category = btrim(coalesce(p_category, '')),
      base_price_cents = greatest(0, coalesce(p_base_price_cents, 0)),
      unit = coalesce(nullif(btrim(p_unit), ''), 'piece'),
      stock_mode = coalesce(nullif(btrim(p_stock_mode), ''), 'none'),
      stock_qty = greatest(0, coalesce(p_stock_qty, 0)),
      allergens = coalesce(p_allergens, '{}'::text[]),
      age_restricted = coalesce(nullif(btrim(p_age_restricted), ''), 'none'),
      allow_prerequest = coalesce(p_allow_prerequest, false),
      active = coalesce(p_active, true),
      sort_order = coalesce(p_sort_order, 0)
    WHERE id = p_id AND venue_id = p_venue_id
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'PRODUCT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  PERFORM public.write_audit_log(p_venue_id, 'save_product', 'products', v_row.id::text, jsonb_build_object('name', v_row.name, 'age_restricted', v_row.age_restricted));
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_product(
  uuid, uuid, text, text, text, text, integer, text, text, integer, text[], text, boolean, boolean, integer
) TO authenticated;

CREATE OR REPLACE FUNCTION public.remove_product(p_product_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue_id uuid;
BEGIN
  SELECT venue_id INTO v_venue_id FROM public.products WHERE id = p_product_id;
  IF v_venue_id IS NULL THEN RETURN false; END IF;
  IF NOT public.is_venue_editor(v_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.products WHERE id = p_product_id;
  PERFORM public.write_audit_log(v_venue_id, 'remove_product', 'products', p_product_id::text, '{}'::jsonb);
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.remove_product(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_product_variant(
  p_venue_id uuid,
  p_product_id uuid,
  p_id uuid DEFAULT NULL,
  p_name text DEFAULT '',
  p_price_delta_cents integer DEFAULT 0,
  p_stock_qty integer DEFAULT 0,
  p_active boolean DEFAULT true,
  p_sort_order integer DEFAULT 0
)
RETURNS public.product_variants
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.product_variants;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = p_product_id AND venue_id = p_venue_id) THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.product_variants (product_id, venue_id, name, price_delta_cents, stock_qty, active, sort_order)
    VALUES (p_product_id, p_venue_id, btrim(p_name), coalesce(p_price_delta_cents, 0), greatest(0, coalesce(p_stock_qty, 0)), coalesce(p_active, true), coalesce(p_sort_order, 0))
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.product_variants
    SET name = btrim(p_name), price_delta_cents = coalesce(p_price_delta_cents, 0), stock_qty = greatest(0, coalesce(p_stock_qty, 0)), active = coalesce(p_active, true), sort_order = coalesce(p_sort_order, 0)
    WHERE id = p_id AND venue_id = p_venue_id AND product_id = p_product_id
    RETURNING * INTO v_row;
    IF NOT FOUND THEN RAISE EXCEPTION 'VARIANT_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  END IF;

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_product_variant(uuid, uuid, uuid, text, integer, integer, boolean, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_product_variant(p_variant_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue_id uuid;
BEGIN
  SELECT venue_id INTO v_venue_id FROM public.product_variants WHERE id = p_variant_id;
  IF v_venue_id IS NULL THEN RETURN false; END IF;
  IF NOT public.is_venue_editor(v_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.product_variants WHERE id = p_variant_id;
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_product_variant(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Bundles (series) & customer_series RPCs (§3.2, §5.2)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_bundle(
  p_venue_id uuid,
  p_id uuid DEFAULT NULL,
  p_name text DEFAULT '',
  p_description text DEFAULT '',
  p_price_cents integer DEFAULT 0,
  p_valid_days integer DEFAULT NULL,
  p_service_id uuid DEFAULT NULL,
  p_sessions_count integer DEFAULT 5,
  p_active boolean DEFAULT true
)
RETURNS public.bundles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.bundles;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_service_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.services s WHERE s.id = p_service_id AND s.venue_id = p_venue_id
  ) THEN
    RAISE EXCEPTION 'SERVICE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.bundles (venue_id, name, description, price_cents, valid_days, active)
    VALUES (p_venue_id, btrim(p_name), coalesce(p_description, ''), greatest(0, coalesce(p_price_cents, 0)), p_valid_days, coalesce(p_active, true))
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.bundles
    SET name = btrim(p_name), description = coalesce(p_description, ''), price_cents = greatest(0, coalesce(p_price_cents, 0)), valid_days = p_valid_days, active = coalesce(p_active, true)
    WHERE id = p_id AND venue_id = p_venue_id
    RETURNING * INTO v_row;
    IF NOT FOUND THEN RAISE EXCEPTION 'BUNDLE_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  END IF;

  IF p_service_id IS NOT NULL THEN
    DELETE FROM public.bundle_items WHERE bundle_id = v_row.id;
    INSERT INTO public.bundle_items (bundle_id, venue_id, service_id, quantity)
    VALUES (v_row.id, p_venue_id, p_service_id, greatest(1, least(100, coalesce(p_sessions_count, 1))));
  END IF;

  PERFORM public.write_audit_log(p_venue_id, 'save_bundle', 'bundles', v_row.id::text, jsonb_build_object('name', v_row.name, 'sessions', p_sessions_count));
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_bundle(uuid, uuid, text, text, integer, integer, uuid, integer, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_bundle(p_bundle_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue_id uuid;
BEGIN
  SELECT venue_id INTO v_venue_id FROM public.bundles WHERE id = p_bundle_id;
  IF v_venue_id IS NULL THEN RETURN false; END IF;
  IF NOT public.is_venue_editor(v_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  UPDATE public.bundles SET active = false WHERE id = p_bundle_id;
  PERFORM public.write_audit_log(v_venue_id, 'delete_bundle', 'bundles', p_bundle_id::text, '{}'::jsonb);
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_bundle(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.assign_customer_series(
  p_venue_id uuid,
  p_customer_id uuid,
  p_bundle_id uuid
)
RETURNS public.customer_series
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_bundle public.bundles;
  v_item public.bundle_items;
  v_total integer;
  v_expires timestamptz;
  v_row public.customer_series;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_bundle FROM public.bundles WHERE id = p_bundle_id AND venue_id = p_venue_id AND active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BUNDLE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_item FROM public.bundle_items WHERE bundle_id = p_bundle_id ORDER BY id ASC LIMIT 1;
  SELECT coalesce(sum(quantity), 1)::integer INTO v_total FROM public.bundle_items WHERE bundle_id = p_bundle_id;

  v_expires := CASE WHEN v_bundle.valid_days IS NOT NULL THEN now() + make_interval(days => v_bundle.valid_days) ELSE NULL END;

  INSERT INTO public.customer_series (venue_id, customer_id, bundle_id, service_id, total_sessions, remaining_sessions, expires_at, status)
  VALUES (p_venue_id, p_customer_id, p_bundle_id, v_item.service_id, v_total, v_total, v_expires, 'active')
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(p_venue_id, 'assign_customer_series', 'customer_series', v_row.id::text, jsonb_build_object('bundle_id', p_bundle_id, 'sessions', v_total));
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.assign_customer_series(uuid, uuid, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Horeca Order & Collect RPCs (§3.5, §5.1, §9 alcohol age confirmation, W51)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order(
  p_venue_id uuid,
  p_items jsonb,
  p_slot_start timestamptz DEFAULT NULL,
  p_age_confirmed boolean DEFAULT false,
  p_customer_name text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_venue public.venues;
  v_settings jsonb;
  v_tz text;
  v_lead_min integer;
  v_step_min integer;
  v_slot_date date;
  v_dow smallint;
  v_item jsonb;
  v_prod public.products;
  v_var public.product_variants;
  v_qty integer;
  v_unit_cents integer;
  v_total_cents integer := 0;
  v_req_age text := 'none';
  v_code text;
  v_cust_name text;
  v_order public.orders;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.hit('order:' || v_uid::text, 20, 3600) THEN
    RAISE EXCEPTION 'Rate limit exceeded' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id AND (status = 'published' OR public.is_venue_member(p_venue_id));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  v_settings := public.get_effective_booking_settings(p_venue_id);
  IF coalesce((v_settings ->> 'order_collect_enabled')::boolean, true) = false THEN
    RAISE EXCEPTION 'ORDER_COLLECT_DISABLED' USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Cart is empty' USING ERRCODE = '22023';
  END IF;

  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_lead_min := greatest(5, least(240, coalesce((v_settings ->> 'pickup_lead_time_min')::integer, 20)));
  v_step_min := greatest(5, least(60, coalesce((v_settings ->> 'pickup_slot_step_min')::integer, 15)));

  -- Validate pickup slot if provided
  IF p_slot_start IS NOT NULL THEN
    IF p_slot_start < now() + make_interval(mins => v_lead_min - 2) THEN
      RAISE EXCEPTION 'IN_PAST' USING ERRCODE = '22023';
    END IF;
    v_slot_date := (p_slot_start AT TIME ZONE v_tz)::date;
    v_dow := EXTRACT(DOW FROM v_slot_date)::smallint;

    IF EXISTS (SELECT 1 FROM public.closures c WHERE c.venue_id = p_venue_id AND v_slot_date BETWEEN c.date_from AND c.date_to) THEN
      RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (SELECT 1 FROM public.opening_hours WHERE venue_id = p_venue_id) THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.opening_hours oh
        WHERE oh.venue_id = p_venue_id AND oh.weekday = v_dow
          AND public.local_date_time_to_tz(v_slot_date, oh.opens, v_tz) <= p_slot_start
          AND public.local_date_time_to_tz(v_slot_date, oh.closes, v_tz) >= p_slot_start + make_interval(mins => v_step_min)
      ) THEN
        RAISE EXCEPTION 'OUTSIDE_HOURS' USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  -- Pass 1: validate products, stock, compute server-side total and alcohol age requirement
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := greatest(1, least(99, coalesce((v_item ->> 'quantity')::integer, 1)));
    SELECT * INTO v_prod
    FROM public.products
    WHERE id = (v_item ->> 'product_id')::uuid
      AND venue_id = p_venue_id
      AND active = true
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'PRODUCT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_prod.stock_mode = 'tracked' AND v_prod.stock_qty < v_qty THEN
      RAISE EXCEPTION 'OUT_OF_STOCK' USING ERRCODE = '22023';
    END IF;

    v_unit_cents := v_prod.base_price_cents;
    IF nullif(btrim(coalesce(v_item ->> 'variant_id', '')), '') IS NOT NULL THEN
      SELECT * INTO v_var
      FROM public.product_variants
      WHERE id = (v_item ->> 'variant_id')::uuid
        AND product_id = v_prod.id
        AND venue_id = p_venue_id
        AND active = true;
      IF FOUND THEN
        v_unit_cents := greatest(0, v_prod.base_price_cents + v_var.price_delta_cents);
      END IF;
    END IF;

    v_total_cents := v_total_cents + (v_unit_cents * v_qty);

    IF v_prod.age_restricted = '18' THEN
      v_req_age := '18';
    ELSIF v_prod.age_restricted = '16' AND v_req_age <> '18' THEN
      v_req_age := '16';
    END IF;
  END LOOP;

  -- Enforce §5.1 & §9: alcohol order without explicit age confirmation MUST be rejected.
  IF v_req_age IN ('16', '18') AND coalesce(p_age_confirmed, false) = false THEN
    RAISE EXCEPTION 'AGE_CONFIRMATION_REQUIRED' USING ERRCODE = '22023';
  END IF;

  v_code := lpad((floor(random() * 9000)::integer + 1000)::text, 4, '0');
  SELECT coalesce(nullif(btrim(coalesce(p_customer_name, '')), ''), p.display_name, '')
  INTO v_cust_name
  FROM public.profiles p WHERE p.id = v_uid;

  INSERT INTO public.orders (
    venue_id, customer_id, customer_name, order_code, fulfilment,
    slot_start, slot_end, total_cents, requires_age, age_confirmed, status, notes
  )
  VALUES (
    p_venue_id, v_uid, coalesce(v_cust_name, ''), v_code, 'pickup',
    p_slot_start,
    CASE WHEN p_slot_start IS NOT NULL THEN p_slot_start + make_interval(mins => v_step_min) ELSE NULL END,
    v_total_cents, v_req_age, coalesce(p_age_confirmed, false), 'placed',
    nullif(btrim(coalesce(p_notes, '')), '')
  )
  RETURNING * INTO v_order;

  -- Pass 2: insert order_items and decrement tracked stock
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := greatest(1, least(99, coalesce((v_item ->> 'quantity')::integer, 1)));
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
      order_id, venue_id, product_id, variant_id, product_name, quantity, unit_price_cents, age_restricted
    )
    VALUES (
      v_order.id, p_venue_id, v_prod.id,
      CASE WHEN v_var.id IS NOT NULL THEN v_var.id ELSE NULL END,
      CASE WHEN v_var.id IS NOT NULL THEN v_prod.name || ' (' || v_var.name || ')' ELSE v_prod.name END,
      v_qty, v_unit_cents, v_prod.age_restricted
    );

    IF v_prod.stock_mode = 'tracked' THEN
      UPDATE public.products SET stock_qty = greatest(0, stock_qty - v_qty) WHERE id = v_prod.id;
    END IF;
  END LOOP;

  PERFORM public.write_audit_log(
    p_venue_id, 'create_order', 'orders', v_order.id::text,
    jsonb_build_object('order_code', v_order.order_code, 'total_cents', v_total_cents, 'requires_age', v_req_age)
  );

  RETURN v_order;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_order(uuid, jsonb, timestamptz, boolean, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_order_status(
  p_order_id uuid,
  p_status text,
  p_reason text DEFAULT NULL,
  p_age_verified_at_pickup boolean DEFAULT NULL
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_old public.orders;
  v_row public.orders;
  v_is_staff boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_old FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  v_is_staff := public.is_venue_editor(v_old.venue_id);
  IF NOT v_is_staff THEN
    IF v_old.customer_id = v_uid AND v_old.status = 'placed' AND p_status = 'cancelled' THEN
      NULL;
    ELSE
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.orders
  SET
    status = p_status,
    rejected_reason = coalesce(nullif(btrim(coalesce(p_reason, '')), ''), rejected_reason),
    age_verified_at_pickup = coalesce(p_age_verified_at_pickup, age_verified_at_pickup)
  WHERE id = p_order_id
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(
    v_row.venue_id, 'update_order_status', 'orders', v_row.id::text,
    jsonb_build_object('old_status', v_old.status, 'status', p_status, 'age_verified_at_pickup', v_row.age_verified_at_pickup)
  );

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_order_status(uuid, text, text, boolean) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. Booking waitlist RPCs (§5.0)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.join_booking_waitlist(
  p_venue_id uuid,
  p_kind text,
  p_preferred_date date,
  p_preferred_slot_start timestamptz DEFAULT NULL,
  p_party_size integer DEFAULT 2,
  p_service_id uuid DEFAULT NULL,
  p_staff_id uuid DEFAULT NULL,
  p_customer_name text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.booking_waitlist
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_cust_name text;
  v_row public.booking_waitlist;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.hit('waitlist:' || v_uid::text, 15, 3600) THEN
    RAISE EXCEPTION 'Rate limit exceeded' USING ERRCODE = 'P0001';
  END IF;

  SELECT coalesce(nullif(btrim(coalesce(p_customer_name, '')), ''), p.display_name, '')
  INTO v_cust_name
  FROM public.profiles p WHERE p.id = v_uid;

  INSERT INTO public.booking_waitlist (
    venue_id, customer_id, customer_name, kind, service_id, staff_id,
    preferred_date, preferred_slot_start, party_size, notes, status
  )
  VALUES (
    p_venue_id, v_uid, coalesce(v_cust_name, ''), p_kind, p_service_id, p_staff_id,
    p_preferred_date, p_preferred_slot_start, greatest(1, least(500, coalesce(p_party_size, 2))),
    nullif(btrim(coalesce(p_notes, '')), ''), 'waiting'
  )
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(p_venue_id, 'join_booking_waitlist', 'booking_waitlist', v_row.id::text, jsonb_build_object('date', p_preferred_date));
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.join_booking_waitlist(uuid, text, date, timestamptz, integer, uuid, uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_booking_waitlist(p_waitlist_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.booking_waitlist;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_row FROM public.booking_waitlist WHERE id = p_waitlist_id;
  IF NOT FOUND THEN RETURN false; END IF;
  IF v_row.customer_id <> v_uid AND NOT public.is_venue_editor(v_row.venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  UPDATE public.booking_waitlist SET status = 'cancelled' WHERE id = p_waitlist_id;
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.cancel_booking_waitlist(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.offer_waitlist_spot(p_waitlist_id uuid)
RETURNS public.booking_waitlist
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.booking_waitlist;
  v_venue_name text;
  v_locale text := 'nl-BE';
  v_payload jsonb;
  v_rendered jsonb;
BEGIN
  SELECT * INTO v_row FROM public.booking_waitlist WHERE id = p_waitlist_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Waitlist entry not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.is_venue_editor(v_row.venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  UPDATE public.booking_waitlist SET status = 'offered' WHERE id = p_waitlist_id RETURNING * INTO v_row;

  SELECT name INTO v_venue_name FROM public.venues WHERE id = v_row.venue_id;
  SELECT coalesce(locale, 'nl-BE') INTO v_locale FROM public.profiles WHERE id = v_row.customer_id;

  v_payload := jsonb_build_object(
    'waitlist_id', v_row.id,
    'venue_id', v_row.venue_id,
    'venue_name', coalesce(v_venue_name, ''),
    'date', to_char(v_row.preferred_date, 'DD/MM/YYYY')
  );
  v_rendered := public.render_booking_notification('booking.waitlist_offered', v_locale, v_payload);
  PERFORM public.enqueue_notification(
    v_row.customer_id, NULL, v_row.venue_id, 'booking.waitlist_offered',
    v_payload || v_rendered, 'in_app', now()
  );

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.offer_waitlist_spot(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 8. Portfolio items RPCs (§5.2 before/after photos)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_portfolio_item(
  p_venue_id uuid,
  p_id uuid DEFAULT NULL,
  p_service_id uuid DEFAULT NULL,
  p_title text DEFAULT '',
  p_caption text DEFAULT '',
  p_before_image_url text DEFAULT NULL,
  p_after_image_url text DEFAULT '',
  p_consent_confirmed boolean DEFAULT false,
  p_is_sample boolean DEFAULT false,
  p_sort_order integer DEFAULT 0
)
RETURNS public.venue_portfolio_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.venue_portfolio_items;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF NOT coalesce(p_consent_confirmed, false) AND NOT coalesce(p_is_sample, false) THEN
    RAISE EXCEPTION 'Consent required' USING ERRCODE = '22023';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.venue_portfolio_items (
      venue_id, service_id, title, caption, before_image_url, after_image_url,
      consent_confirmed, is_sample, sort_order, active
    )
    VALUES (
      p_venue_id, p_service_id, btrim(coalesce(p_title, '')), btrim(coalesce(p_caption, '')),
      nullif(btrim(coalesce(p_before_image_url, '')), ''), btrim(p_after_image_url),
      coalesce(p_consent_confirmed, false), coalesce(p_is_sample, false), coalesce(p_sort_order, 0), true
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.venue_portfolio_items
    SET
      service_id = p_service_id,
      title = btrim(coalesce(p_title, '')),
      caption = btrim(coalesce(p_caption, '')),
      before_image_url = nullif(btrim(coalesce(p_before_image_url, '')), ''),
      after_image_url = btrim(p_after_image_url),
      consent_confirmed = coalesce(p_consent_confirmed, false),
      sort_order = coalesce(p_sort_order, 0)
    WHERE id = p_id AND venue_id = p_venue_id
    RETURNING * INTO v_row;
    IF NOT FOUND THEN RAISE EXCEPTION 'Portfolio item not found' USING ERRCODE = 'P0002'; END IF;
  END IF;

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_portfolio_item(uuid, uuid, uuid, text, text, text, text, boolean, boolean, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_portfolio_item(p_item_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue_id uuid;
BEGIN
  SELECT venue_id INTO v_venue_id FROM public.venue_portfolio_items WHERE id = p_item_id;
  IF v_venue_id IS NULL THEN RETURN false; END IF;
  IF NOT public.is_venue_editor(v_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.venue_portfolio_items WHERE id = p_item_id;
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_portfolio_item(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 9. Safe public bookable staff list + Studio bookings with no-show metadata + quick add
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_venue_bookable_staff(p_venue_id uuid)
RETURNS TABLE (
  staff_id uuid,
  display_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT vs.user_id AS staff_id, vs.display_name
  FROM public.venue_staff vs
  JOIN public.venues v ON v.id = vs.venue_id
  WHERE vs.venue_id = p_venue_id
    AND vs.active = true
    AND vs.role IN ('owner', 'staff')
    AND (v.status = 'published' OR public.is_venue_member(p_venue_id))
  ORDER BY vs.display_name ASC, vs.user_id ASC;
$$;

GRANT EXECUTE ON FUNCTION public.get_venue_bookable_staff(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_venue_bookings_with_meta(
  p_venue_id uuid,
  p_date_from date DEFAULT NULL,
  p_date_to date DEFAULT NULL,
  p_staff_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  venue_id uuid,
  customer_id uuid,
  customer_display_name text,
  customer_no_show_count integer,
  kind text,
  service_id uuid,
  service_name text,
  staff_id uuid,
  staff_name text,
  resource_id uuid,
  resource_name text,
  series_id uuid,
  series_remaining integer,
  start_at timestamptz,
  end_at timestamptz,
  party_size integer,
  status text,
  notes text,
  place_preference text,
  wishes text[],
  is_group_request boolean,
  duo_booking boolean,
  recurrence_rule text,
  extra_fields jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tz text;
  v_lim integer := greatest(1, least(20, coalesce(p_limit, 20)));
  v_off integer := greatest(0, coalesce(p_offset, 0));
BEGIN
  IF NOT public.is_venue_member(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(nullif(btrim(v.timezone), ''), 'Europe/Brussels') INTO v_tz
  FROM public.venues v WHERE v.id = p_venue_id;

  RETURN QUERY
  SELECT
    b.id,
    b.venue_id,
    b.customer_id,
    coalesce(nullif(btrim(b.customer_name), ''), p.display_name, '') AS customer_display_name,
    CASE
      WHEN b.customer_id IS NULL THEN 0
      ELSE (
        SELECT count(*)::integer
        FROM public.bookings ns
        WHERE ns.venue_id = b.venue_id
          AND ns.customer_id = b.customer_id
          AND ns.status = 'no_show'
      )
    END AS customer_no_show_count,
    b.kind,
    b.service_id,
    b.service_name,
    b.staff_id,
    vs.display_name AS staff_name,
    b.resource_id,
    r.name AS resource_name,
    b.series_id,
    cs.remaining_sessions AS series_remaining,
    b.start_at,
    b.end_at,
    b.party_size,
    b.status,
    b.notes,
    b.place_preference,
    b.wishes,
    b.is_group_request,
    b.duo_booking,
    b.recurrence_rule,
    b.extra_fields
  FROM public.bookings b
  LEFT JOIN public.profiles p ON p.id = b.customer_id
  LEFT JOIN public.venue_staff vs ON vs.venue_id = b.venue_id AND vs.user_id = b.staff_id
  LEFT JOIN public.resources r ON r.id = b.resource_id
  LEFT JOIN public.customer_series cs ON cs.id = b.series_id
  WHERE b.venue_id = p_venue_id
    AND (p_date_from IS NULL OR (b.start_at AT TIME ZONE v_tz)::date >= p_date_from)
    AND (p_date_to IS NULL OR (b.start_at AT TIME ZONE v_tz)::date <= p_date_to)
    AND (p_staff_id IS NULL OR b.staff_id = p_staff_id)
  ORDER BY b.start_at ASC
  LIMIT v_lim OFFSET v_off;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_venue_bookings_with_meta(uuid, date, date, uuid, integer, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.quick_add_staff_booking(
  p_venue_id uuid,
  p_kind text,
  p_start_at timestamptz,
  p_party_size integer DEFAULT 2,
  p_service_id uuid DEFAULT NULL,
  p_staff_id uuid DEFAULT NULL,
  p_resource_id uuid DEFAULT NULL,
  p_customer_name text DEFAULT '',
  p_notes text DEFAULT NULL
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.bookings;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM public.create_booking(
    p_venue_id => p_venue_id,
    p_kind => p_kind,
    p_start_at => p_start_at,
    p_end_at => NULL,
    p_party_size => p_party_size,
    p_service_name => NULL,
    p_notes => p_notes,
    p_service_id => p_service_id,
    p_staff_id => p_staff_id,
    p_resource_id => p_resource_id,
    p_address_id => NULL,
    p_recurrence_id => NULL,
    p_source => 'staff',
    p_extra_fields => '{}'::jsonb,
    p_price_cents => NULL,
    p_customer_name => p_customer_name,
    p_place_preference => NULL,
    p_wishes => '{}'::text[],
    p_is_group_request => false,
    p_series_id => NULL,
    p_duo_booking => false,
    p_recurrence_rule => NULL,
    p_postcode => NULL
  );

  -- Detach staff actor's own user_id as customer_id for walk-ins added by staff
  UPDATE public.bookings
  SET customer_id = NULL, customer_name = btrim(coalesce(p_customer_name, ''))
  WHERE id = v_row.id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.quick_add_staff_booking(uuid, text, timestamptz, integer, uuid, uuid, uuid, text, text) TO authenticated;
