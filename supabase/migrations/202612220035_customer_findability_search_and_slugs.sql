-- Customer-side findability bundle:
--   1. extensions.unaccent + public.transliterate_ascii(text)
--   2. Read-only RPC public.search_published_venues(p_query, p_town, p_category_id, p_limit)
--      - Published venues only, min 2 chars, max 20 results, escapes % and _,
--        case/accent-insensitive by name and town, public fields only.
--   3. public.create_venue_onboarding(...) (from 202612180030 l. 3496):
--      - Transliterates diacritics (ă->a, é->e, ç->c, ...) when generating new venue slugs.
--      - Keeps existing slug-collision handling. Never touches existing slugs.
-- Strictly additive migration. No DROP statements.

CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;

-- ---------------------------------------------------------------------------
-- 1. Internal helper: public.transliterate_ascii(text)
--    Explicitly calls extensions.unaccent(...) so it works on hosted Supabase
--    even with strict search_path.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transliterate_ascii(p_input text)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_text text := coalesce(p_input, '');
BEGIN
  -- Expand multi-character Latin ligatures before unaccent/translate
  v_text := replace(v_text, 'ß', 'ss');
  v_text := replace(v_text, 'ẞ', 'ss');
  v_text := replace(v_text, 'æ', 'ae');
  v_text := replace(v_text, 'Æ', 'ae');
  v_text := replace(v_text, 'œ', 'oe');
  v_text := replace(v_text, 'Œ', 'oe');

  -- Primary diacritic stripping via Postgres extensions.unaccent
  v_text := extensions.unaccent(v_text);

  -- Defensive fallback for any Latin characters not stripped by a minimal ruleset
  v_text := translate(
    lower(v_text),
    'ăâîșşțţøđł',
    'aaissttodl'
  );

  RETURN v_text;
END;
$$;

REVOKE ALL ON FUNCTION public.transliterate_ascii(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.transliterate_ascii(text) FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Read-only public RPC: public.search_published_venues(...)
--    - Published venues only (v.status = 'published')
--    - Min 2 chars (returns empty set when both query and town are < 2 chars)
--    - Escapes \, %, _ in user input before LIKE
--    - Case- and accent-insensitive on venue name and town (city)
--    - Max 20 results
--    - Public fields only (no email, phone, address, kbo_number, billing, config)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_published_venues(
  p_query text DEFAULT '',
  p_town text DEFAULT NULL,
  p_category_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 20
)
RETURNS TABLE (
  id uuid,
  slug text,
  name text,
  category_id uuid,
  category_slug text,
  category_name_nl text,
  category_name_en text,
  city text,
  accent_color text,
  is_demo boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_query text := btrim(public.transliterate_ascii(coalesce(p_query, '')));
  v_town text := btrim(public.transliterate_ascii(coalesce(p_town, '')));
  v_query_like text;
  v_town_like text;
  v_limit integer := LEAST(GREATEST(coalesce(p_limit, 20), 1), 20);
BEGIN
  IF char_length(v_query) < 2 AND char_length(v_town) < 2 THEN
    RETURN;
  END IF;

  v_query_like := replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_');
  v_town_like := replace(replace(replace(v_town, '\', '\\'), '%', '\%'), '_', '\_');

  RETURN QUERY
  SELECT
    v.id,
    v.slug,
    v.name,
    v.category_id,
    c.slug AS category_slug,
    c.name_nl AS category_name_nl,
    c.name_en AS category_name_en,
    v.city,
    v.accent_color,
    v.is_demo
  FROM public.venues v
  LEFT JOIN public.categories c ON c.id = v.category_id
  WHERE v.status = 'published'
    AND (p_category_id IS NULL OR v.category_id = p_category_id)
    AND (
      char_length(v_query) < 2
      OR public.transliterate_ascii(v.name) LIKE '%' || v_query_like || '%' ESCAPE '\'
      OR public.transliterate_ascii(coalesce(v.city, '')) LIKE '%' || v_query_like || '%' ESCAPE '\'
    )
    AND (
      char_length(v_town) < 2
      OR public.transliterate_ascii(coalesce(v.city, '')) LIKE '%' || v_town_like || '%' ESCAPE '\'
    )
  ORDER BY
    CASE
      WHEN char_length(v_query) >= 2
       AND public.transliterate_ascii(v.name) LIKE v_query_like || '%' ESCAPE '\'
      THEN 0
      ELSE 1
    END,
    v.is_demo ASC,
    v.name ASC
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.search_published_venues(text, text, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_published_venues(text, text, uuid, integer) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Updated create_venue_onboarding (base: 202612180030 l. 3496)
--    Only change: transliterate diacritics in v_base_slug for NEW venues.
--    Existing venue slugs are never modified.
-- ---------------------------------------------------------------------------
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

  v_base_slug := regexp_replace(public.transliterate_ascii(v_name), '[^a-z0-9]+', '-', 'g');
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
