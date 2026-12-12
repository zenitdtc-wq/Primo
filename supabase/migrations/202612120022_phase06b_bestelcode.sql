-- Phase 06b — Bestelcode (scan-to-order at the counter) & "Toog zonder internet"
-- Strictly additive migration (never edits 0001–0021).
-- Spec references: PRIMO_SPEC.md §5.4.1, §5.1, §5.4, §16.7.18, §16.7.19;
-- docs/ENGAGEMENT_ENGINE.md §3–§4; docs/WIRING.md (W30, W31, W41).

-- ---------------------------------------------------------------------------
-- 1. Extend public.orders for counter Bestelcode drafts, 'making' status, and arrival time
-- ---------------------------------------------------------------------------
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS order_mode text NOT NULL DEFAULT 'pickup',
  ADD COLUMN IF NOT EXISTS arrive_at timestamptz NULL;

DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.orders'::regclass
      AND contype = 'c'
      AND (
        conname = 'chk_orders_status'
        OR pg_get_constraintdef(oid) ILIKE '%status = ANY%'
        OR pg_get_constraintdef(oid) ILIKE '%status IN%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS chk_orders_status;

ALTER TABLE public.orders
  ADD CONSTRAINT chk_orders_status CHECK (
    status IN (
      'draft', 'placed', 'accepted', 'making', 'preparing', 'ready',
      'out_for_delivery', 'picked_up', 'completed',
      'rejected', 'cancelled'
    )
  );

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS chk_orders_order_mode;

ALTER TABLE public.orders
  ADD CONSTRAINT chk_orders_order_mode CHECK (
    order_mode IN ('counter', 'pickup', 'delivery', 'venue')
  );

CREATE INDEX IF NOT EXISTS idx_orders_venue_arrive_at
  ON public.orders (venue_id, arrive_at)
  WHERE arrive_at IS NOT NULL AND status NOT IN ('rejected', 'cancelled');

-- ---------------------------------------------------------------------------
-- 2. public.order_codes (§5.4.1)
--    QR holds ONLY https://primoapp.org/c/{token} (random 128-bit token, stored SHA-256 hashed).
--    Never stores items/prices in the QR. Unique active 4-digit short_code per venue.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  basket_id uuid NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (char_length(token_hash) = 64),
  short_code char(4) NOT NULL CHECK (short_code ~ '^\d{4}$'),
  expires_at timestamptz NOT NULL,
  claimed_at timestamptz NULL,
  claimed_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'claimed', 'refused', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Unique 4-digit fallback short code per venue among currently active (unclaimed) codes
CREATE UNIQUE INDEX IF NOT EXISTS uq_order_codes_venue_short_active
  ON public.order_codes (venue_id, short_code)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_order_codes_venue_status_exp
  ON public.order_codes (venue_id, status, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_codes_customer
  ON public.order_codes (customer_id, created_at DESC);

ALTER TABLE public.order_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_codes FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS order_codes_select_own ON public.order_codes;
CREATE POLICY order_codes_select_own
  ON public.order_codes
  FOR SELECT
  TO authenticated
  USING (customer_id = auth.uid());

DROP POLICY IF EXISTS order_codes_select_staff ON public.order_codes;
CREATE POLICY order_codes_select_staff
  ON public.order_codes
  FOR SELECT
  TO authenticated
  USING (public.is_venue_member(venue_id));

REVOKE INSERT, UPDATE, DELETE ON public.order_codes FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. public.engagement_events (docs/ENGAGEMENT_ENGINE.md §4)
--    Append-only command/event log with deterministic dedupe_key for idempotent stamps & commands.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.engagement_events (
  id bigserial PRIMARY KEY,
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  customer_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  type text NOT NULL CHECK (char_length(btrim(type)) BETWEEN 2 AND 64),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key text NOT NULL UNIQUE,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_engagement_events_venue_at
  ON public.engagement_events (venue_id, occurred_at DESC);

ALTER TABLE public.engagement_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.engagement_events FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS engagement_events_select_staff ON public.engagement_events;
CREATE POLICY engagement_events_select_staff
  ON public.engagement_events
  FOR SELECT
  TO authenticated
  USING (public.is_venue_member(venue_id));

REVOKE INSERT, UPDATE, DELETE ON public.engagement_events FROM anon, authenticated;

-- Internal idempotent helper: emit engagement event + award max 1 daily stamp per venue
CREATE OR REPLACE FUNCTION public.award_daily_order_stamp(
  p_venue_id uuid,
  p_customer_id uuid,
  p_order_id uuid,
  p_event_type text DEFAULT 'order.completed'
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tz text;
  v_today text;
  v_stamp_dedupe text;
  v_inserted integer := 0;
BEGIN
  IF p_customer_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT coalesce(nullif(btrim(v.timezone), ''), 'Europe/Brussels')
  INTO v_tz
  FROM public.venues v WHERE v.id = p_venue_id;

  v_today := to_char(now() AT TIME ZONE coalesce(v_tz, 'Europe/Brussels'), 'YYYY-MM-DD');

  -- Record the domain command (e.g. order.completed) idempotently per order
  INSERT INTO public.engagement_events (venue_id, customer_id, type, payload, dedupe_key)
  VALUES (
    p_venue_id,
    p_customer_id,
    p_event_type,
    jsonb_build_object('order_id', p_order_id),
    p_event_type || ':' || p_order_id::text
  )
  ON CONFLICT (dedupe_key) DO NOTHING;

  -- Enforce max 1 order stamp per customer per venue per Brussels day (W30 / §5.4.1)
  v_stamp_dedupe := 'stamp:daily:' || p_venue_id::text || ':' || p_customer_id::text || ':' || v_today;

  INSERT INTO public.engagement_events (venue_id, customer_id, type, payload, dedupe_key)
  VALUES (
    p_venue_id,
    p_customer_id,
    'stamp.added',
    jsonb_build_object('order_id', p_order_id, 'reason', p_event_type),
    v_stamp_dedupe
  )
  ON CONFLICT (dedupe_key) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted > 0 THEN
    INSERT INTO public.loyalty_cards (venue_id, customer_id, stamps)
    VALUES (p_venue_id, p_customer_id, 1)
    ON CONFLICT (venue_id, customer_id) DO UPDATE
      SET stamps = public.loyalty_cards.stamps + 1,
          updated_at = now();
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Venue ordering settings & preorder pause (§5.4.1)
-- ---------------------------------------------------------------------------
ALTER TABLE public.venue_settings
  ADD COLUMN IF NOT EXISTS ordering jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE OR REPLACE FUNCTION public.get_effective_ordering_settings(p_venue_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_saved jsonb;
  v_cat_default text := 'option_off';
  v_default_preorder boolean;
  v_defaults jsonb;
BEGIN
  SELECT coalesce(vs.ordering, '{}'::jsonb)
  INTO v_saved
  FROM public.venue_settings vs
  WHERE vs.venue_id = p_venue_id;

  SELECT coalesce(c.preorder_default, 'option_off')
  INTO v_cat_default
  FROM public.venues v
  LEFT JOIN public.categories c ON c.id = v.category_id
  WHERE v.id = p_venue_id;

  v_default_preorder := (v_cat_default = 'on_timed');

  v_defaults := jsonb_build_object(
    'preorder_enabled', v_default_preorder,
    'min_lead_min', 15,
    'max_per_slot', 8,
    'pause_until', NULL,
    'code_expiry_min', 15
  );

  RETURN v_defaults || coalesce(v_saved, '{}'::jsonb);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_effective_ordering_settings(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.save_venue_ordering_settings(
  p_venue_id uuid,
  p_ordering jsonb
)
RETURNS public.venue_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.venue_settings;
  v_merged jsonb;
  v_lead integer;
  v_cap integer;
  v_exp integer;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_ordering IS NULL OR jsonb_typeof(p_ordering) <> 'object' THEN
    RAISE EXCEPTION 'Ordering settings must be a JSON object' USING ERRCODE = '22023';
  END IF;

  v_lead := greatest(5, least(240, coalesce((p_ordering ->> 'min_lead_min')::integer, 15)));
  v_cap := greatest(1, least(100, coalesce((p_ordering ->> 'max_per_slot')::integer, 8)));
  v_exp := greatest(5, least(60, coalesce((p_ordering ->> 'code_expiry_min')::integer, 15)));

  v_merged := p_ordering || jsonb_build_object(
    'min_lead_min', v_lead,
    'max_per_slot', v_cap,
    'code_expiry_min', v_exp
  );

  INSERT INTO public.venue_settings (venue_id, ordering)
  VALUES (p_venue_id, v_merged)
  ON CONFLICT (venue_id) DO UPDATE
    SET ordering = public.venue_settings.ordering || EXCLUDED.ordering,
        updated_at = now()
  RETURNING * INTO v_row;

  PERFORM public.emit_venue_event(p_venue_id, 'ordering', p_venue_id::text, 'ordering_settings_updated');
  PERFORM public.write_audit_log(
    p_venue_id,
    'save_venue_ordering_settings',
    'venue_settings',
    p_venue_id::text,
    jsonb_build_object('preorder_enabled', v_merged -> 'preorder_enabled', 'max_per_slot', v_cap)
  );
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_venue_ordering_settings(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.pause_venue_preorders(
  p_venue_id uuid,
  p_mode text
)
RETURNS public.venue_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tz text;
  v_today date;
  v_pause_until timestamptz;
  v_row public.venue_settings;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(nullif(btrim(v.timezone), ''), 'Europe/Brussels')
  INTO v_tz
  FROM public.venues v WHERE v.id = p_venue_id;
  v_today := (now() AT TIME ZONE coalesce(v_tz, 'Europe/Brussels'))::date;

  CASE p_mode
    WHEN '30' THEN v_pause_until := now() + interval '30 minutes';
    WHEN '60' THEN v_pause_until := now() + interval '60 minutes';
    WHEN 'rest_of_day' THEN v_pause_until := public.local_date_time_to_tz(v_today, '24:00:00'::time, v_tz);
    WHEN 'resume' THEN v_pause_until := NULL;
    ELSE
      RAISE EXCEPTION 'Invalid pause mode' USING ERRCODE = '22023';
  END CASE;

  INSERT INTO public.venue_settings (venue_id, ordering)
  VALUES (p_venue_id, jsonb_build_object('pause_until', v_pause_until))
  ON CONFLICT (venue_id) DO UPDATE
    SET ordering = public.venue_settings.ordering || jsonb_build_object('pause_until', v_pause_until),
        updated_at = now()
  RETURNING * INTO v_row;

  PERFORM public.emit_venue_event(p_venue_id, 'ordering', p_venue_id::text, 'preorder_pause_updated');
  PERFORM public.write_audit_log(p_venue_id, 'pause_venue_preorders', 'venue_settings', p_venue_id::text, jsonb_build_object('mode', p_mode, 'pause_until', v_pause_until));
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.pause_venue_preorders(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. available_preorder_slots(): 15-min arrival times respecting pause & slot cap
-- ---------------------------------------------------------------------------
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
  v_dow smallint;
  v_lead integer;
  v_cap integer;
  v_pause timestamptz;
  v_win record;
  v_cursor timestamptz;
  v_win_end timestamptz;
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
  v_dow := EXTRACT(DOW FROM v_today)::smallint;
  v_lead := greatest(5, least(240, coalesce((v_ord ->> 'min_lead_min')::integer, 15)));
  v_cap := greatest(1, least(100, coalesce((v_ord ->> 'max_per_slot')::integer, 8)));

  IF EXISTS (
    SELECT 1 FROM public.closures c
    WHERE c.venue_id = p_venue_id AND v_today BETWEEN c.date_from AND c.date_to
  ) THEN
    RETURN;
  END IF;

  FOR v_win IN
    SELECT oh.opens, oh.closes
    FROM public.opening_hours oh
    WHERE oh.venue_id = p_venue_id AND oh.weekday = v_dow
    ORDER BY oh.opens ASC
  LOOP
    v_cursor := public.local_date_time_to_tz(v_today, v_win.opens, v_tz);
    v_win_end := public.local_date_time_to_tz(v_today, v_win.closes, v_tz);

    WHILE v_cursor + interval '15 minutes' <= v_win_end LOOP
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

-- ---------------------------------------------------------------------------
-- 6. Customer RPC: create_order_code() (§5.4.1, W41)
--    Creates draft order + frozen prices + hashed 128-bit token + unique active 4-digit code.
--    Server-side enforces pause_until, preorder_enabled, min_lead_min, and max_per_slot!
-- ---------------------------------------------------------------------------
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

  v_ord := public.get_effective_ordering_settings(p_venue_id);
  v_exp_min := greatest(5, least(60, coalesce((v_ord ->> 'code_expiry_min')::integer, 15)));

  -- Server-side preorder enforcement when arrive_at is requested (§5.4.1 Acceptance)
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
    -- Advisory lock per venue + 15-min bucket to enforce slot cap under concurrency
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

  -- Expire stale active codes for this venue so short codes recycle cleanly
  UPDATE public.order_codes
  SET status = 'expired'
  WHERE venue_id = p_venue_id AND status = 'active' AND expires_at < now();

  -- Pass 1: validate items, freeze current server prices, check age tier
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

  -- Generate random 128-bit token (hex = 32 URL-safe chars) + unique active 4-digit short code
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

  -- Pass 2: insert frozen order_items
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

-- ---------------------------------------------------------------------------
-- 7. Staff RPC: lookup_order_code() — ticket preview with live price/stock diff check
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lookup_order_code(
  p_venue_id uuid,
  p_token_or_code text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_clean text := btrim(coalesce(p_token_or_code, ''));
  v_hash text;
  v_oc public.order_codes;
  v_order public.orders;
  v_first_name text := 'Klant';
  v_is_member boolean := false;
  v_stamps integer := 0;
  v_items jsonb := '[]'::jsonb;
  v_diffs jsonb := '[]'::jsonb;
  v_stock_warnings jsonb := '[]'::jsonb;
  v_it record;
  v_live_price integer;
  v_live_stock integer;
  v_prod public.products;
  v_var public.product_variants;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_venue_member(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_clean = '' THEN
    RAISE EXCEPTION 'CODE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_clean ~ '^\d{4}$' THEN
    SELECT * INTO v_oc
    FROM public.order_codes
    WHERE venue_id = p_venue_id AND short_code = v_clean
    ORDER BY created_at DESC
    LIMIT 1;
  ELSE
    v_hash := encode(digest(v_clean, 'sha256'), 'hex');
    SELECT * INTO v_oc
    FROM public.order_codes
    WHERE token_hash = v_hash
    LIMIT 1;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CODE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_oc.venue_id <> p_venue_id THEN
    RAISE EXCEPTION 'OTHER_VENUE' USING ERRCODE = '42501';
  END IF;

  IF v_oc.status = 'refused' THEN
    RAISE EXCEPTION 'CODE_ALREADY_USED' USING ERRCODE = '22023';
  END IF;

  IF v_oc.status = 'active' AND v_oc.expires_at < now() THEN
    RAISE EXCEPTION 'CODE_EXPIRED' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_oc.basket_id;

  IF v_order.customer_id IS NOT NULL THEN
    SELECT split_part(coalesce(nullif(btrim(p.display_name), ''), nullif(btrim(v_order.customer_name), ''), 'Klant'), ' ', 1)
    INTO v_first_name
    FROM public.profiles p WHERE p.id = v_order.customer_id;

    SELECT EXISTS (
      SELECT 1 FROM public.follows f WHERE f.venue_id = p_venue_id AND f.customer_id = v_order.customer_id
    ) INTO v_is_member;

    SELECT coalesce(lc.stamps, 0) INTO v_stamps
    FROM public.loyalty_cards lc
    WHERE lc.venue_id = p_venue_id AND lc.customer_id = v_order.customer_id;
  END IF;

  FOR v_it IN SELECT * FROM public.order_items WHERE order_id = v_order.id ORDER BY id ASC LOOP
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'id', v_it.id,
      'product_id', v_it.product_id,
      'variant_id', v_it.variant_id,
      'bundle_id', v_it.bundle_id,
      'product_name', v_it.product_name,
      'quantity', v_it.quantity,
      'unit', v_it.unit,
      'unit_price_cents', v_it.unit_price_cents,
      'age_restricted', v_it.age_restricted
    ));

    -- Compare frozen unit price & tracked stock against live catalog (§5.4.1)
    IF v_it.product_id IS NOT NULL THEN
      SELECT * INTO v_prod FROM public.products WHERE id = v_it.product_id;
      IF FOUND THEN
        v_live_price := v_prod.base_price_cents;
        v_live_stock := v_prod.stock_qty;
        IF v_it.variant_id IS NOT NULL THEN
          SELECT * INTO v_var FROM public.product_variants WHERE id = v_it.variant_id;
          IF FOUND THEN
            v_live_price := greatest(0, v_prod.base_price_cents + v_var.price_delta_cents);
            v_live_stock := v_var.stock_qty;
          END IF;
        END IF;

        IF v_live_price <> v_it.unit_price_cents THEN
          v_diffs := v_diffs || jsonb_build_array(jsonb_build_object(
            'item_id', v_it.id,
            'product_name', v_it.product_name,
            'frozen_cents', v_it.unit_price_cents,
            'current_cents', v_live_price
          ));
        END IF;

        IF v_prod.stock_mode = 'tracked' AND v_live_stock < ceil(v_it.quantity) THEN
          v_stock_warnings := v_stock_warnings || jsonb_build_array(jsonb_build_object(
            'item_id', v_it.id,
            'product_name', v_it.product_name,
            'requested', v_it.quantity,
            'available', v_live_stock
          ));
        END IF;
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'order_code_id', v_oc.id,
    'order_id', v_order.id,
    'short_code', btrim(v_oc.short_code),
    'code_status', v_oc.status,
    'already_claimed', (v_oc.status = 'claimed'),
    'order_status', v_order.status,
    'expires_at', v_oc.expires_at,
    'arrive_at', v_order.arrive_at,
    'total_cents', v_order.total_cents,
    'requires_age', v_order.requires_age,
    'notes', v_order.notes,
    'customer_first_name', coalesce(v_first_name, 'Klant'),
    'is_member', coalesce(v_is_member, false),
    'stamps', coalesce(v_stamps, 0),
    'items', v_items,
    'price_changed', (jsonb_array_length(v_diffs) > 0),
    'price_diffs', v_diffs,
    'stock_warnings', v_stock_warnings
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.lookup_order_code(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 8. Staff RPC: claim_order_code() — idempotent on token, Accepteren / Aanpassen / Weigeren
--    Supports offline sync via p_offline_queued_at ("Toog zonder internet").
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_order_code(
  p_venue_id uuid,
  p_token_or_code text,
  p_action text DEFAULT 'accept',
  p_removed_item_ids uuid[] DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_offline_queued_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean text := btrim(coalesce(p_token_or_code, ''));
  v_hash text;
  v_oc public.order_codes;
  v_order public.orders;
  v_venue public.venues;
  v_cust_locale text := 'nl-BE';
  v_it record;
  v_prod public.products;
  v_new_total integer;
  v_stamp_added boolean := false;
  v_effective_now timestamptz := coalesce(p_offline_queued_at, now());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_action NOT IN ('accept', 'adjust', 'refuse') THEN
    RAISE EXCEPTION 'Invalid action' USING ERRCODE = '22023';
  END IF;

  IF v_clean ~ '^\d{4}$' THEN
    SELECT * INTO v_oc
    FROM public.order_codes
    WHERE venue_id = p_venue_id AND short_code = v_clean
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;
  ELSE
    v_hash := encode(digest(v_clean, 'sha256'), 'hex');
    SELECT * INTO v_oc
    FROM public.order_codes
    WHERE token_hash = v_hash
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CODE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF v_oc.venue_id <> p_venue_id THEN
    RAISE EXCEPTION 'OTHER_VENUE' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_oc.basket_id FOR UPDATE;
  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;

  -- Idempotency on token (§5.4.1 Acceptance): double scan creates exactly ONE order
  IF v_oc.status = 'claimed' THEN
    IF p_action = 'accept' AND p_offline_queued_at IS NULL THEN
      RETURN jsonb_build_object(
        'idempotent', true,
        'order', to_jsonb(v_order),
        'stamp_added', false
      );
    ELSE
      RAISE EXCEPTION 'CODE_ALREADY_USED' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_oc.status = 'refused' THEN
    RAISE EXCEPTION 'CODE_ALREADY_USED' USING ERRCODE = '22023';
  END IF;

  IF v_oc.status = 'expired' OR v_oc.expires_at < v_effective_now THEN
    UPDATE public.order_codes SET status = 'expired' WHERE id = v_oc.id AND status = 'active';
    RAISE EXCEPTION 'CODE_EXPIRED' USING ERRCODE = '22023';
  END IF;

  IF v_order.customer_id IS NOT NULL THEN
    SELECT coalesce(p.locale, 'nl-BE') INTO v_cust_locale
    FROM public.profiles p WHERE p.id = v_order.customer_id;
  END IF;

  -- Refuse action
  IF p_action = 'refuse' THEN
    UPDATE public.order_codes
    SET status = 'refused', claimed_at = now(), claimed_by = v_uid
    WHERE id = v_oc.id;

    UPDATE public.orders
    SET status = 'rejected', rejected_reason = nullif(btrim(coalesce(p_reason, '')), '')
    WHERE id = v_order.id
    RETURNING * INTO v_order;

    PERFORM public.write_audit_log(p_venue_id, 'claim_order_code_refuse', 'order_codes', v_oc.id::text, jsonb_build_object('order_id', v_order.id));
    RETURN jsonb_build_object('idempotent', false, 'order', to_jsonb(v_order), 'stamp_added', false);
  END IF;

  -- Adjust action: remove selected items & notify customer
  IF p_action = 'adjust' AND p_removed_item_ids IS NOT NULL AND cardinality(p_removed_item_ids) > 0 THEN
    DELETE FROM public.order_items
    WHERE order_id = v_order.id AND id = ANY(p_removed_item_ids);

    IF NOT EXISTS (SELECT 1 FROM public.order_items WHERE order_id = v_order.id) THEN
      RAISE EXCEPTION 'Cart cannot be empty after adjust' USING ERRCODE = '22023';
    END IF;

    SELECT coalesce(sum(round(unit_price_cents * quantity)), 0)::integer
    INTO v_new_total
    FROM public.order_items
    WHERE order_id = v_order.id;

    UPDATE public.orders
    SET subtotal_cents = v_new_total, total_cents = v_new_total + delivery_fee_cents
    WHERE id = v_order.id
    RETURNING * INTO v_order;

    IF v_order.customer_id IS NOT NULL THEN
      PERFORM public.enqueue_notification(
        v_order.customer_id, NULL, p_venue_id, 'order.adjusted',
        jsonb_build_object(
          'order_id', v_order.id,
          'order_code', v_order.order_code,
          'subject', CASE WHEN v_cust_locale = 'en'
            THEN format('Order #%s adjusted at the counter', v_order.order_code)
            ELSE format('Bestelling #%s aangepast aan de toog', v_order.order_code) END,
          'body', CASE WHEN v_cust_locale = 'en'
            THEN 'An item was removed from your order at the counter.'
            ELSE 'Een item werd verwijderd uit je bestelling aan de toog.' END
        ),
        'in_app', now()
      );
    END IF;
  END IF;

  -- Decrement tracked stock on claim
  FOR v_it IN SELECT * FROM public.order_items WHERE order_id = v_order.id AND product_id IS NOT NULL LOOP
    SELECT * INTO v_prod FROM public.products WHERE id = v_it.product_id FOR UPDATE;
    IF FOUND AND v_prod.stock_mode = 'tracked' THEN
      IF v_it.variant_id IS NOT NULL THEN
        UPDATE public.product_variants
        SET stock_qty = greatest(0, stock_qty - ceil(v_it.quantity)::integer)
        WHERE id = v_it.variant_id;
      ELSE
        UPDATE public.products
        SET stock_qty = greatest(0, stock_qty - ceil(v_it.quantity)::integer)
        WHERE id = v_prod.id;
      END IF;
    END IF;
  END LOOP;

  -- Claim code & move order to 'making' ("In de maak aan de toog", W30)
  UPDATE public.order_codes
  SET status = 'claimed', claimed_at = now(), claimed_by = v_uid
  WHERE id = v_oc.id;

  UPDATE public.orders
  SET status = 'making'
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  -- Award daily stamp idempotently (max 1/day per venue, W30)
  v_stamp_added := public.award_daily_order_stamp(p_venue_id, v_order.customer_id, v_order.id, 'order.accepted_counter');

  PERFORM public.write_audit_log(
    p_venue_id, 'claim_order_code', 'order_codes', v_oc.id::text,
    jsonb_build_object('order_id', v_order.id, 'action', p_action, 'offline', (p_offline_queued_at IS NOT NULL), 'stamp_added', v_stamp_added)
  );

  RETURN jsonb_build_object(
    'idempotent', false,
    'order', to_jsonb(v_order),
    'stamp_added', v_stamp_added
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.claim_order_code(uuid, text, text, uuid[], text, timestamptz) TO authenticated;

-- ---------------------------------------------------------------------------
-- 9. Upgrade update_order_status() to emit engine command 'order.completed' on pickup/completion
-- ---------------------------------------------------------------------------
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
    IF v_old.customer_id = v_uid AND v_old.status IN ('draft', 'placed') AND p_status = 'cancelled' THEN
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

  -- Emit engine command 'order.completed' on pickup / completion for idempotent stamp (§5.4.1 / ENGAGEMENT_ENGINE)
  IF p_status IN ('picked_up', 'completed') AND v_old.status NOT IN ('picked_up', 'completed') THEN
    PERFORM public.award_daily_order_stamp(v_row.venue_id, v_row.customer_id, v_row.id, 'order.completed');
  END IF;

  PERFORM public.write_audit_log(
    v_row.venue_id, 'update_order_status', 'orders', v_row.id::text,
    jsonb_build_object('old_status', v_old.status, 'status', p_status, 'age_verified_at_pickup', v_row.age_verified_at_pickup)
  );

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_order_status(uuid, text, text, boolean) TO authenticated;

-- ---------------------------------------------------------------------------
-- 10. Upgrade order notifications: no push on draft (W41), 'making' = Bevestigd (W30), 'ready' = Klaar (W31)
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
  v_fulfilment text := coalesce(p_payload ->> 'fulfilment', 'pickup');
  v_delivery_date text := coalesce(p_payload ->> 'delivery_date', '');
  v_subject text;
  v_body text;
BEGIN
  CASE p_template
    WHEN 'order.placed' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s received at %s', v_code, v_venue) ELSE format('Bestelling #%s ontvangen bij %s', v_code, v_venue) END;
      IF v_fulfilment = 'delivery' THEN
        v_body := CASE WHEN v_en THEN format('Scheduled for delivery on %s.', v_delivery_date) ELSE format('Levering gepland op %s.', v_delivery_date) END;
      ELSE
        v_body := CASE WHEN v_en THEN format('Pickup around %s. We will notify you when it is ready.', v_time) ELSE format('Afhaling rond %s. Je krijgt bericht zodra het klaarstaat.', v_time) END;
      END IF;
    WHEN 'order.new_for_venue' THEN
      v_subject := CASE WHEN v_en THEN format('New order #%s', v_code) ELSE format('Nieuwe bestelling #%s', v_code) END;
      IF v_fulfilment = 'delivery' THEN
        v_body := CASE WHEN v_en THEN format('Delivery order #%s for %s.', v_code, v_delivery_date) ELSE format('Leverbestelling #%s voor %s.', v_code, v_delivery_date) END;
      ELSE
        v_body := CASE WHEN v_en THEN format('Order #%s for pickup at %s.', v_code, v_time) ELSE format('Bestelling #%s voor afhaling om %s.', v_code, v_time) END;
      END IF;
    WHEN 'order.making' THEN
      v_subject := CASE WHEN v_en THEN format('Confirmed: order #%s', v_code) ELSE format('Bevestigd: bestelling #%s', v_code) END;
      v_body := CASE WHEN v_en THEN format('Order #%s is being made at the counter at %s.', v_code, v_venue) ELSE format('Bestelling #%s is in de maak aan de toog bij %s.', v_code, v_venue) END;
    WHEN 'order.accepted' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s accepted by %s', v_code, v_venue) ELSE format('Bestelling #%s aanvaard door %s', v_code, v_venue) END;
      v_body := CASE WHEN v_en THEN 'Your order is confirmed.' ELSE 'Je bestelling is aanvaard.' END;
    WHEN 'order.preparing' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s is being prepared', v_code) ELSE format('Bestelling #%s is in voorbereiding', v_code) END;
      v_body := CASE WHEN v_en THEN 'Your order is now being prepared.' ELSE 'We zijn bezig met je bestelling.' END;
    WHEN 'order.ready' THEN
      v_subject := CASE WHEN v_en THEN format('Your order #%s is ready!', v_code) ELSE format('Je bestelling #%s is klaar!', v_code) END;
      v_body := CASE WHEN v_en THEN format('Ready at the counter at %s.', v_venue) ELSE format('Klaar aan de toog bij %s.', v_venue) END;
    WHEN 'order.out_for_delivery' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s is on its way!', v_code) ELSE format('Bestelling #%s is onderweg!', v_code) END;
      v_body := CASE WHEN v_en THEN format('%s is delivering order #%s.', v_venue, v_code) ELSE format('%s levert bestelling #%s.', v_venue, v_code) END;
    WHEN 'order.completed' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s completed', v_code) ELSE format('Bestelling #%s afgerond', v_code) END;
      v_body := CASE WHEN v_en THEN format('Thank you for ordering at %s.', v_venue) ELSE format('Bedankt voor je bestelling bij %s.', v_venue) END;
    WHEN 'order.rejected' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s was not accepted', v_code) ELSE format('Bestelling #%s niet aangenomen', v_code) END;
      v_body := CASE WHEN v_en THEN coalesce(p_payload ->> 'rejected_reason', 'Ask at the counter.') ELSE coalesce(p_payload ->> 'rejected_reason', 'Vraag het even aan de toog.') END;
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
  -- W41: draft counter Bestelcodes wait for scan without pushing the owner or customer
  IF TG_OP = 'INSERT' AND NEW.status = 'draft' THEN
    RETURN NEW;
  END IF;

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
    'fulfilment', NEW.fulfilment,
    'delivery_date', coalesce(NEW.delivery_date::text, ''),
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

-- ---------------------------------------------------------------------------
-- 11. Upgrade venue_public_state() ordering payload + GDPR parity
-- ---------------------------------------------------------------------------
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
  v_look_settings jsonb;
  v_settings jsonb;
  v_shop_settings jsonb;
  v_ordering_settings jsonb;
  v_checkin jsonb;
  v_hours jsonb;
  v_windows jsonb;
  v_posts jsonb;
  v_products jsonb;
  v_bundles jsonb;
  v_services jsonb;
  v_program jsonb;
  v_crowd_level integer;
  v_crowd_label text;
  v_show_primeurs boolean;
BEGIN
  SELECT * INTO v_venue
  FROM public.venues v
  WHERE v.id = p_venue_id
    AND (v.status = 'published' OR public.is_venue_member(v.id));

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_look
  FROM public.looks l
  WHERE l.slug = coalesce(v_venue.look_slug, 'bistro');

  SELECT coalesce(vs.look, '{}'::jsonb)
  INTO v_look_settings
  FROM public.venue_settings vs
  WHERE vs.venue_id = p_venue_id;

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
      AND (v_show_primeurs OR type <> 'offer')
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
      'look_slug', coalesce(v_venue.look_slug, 'bistro'),
      'accent_color', coalesce(v_venue.accent_color, '#E07A5F'),
      'cover_url', v_venue.cover_url,
      'cover_focal_x', coalesce(v_venue.cover_focal_x, 0.5),
      'cover_focal_y', coalesce(v_venue.cover_focal_y, 0.5),
      'tone', coalesce(v_venue.tone, 'normal'),
      'primo_code', btrim(v_venue.primo_code),
      'is_demo', v_venue.is_demo
    ),
    'look', jsonb_build_object(
      'slug', coalesce(v_venue.look_slug, 'bistro'),
      'accent_color', coalesce(v_venue.accent_color, '#E07A5F'),
      'scheme', v_look_settings ->> 'scheme',
      'glare', coalesce(v_look_settings ->> 'glare', 'random'),
      'background', coalesce(v_look_settings ->> 'background', 'foto'),
      'edges', coalesce(v_look_settings ->> 'edges', 'spin'),
      'premium', coalesce(v_look.premium, false),
      'no_cartoon', coalesce(v_look.no_cartoon, false),
      'show_primeurs', v_show_primeurs,
      'starter_badge', coalesce((v_look.rules ->> 'starter_badge')::boolean, false)
    ),
    'crowd', jsonb_build_object(
      'level', v_crowd_level,
      'label', v_crowd_label,
      'bubble', coalesce(v_live.bubble, ''),
      'updated_at', coalesce(v_live.updated_at, v_venue.created_at, now())
    ),
    'opening_hours', v_hours,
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
    'story', coalesce(v_venue.tagline, ''),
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
