-- Phase 06 — Winkel (Shop): live catalog extensions (units, min qty, stock alerts,
-- featured products, algemene-winkel product kinds & EU supplement claim rules),
-- product_holds ("hou er een voor mij opzij"), shop pickup/delivery settings,
-- delivery rounds, packing list totals, product bundles, secondary fitting appointment,
-- strict RLS, SECURITY DEFINER RPCs, and Realtime wiring.
-- Strictly additive migration (never edits 0001–0020).
-- Spec references: PRIMO_SPEC.md §3.2, §3.5, §5.4, §9, §17.8; docs/WIRING.md.

-- ---------------------------------------------------------------------------
-- 1. EU-authorised health claims lookup table (§9, OPEN_CHECKS.md #47)
--    Supplements may ONLY reference claims from this controlled list, never free text.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.eu_health_claims (
  code text PRIMARY KEY CHECK (code ~ '^[a-z0-9_]{2,64}$'),
  nutrient text NOT NULL CHECK (char_length(btrim(nutrient)) BETWEEN 1 AND 80),
  claim_nl text NOT NULL CHECK (char_length(btrim(claim_nl)) BETWEEN 5 AND 300),
  claim_en text NOT NULL CHECK (char_length(btrim(claim_en)) BETWEEN 5 AND 300),
  regulation_ref text NOT NULL DEFAULT 'EU 1924/2006',
  sort_order integer NOT NULL DEFAULT 0
);

ALTER TABLE public.eu_health_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eu_health_claims FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS eu_health_claims_select_public ON public.eu_health_claims;
CREATE POLICY eu_health_claims_select_public
  ON public.eu_health_claims
  FOR SELECT
  TO anon, authenticated
  USING (true);

REVOKE INSERT, UPDATE, DELETE ON public.eu_health_claims FROM anon, authenticated;

INSERT INTO public.eu_health_claims (code, nutrient, claim_nl, claim_en, regulation_ref, sort_order)
VALUES
  (
    'vit_d_bones',
    'Vitamine D',
    'Vitamine D draagt bij tot de instandhouding van normale botten.',
    'Vitamin D contributes to the maintenance of normal bones.',
    'EU 432/2012 (1924/2006)',
    1
  ),
  (
    'vit_d_immune',
    'Vitamine D',
    'Vitamine D draagt bij tot de normale werking van het immuunsysteem.',
    'Vitamin D contributes to the normal function of the immune system.',
    'EU 432/2012 (1924/2006)',
    2
  ),
  (
    'vit_c_immune',
    'Vitamine C',
    'Vitamine C draagt bij tot de normale werking van het immuunsysteem.',
    'Vitamin C contributes to the normal function of the immune system.',
    'EU 432/2012 (1924/2006)',
    3
  ),
  (
    'magnesium_fatigue',
    'Magnesium',
    'Magnesium draagt bij tot de vermindering van vermoeidheid en moeheid.',
    'Magnesium contributes to a reduction of tiredness and fatigue.',
    'EU 432/2012 (1924/2006)',
    4
  ),
  (
    'iron_blood',
    'IJzer',
    'IJzer draagt bij tot de normale vorming van rode bloedcellen en hemoglobine.',
    'Iron contributes to normal formation of red blood cells and haemoglobin.',
    'EU 432/2012 (1924/2006)',
    5
  ),
  (
    'calcium_bones',
    'Calcium',
    'Calcium is nodig voor de instandhouding van normale botten en tanden.',
    'Calcium is needed for the maintenance of normal bones and teeth.',
    'EU 432/2012 (1924/2006)',
    6
  ),
  (
    'zinc_skin_immune',
    'Zink',
    'Zink draagt bij tot de instandhouding van een normale huid en het immuunsysteem.',
    'Zinc contributes to the maintenance of normal skin and normal immune function.',
    'EU 432/2012 (1924/2006)',
    7
  ),
  (
    'vit_b12_energy',
    'Vitamine B12',
    'Vitamine B12 draagt bij tot een normaal energieleverend metabolisme.',
    'Vitamin B12 contributes to normal energy-yielding metabolism.',
    'EU 432/2012 (1924/2006)',
    8
  )
ON CONFLICT (code) DO UPDATE SET
  nutrient = EXCLUDED.nutrient,
  claim_nl = EXCLUDED.claim_nl,
  claim_en = EXCLUDED.claim_en,
  regulation_ref = EXCLUDED.regulation_ref,
  sort_order = EXCLUDED.sort_order;

-- ---------------------------------------------------------------------------
-- 2. Extend public.products & public.bundles (§3.2, §5.4, §9)
-- ---------------------------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS product_kind text NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS supplement_claim_code text NULL REFERENCES public.eu_health_claims(code) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS featured boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS made_to_order boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS lead_time_days integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS min_order_qty numeric(10,3) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS qty_step numeric(10,3) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS low_stock_threshold integer NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS is_sample boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_products_product_kind') THEN
    ALTER TABLE public.products
      ADD CONSTRAINT chk_products_product_kind
      CHECK (product_kind IN ('general', 'verzorging', 'voeding', 'supplement'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_products_lead_time_days') THEN
    ALTER TABLE public.products
      ADD CONSTRAINT chk_products_lead_time_days
      CHECK (lead_time_days BETWEEN 0 AND 60);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_products_min_order_qty') THEN
    ALTER TABLE public.products
      ADD CONSTRAINT chk_products_min_order_qty
      CHECK (min_order_qty > 0 AND min_order_qty <= 100000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_products_qty_step') THEN
    ALTER TABLE public.products
      ADD CONSTRAINT chk_products_qty_step
      CHECK (qty_step > 0 AND qty_step <= 10000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_products_low_stock_threshold') THEN
    ALTER TABLE public.products
      ADD CONSTRAINT chk_products_low_stock_threshold
      CHECK (low_stock_threshold >= 0 AND low_stock_threshold <= 10000);
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_products_venue_featured
  ON public.products (venue_id, featured, sort_order)
  WHERE active = true AND featured = true;

ALTER TABLE public.bundles
  ADD COLUMN IF NOT EXISTS focal_x numeric(4,3) NOT NULL DEFAULT 0.500,
  ADD COLUMN IF NOT EXISTS focal_y numeric(4,3) NOT NULL DEFAULT 0.500,
  ADD COLUMN IF NOT EXISTS is_sample boolean NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------------
-- 3. Config-over-code metadata on categories (algemene-winkel product kinds)
-- ---------------------------------------------------------------------------
UPDATE public.categories
SET
  extra_capabilities = CASE
    WHEN NOT ('product_kinds' = ANY(extra_capabilities))
      THEN array_append(extra_capabilities, 'product_kinds')
    ELSE extra_capabilities
  END,
  labels = coalesce(labels, '{}'::jsonb) || jsonb_build_object(
    'product_kinds', jsonb_build_array('verzorging', 'voeding', 'supplement')
  )
WHERE slug = 'algemene-winkel';

-- ---------------------------------------------------------------------------
-- 4. Shop settings on public.venue_settings (§5.4)
-- ---------------------------------------------------------------------------
ALTER TABLE public.venue_settings
  ADD COLUMN IF NOT EXISTS shop jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE OR REPLACE FUNCTION public.get_effective_shop_settings(p_venue_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_saved jsonb;
  v_caps text[] := '{}'::text[];
  v_defaults jsonb;
BEGIN
  SELECT coalesce(vs.shop, '{}'::jsonb)
  INTO v_saved
  FROM public.venue_settings vs
  WHERE vs.venue_id = p_venue_id;

  SELECT coalesce(c.extra_capabilities, '{}'::text[])
  INTO v_caps
  FROM public.venues v
  LEFT JOIN public.categories c ON c.id = v.category_id
  WHERE v.id = p_venue_id;

  v_defaults := jsonb_build_object(
    'pickup_enabled', true,
    'pickup_lead_time_min', 30,
    'pickup_slot_step_min', 15,
    'order_before_time', '',
    'order_before_next_day_offset', 1,
    'delivery_enabled', ('delivery' = ANY(v_caps)),
    'delivery_postcodes', '[]'::jsonb,
    'delivery_min_order_cents', 0,
    'delivery_fee_cents', 0,
    'delivery_weekdays', jsonb_build_array(2, 4, 6),
    'delivery_weekday_postcodes', '{}'::jsonb,
    'delivery_lead_days', 1,
    'delivery_order_before_time', '16:00',
    'gift_message_enabled', true,
    'hold_enabled', true,
    'secondary_appointment_enabled', ('appointment' = ANY(v_caps))
  );

  RETURN v_defaults || coalesce(v_saved, '{}'::jsonb);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_effective_shop_settings(uuid) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Extend public.orders & public.order_items (§3.5, §5.4)
-- ---------------------------------------------------------------------------
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS delivery_date date NULL,
  ADD COLUMN IF NOT EXISTS subtotal_cents integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS delivery_fee_cents integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS gift_message text NULL,
  ADD COLUMN IF NOT EXISTS delivery_postcode text NULL,
  ADD COLUMN IF NOT EXISTS delivery_address_snapshot text NULL,
  ADD COLUMN IF NOT EXISTS linked_booking_id uuid NULL REFERENCES public.bookings(id) ON DELETE SET NULL;

-- Backfill subtotal_cents on any pre-existing Phase 04 orders
UPDATE public.orders
SET subtotal_cents = total_cents
WHERE subtotal_cents = 0 AND total_cents > 0;

-- Drop old inline status CHECK on orders and replace with unified Horeca + Shop statuses
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.orders'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status IN%'
  LOOP
    EXECUTE format('ALTER TABLE public.orders DROP CONSTRAINT %I', v_con.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.orders
  ADD CONSTRAINT chk_orders_status CHECK (
    status IN (
      'placed', 'accepted', 'preparing', 'ready',
      'out_for_delivery', 'picked_up', 'completed',
      'rejected', 'cancelled'
    )
  );

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_orders_subtotal_cents') THEN
    ALTER TABLE public.orders ADD CONSTRAINT chk_orders_subtotal_cents CHECK (subtotal_cents >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_orders_delivery_fee_cents') THEN
    ALTER TABLE public.orders ADD CONSTRAINT chk_orders_delivery_fee_cents CHECK (delivery_fee_cents >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_orders_gift_message_len') THEN
    ALTER TABLE public.orders ADD CONSTRAINT chk_orders_gift_message_len CHECK (gift_message IS NULL OR char_length(gift_message) <= 300);
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_orders_venue_delivery_day
  ON public.orders (venue_id, delivery_date, delivery_postcode)
  WHERE fulfilment = 'delivery';

-- Upgrade order_items.quantity to support mazout liters (e.g. 500 l) & decimal kg (e.g. 1.5 kg)
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.order_items'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%quantity%'
  LOOP
    EXECUTE format('ALTER TABLE public.order_items DROP CONSTRAINT %I', v_con.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.order_items
  ALTER COLUMN quantity TYPE numeric(10,3) USING quantity::numeric(10,3),
  ADD COLUMN IF NOT EXISTS unit text NOT NULL DEFAULT 'piece';

ALTER TABLE public.order_items
  ADD CONSTRAINT chk_order_items_quantity CHECK (quantity > 0 AND quantity <= 100000);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_order_items_unit') THEN
    ALTER TABLE public.order_items
      ADD CONSTRAINT chk_order_items_unit CHECK (unit IN ('piece', 'kg', 'l', 'pack', 'bundle'));
  END IF;
END;
$$;

-- Allow active venue staff to read customer_addresses linked to delivery orders for their venue
DROP POLICY IF EXISTS customer_addresses_select_order_venue ON public.customer_addresses;
CREATE POLICY customer_addresses_select_order_venue
  ON public.customer_addresses
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.address_id = customer_addresses.id
        AND public.is_venue_member(o.venue_id)
    )
  );

-- ---------------------------------------------------------------------------
-- 6. public.product_holds ("Hou er een voor mij opzij", §5.4 algemene winkel)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id uuid NULL REFERENCES public.product_variants(id) ON DELETE SET NULL,
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_name text NOT NULL DEFAULT '',
  product_name text NOT NULL CHECK (char_length(btrim(product_name)) BETWEEN 1 AND 160),
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 50),
  notes text NULL CHECK (notes IS NULL OR char_length(notes) <= 300),
  status text NOT NULL DEFAULT 'requested' CHECK (
    status IN ('requested', 'ready', 'picked_up', 'cancelled')
  ),
  ready_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_product_holds_venue_status
  ON public.product_holds (venue_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_product_holds_customer
  ON public.product_holds (customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_product_holds_product_status
  ON public.product_holds (product_id, status);

DROP TRIGGER IF EXISTS trg_touch_product_holds_updated_at ON public.product_holds;
CREATE TRIGGER trg_touch_product_holds_updated_at
  BEFORE UPDATE ON public.product_holds
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.product_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_holds FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS product_holds_select_own ON public.product_holds;
CREATE POLICY product_holds_select_own
  ON public.product_holds
  FOR SELECT
  TO authenticated
  USING (customer_id = auth.uid());

DROP POLICY IF EXISTS product_holds_select_staff ON public.product_holds;
CREATE POLICY product_holds_select_staff
  ON public.product_holds
  FOR SELECT
  TO authenticated
  USING (public.is_venue_member(venue_id));

REVOKE INSERT, UPDATE, DELETE ON public.product_holds FROM anon, authenticated;

DROP TRIGGER IF EXISTS trg_venue_event_product_holds ON public.product_holds;
CREATE TRIGGER trg_venue_event_product_holds
  AFTER INSERT OR UPDATE OR DELETE ON public.product_holds
  FOR EACH ROW EXECUTE FUNCTION public.trg_emit_venue_event_generic('order');

DROP TRIGGER IF EXISTS trg_venue_event_product_variants ON public.product_variants;
CREATE TRIGGER trg_venue_event_product_variants
  AFTER INSERT OR UPDATE OR DELETE ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.trg_emit_venue_event_generic('product');

DROP TRIGGER IF EXISTS trg_venue_event_bundles ON public.bundles;
CREATE TRIGGER trg_venue_event_bundles
  AFTER INSERT OR UPDATE OR DELETE ON public.bundles
  FOR EACH ROW EXECUTE FUNCTION public.trg_emit_venue_event_generic('product');

DO $$
DECLARE
  v_tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_tbl IN ARRAY ARRAY['product_holds', 'product_variants', 'bundles'] LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
      END IF;
    END LOOP;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Supplement text guardrail (§9 algemene winkel)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_supplement_text(p_text text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT NOT (
    lower(coalesce(p_text, '')) ~ '\m(geneest|genezen|voorkomt|voorkomen|behandelt|behandelen|ziekte|ziektes|ziekten|kanker|griep|geneesmiddel|geneesmiddelen|medicijn|medicijnen|cure|cures|cured|prevent|prevents|prevention|treat|treats|treatment|disease|diseases|cancer|flu|influenza|medicine|medicines)\M'
  );
$$;

-- ---------------------------------------------------------------------------
-- 8. Upgraded save_product() + reorder_products() + save_shop_bundle() (W26)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.save_product(
  uuid, uuid, text, text, text, text, integer, text, text, integer, text[], text, boolean, boolean, integer, numeric, numeric
);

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
  p_sort_order integer DEFAULT 0,
  p_focal_x numeric DEFAULT NULL,
  p_focal_y numeric DEFAULT NULL,
  p_product_kind text DEFAULT 'general',
  p_supplement_claim_code text DEFAULT NULL,
  p_featured boolean DEFAULT false,
  p_made_to_order boolean DEFAULT false,
  p_lead_time_days integer DEFAULT 0,
  p_min_order_qty numeric DEFAULT 1,
  p_qty_step numeric DEFAULT 1,
  p_low_stock_threshold integer DEFAULT 3,
  p_is_sample boolean DEFAULT false
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.products;
  v_fx numeric(4,3) := least(1.000, greatest(0.000, coalesce(p_focal_x, 0.500)))::numeric(4,3);
  v_fy numeric(4,3) := least(1.000, greatest(0.000, coalesce(p_focal_y, 0.500)))::numeric(4,3);
  v_kind text := coalesce(nullif(btrim(p_product_kind), ''), 'general');
  v_claim text := nullif(btrim(coalesce(p_supplement_claim_code, '')), '');
  v_min_qty numeric(10,3) := greatest(0.001, least(100000, coalesce(p_min_order_qty, 1)))::numeric(10,3);
  v_step numeric(10,3) := greatest(0.001, least(10000, coalesce(p_qty_step, 1)))::numeric(10,3);
  v_stock_mode text := CASE WHEN coalesce(p_made_to_order, false) THEN 'none' ELSE coalesce(nullif(btrim(p_stock_mode), ''), 'none') END;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_kind NOT IN ('general', 'verzorging', 'voeding', 'supplement') THEN
    RAISE EXCEPTION 'INVALID_PRODUCT_KIND' USING ERRCODE = '22023';
  END IF;

  -- §9 Supplement rules: refuse medical/disease words; claim must come from eu_health_claims
  IF v_kind = 'supplement' THEN
    IF NOT public.validate_supplement_text(p_name) OR NOT public.validate_supplement_text(p_description) THEN
      RAISE EXCEPTION 'SUPPLEMENT_FORBIDDEN_WORD' USING ERRCODE = '22023';
    END IF;
    IF v_claim IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.eu_health_claims c WHERE c.code = v_claim) THEN
      RAISE EXCEPTION 'INVALID_SUPPLEMENT_CLAIM' USING ERRCODE = '22023';
    END IF;
  ELSE
    v_claim := NULL;
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.products (
      venue_id, name, description, image_url, focal_x, focal_y, category, base_price_cents, unit,
      stock_mode, stock_qty, allergens, age_restricted, allow_prerequest, active, sort_order,
      product_kind, supplement_claim_code, featured, made_to_order, lead_time_days,
      min_order_qty, qty_step, low_stock_threshold, is_sample
    )
    VALUES (
      p_venue_id, btrim(p_name), coalesce(p_description, ''), nullif(btrim(coalesce(p_image_url, '')), ''),
      v_fx, v_fy,
      btrim(coalesce(p_category, '')), greatest(0, coalesce(p_base_price_cents, 0)),
      coalesce(nullif(btrim(p_unit), ''), 'piece'),
      v_stock_mode,
      greatest(0, coalesce(p_stock_qty, 0)),
      coalesce(p_allergens, '{}'::text[]),
      coalesce(nullif(btrim(p_age_restricted), ''), 'none'),
      coalesce(p_allow_prerequest, false),
      coalesce(p_active, true),
      coalesce(p_sort_order, 0),
      v_kind,
      v_claim,
      coalesce(p_featured, false),
      coalesce(p_made_to_order, false),
      greatest(0, least(60, coalesce(p_lead_time_days, 0))),
      v_min_qty,
      v_step,
      greatest(0, least(10000, coalesce(p_low_stock_threshold, 3))),
      coalesce(p_is_sample, false)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.products
    SET
      name = btrim(p_name),
      description = coalesce(p_description, ''),
      image_url = CASE
        WHEN p_image_url IS NULL THEN image_url
        ELSE nullif(btrim(p_image_url), '')
      END,
      focal_x = CASE WHEN p_focal_x IS NULL THEN focal_x ELSE v_fx END,
      focal_y = CASE WHEN p_focal_y IS NULL THEN focal_y ELSE v_fy END,
      category = btrim(coalesce(p_category, '')),
      base_price_cents = greatest(0, coalesce(p_base_price_cents, 0)),
      unit = coalesce(nullif(btrim(p_unit), ''), 'piece'),
      stock_mode = v_stock_mode,
      stock_qty = greatest(0, coalesce(p_stock_qty, 0)),
      allergens = coalesce(p_allergens, '{}'::text[]),
      age_restricted = coalesce(nullif(btrim(p_age_restricted), ''), 'none'),
      allow_prerequest = coalesce(p_allow_prerequest, false),
      active = coalesce(p_active, true),
      sort_order = coalesce(p_sort_order, 0),
      product_kind = v_kind,
      supplement_claim_code = v_claim,
      featured = coalesce(p_featured, false),
      made_to_order = coalesce(p_made_to_order, false),
      lead_time_days = greatest(0, least(60, coalesce(p_lead_time_days, 0))),
      min_order_qty = v_min_qty,
      qty_step = v_step,
      low_stock_threshold = greatest(0, least(10000, coalesce(p_low_stock_threshold, 3))),
      is_sample = coalesce(p_is_sample, is_sample)
    WHERE id = p_id AND venue_id = p_venue_id
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'PRODUCT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  PERFORM public.emit_venue_event(p_venue_id, 'product', v_row.id::text, CASE WHEN p_id IS NULL THEN 'created' ELSE 'updated' END);
  PERFORM public.write_audit_log(
    p_venue_id,
    'save_product',
    'products',
    v_row.id::text,
    jsonb_build_object('name', v_row.name, 'product_kind', v_row.product_kind, 'featured', v_row.featured, 'age_restricted', v_row.age_restricted)
  );
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_product(
  uuid, uuid, text, text, text, text, integer, text, text, integer, text[], text, boolean, boolean, integer, numeric, numeric, text, text, boolean, boolean, integer, numeric, numeric, integer, boolean
) TO authenticated;

CREATE OR REPLACE FUNCTION public.reorder_products(
  p_venue_id uuid,
  p_product_ids uuid[]
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_idx integer;
  v_pid uuid;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_product_ids IS NULL OR cardinality(p_product_ids) = 0 THEN
    RETURN true;
  END IF;

  FOR v_idx IN 1..cardinality(p_product_ids) LOOP
    v_pid := p_product_ids[v_idx];
    UPDATE public.products
    SET sort_order = v_idx
    WHERE id = v_pid AND venue_id = p_venue_id;
  END LOOP;

  PERFORM public.emit_venue_event(p_venue_id, 'product', p_venue_id::text, 'reordered');
  PERFORM public.write_audit_log(p_venue_id, 'reorder_products', 'products', p_venue_id::text, jsonb_build_object('count', cardinality(p_product_ids)));
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.reorder_products(uuid, uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_shop_bundle(
  p_venue_id uuid,
  p_id uuid DEFAULT NULL,
  p_name text DEFAULT '',
  p_description text DEFAULT '',
  p_image_url text DEFAULT NULL,
  p_price_cents integer DEFAULT 0,
  p_items jsonb DEFAULT '[]'::jsonb,
  p_active boolean DEFAULT true,
  p_sort_order integer DEFAULT 0
)
RETURNS public.bundles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.bundles;
  v_item jsonb;
  v_prod_id uuid;
  v_var_id uuid;
  v_qty integer;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Bundle must contain at least one product' USING ERRCODE = '22023';
  END IF;

  -- Validate every item belongs to this venue
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_prod_id := (v_item ->> 'product_id')::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.products pr WHERE pr.id = v_prod_id AND pr.venue_id = p_venue_id) THEN
      RAISE EXCEPTION 'PRODUCT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
    v_var_id := NULLIF(btrim(coalesce(v_item ->> 'variant_id', '')), '')::uuid;
    IF v_var_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.product_variants pv
      WHERE pv.id = v_var_id AND pv.product_id = v_prod_id AND pv.venue_id = p_venue_id
    ) THEN
      RAISE EXCEPTION 'VARIANT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
  END LOOP;

  IF p_id IS NULL THEN
    INSERT INTO public.bundles (venue_id, name, description, image_url, price_cents, active, sort_order)
    VALUES (
      p_venue_id,
      btrim(p_name),
      coalesce(p_description, ''),
      nullif(btrim(coalesce(p_image_url, '')), ''),
      greatest(0, coalesce(p_price_cents, 0)),
      coalesce(p_active, true),
      coalesce(p_sort_order, 0)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.bundles
    SET
      name = btrim(p_name),
      description = coalesce(p_description, ''),
      image_url = CASE WHEN p_image_url IS NULL THEN image_url ELSE nullif(btrim(p_image_url), '') END,
      price_cents = greatest(0, coalesce(p_price_cents, 0)),
      active = coalesce(p_active, true),
      sort_order = coalesce(p_sort_order, 0)
    WHERE id = p_id AND venue_id = p_venue_id
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'BUNDLE_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  DELETE FROM public.bundle_items WHERE bundle_id = v_row.id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_prod_id := (v_item ->> 'product_id')::uuid;
    v_var_id := NULLIF(btrim(coalesce(v_item ->> 'variant_id', '')), '')::uuid;
    v_qty := greatest(1, least(100, coalesce((v_item ->> 'quantity')::integer, 1)));

    INSERT INTO public.bundle_items (bundle_id, venue_id, product_id, variant_id, quantity)
    VALUES (v_row.id, p_venue_id, v_prod_id, v_var_id, v_qty);
  END LOOP;

  PERFORM public.emit_venue_event(p_venue_id, 'product', v_row.id::text, CASE WHEN p_id IS NULL THEN 'bundle_created' ELSE 'bundle_updated' END);
  PERFORM public.write_audit_log(p_venue_id, 'save_shop_bundle', 'bundles', v_row.id::text, jsonb_build_object('name', v_row.name, 'price_cents', v_row.price_cents));
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_shop_bundle(uuid, uuid, text, text, text, integer, jsonb, boolean, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- 9. Shop pickup & delivery settings RPC (W27)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_venue_shop_settings(
  p_venue_id uuid,
  p_shop jsonb
)
RETURNS public.venue_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.venue_settings;
  v_merged jsonb;
  v_min_cents integer;
  v_fee_cents integer;
  v_lead_min integer;
  v_step_min integer;
  v_lead_days integer;
  v_cutoff text;
  v_del_cutoff text;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_shop IS NULL OR jsonb_typeof(p_shop) <> 'object' THEN
    RAISE EXCEPTION 'Shop settings must be a JSON object' USING ERRCODE = '22023';
  END IF;

  v_min_cents := greatest(0, least(10000000, coalesce((p_shop ->> 'delivery_min_order_cents')::integer, 0)));
  v_fee_cents := greatest(0, least(1000000, coalesce((p_shop ->> 'delivery_fee_cents')::integer, 0)));
  v_lead_min := greatest(5, least(1440, coalesce((p_shop ->> 'pickup_lead_time_min')::integer, 30)));
  v_step_min := greatest(5, least(120, coalesce((p_shop ->> 'pickup_slot_step_min')::integer, 15)));
  v_lead_days := greatest(0, least(30, coalesce((p_shop ->> 'delivery_lead_days')::integer, 1)));

  v_cutoff := btrim(coalesce(p_shop ->> 'order_before_time', ''));
  IF v_cutoff <> '' AND v_cutoff !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RAISE EXCEPTION 'Invalid order_before_time format (HH:MM)' USING ERRCODE = '22023';
  END IF;

  v_del_cutoff := btrim(coalesce(p_shop ->> 'delivery_order_before_time', ''));
  IF v_del_cutoff <> '' AND v_del_cutoff !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RAISE EXCEPTION 'Invalid delivery_order_before_time format (HH:MM)' USING ERRCODE = '22023';
  END IF;

  v_merged := p_shop || jsonb_build_object(
    'delivery_min_order_cents', v_min_cents,
    'delivery_fee_cents', v_fee_cents,
    'pickup_lead_time_min', v_lead_min,
    'pickup_slot_step_min', v_step_min,
    'delivery_lead_days', v_lead_days,
    'order_before_time', v_cutoff,
    'delivery_order_before_time', v_del_cutoff
  );

  INSERT INTO public.venue_settings (venue_id, shop)
  VALUES (p_venue_id, v_merged)
  ON CONFLICT (venue_id) DO UPDATE
    SET shop = public.venue_settings.shop || EXCLUDED.shop,
        updated_at = now()
  RETURNING * INTO v_row;

  PERFORM public.emit_venue_event(p_venue_id, 'ordering', p_venue_id::text, 'shop_settings_updated');
  PERFORM public.write_audit_log(
    p_venue_id,
    'save_venue_shop_settings',
    'venue_settings',
    p_venue_id::text,
    jsonb_build_object('delivery_enabled', v_merged -> 'delivery_enabled', 'delivery_min_order_cents', v_min_cents)
  );
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_venue_shop_settings(uuid, jsonb) TO authenticated;

-- ---------------------------------------------------------------------------
-- 10. Shop pickup slots & delivery days calculators (§5.4, Europe/Brussels)
-- ---------------------------------------------------------------------------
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

  IF EXISTS (
    SELECT 1 FROM public.closures c
    WHERE c.venue_id = p_venue_id AND p_date BETWEEN c.date_from AND c.date_to
  ) THEN
    RETURN;
  END IF;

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

GRANT EXECUTE ON FUNCTION public.available_shop_pickup_slots(uuid, date, integer) TO anon, authenticated;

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

    -- Optional per-weekday neighbourhood postcode filter (e.g. Mazout Tuesday = Turnhout-Noord)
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
      SELECT 1 FROM public.closures c
      WHERE c.venue_id = p_venue_id AND v_d BETWEEN c.date_from AND c.date_to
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

-- ---------------------------------------------------------------------------
-- 11. Unified create_order() RPC (Horeca §5.1 + Shop §5.4 + §9 + W51 + W53)
--     Replaces 6-arg Phase 04 signature with backwards-compatible 11-arg superset.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.create_order(uuid, jsonb, timestamptz, boolean, text, text);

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
  v_fulfilment text := coalesce(nullif(btrim(p_fulfilment), ''), 'pickup');
  v_lead_min integer;
  v_step_min integer;
  v_slot_date date;
  v_dow smallint;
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

      -- Check component stock, lead time, and age rules inside bundle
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

      -- Enforce product minimum order quantity (e.g. mazout 500 l)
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

        -- §5.4 Acceptance: out-of-stock variant not orderable when stock tracked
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

  -- Enforce §5.1, §5.4 & §9: 16+/18+ product without explicit unticked confirmation MUST fail
  IF v_req_age IN ('16', '18') AND coalesce(p_age_confirmed, false) = false THEN
    RAISE EXCEPTION 'AGE_CONFIRMATION_REQUIRED' USING ERRCODE = '22023';
  END IF;

  -- Fulfilment checks: pickup vs delivery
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

    -- §5.4 Acceptance: order below delivery minimum rejected
    v_del_min := greatest(0, coalesce((v_shop_settings ->> 'delivery_min_order_cents')::integer, 0));
    IF v_subtotal_cents < v_del_min THEN
      RAISE EXCEPTION 'BELOW_DELIVERY_MINIMUM' USING ERRCODE = '22023';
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
    -- Pickup validation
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
  END IF;

  -- Optional transactional secondary appointment (e.g. bandenzaak tyres + fitting in one flow)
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

  -- Pass 2: insert order_items and decrement tracked stock (variant or product or bundle components)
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

-- ---------------------------------------------------------------------------
-- 12. Product hold RPCs ("Hou er een voor mij opzij", §5.4, W54 & W36)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_product_hold(
  p_venue_id uuid,
  p_product_id uuid,
  p_variant_id uuid DEFAULT NULL,
  p_quantity integer DEFAULT 1,
  p_customer_name text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.product_holds
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_venue public.venues;
  v_shop jsonb;
  v_prod public.products;
  v_var public.product_variants;
  v_qty integer := greatest(1, least(50, coalesce(p_quantity, 1)));
  v_cust_name text;
  v_prod_label text;
  v_row public.product_holds;
  v_owner record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.hit('hold:' || v_uid::text, 20, 3600) THEN
    RAISE EXCEPTION 'Rate limit exceeded' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_venue
  FROM public.venues
  WHERE id = p_venue_id AND (status = 'published' OR public.is_venue_member(p_venue_id));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  v_shop := public.get_effective_shop_settings(p_venue_id);
  IF coalesce((v_shop ->> 'hold_enabled')::boolean, true) = false THEN
    RAISE EXCEPTION 'HOLD_NOT_ALLOWED' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_prod
  FROM public.products
  WHERE id = p_product_id AND venue_id = p_venue_id AND active = true
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PRODUCT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF NOT v_prod.allow_prerequest THEN
    RAISE EXCEPTION 'HOLD_NOT_ALLOWED' USING ERRCODE = '22023';
  END IF;

  v_prod_label := v_prod.name;
  IF p_variant_id IS NOT NULL THEN
    SELECT * INTO v_var
    FROM public.product_variants
    WHERE id = p_variant_id AND product_id = v_prod.id AND venue_id = p_venue_id AND active = true
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'VARIANT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
    IF v_prod.stock_mode = 'tracked' AND v_var.stock_qty < v_qty THEN
      RAISE EXCEPTION 'OUT_OF_STOCK' USING ERRCODE = '22023';
    END IF;
    IF v_prod.stock_mode = 'tracked' THEN
      UPDATE public.product_variants SET stock_qty = greatest(0, stock_qty - v_qty) WHERE id = v_var.id;
    END IF;
    v_prod_label := v_prod.name || ' (' || v_var.name || ')';
  ELSE
    IF v_prod.stock_mode = 'tracked' AND v_prod.stock_qty < v_qty THEN
      RAISE EXCEPTION 'OUT_OF_STOCK' USING ERRCODE = '22023';
    END IF;
    IF v_prod.stock_mode = 'tracked' THEN
      UPDATE public.products SET stock_qty = greatest(0, stock_qty - v_qty) WHERE id = v_prod.id;
    END IF;
  END IF;

  SELECT coalesce(nullif(btrim(coalesce(p_customer_name, '')), ''), p.display_name, '')
  INTO v_cust_name
  FROM public.profiles p WHERE p.id = v_uid;

  INSERT INTO public.product_holds (
    venue_id, product_id, variant_id, customer_id, customer_name, product_name, quantity, notes, status
  )
  VALUES (
    p_venue_id, v_prod.id, p_variant_id, v_uid, coalesce(v_cust_name, ''), v_prod_label,
    v_qty, nullif(btrim(coalesce(p_notes, '')), ''), 'requested'
  )
  RETURNING * INTO v_row;

  IF v_prod.stock_mode = 'tracked' THEN
    PERFORM public.emit_venue_event(p_venue_id, 'product', v_prod.id::text, 'stock_held');
  END IF;

  -- Notify active venue staff
  FOR v_owner IN
    SELECT vs.user_id, coalesce(p.locale, 'nl-BE') AS owner_locale
    FROM public.venue_staff vs
    LEFT JOIN public.profiles p ON p.id = vs.user_id
    WHERE vs.venue_id = p_venue_id AND vs.role IN ('owner', 'staff') AND vs.active = true
  LOOP
    PERFORM public.enqueue_notification(
      v_owner.user_id,
      NULL,
      p_venue_id,
      'hold.requested',
      jsonb_build_object(
        'hold_id', v_row.id,
        'product_name', v_prod_label,
        'quantity', v_qty,
        'customer_name', coalesce(v_cust_name, ''),
        'subject', CASE WHEN v_owner.owner_locale = 'en'
          THEN format('Hold request: %s (%s×)', v_prod_label, v_qty)
          ELSE format('Hou opzij: %s (%s×)', v_prod_label, v_qty) END,
        'body', CASE WHEN v_owner.owner_locale = 'en'
          THEN format('%s asked to hold %s× %s.', coalesce(nullif(v_cust_name, ''), 'A customer'), v_qty, v_prod_label)
          ELSE format('%s vraagt om %s× %s opzij te houden.', coalesce(nullif(v_cust_name, ''), 'Een klant'), v_qty, v_prod_label) END
      ),
      'in_app',
      now()
    );
  END LOOP;

  PERFORM public.write_audit_log(p_venue_id, 'create_product_hold', 'product_holds', v_row.id::text, jsonb_build_object('product_id', v_prod.id, 'qty', v_qty));
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_product_hold(uuid, uuid, uuid, integer, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_product_hold_status(
  p_hold_id uuid,
  p_status text
)
RETURNS public.product_holds
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_old public.product_holds;
  v_row public.product_holds;
  v_venue public.venues;
  v_prod public.products;
  v_cust_locale text := 'nl-BE';
  v_is_staff boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('requested', 'ready', 'picked_up', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid hold status' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_old FROM public.product_holds WHERE id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Hold not found' USING ERRCODE = 'P0002';
  END IF;

  v_is_staff := public.is_venue_editor(v_old.venue_id);
  IF NOT v_is_staff THEN
    IF v_old.customer_id = v_uid AND v_old.status = 'requested' AND p_status = 'cancelled' THEN
      NULL;
    ELSE
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.product_holds
  SET
    status = p_status,
    ready_at = CASE WHEN p_status = 'ready' AND ready_at IS NULL THEN now() ELSE ready_at END
  WHERE id = p_hold_id
  RETURNING * INTO v_row;

  -- Restore tracked stock if cancelled from an active hold
  IF p_status = 'cancelled' AND v_old.status IN ('requested', 'ready') THEN
    SELECT * INTO v_prod FROM public.products WHERE id = v_old.product_id;
    IF FOUND AND v_prod.stock_mode = 'tracked' THEN
      IF v_old.variant_id IS NOT NULL THEN
        UPDATE public.product_variants SET stock_qty = stock_qty + v_old.quantity WHERE id = v_old.variant_id;
      ELSE
        UPDATE public.products SET stock_qty = stock_qty + v_old.quantity WHERE id = v_old.product_id;
      END IF;
      PERFORM public.emit_venue_event(v_old.venue_id, 'product', v_old.product_id::text, 'stock_restored');
    END IF;
  END IF;

  -- Exact §5.4 notification on ready: "Je {product} ligt klaar"
  IF p_status = 'ready' AND v_old.status <> 'ready' THEN
    SELECT * INTO v_venue FROM public.venues WHERE id = v_row.venue_id;
    SELECT coalesce(p.locale, 'nl-BE') INTO v_cust_locale FROM public.profiles p WHERE p.id = v_row.customer_id;

    PERFORM public.enqueue_notification(
      v_row.customer_id,
      NULL,
      v_row.venue_id,
      'hold.ready',
      jsonb_build_object(
        'hold_id', v_row.id,
        'product_name', v_row.product_name,
        'venue_name', coalesce(v_venue.name, ''),
        'subject', CASE WHEN v_cust_locale = 'en'
          THEN format('Your %s is ready', v_row.product_name)
          ELSE format('Je %s ligt klaar', v_row.product_name) END,
        'body', CASE WHEN v_cust_locale = 'en'
          THEN format('Your %s is ready at %s.', v_row.product_name, coalesce(v_venue.name, ''))
          ELSE format('Je %s ligt klaar bij %s.', v_row.product_name, coalesce(v_venue.name, '')) END
      ),
      'in_app',
      now()
    );
  END IF;

  PERFORM public.write_audit_log(v_row.venue_id, 'update_product_hold_status', 'product_holds', v_row.id::text, jsonb_build_object('old_status', v_old.status, 'status', p_status));
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_product_hold_status(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 13. Packing list & delivery round RPCs (§5.4)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_shop_packing_list(
  p_venue_id uuid,
  p_day date DEFAULT (now() AT TIME ZONE 'Europe/Brussels')::date,
  p_fulfilment text DEFAULT NULL
)
RETURNS TABLE (
  product_id uuid,
  variant_id uuid,
  bundle_id uuid,
  product_name text,
  unit text,
  total_quantity numeric(10,3),
  orders_count integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tz text;
BEGIN
  IF NOT public.is_venue_member(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(nullif(btrim(v.timezone), ''), 'Europe/Brussels')
  INTO v_tz
  FROM public.venues v WHERE v.id = p_venue_id;

  RETURN QUERY
  SELECT
    oi.product_id,
    oi.variant_id,
    oi.bundle_id,
    oi.product_name,
    oi.unit,
    sum(oi.quantity)::numeric(10,3) AS total_quantity,
    count(DISTINCT o.id)::integer AS orders_count
  FROM public.orders o
  JOIN public.order_items oi ON oi.order_id = o.id
  WHERE o.venue_id = p_venue_id
    AND o.status NOT IN ('rejected', 'cancelled')
    AND (p_fulfilment IS NULL OR o.fulfilment = p_fulfilment)
    AND (
      (o.fulfilment = 'delivery' AND o.delivery_date = p_day)
      OR (o.fulfilment = 'pickup' AND (coalesce(o.slot_start, o.created_at) AT TIME ZONE v_tz)::date = p_day)
    )
  GROUP BY oi.product_id, oi.variant_id, oi.bundle_id, oi.product_name, oi.unit
  ORDER BY oi.product_name ASC;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_shop_packing_list(uuid, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_shop_delivery_round(
  p_venue_id uuid,
  p_day date DEFAULT (now() AT TIME ZONE 'Europe/Brussels')::date
)
RETURNS TABLE (
  order_id uuid,
  order_code text,
  status text,
  customer_name text,
  postcode text,
  address_snapshot text,
  total_cents integer,
  requires_age text,
  gift_message text,
  notes text,
  items jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_venue_member(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    o.id AS order_id,
    o.order_code,
    o.status,
    o.customer_name,
    coalesce(o.delivery_postcode, ca.postcode, '') AS postcode,
    coalesce(
      o.delivery_address_snapshot,
      CASE WHEN ca.id IS NOT NULL THEN btrim(ca.street || ' ' || ca.number || ', ' || ca.postcode || ' ' || ca.city) ELSE '' END
    ) AS address_snapshot,
    o.total_cents,
    o.requires_age,
    o.gift_message,
    o.notes,
    coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'product_name', oi.product_name,
        'quantity', oi.quantity,
        'unit', oi.unit,
        'unit_price_cents', oi.unit_price_cents
      ))
      FROM public.order_items oi WHERE oi.order_id = o.id
    ), '[]'::jsonb) AS items
  FROM public.orders o
  LEFT JOIN public.customer_addresses ca ON ca.id = o.address_id
  WHERE o.venue_id = p_venue_id
    AND o.fulfilment = 'delivery'
    AND o.delivery_date = p_day
    AND o.status NOT IN ('rejected', 'cancelled')
  ORDER BY coalesce(o.delivery_postcode, ca.postcode, '') ASC, o.created_at ASC;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_shop_delivery_round(uuid, date) TO authenticated;

-- ---------------------------------------------------------------------------
-- 14. Quick-demo seed RPC for algemene-winkel (seed/demo_templates.json, "Voorbeeld")
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.seed_algemene_winkel_demo(p_venue_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing integer;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT count(*)::integer INTO v_existing FROM public.products WHERE venue_id = p_venue_id;
  IF v_existing > 0 THEN
    RETURN 0;
  END IF;

  INSERT INTO public.products (
    venue_id, name, description, category, base_price_cents, unit,
    stock_mode, stock_qty, allergens, age_restricted, allow_prerequest,
    active, sort_order, product_kind, supplement_claim_code, featured, is_sample
  )
  VALUES
    (
      p_venue_id, 'Lavendelzeep (handgemaakt)', 'Zachte zeep op basis van plantaardige oliën (Voorbeeld)',
      'Verzorging', 450, 'piece', 'tracked', 12, '{}'::text[], 'none', true,
      true, 1, 'verzorging', NULL, true, true
    ),
    (
      p_venue_id, 'Shampoo zonder sulfaat, 250 ml', 'Milde verzorgende shampoo voor dagelijks gebruik (Voorbeeld)',
      'Verzorging', 890, 'piece', 'tracked', 8, '{}'::text[], 'none', true,
      true, 2, 'verzorging', NULL, false, true
    ),
    (
      p_venue_id, 'Kastanjehoning, 450 g', 'Rijke, ambachtelijke bloemen- en kastanjehoning (Voorbeeld)',
      'Voeding', 950, 'piece', 'tracked', 6, ARRAY['honing']::text[], 'none', true,
      true, 3, 'voeding', NULL, true, true
    ),
    (
      p_venue_id, 'Groene thee, los, 100 g', 'Frisse losse groene thee (Voorbeeld)',
      'Voeding', 620, 'piece', 'tracked', 10, '{}'::text[], 'none', true,
      true, 4, 'voeding', NULL, false, true
    ),
    (
      p_venue_id, 'Vitamine D3, 60 tabletten', 'Dagelijkse aanvulling voor de wintermaanden (Voorbeeld)',
      'Supplementen', 1100, 'piece', 'tracked', 15, '{}'::text[], 'none', true,
      true, 5, 'supplement', 'vit_d_bones', false, true
    );

  PERFORM public.emit_venue_event(p_venue_id, 'product', p_venue_id::text, 'demo_seeded');
  PERFORM public.write_audit_log(p_venue_id, 'seed_algemene_winkel_demo', 'products', p_venue_id::text, jsonb_build_object('count', 5));
  RETURN 5;
END;
$$;

GRANT EXECUTE ON FUNCTION public.seed_algemene_winkel_demo(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 15. Upgrade order notifications for Shop statuses (delivery, out_for_delivery, completed)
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
    WHEN 'order.accepted' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s accepted by %s', v_code, v_venue) ELSE format('Bestelling #%s aanvaard door %s', v_code, v_venue) END;
      v_body := CASE WHEN v_en THEN 'Your order is confirmed.' ELSE 'Je bestelling is aanvaard.' END;
    WHEN 'order.preparing' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s is being prepared', v_code) ELSE format('Bestelling #%s is in voorbereiding', v_code) END;
      v_body := CASE WHEN v_en THEN 'Your order is now being prepared.' ELSE 'We zijn bezig met je bestelling.' END;
    WHEN 'order.ready' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s is ready for pickup!', v_code) ELSE format('Bestelling #%s staat klaar om af te halen!', v_code) END;
      v_body := CASE WHEN v_en THEN format('Pick up order #%s at %s.', v_code, v_venue) ELSE format('Haal bestelling #%s af bij %s.', v_code, v_venue) END;
    WHEN 'order.out_for_delivery' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s is on its way!', v_code) ELSE format('Bestelling #%s is onderweg!', v_code) END;
      v_body := CASE WHEN v_en THEN format('%s is delivering order #%s.', v_venue, v_code) ELSE format('%s levert bestelling #%s.', v_venue, v_code) END;
    WHEN 'order.completed' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s completed', v_code) ELSE format('Bestelling #%s afgerond', v_code) END;
      v_body := CASE WHEN v_en THEN format('Thank you for ordering at %s.', v_venue) ELSE format('Bedankt voor je bestelling bij %s.', v_venue) END;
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
-- 16. GDPR export & anonymize parity for product_holds (§17.8)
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
    'product_holds', coalesce((
      SELECT jsonb_agg(to_jsonb(h.*) ORDER BY h.created_at DESC)
      FROM public.product_holds h WHERE h.customer_id = v_uid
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
  SET customer_id = NULL, customer_name = '', address_id = NULL, delivery_address_snapshot = NULL, notes = NULL, gift_message = NULL
  WHERE customer_id = v_uid;

  DELETE FROM public.product_holds WHERE customer_id = v_uid;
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

-- ---------------------------------------------------------------------------
-- 17. Upgrade venue_public_state() with Shop settings, bundles & product metadata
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
      'preorder', CASE
        WHEN v_venue.business_type = 'shop' THEN coalesce((v_shop_settings ->> 'pickup_enabled')::boolean, true)
        ELSE coalesce((v_settings ->> 'order_collect_enabled')::boolean, false)
      END,
      'delivery', CASE
        WHEN v_venue.business_type = 'shop' THEN coalesce((v_shop_settings ->> 'delivery_enabled')::boolean, false)
        ELSE false
      END
    ),
    'server_time', now()
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.venue_public_state(uuid) TO anon, authenticated;
