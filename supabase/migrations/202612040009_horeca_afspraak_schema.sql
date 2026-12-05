-- Phase 04 — Horeca + Afspraak: schema additions for venue_settings, live catalog
-- (products, product_variants, bundles, bundle_items), customer_series, orders/order_items,
-- booking_waitlist, venue_portfolio_items, bookings extensions, category extra_fields_schema,
-- and venue-media storage bucket.
-- Spec references: PRIMO_SPEC.md §3.2, §3.4, §3.5, §5.0, §5.1, §5.2, §9.

-- ---------------------------------------------------------------------------
-- 1. venue_settings (booking, horeca & afspraak toggles per venue)
-- ---------------------------------------------------------------------------
CREATE TABLE public.venue_settings (
  venue_id uuid PRIMARY KEY REFERENCES public.venues(id) ON DELETE CASCADE,
  booking jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_touch_venue_settings_updated_at ON public.venue_settings;
CREATE TRIGGER trg_touch_venue_settings_updated_at
  BEFORE UPDATE ON public.venue_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 2. products (§3.2, §5.1 live menu, §9 alcohol age_restricted)
-- ---------------------------------------------------------------------------
CREATE TABLE public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  image_url text,
  category text NOT NULL DEFAULT '',
  base_price_cents integer NOT NULL DEFAULT 0 CHECK (base_price_cents >= 0),
  unit text NOT NULL DEFAULT 'piece' CHECK (unit IN ('piece', 'kg', 'l', 'pack')),
  stock_mode text NOT NULL DEFAULT 'none' CHECK (stock_mode IN ('none', 'tracked')),
  stock_qty integer NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  allergens text[] NOT NULL DEFAULT '{}'::text[],
  age_restricted text NOT NULL DEFAULT 'none' CHECK (age_restricted IN ('none', '16', '18')),
  allow_prerequest boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_products_venue_cat_sort
  ON public.products (venue_id, active, category, sort_order, name);

DROP TRIGGER IF EXISTS trg_touch_products_updated_at ON public.products;
CREATE TRIGGER trg_touch_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 3. product_variants (§3.2)
-- ---------------------------------------------------------------------------
CREATE TABLE public.product_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  price_delta_cents integer NOT NULL DEFAULT 0,
  stock_qty integer NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_product_variants_venue_product
  ON public.product_variants (venue_id, product_id, active, sort_order);

DROP TRIGGER IF EXISTS trg_touch_product_variants_updated_at ON public.product_variants;
CREATE TRIGGER trg_touch_product_variants_updated_at
  BEFORE UPDATE ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 4. bundles & bundle_items (§3.2, §5.2 service series/packages)
-- ---------------------------------------------------------------------------
CREATE TABLE public.bundles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  image_url text,
  price_cents integer NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  valid_days integer CHECK (valid_days IS NULL OR valid_days BETWEEN 1 AND 1825),
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_bundles_venue_active
  ON public.bundles (venue_id, active, sort_order, name);

DROP TRIGGER IF EXISTS trg_touch_bundles_updated_at ON public.bundles;
CREATE TRIGGER trg_touch_bundles_updated_at
  BEFORE UPDATE ON public.bundles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.bundle_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bundle_id uuid NOT NULL REFERENCES public.bundles(id) ON DELETE CASCADE,
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  service_id uuid REFERENCES public.services(id) ON DELETE SET NULL,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 100),
  CONSTRAINT chk_bundle_item_target CHECK (
    product_id IS NOT NULL OR service_id IS NOT NULL
  )
);

CREATE INDEX idx_bundle_items_venue_bundle
  ON public.bundle_items (venue_id, bundle_id);

-- ---------------------------------------------------------------------------
-- 5. customer_series (§5.2 series with remaining sessions counter)
-- ---------------------------------------------------------------------------
CREATE TABLE public.customer_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bundle_id uuid NOT NULL REFERENCES public.bundles(id) ON DELETE RESTRICT,
  service_id uuid REFERENCES public.services(id) ON DELETE SET NULL,
  total_sessions integer NOT NULL CHECK (total_sessions BETWEEN 1 AND 200),
  remaining_sessions integer NOT NULL CHECK (remaining_sessions >= 0 AND remaining_sessions <= total_sessions),
  expires_at timestamptz,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'exhausted', 'expired', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_customer_series_venue_customer
  ON public.customer_series (venue_id, customer_id, status);

DROP TRIGGER IF EXISTS trg_touch_customer_series_updated_at ON public.customer_series;
CREATE TRIGGER trg_touch_customer_series_updated_at
  BEFORE UPDATE ON public.customer_series
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 6. orders & order_items (§3.5, §5.1 Horeca Order & Collect, §9 alcohol)
-- ---------------------------------------------------------------------------
CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  customer_name text NOT NULL DEFAULT '',
  order_code text NOT NULL CHECK (char_length(btrim(order_code)) BETWEEN 3 AND 16),
  fulfilment text NOT NULL DEFAULT 'pickup' CHECK (fulfilment IN ('pickup', 'delivery')),
  slot_start timestamptz,
  slot_end timestamptz,
  address_id uuid REFERENCES public.customer_addresses(id) ON DELETE SET NULL,
  total_cents integer NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  requires_age text NOT NULL DEFAULT 'none' CHECK (requires_age IN ('none', '16', '18')),
  age_confirmed boolean NOT NULL DEFAULT false,
  age_verified_at_pickup boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'placed' CHECK (
    status IN ('placed', 'accepted', 'preparing', 'ready', 'picked_up', 'rejected', 'cancelled')
  ),
  notes text,
  rejected_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_orders_venue_status_slot
  ON public.orders (venue_id, status, slot_start DESC, created_at DESC);

CREATE INDEX idx_orders_customer_created
  ON public.orders (customer_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_touch_orders_updated_at ON public.orders;
CREATE TRIGGER trg_touch_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  bundle_id uuid REFERENCES public.bundles(id) ON DELETE SET NULL,
  product_name text NOT NULL CHECK (char_length(btrim(product_name)) BETWEEN 1 AND 160),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  unit_price_cents integer NOT NULL CHECK (unit_price_cents >= 0),
  age_restricted text NOT NULL DEFAULT 'none' CHECK (age_restricted IN ('none', '16', '18'))
);

CREATE INDEX idx_order_items_order ON public.order_items (order_id);
CREATE INDEX idx_order_items_venue ON public.order_items (venue_id);

-- ---------------------------------------------------------------------------
-- 7. booking_waitlist (§5.0 full slot / outside area waitlist)
-- ---------------------------------------------------------------------------
CREATE TABLE public.booking_waitlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_name text NOT NULL DEFAULT '',
  kind text NOT NULL CHECK (kind IN ('table', 'appointment', 'session', 'visit', 'ride', 'rental', 'model_slot')),
  service_id uuid REFERENCES public.services(id) ON DELETE SET NULL,
  staff_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  preferred_date date NOT NULL,
  preferred_slot_start timestamptz,
  party_size integer NOT NULL DEFAULT 2 CHECK (party_size BETWEEN 1 AND 500),
  notes text,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'offered', 'booked', 'cancelled', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_booking_waitlist_venue_date
  ON public.booking_waitlist (venue_id, preferred_date, status, created_at ASC);

CREATE INDEX idx_booking_waitlist_customer
  ON public.booking_waitlist (customer_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 8. venue_portfolio_items (§5.2 before/after photo portfolio)
-- ---------------------------------------------------------------------------
CREATE TABLE public.venue_portfolio_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  service_id uuid REFERENCES public.services(id) ON DELETE SET NULL,
  title text NOT NULL DEFAULT '' CHECK (char_length(title) <= 120),
  caption text NOT NULL DEFAULT '' CHECK (char_length(caption) <= 300),
  before_image_url text,
  after_image_url text NOT NULL CHECK (char_length(btrim(after_image_url)) > 0),
  consent_confirmed boolean NOT NULL DEFAULT false,
  is_sample boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_venue_portfolio_venue_sort
  ON public.venue_portfolio_items (venue_id, active, sort_order, created_at DESC);

-- ---------------------------------------------------------------------------
-- 9. Phase 04 extensions on public.bookings (§5.0, §5.1, §5.2)
-- ---------------------------------------------------------------------------
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS customer_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS series_id uuid REFERENCES public.customer_series(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS place_preference text,
  ADD COLUMN IF NOT EXISTS wishes text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS is_group_request boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS duo_booking boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS recurrence_rule text;

CREATE INDEX IF NOT EXISTS idx_bookings_venue_customer_noshow
  ON public.bookings (venue_id, customer_id)
  WHERE status = 'no_show' AND customer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_series
  ON public.bookings (series_id)
  WHERE series_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 10. Category registry extra_fields_schema defaults (§5.2 config over code)
-- Never hard-code category checks in frontend/backend; schemas live in DB.
-- ---------------------------------------------------------------------------
UPDATE public.categories
SET extra_fields_schema = jsonb_build_object(
  'fields', jsonb_build_array(
    jsonb_build_object(
      'key', 'hair_length',
      'type', 'select',
      'label_nl', 'Haarlengte',
      'label_en', 'Hair length',
      'required', false,
      'options_nl', jsonb_build_array('Kort', 'Halflang', 'Lang'),
      'options_en', jsonb_build_array('Short', 'Medium', 'Long')
    )
  )
)
WHERE slug IN ('kapper', 'barbier')
  AND (extra_fields_schema IS NULL OR extra_fields_schema = '{}'::jsonb);

UPDATE public.categories
SET extra_fields_schema = jsonb_build_object(
  'fields', jsonb_build_array(
    jsonb_build_object(
      'key', 'license_plate',
      'type', 'text',
      'label_nl', 'Nummerplaat',
      'label_en', 'License plate',
      'required', true,
      'placeholder_nl', 'bv. 1-ABC-234',
      'placeholder_en', 'e.g. 1-ABC-234'
    )
  )
)
WHERE slug IN ('garage', 'carrosserie', 'bandencentrale')
  AND (extra_fields_schema IS NULL OR extra_fields_schema = '{}'::jsonb);

UPDATE public.categories
SET extra_fields_schema = jsonb_build_object(
  'fields', jsonb_build_array(
    jsonb_build_object(
      'key', 'current_set',
      'type', 'select',
      'label_nl', 'Huidige nagels',
      'label_en', 'Current nails',
      'required', false,
      'options_nl', jsonb_build_array('Natuurlijk', 'Gellak aanwezig', 'Gel / acryl aanwezig'),
      'options_en', jsonb_build_array('Natural', 'Gel polish on', 'Gel / acrylic on')
    )
  )
)
WHERE slug = 'nagelstudio'
  AND (extra_fields_schema IS NULL OR extra_fields_schema = '{}'::jsonb);

UPDATE public.categories
SET extra_fields_schema = jsonb_build_object(
  'fields', jsonb_build_array(
    jsonb_build_object(
      'key', 'placement_size',
      'type', 'text',
      'label_nl', 'Plaats en grootte',
      'label_en', 'Placement and size',
      'required', false,
      'placeholder_nl', 'bv. Onderarm, ca. 8 cm',
      'placeholder_en', 'e.g. Forearm, approx. 8 cm'
    )
  )
)
WHERE slug = 'tattoo'
  AND (extra_fields_schema IS NULL OR extra_fields_schema = '{}'::jsonb);

UPDATE public.categories
SET extra_fields_schema = jsonb_build_object(
  'fields', jsonb_build_array(
    jsonb_build_object(
      'key', 'shoot_type',
      'type', 'select',
      'label_nl', 'Soort shoot',
      'label_en', 'Shoot type',
      'required', false,
      'options_nl', jsonb_build_array('Portret', 'Gezin', 'Koppel', 'Zakelijk'),
      'options_en', jsonb_build_array('Portrait', 'Family', 'Couple', 'Business')
    )
  )
)
WHERE slug = 'fotograaf'
  AND (extra_fields_schema IS NULL OR extra_fields_schema = '{}'::jsonb);

-- ---------------------------------------------------------------------------
-- 11. Storage bucket for venue portfolio & menu photos (§2, §5.2)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'venue-media',
      'venue-media',
      true,
      5242880,
      ARRAY['image/jpeg', 'image/png', 'image/webp']
    )
    ON CONFLICT (id) DO UPDATE SET
      public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 12. Enable Supabase Realtime publication on Phase 04 live-wired tables
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_tbl IN ARRAY ARRAY['bookings', 'orders', 'products', 'venue_settings', 'booking_waitlist']
    LOOP
      BEGIN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
      EXCEPTION WHEN duplicate_object THEN
        NULL;
      END;
    END LOOP;
  END IF;
END;
$$;
