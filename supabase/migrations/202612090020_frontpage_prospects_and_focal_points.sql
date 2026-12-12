-- Phase 05b — Front page (primoapp.org), prospects ("Vraag een demo"),
-- platform_settings (§7.9 plans pricing & company contact), demo hero preview RPC (§11.2.1),
-- and focal point columns on image-bearing tables (§11.3).
-- Strictly additive migration (never edits 0001–0019).

-- ---------------------------------------------------------------------------
-- 1. public.platform_settings (§7.9 plans & pricing, §7.11 limits, §11.2 contact)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_settings (
  key text PRIMARY KEY CHECK (key ~ '^[a-z0-9_]+$'),
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  public_readable boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_touch_platform_settings_updated_at ON public.platform_settings;
CREATE TRIGGER trg_touch_platform_settings_updated_at
  BEFORE UPDATE ON public.platform_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_settings_select_public ON public.platform_settings;
CREATE POLICY platform_settings_select_public
  ON public.platform_settings
  FOR SELECT
  TO anon, authenticated
  USING (public_readable = true);

DROP POLICY IF EXISTS platform_settings_select_admin ON public.platform_settings;
CREATE POLICY platform_settings_select_admin
  ON public.platform_settings
  FOR SELECT
  TO authenticated
  USING (public.is_platform_admin());

REVOKE INSERT, UPDATE, DELETE ON public.platform_settings FROM anon, authenticated;

INSERT INTO public.platform_settings (key, value, public_readable)
VALUES
  (
    'plans_pricing',
    '{
      "currency": "EUR",
      "excl_vat": true,
      "provisional": true,
      "trial_days": 30,
      "yearly_months_billed": 10,
      "start_idea_cents": 0,
      "start_active_cents": 900,
      "basis_cents": 2500,
      "pro_cents": 4900,
      "founders_cents": 2900,
      "founders_months": 24,
      "founders_spots": 10
    }'::jsonb,
    true
  ),
  (
    'company_contact',
    '{
      "trade_name_nl": "Primo is een handelsnaam van OnePigeon",
      "trade_name_en": "Primo is a trade name of OnePigeon",
      "address": "Harmoniestraat 42, 2300 Turnhout",
      "contact_name": "Matei",
      "phone": "0483 46 56 70",
      "vat_number": "BE 1038.239.894",
      "contact_email": null
    }'::jsonb,
    true
  )
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. public.prospects (§10.1 field sales kit & §11.2 "Vraag een demo")
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.prospects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 140),
  contact_name text NOT NULL DEFAULT '' CHECK (char_length(contact_name) <= 120),
  contact_phone text,
  contact_email text,
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  address text,
  lat double precision,
  lng double precision,
  demo_venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'te_bezoeken'
    CHECK (status IN ('te_bezoeken', 'demo_getoond', 'terugkomen', 'klant', 'geen_interesse')),
  source text NOT NULL DEFAULT 'landing_demo'
    CHECK (source IN ('landing_demo', 'field', 'tip')),
  next_visit_at timestamptz,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_prospects_landing_has_contact CHECK (
    source <> 'landing_demo' OR contact_phone IS NOT NULL OR contact_email IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS idx_prospects_status_visit
  ON public.prospects (status, next_visit_at NULLS LAST, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_prospects_created
  ON public.prospects (created_at DESC);

DROP TRIGGER IF EXISTS trg_touch_prospects_updated_at ON public.prospects;
CREATE TRIGGER trg_touch_prospects_updated_at
  BEFORE UPDATE ON public.prospects
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.prospects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prospects FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS prospects_select_admin ON public.prospects;
CREATE POLICY prospects_select_admin
  ON public.prospects
  FOR SELECT
  TO authenticated
  USING (public.is_platform_admin());

REVOKE INSERT, UPDATE, DELETE ON public.prospects FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Public RPC: request_demo (§11.2 "Vraag een demo" -> prospects)
-- Rate-limited to 5/day per caller/contact key (SECURITY.md §3).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_demo(
  p_contact_name text,
  p_venue_name text,
  p_contact text,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_contact_name text := btrim(coalesce(p_contact_name, ''));
  v_venue_name text := btrim(coalesce(p_venue_name, ''));
  v_contact text := btrim(coalesce(p_contact, ''));
  v_notes text := btrim(coalesce(p_notes, ''));
  v_email text := NULL;
  v_phone text := NULL;
  v_rate_key text;
  v_row public.prospects;
BEGIN
  IF char_length(v_contact_name) < 2 OR char_length(v_venue_name) < 2 THEN
    RAISE EXCEPTION 'Name and venue name are required' USING ERRCODE = '22023';
  END IF;

  IF char_length(v_contact) < 5 THEN
    RAISE EXCEPTION 'Phone number or email address is required' USING ERRCODE = '22023';
  END IF;

  IF v_contact ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    v_email := lower(v_contact);
  ELSIF regexp_replace(v_contact, '[^0-9]', '', 'g') ~ '^[0-9]{7,15}$' THEN
    v_phone := v_contact;
  ELSE
    RAISE EXCEPTION 'Please enter a valid phone number or email address' USING ERRCODE = '22023';
  END IF;

  v_rate_key := 'demo_req:' || coalesce(auth.uid()::text, coalesce(v_email, regexp_replace(v_phone, '[^0-9]', '', 'g')));
  IF NOT public.hit_rate_limit(v_rate_key, 5, interval '24 hours') THEN
    RAISE EXCEPTION 'Daily demo request limit reached' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.prospects (
    name,
    contact_name,
    contact_phone,
    contact_email,
    status,
    source,
    notes,
    created_by
  )
  VALUES (
    v_venue_name,
    v_contact_name,
    v_phone,
    v_email,
    'te_bezoeken',
    'landing_demo',
    left(v_notes, 1000),
    auth.uid()
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'status', v_row.status,
    'created_at', v_row.created_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.request_demo(text, text, text, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Admin RPC: admin_list_prospects (aal2 platform admin only, paginated <= 20)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_prospects(
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  name text,
  contact_name text,
  contact_phone text,
  contact_email text,
  status text,
  source text,
  notes text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 20);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Platform admin with 2FA (aal2) required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.name,
    p.contact_name,
    p.contact_phone,
    p.contact_email,
    p.status,
    p.source,
    p.notes,
    p.created_at
  FROM public.prospects p
  ORDER BY p.created_at DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_list_prospects(integer, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Public RPC: get_demo_hero_preview (§11.2.1 ?demo={slug})
-- Returns ONLY active demo venues (is_demo = true); unknown/claimed -> NULL.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_demo_hero_preview(
  p_slug text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean text := lower(btrim(coalesce(p_slug, '')));
  v_result jsonb;
BEGIN
  IF char_length(v_clean) < 1 OR char_length(v_clean) > 120 THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'slug', v.slug,
    'name', v.name,
    'business_type', v.business_type,
    'category_slug', c.slug,
    'your_venue_nl', c.labels -> 'your_venue' ->> 'nl',
    'your_venue_en', c.labels -> 'your_venue' ->> 'en',
    'accent_color', coalesce(v.accent_color, '#C2551F')
  )
  INTO v_result
  FROM public.venues v
  LEFT JOIN public.categories c ON c.id = v.category_id
  WHERE lower(v.slug) = v_clean
    AND v.is_demo = true
    AND v.status <> 'suspended'
  LIMIT 1;

  RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_demo_hero_preview(text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Focal point columns on remaining image tables (§11.3)
-- (venues.cover_focal_x/y already exist from migration 202612040016)
-- ---------------------------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS focal_x numeric(4,3) NOT NULL DEFAULT 0.500
    CHECK (focal_x BETWEEN 0 AND 1),
  ADD COLUMN IF NOT EXISTS focal_y numeric(4,3) NOT NULL DEFAULT 0.500
    CHECK (focal_y BETWEEN 0 AND 1);

ALTER TABLE public.bundles
  ADD COLUMN IF NOT EXISTS focal_x numeric(4,3) NOT NULL DEFAULT 0.500
    CHECK (focal_x BETWEEN 0 AND 1),
  ADD COLUMN IF NOT EXISTS focal_y numeric(4,3) NOT NULL DEFAULT 0.500
    CHECK (focal_y BETWEEN 0 AND 1);

ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS focal_x numeric(4,3) NOT NULL DEFAULT 0.500
    CHECK (focal_x BETWEEN 0 AND 1),
  ADD COLUMN IF NOT EXISTS focal_y numeric(4,3) NOT NULL DEFAULT 0.500
    CHECK (focal_y BETWEEN 0 AND 1);

ALTER TABLE public.venue_portfolio_items
  ADD COLUMN IF NOT EXISTS before_focal_x numeric(4,3) NOT NULL DEFAULT 0.500
    CHECK (before_focal_x BETWEEN 0 AND 1),
  ADD COLUMN IF NOT EXISTS before_focal_y numeric(4,3) NOT NULL DEFAULT 0.500
    CHECK (before_focal_y BETWEEN 0 AND 1),
  ADD COLUMN IF NOT EXISTS after_focal_x numeric(4,3) NOT NULL DEFAULT 0.500
    CHECK (after_focal_x BETWEEN 0 AND 1),
  ADD COLUMN IF NOT EXISTS after_focal_y numeric(4,3) NOT NULL DEFAULT 0.500
    CHECK (after_focal_y BETWEEN 0 AND 1);

-- ---------------------------------------------------------------------------
-- 7. Update save_product & save_portfolio_item to persist focal points (§11.3)
-- Drop previous arity first so PostgREST has zero overload ambiguity.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.save_product(
  uuid, uuid, text, text, text, text, integer, text, text, integer, text[], text, boolean, boolean, integer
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
  p_focal_y numeric DEFAULT NULL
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
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.products (
      venue_id, name, description, image_url, focal_x, focal_y, category, base_price_cents, unit,
      stock_mode, stock_qty, allergens, age_restricted, allow_prerequest, active, sort_order
    )
    VALUES (
      p_venue_id, btrim(p_name), coalesce(p_description, ''), nullif(btrim(coalesce(p_image_url, '')), ''),
      v_fx, v_fy,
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
      image_url = CASE
        WHEN p_image_url IS NULL THEN image_url
        ELSE nullif(btrim(p_image_url), '')
      END,
      focal_x = CASE WHEN p_focal_x IS NULL THEN focal_x ELSE v_fx END,
      focal_y = CASE WHEN p_focal_y IS NULL THEN focal_y ELSE v_fy END,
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

  PERFORM public.emit_venue_event(p_venue_id, 'product', v_row.id::text, CASE WHEN p_id IS NULL THEN 'created' ELSE 'updated' END);
  PERFORM public.write_audit_log(p_venue_id, 'save_product', 'products', v_row.id::text, jsonb_build_object('name', v_row.name, 'age_restricted', v_row.age_restricted));
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_product(
  uuid, uuid, text, text, text, text, integer, text, text, integer, text[], text, boolean, boolean, integer, numeric, numeric
) TO authenticated;

DROP FUNCTION IF EXISTS public.save_portfolio_item(
  uuid, uuid, uuid, text, text, text, text, boolean, boolean, integer
);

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
  p_sort_order integer DEFAULT 0,
  p_before_focal_x numeric DEFAULT 0.500,
  p_before_focal_y numeric DEFAULT 0.500,
  p_after_focal_x numeric DEFAULT 0.500,
  p_after_focal_y numeric DEFAULT 0.500
)
RETURNS public.venue_portfolio_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.venue_portfolio_items;
  v_bfx numeric(4,3) := least(1.000, greatest(0.000, coalesce(p_before_focal_x, 0.500)))::numeric(4,3);
  v_bfy numeric(4,3) := least(1.000, greatest(0.000, coalesce(p_before_focal_y, 0.500)))::numeric(4,3);
  v_afx numeric(4,3) := least(1.000, greatest(0.000, coalesce(p_after_focal_x, 0.500)))::numeric(4,3);
  v_afy numeric(4,3) := least(1.000, greatest(0.000, coalesce(p_after_focal_y, 0.500)))::numeric(4,3);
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
      before_focal_x, before_focal_y, after_focal_x, after_focal_y,
      consent_confirmed, is_sample, sort_order, active
    )
    VALUES (
      p_venue_id, p_service_id, btrim(coalesce(p_title, '')), btrim(coalesce(p_caption, '')),
      nullif(btrim(coalesce(p_before_image_url, '')), ''), btrim(p_after_image_url),
      v_bfx, v_bfy, v_afx, v_afy,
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
      before_focal_x = v_bfx,
      before_focal_y = v_bfy,
      after_focal_x = v_afx,
      after_focal_y = v_afy,
      consent_confirmed = coalesce(p_consent_confirmed, false),
      sort_order = coalesce(p_sort_order, 0)
    WHERE id = p_id AND venue_id = p_venue_id
    RETURNING * INTO v_row;
    IF NOT FOUND THEN RAISE EXCEPTION 'Portfolio item not found' USING ERRCODE = 'P0002'; END IF;
  END IF;

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_portfolio_item(
  uuid, uuid, uuid, text, text, text, text, boolean, boolean, integer, numeric, numeric, numeric, numeric
) TO authenticated;
