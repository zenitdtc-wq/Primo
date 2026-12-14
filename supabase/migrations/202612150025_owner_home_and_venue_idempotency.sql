-- Phase 05d — Owner home RPC (my_venues), server-side onboarding idempotency & 24h duplicate guard,
-- and null-safe admin_list_venues().
-- Strictly additive & idempotent (safe on fresh 0001->latest and re-runs).
-- Never modifies existing Primo-codes; never deletes venues.

-- ---------------------------------------------------------------------------
-- 1. RPC: public.my_venues() — returns venues where auth.uid() is active staff
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.my_venues()
RETURNS TABLE (
  venue_id uuid,
  role text,
  name text,
  slug text,
  primo_code text,
  look_slug text,
  accent_color text,
  status text,
  pilot_status text,
  sector_name_nl text,
  sector_name_en text,
  category_id uuid,
  business_type text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    v.id AS venue_id,
    vs.role,
    v.name,
    v.slug,
    coalesce(btrim(v.primo_code), '')::text AS primo_code,
    coalesce(v.look_slug, 'bistro') AS look_slug,
    coalesce(v.accent_color, '#E07A5F') AS accent_color,
    v.status,
    v.pilot_status,
    coalesce(c.name_nl, v.business_type, '') AS sector_name_nl,
    coalesce(nullif(btrim(c.name_en), ''), c.name_nl, v.business_type, '') AS sector_name_en,
    v.category_id,
    v.business_type,
    v.created_at
  FROM public.venue_staff vs
  JOIN public.venues v ON v.id = vs.venue_id
  LEFT JOIN public.categories c ON c.id = v.category_id
  WHERE vs.user_id = v_uid
    AND vs.active = true
  ORDER BY (v.pilot_status = 'paused') ASC, vs.created_at ASC, v.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.my_venues() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.my_venues() FROM anon;
GRANT EXECUTE ON FUNCTION public.my_venues() TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Idempotency key column on public.venues + upgraded create_venue_onboarding()
-- ---------------------------------------------------------------------------
ALTER TABLE public.venues
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_venues_idempotency_key
  ON public.venues (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Drop legacy 6-argument overload so PostgREST resolves the 7-argument version
-- (whose 7th parameter defaults to NULL, preserving 6-argument callers).
DROP FUNCTION IF EXISTS public.create_venue_onboarding(uuid, text, text, text, boolean, text);

CREATE OR REPLACE FUNCTION public.create_venue_onboarding(
  p_category_id uuid,
  p_name text,
  p_city text,
  p_kbo_number text DEFAULT NULL,
  p_is_starter boolean DEFAULT false,
  p_licence_note text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_cat public.categories;
  v_name text := btrim(coalesce(p_name, ''));
  v_city text := btrim(coalesce(p_city, ''));
  v_kbo text := nullif(btrim(coalesce(p_kbo_number, '')), '');
  v_licence text := nullif(btrim(coalesce(p_licence_note, '')), '');
  v_idem_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_existing public.venues;
  v_base_slug text;
  v_slug text;
  v_suffix integer := 0;
  v_venue public.venues;
  v_draft_cfg jsonb;
  v_code char(6);
  v_attempt integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  -- Serialize onboarding writes per user so rapid double-submits cannot race.
  PERFORM pg_advisory_xact_lock(hashtextextended('create_venue_onboarding:' || v_uid::text, 0));

  -- 1. Idempotency key match for this owner: return existing venue without creating a duplicate.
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

  -- 2. Refuse creating a second venue with the same name for the same owner within 24 h:
  --    return the existing venue instead (never changes Primo-code).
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

  v_draft_cfg := jsonb_build_object(
    'is_starter', coalesce(p_is_starter, false) AND v_cat.starter_allowed,
    'regulated', v_cat.regulated,
    'licence_note', v_licence,
    'preorder_default', v_cat.preorder_default,
    'extra_capabilities', to_jsonb(v_cat.extra_capabilities)
  );

  -- Create venue + permanent Primo-code in one transaction with collision retry (§16.7.22)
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
        false,
        v_code,
        v_idem_key
      )
      RETURNING * INTO v_venue;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      -- If the unique violation was on idempotency_key, return the existing venue cleanly.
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
      -- Retry on rare concurrent primo_code collision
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

  PERFORM public.write_audit_log(
    v_venue.id,
    'create_venue_onboarding',
    'venues',
    v_venue.id::text,
    jsonb_build_object(
      'category_slug', v_cat.slug,
      'business_type', v_cat.business_type,
      'primo_code', v_venue.primo_code,
      'is_starter', coalesce(p_is_starter, false)
    )
  );

  RETURN jsonb_build_object(
    'id', v_venue.id,
    'slug', v_venue.slug,
    'name', v_venue.name,
    'primo_code', coalesce(btrim(v_venue.primo_code), ''),
    'business_type', v_venue.business_type,
    'status', v_venue.status,
    'existing', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_venue_onboarding(uuid, text, text, text, boolean, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_venue_onboarding(uuid, text, text, text, boolean, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_venue_onboarding(uuid, text, text, text, boolean, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Harden admin_list_venues() — null-safe primo_code, returns all public.venues
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_venues()
RETURNS TABLE (
  venue_id uuid,
  venue_name text,
  slug text,
  sector_name_nl text,
  sector_name_en text,
  sector_slug text,
  primo_code text,
  accent_color text,
  owner_email text,
  created_at timestamptz,
  status text,
  pilot_status text,
  plan text,
  is_demo boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  PERFORM public.require_aal2();

  RETURN QUERY
  SELECT
    v.id AS venue_id,
    v.name AS venue_name,
    v.slug,
    coalesce(c.name_nl, v.business_type, '') AS sector_name_nl,
    coalesce(nullif(btrim(c.name_en), ''), c.name_nl, v.business_type, '') AS sector_name_en,
    coalesce(c.slug, v.business_type, '') AS sector_slug,
    coalesce(btrim(v.primo_code), '')::text AS primo_code,
    coalesce(v.accent_color, '#E07A5F') AS accent_color,
    coalesce(
      (
        SELECT u.email::text
        FROM public.venue_staff vs
        JOIN auth.users u ON u.id = vs.user_id
        WHERE vs.venue_id = v.id
          AND vs.role = 'owner'
          AND vs.active = true
        ORDER BY vs.created_at ASC
        LIMIT 1
      ),
      coalesce(v.email, '')
    ) AS owner_email,
    v.created_at,
    v.status,
    v.pilot_status,
    v.plan,
    v.is_demo
  FROM public.venues v
  LEFT JOIN public.categories c ON c.id = v.category_id
  ORDER BY v.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_venues() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_list_venues() FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_list_venues() TO authenticated;
