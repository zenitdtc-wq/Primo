-- Phase 02 — Categorieregister: strict deny-by-default RLS + SECURITY DEFINER RPCs.
-- Spec references: PRIMO_SPEC.md §1, §4, §9, §10, §11; SECURITY.md §3.

-- ---------------------------------------------------------------------------
-- Enable and force RLS on every Phase 02 table (deny by default).
-- ---------------------------------------------------------------------------
ALTER TABLE public.business_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_types FORCE ROW LEVEL SECURITY;

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories FORCE ROW LEVEL SECURITY;

ALTER TABLE public.category_waitlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.category_waitlist FORCE ROW LEVEL SECURITY;

ALTER TABLE public.venue_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_suggestions FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- RLS Policies
-- ---------------------------------------------------------------------------

-- business_types & categories: public catalog read-only; mutations via admin aal2 RPCs.
CREATE POLICY business_types_select_public ON public.business_types
  FOR SELECT TO anon, authenticated
  USING (true);

CREATE POLICY categories_select_public ON public.categories
  FOR SELECT TO anon, authenticated
  USING (true);

-- category_waitlist: contains PII (contact_name, email, phone) -> platform admin (aal2) only.
CREATE POLICY category_waitlist_select_admin ON public.category_waitlist
  FOR SELECT TO authenticated
  USING (public.is_platform_admin());

-- venue_suggestions: contains contact/email -> platform admin (aal2) only.
CREATE POLICY venue_suggestions_select_admin ON public.venue_suggestions
  FOR SELECT TO authenticated
  USING (public.is_platform_admin());

-- ---------------------------------------------------------------------------
-- Internal DB rate-limit helper (SECURITY.md §3, backed by public.rate_counters).
-- Not executable directly by anon/authenticated.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hit_rate_limit(
  p_key text,
  p_max integer,
  p_window interval
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := now();
  v_count integer;
BEGIN
  INSERT INTO public.rate_counters (key, window_start, count)
  VALUES (p_key, v_now, 1)
  ON CONFLICT (key) DO UPDATE
    SET
      window_start = CASE
        WHEN public.rate_counters.window_start + p_window <= v_now THEN v_now
        ELSE public.rate_counters.window_start
      END,
      count = CASE
        WHEN public.rate_counters.window_start + p_window <= v_now THEN 1
        ELSE public.rate_counters.count + 1
      END
  RETURNING count INTO v_count;

  RETURN v_count <= p_max;
END;
$$;

REVOKE ALL ON FUNCTION public.hit_rate_limit(text, integer, interval) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Public discovery RPC: categories with >= 1 published venue (§4, §11).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_published_category_counts()
RETURNS TABLE (
  category_id uuid,
  slug text,
  name_nl text,
  name_en text,
  group_nl text,
  group_en text,
  look_slug text,
  accent_color text,
  venue_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    c.id AS category_id,
    c.slug,
    c.name_nl,
    c.name_en,
    c.group_nl,
    c.group_en,
    c.look_slug,
    c.accent_color,
    count(v.id)::bigint AS venue_count
  FROM public.categories c
  JOIN public.venues v ON v.category_id = c.id
  WHERE v.status = 'published'
    AND c.status <> 'excluded'
  GROUP BY c.id, c.slug, c.name_nl, c.name_en, c.group_nl, c.group_en, c.look_slug, c.accent_color
  HAVING count(v.id) >= 1
  ORDER BY count(v.id) DESC, c.name_nl ASC;
$$;

GRANT EXECUTE ON FUNCTION public.get_published_category_counts() TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Waitlist RPC: capture demand for coming_soon / later categories (§4).
-- Rate-limited to 10/day per caller/email key (SECURITY.md §3).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.join_category_waitlist(
  p_category_id uuid,
  p_business_name text,
  p_contact_name text,
  p_email text,
  p_phone text DEFAULT NULL,
  p_city text DEFAULT '',
  p_is_starter boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cat public.categories;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_business text := btrim(coalesce(p_business_name, ''));
  v_contact text := btrim(coalesce(p_contact_name, ''));
  v_city text := btrim(coalesce(p_city, ''));
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_rate_key text;
  v_row public.category_waitlist;
BEGIN
  SELECT * INTO v_cat FROM public.categories WHERE id = p_category_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Category not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_cat.status = 'excluded' THEN
    RAISE EXCEPTION 'Excluded category cannot join waitlist' USING ERRCODE = '42501';
  END IF;

  IF v_cat.status NOT IN ('coming_soon', 'later') THEN
    RAISE EXCEPTION 'Waitlist is only available for upcoming categories' USING ERRCODE = '22023';
  END IF;

  IF char_length(v_business) < 2 OR char_length(v_contact) < 2 OR char_length(v_city) < 2 THEN
    RAISE EXCEPTION 'Required fields are too short' USING ERRCODE = '22023';
  END IF;

  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Invalid email address' USING ERRCODE = '22023';
  END IF;

  v_rate_key := 'waitlist:' || coalesce(auth.uid()::text, v_email);
  IF NOT public.hit_rate_limit(v_rate_key, 10, interval '24 hours') THEN
    RAISE EXCEPTION 'Daily waitlist limit reached' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.category_waitlist (
    category_id,
    business_name,
    contact_name,
    email,
    phone,
    city,
    is_starter,
    created_by
  )
  VALUES (
    v_cat.id,
    v_business,
    v_contact,
    v_email,
    v_phone,
    v_city,
    coalesce(p_is_starter, false) AND v_cat.starter_allowed,
    auth.uid()
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'category_id', v_row.category_id,
    'created_at', v_row.created_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.join_category_waitlist(uuid, text, text, text, text, text, boolean) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Venue suggestion RPC ("Tip een zaak", §4, §11).
-- Rate-limited to 3/day per caller/email key (SECURITY.md §3).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_venue_suggestion(
  p_business_name text,
  p_category_id uuid DEFAULT NULL,
  p_city text DEFAULT '',
  p_contact text DEFAULT NULL,
  p_suggested_by_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cat_status text;
  v_business text := btrim(coalesce(p_business_name, ''));
  v_city text := btrim(coalesce(p_city, ''));
  v_contact text := nullif(btrim(coalesce(p_contact, '')), '');
  v_email text := nullif(lower(btrim(coalesce(p_suggested_by_email, ''))), '');
  v_rate_key text;
  v_row public.venue_suggestions;
BEGIN
  IF char_length(v_business) < 2 OR char_length(v_city) < 2 THEN
    RAISE EXCEPTION 'Business name and city are required' USING ERRCODE = '22023';
  END IF;

  IF v_email IS NOT NULL AND v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Invalid email address' USING ERRCODE = '22023';
  END IF;

  IF p_category_id IS NOT NULL THEN
    SELECT status INTO v_cat_status FROM public.categories WHERE id = p_category_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Category not found' USING ERRCODE = 'P0002';
    END IF;
    IF v_cat_status = 'excluded' THEN
      RAISE EXCEPTION 'Excluded category cannot be suggested' USING ERRCODE = '42501';
    END IF;
  END IF;

  v_rate_key := 'tip:' || coalesce(auth.uid()::text, v_email, lower(v_city) || ':' || lower(v_business));
  IF NOT public.hit_rate_limit(v_rate_key, 3, interval '24 hours') THEN
    RAISE EXCEPTION 'Daily suggestion limit reached' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.venue_suggestions (
    business_name,
    category_id,
    city,
    contact,
    suggested_by_email,
    suggested_by_user
  )
  VALUES (
    v_business,
    p_category_id,
    v_city,
    v_contact,
    v_email,
    auth.uid()
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'created_at', v_row.created_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_venue_suggestion(text, uuid, text, text, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Live category onboarding RPC: creates a draft venue prefilled from registry (§4).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_venue_onboarding(
  p_category_id uuid,
  p_name text,
  p_city text,
  p_kbo_number text DEFAULT NULL,
  p_is_starter boolean DEFAULT false,
  p_licence_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_cat public.categories;
  v_name text := btrim(coalesce(p_name, ''));
  v_city text := btrim(coalesce(p_city, ''));
  v_kbo text := nullif(btrim(coalesce(p_kbo_number, '')), '');
  v_licence text := nullif(btrim(coalesce(p_licence_note, '')), '');
  v_base_slug text;
  v_slug text;
  v_suffix integer := 0;
  v_venue public.venues;
  v_draft_cfg jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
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

  v_draft_cfg := jsonb_build_object(
    'is_starter', coalesce(p_is_starter, false) AND v_cat.starter_allowed,
    'regulated', v_cat.regulated,
    'licence_note', v_licence,
    'preorder_default', v_cat.preorder_default,
    'extra_capabilities', to_jsonb(v_cat.extra_capabilities)
  );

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
    kbo_number,
    kbo_status,
    tone,
    plan,
    status,
    is_demo
  )
  VALUES (
    v_slug,
    v_name,
    v_cat.id,
    v_cat.business_type,
    v_cat.look_slug,
    v_cat.accent_color,
    coalesce(v_cat.pitch_nl, ''),
    v_draft_cfg,
    v_city,
    v_kbo,
    'unverified',
    v_cat.tone,
    CASE WHEN coalesce(p_is_starter, false) AND v_cat.starter_allowed THEN 'start' ELSE 'basis' END,
    'draft',
    false
  )
  RETURNING * INTO v_venue;

  INSERT INTO public.venue_staff (venue_id, user_id, role, active, display_name)
  VALUES (
    v_venue.id,
    v_uid,
    'owner',
    true,
    coalesce((SELECT display_name FROM public.profiles WHERE id = v_uid), '')
  );

  PERFORM public.write_audit_log(
    v_venue.id,
    'create_venue_onboarding',
    'venues',
    v_venue.id::text,
    jsonb_build_object('category_slug', v_cat.slug, 'business_type', v_cat.business_type)
  );

  RETURN jsonb_build_object(
    'id', v_venue.id,
    'slug', v_venue.slug,
    'name', v_venue.name,
    'business_type', v_venue.business_type,
    'look_slug', v_venue.look_slug
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_venue_onboarding(uuid, text, text, text, boolean, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Platform Admin RPCs (all require is_platform_admin() = is_admin AND aal2, §4 & §10)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_update_category(
  p_category_id uuid,
  p_status text,
  p_pitch_nl text,
  p_pitch_en text,
  p_attention_nl text,
  p_attention_verified boolean,
  p_starter_allowed boolean,
  p_regulated boolean,
  p_tone text,
  p_look_slug text,
  p_accent_color text
)
RETURNS public.categories
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing public.categories;
  v_attention text := nullif(btrim(coalesce(p_attention_nl, '')), '');
  v_updated public.categories;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Platform admin with 2FA (aal2) required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_existing FROM public.categories WHERE id = p_category_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Category not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_status NOT IN ('live', 'coming_soon', 'later', 'excluded') THEN
    RAISE EXCEPTION 'Invalid category status' USING ERRCODE = '22023';
  END IF;

  IF p_tone NOT IN ('normal', 'sober') THEN
    RAISE EXCEPTION 'Invalid tone' USING ERRCODE = '22023';
  END IF;

  IF p_status <> 'excluded' AND v_existing.business_type IS NULL THEN
    RAISE EXCEPTION 'Excluded category without business type cannot be activated' USING ERRCODE = '22023';
  END IF;

  -- Spec §4: a category can only be set to live by admin after its attention note is checked.
  IF p_status = 'live' AND v_existing.status <> 'live' AND v_attention IS NOT NULL AND NOT coalesce(p_attention_verified, false) THEN
    RAISE EXCEPTION 'Attention note must be verified before setting category to live' USING ERRCODE = '22023';
  END IF;

  UPDATE public.categories
  SET
    status = p_status,
    pitch_nl = btrim(coalesce(p_pitch_nl, '')),
    pitch_en = btrim(coalesce(p_pitch_en, '')),
    attention_nl = v_attention,
    attention_verified = coalesce(p_attention_verified, false),
    starter_allowed = coalesce(p_starter_allowed, false),
    regulated = coalesce(p_regulated, false),
    tone = p_tone,
    look_slug = lower(btrim(coalesce(p_look_slug, v_existing.look_slug))),
    accent_color = btrim(coalesce(p_accent_color, v_existing.accent_color))
  WHERE id = p_category_id
  RETURNING * INTO v_updated;

  PERFORM public.write_audit_log(
    NULL,
    'admin_update_category',
    'categories',
    v_updated.slug,
    jsonb_build_object(
      'old_status', v_existing.status,
      'new_status', v_updated.status,
      'attention_verified', v_updated.attention_verified
    )
  );

  RETURN v_updated;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_update_category(uuid, text, text, text, text, boolean, boolean, boolean, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_waitlist_summary()
RETURNS TABLE (
  category_id uuid,
  slug text,
  name_nl text,
  name_en text,
  group_nl text,
  status text,
  waitlist_count bigint,
  starter_count bigint,
  latest_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Platform admin with 2FA (aal2) required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    c.id AS category_id,
    c.slug,
    c.name_nl,
    c.name_en,
    c.group_nl,
    c.status,
    count(w.id)::bigint AS waitlist_count,
    count(w.id) FILTER (WHERE w.is_starter)::bigint AS starter_count,
    max(w.created_at) AS latest_at
  FROM public.categories c
  JOIN public.category_waitlist w ON w.category_id = c.id
  GROUP BY c.id, c.slug, c.name_nl, c.name_en, c.group_nl, c.status
  ORDER BY count(w.id) DESC, max(w.created_at) DESC;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_waitlist_summary() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_list_waitlist(
  p_category_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  category_id uuid,
  category_slug text,
  category_name_nl text,
  business_name text,
  contact_name text,
  email text,
  phone text,
  city text,
  is_starter boolean,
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
    w.id,
    w.category_id,
    c.slug AS category_slug,
    c.name_nl AS category_name_nl,
    w.business_name,
    w.contact_name,
    w.email,
    w.phone,
    w.city,
    w.is_starter,
    w.created_at
  FROM public.category_waitlist w
  JOIN public.categories c ON c.id = w.category_id
  WHERE p_category_id IS NULL OR w.category_id = p_category_id
  ORDER BY w.created_at DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_list_waitlist(uuid, integer, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_list_suggestions(
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  business_name text,
  category_id uuid,
  category_slug text,
  category_name_nl text,
  city text,
  contact text,
  suggested_by_email text,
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
    s.id,
    s.business_name,
    s.category_id,
    c.slug AS category_slug,
    c.name_nl AS category_name_nl,
    s.city,
    s.contact,
    s.suggested_by_email,
    s.created_at
  FROM public.venue_suggestions s
  LEFT JOIN public.categories c ON c.id = s.category_id
  ORDER BY s.created_at DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_list_suggestions(integer, integer) TO authenticated;
