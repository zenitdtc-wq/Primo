-- P07a — Demo Look system: Cartoon (Speels) default + 1:1 demo tokens for the 9 demo Looks
-- Strictly additive & idempotent (safe on fresh 0001->latest and re-runs).
-- Migrations are NEVER pushed by CI or agent; Matei runs: npx supabase db push --remote

-- ---------------------------------------------------------------------------
-- 1. Allow look_group = 'speels' on public.looks and seed the Cartoon Look
-- ---------------------------------------------------------------------------
ALTER TABLE public.looks
  DROP CONSTRAINT IF EXISTS looks_look_group_check;

ALTER TABLE public.looks
  ADD CONSTRAINT looks_look_group_check
  CHECK (look_group IN ('speels', 'standard', 'stoer', 'elegant', 'rust'));

INSERT INTO public.looks (
  slug, name, look_group, premium, no_cartoon,
  best_for, effects_nl, suggested_for_nl,
  tokens, rules, sample, reference_file, active, sort_order
)
VALUES (
  'cartoon', 'Cartoon', 'speels', false, false,
  'Standaard voor elke zaak (kleurrijk en speels)',
  'Dikke omlijning, verschoven schaduw, drie tinten scherven en subtiele motieven.',
  'café, bakker, winkel, kapsalon, elke lokale zaak',
  '{
    "fonts": {
      "heading": "''Luckiest Guy'', ''Lilita One'', sans-serif",
      "body": "''Nunito'', ''Inter'', sans-serif",
      "google_families": ["Nunito"]
    },
    "colors": {
      "background": "#FFB627",
      "text": "#10142A",
      "muted": "#4A4A46",
      "surface": "#FFFFFF",
      "line": "#10142A",
      "accent_default": "#FFCB21",
      "accent_options": ["#FFCB21", "#FFB627", "#00A6A6", "#3A4DFF"],
      "cover_background": "#FFCF66"
    },
    "shape": {"radius_px": 14, "button": "rounded"},
    "layout": {"align": "left", "cover_motif": "shards", "cover_height_px": 148}
  }'::jsonb,
  '{"show_primeurs": true, "starter_badge": false}'::jsonb,
  '{"name": "Café De Kroon", "category_label": "Café · Brasserie", "tagline": "Kleurrijk en speels, met je eigen kleuren en lettertypes.", "cta_primary": "Reserveer een tafel", "cta_secondary": "Bestel & haal af"}'::jsonb,
  NULL, true, 0
)
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  look_group = EXCLUDED.look_group,
  premium = EXCLUDED.premium,
  no_cartoon = EXCLUDED.no_cartoon,
  best_for = EXCLUDED.best_for,
  effects_nl = EXCLUDED.effects_nl,
  suggested_for_nl = EXCLUDED.suggested_for_nl,
  tokens = EXCLUDED.tokens,
  rules = EXCLUDED.rules,
  sample = EXCLUDED.sample,
  active = EXCLUDED.active,
  sort_order = EXCLUDED.sort_order;

-- ---------------------------------------------------------------------------
-- 2. Sync the 9 demo Looks (Stoer, Elegant, Rust) with demo edge/ls/texs tokens
--    and place the 10 demo Looks first (sort_order 0..9), legacy standards 11..19
-- ---------------------------------------------------------------------------
UPDATE public.looks
SET sort_order = 1,
    tokens = tokens || '{"--p-edge":"#6ea8ff","--p-letter-spacing":"-.01em"}'::jsonb
WHERE slug = 'strak';

UPDATE public.looks
SET sort_order = 2,
    tokens = tokens || '{"--p-edge":"#ff3b3b","--p-letter-spacing":".01em"}'::jsonb
WHERE slug = 'rosso';

UPDATE public.looks
SET sort_order = 3,
    tokens = tokens || '{"--p-edge":"#111111","--p-letter-spacing":".02em"}'::jsonb
WHERE slug = 'werf';

UPDATE public.looks
SET sort_order = 4,
    tokens = tokens || '{"--p-edge":"#b08d57","--p-letter-spacing":"0"}'::jsonb
WHERE slug = 'couture';

UPDATE public.looks
SET sort_order = 5,
    tokens = tokens || '{"--p-edge":"#f6d7b0","--p-letter-spacing":"0"}'::jsonb
WHERE slug = 'rosenoir';

UPDATE public.looks
SET sort_order = 6,
    tokens = tokens || '{"--p-edge":"#c9a46a","--p-letter-spacing":".01em"}'::jsonb
WHERE slug = 'champagne';

UPDATE public.looks
SET sort_order = 7,
    tokens = tokens || '{"--p-edge":"#a8402e","--p-letter-spacing":".01em","--p-texture-size":"7px 7px, 11px 11px"}'::jsonb
WHERE slug = 'zen';

UPDATE public.looks
SET sort_order = 8,
    tokens = tokens || '{"--p-edge":"#d08c5c","--p-letter-spacing":"0","--p-texture-size":"auto, auto"}'::jsonb
WHERE slug = 'wabi';

UPDATE public.looks
SET sort_order = 9,
    tokens = tokens || '{"--p-edge":"#9fc26a","--p-letter-spacing":"0"}'::jsonb
WHERE slug = 'matcha';

UPDATE public.looks
SET sort_order = CASE slug
  WHEN 'bistro' THEN 11
  WHEN 'markt' THEN 12
  WHEN 'salon' THEN 13
  WHEN 'werkplaats' THEN 14
  WHEN 'garage' THEN 15
  WHEN 'atelier' THEN 16
  WHEN 'ceremonie' THEN 17
  WHEN 'sereen' THEN 18
  WHEN 'start' THEN 19
  ELSE sort_order
END
WHERE look_group = 'standard';

-- ---------------------------------------------------------------------------
-- 3. Default new venues to 'cartoon' & backfill existing venues without explicit choice
--    - Venues that explicitly saved/published a Look keep their exact choice.
--    - Sober venues keep Sereen/Atelier; starters in idea/practice keep Start.
-- ---------------------------------------------------------------------------
ALTER TABLE public.venues
  ALTER COLUMN look_slug SET DEFAULT 'cartoon';

UPDATE public.venues v
SET look_slug = 'cartoon'
WHERE coalesce(v.tone, 'normal') <> 'sober'
  AND NOT (
    coalesce(v.plan, '') = 'start'
    AND lower(coalesce(v.draft_config ->> 'starter_phase', v.published_config ->> 'starter_phase', 'idea')) IN ('idea', 'practice')
  )
  AND NOT (coalesce(v.published_config, '{}'::jsonb) ? 'look')
  AND NOT EXISTS (
    SELECT 1
    FROM public.venue_settings vs
    WHERE vs.venue_id = v.id
      AND (vs.look ? 'published_at' OR vs.look ? 'look_slug')
  );

-- ---------------------------------------------------------------------------
-- 4. Update create_venue_onboarding() (preserving all P13 fields & logic from 0026)
--    New non-sober, non-starter venues start on 'cartoon'.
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

  -- Default private Primo email to the authenticated user's login email (never written to public venues.email)
  SELECT nullif(lower(btrim(coalesce(u.email, ''))), '')
  INTO v_user_email
  FROM auth.users u
  WHERE u.id = v_uid;

  IF v_primo_email IS NULL THEN
    v_primo_email := v_user_email;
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
        coalesce(v_cat.pitch_nl, ''),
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

  -- Store private Primo & billing details in venue_billing (owner/admin RLS only)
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

  -- Schedule trial KBO reminders on days 21, 27, 30 when KBO was left empty during trial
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

-- ---------------------------------------------------------------------------
-- 5. Update save_look() & venue_public_state() & resolve_primo_code():
--    fallback 'cartoon' instead of 'bistro'
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_look(
  p_venue_id uuid,
  p_look_slug text DEFAULT NULL,
  p_accent_color text DEFAULT NULL,
  p_cover_url text DEFAULT NULL,
  p_clear_cover boolean DEFAULT false,
  p_focal_x numeric DEFAULT NULL,
  p_focal_y numeric DEFAULT NULL,
  p_scheme text DEFAULT NULL,
  p_glare text DEFAULT NULL,
  p_background text DEFAULT NULL,
  p_edges text DEFAULT NULL,
  p_mode text DEFAULT 'publish'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_cat_tone text;
  v_effective_tone text;
  v_look public.looks;
  v_target_look text;
  v_target_accent text;
  v_target_cover text;
  v_focal_x numeric(4,3);
  v_focal_y numeric(4,3);
  v_mode text := lower(btrim(coalesce(p_mode, 'publish')));
  v_existing_look jsonb;
  v_next_look jsonb;
  v_scheme text;
  v_glare text;
  v_background text;
  v_edges text;
  v_starter_phase text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_mode NOT IN ('draft', 'publish') THEN
    RAISE EXCEPTION 'Invalid save mode' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT c.tone INTO v_cat_tone FROM public.categories c WHERE c.id = v_venue.category_id;
  v_effective_tone := CASE
    WHEN v_venue.tone = 'sober' OR v_cat_tone = 'sober' THEN 'sober'
    ELSE 'normal'
  END;

  v_target_look := lower(btrim(coalesce(nullif(p_look_slug, ''), v_venue.look_slug, 'cartoon')));

  -- §14.3: sober categories may only choose Sereen or Atelier
  IF v_effective_tone = 'sober' AND v_target_look NOT IN ('sereen', 'atelier') THEN
    RAISE EXCEPTION 'Sober venues may only choose Sereen or Atelier' USING ERRCODE = '22023';
  END IF;

  -- §14.3: starter profiles in idea/practice phase keep Start Look
  v_starter_phase := lower(coalesce(v_venue.draft_config ->> 'starter_phase', v_venue.published_config ->> 'starter_phase', ''));
  IF v_starter_phase IN ('idea', 'practice') AND v_target_look <> 'start' THEN
    RAISE EXCEPTION 'Starters in idea or practice phase must use the Start Look' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_look FROM public.looks WHERE slug = v_target_look AND active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Look not found or inactive' USING ERRCODE = '22023';
  END IF;

  v_target_accent := upper(btrim(coalesce(nullif(p_accent_color, ''), v_venue.accent_color, '#FFCB21')));
  IF v_target_accent !~ '^#[0-9A-F]{6}$' THEN
    RAISE EXCEPTION 'Accent color must be a 6-digit hex code' USING ERRCODE = '22023';
  END IF;

  -- §14.3: reject custom accent that cannot reach 4.5:1 with black or white
  IF public.hex_best_on_accent_contrast(v_target_accent) < 4.5 THEN
    RAISE EXCEPTION 'Accent color contrast too low (< 4.5:1)' USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(vs.look, '{}'::jsonb) INTO v_existing_look
  FROM public.venue_settings vs
  WHERE vs.venue_id = p_venue_id;

  v_existing_look := coalesce(v_existing_look, '{}'::jsonb);

  v_scheme := lower(btrim(coalesce(
    nullif(p_scheme, ''),
    v_existing_look ->> 'scheme',
    ''
  )));
  IF v_scheme <> '' AND v_scheme NOT IN ('mango', 'lagune', 'framboos', 'elektrisch', 'limoen', 'zonsondergang', 'pruim', 'rustig') THEN
    RAISE EXCEPTION 'Unknown color scheme' USING ERRCODE = '22023';
  END IF;

  v_glare := lower(btrim(coalesce(nullif(p_glare, ''), v_existing_look ->> 'glare', 'random')));
  IF v_glare NOT IN ('random', 'calm', 'off') THEN
    RAISE EXCEPTION 'Invalid glare setting' USING ERRCODE = '22023';
  END IF;

  v_background := lower(btrim(coalesce(nullif(p_background, ''), v_existing_look ->> 'background', 'foto')));
  IF v_background NOT IN ('foto', 'off') THEN
    RAISE EXCEPTION 'Invalid background setting' USING ERRCODE = '22023';
  END IF;

  v_edges := lower(btrim(coalesce(nullif(p_edges, ''), v_existing_look ->> 'edges', 'spin')));
  IF v_edges NOT IN ('spin', 'pulse', 'off') THEN
    RAISE EXCEPTION 'Invalid edges setting' USING ERRCODE = '22023';
  END IF;

  v_target_cover := CASE
    WHEN coalesce(p_clear_cover, false) THEN NULL
    WHEN p_cover_url IS NOT NULL THEN nullif(btrim(p_cover_url), '')
    ELSE v_venue.cover_url
  END;

  v_focal_x := least(1.000, greatest(0.000, coalesce(p_focal_x, v_venue.cover_focal_x, 0.500)))::numeric(4,3);
  v_focal_y := least(1.000, greatest(0.000, coalesce(p_focal_y, v_venue.cover_focal_y, 0.500)))::numeric(4,3);

  IF v_mode = 'draft' THEN
    v_next_look := v_existing_look || jsonb_build_object(
      'draft', jsonb_build_object(
        'look_slug', v_target_look,
        'accent_color', v_target_accent,
        'cover_url', v_target_cover,
        'cover_focal_x', v_focal_x,
        'cover_focal_y', v_focal_y,
        'scheme', nullif(v_scheme, ''),
        'glare', v_glare,
        'background', v_background,
        'edges', v_edges,
        'saved_at', now()
      )
    );

    UPDATE public.venues
    SET draft_config = coalesce(draft_config, '{}'::jsonb) || jsonb_build_object(
      'look', v_next_look -> 'draft'
    )
    WHERE id = p_venue_id;

    INSERT INTO public.venue_settings (venue_id, look)
    VALUES (p_venue_id, v_next_look)
    ON CONFLICT (venue_id) DO UPDATE
      SET look = EXCLUDED.look,
          updated_at = now();
  ELSE
    v_next_look := jsonb_build_object(
      'look_slug', v_target_look,
      'accent_color', v_target_accent,
      'scheme', nullif(v_scheme, ''),
      'glare', v_glare,
      'background', v_background,
      'edges', v_edges,
      'published_at', now()
    );

    UPDATE public.venues
    SET
      look_slug = v_target_look,
      accent_color = v_target_accent,
      cover_url = v_target_cover,
      cover_focal_x = v_focal_x,
      cover_focal_y = v_focal_y,
      published_config = coalesce(published_config, '{}'::jsonb) || jsonb_build_object('look', v_next_look)
    WHERE id = p_venue_id;

    INSERT INTO public.venue_settings (venue_id, look)
    VALUES (p_venue_id, v_next_look)
    ON CONFLICT (venue_id) DO UPDATE
      SET look = EXCLUDED.look,
          updated_at = now();

    -- W20: emit Realtime event inside the same transaction
    PERFORM public.emit_venue_event(p_venue_id, 'look', p_venue_id::text, 'updated');
  END IF;

  PERFORM public.write_audit_log(
    p_venue_id,
    CASE WHEN v_mode = 'draft' THEN 'save_look_draft' ELSE 'save_look' END,
    'venue_settings',
    p_venue_id::text,
    jsonb_build_object(
      'mode', v_mode,
      'look_slug', v_target_look,
      'accent_color', v_target_accent,
      'scheme', nullif(v_scheme, ''),
      'glare', v_glare,
      'background', v_background,
      'edges', v_edges
    )
  );

  RETURN jsonb_build_object(
    'venue_id', p_venue_id,
    'mode', v_mode,
    'look_slug', v_target_look,
    'accent_color', v_target_accent,
    'cover_url', v_target_cover,
    'cover_focal_x', v_focal_x,
    'cover_focal_y', v_focal_y,
    'scheme', nullif(v_scheme, ''),
    'glare', v_glare,
    'background', v_background,
    'edges', v_edges
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_look(
  uuid, text, text, text, boolean, numeric, numeric, text, text, text, text, text
) TO authenticated;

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
  v_effective_look text;
BEGIN
  SELECT * INTO v_venue
  FROM public.venues v
  WHERE v.id = p_venue_id
    AND (v.status = 'published' OR public.is_venue_member(v.id));

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  v_effective_look := coalesce(nullif(v_venue.look_slug, ''), 'cartoon');

  SELECT * INTO v_look
  FROM public.looks l
  WHERE l.slug = v_effective_look;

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
      'look_slug', v_effective_look,
      'accent_color', coalesce(v_venue.accent_color, '#FFCB21'),
      'cover_url', v_venue.cover_url,
      'cover_focal_x', coalesce(v_venue.cover_focal_x, 0.5),
      'cover_focal_y', coalesce(v_venue.cover_focal_y, 0.5),
      'tone', coalesce(v_venue.tone, 'normal'),
      'primo_code', btrim(v_venue.primo_code),
      'is_demo', v_venue.is_demo
    ),
    'look', jsonb_build_object(
      'slug', v_effective_look,
      'accent_color', coalesce(v_venue.accent_color, '#FFCB21'),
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

CREATE OR REPLACE FUNCTION public.resolve_primo_code(
  p_code text,
  p_via text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean text;
  v_via text;
  v_venue public.venues;
  v_checkin jsonb;
  v_is_following boolean := false;
  v_uid uuid := auth.uid();
BEGIN
  v_clean := upper(regexp_replace(btrim(coalesce(p_code, '')), '[^0-9A-Za-z]+', '', 'g'));
  IF v_clean LIKE 'PR%' AND length(v_clean) = 8 THEN
    v_clean := substr(v_clean, 3);
  END IF;

  IF v_clean !~ '^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$' THEN
    RETURN jsonb_build_object('state', 'not_found');
  END IF;

  SELECT * INTO v_venue
  FROM public.venues v
  WHERE v.primo_code = v_clean;

  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.reserved_primo_codes r WHERE r.code = v_clean) THEN
      RETURN jsonb_build_object('state', 'inactive');
    END IF;
    RETURN jsonb_build_object('state', 'not_found');
  END IF;

  IF v_venue.status <> 'published' AND NOT public.is_venue_member(v_venue.id) THEN
    RETURN jsonb_build_object('state', 'inactive');
  END IF;

  v_via := lower(btrim(coalesce(p_via, '')));
  IF v_via NOT IN ('raam', 'toog', 'tafel', 'flyer', 'kaart', 'pakket', 'affiche', 'wa') THEN
    v_via := 'direct';
  END IF;

  INSERT INTO public.primo_code_scans (venue_id, via)
  VALUES (v_venue.id, v_via);

  SELECT coalesce(vs.checkin, '{"session_hours":3,"checkin_via_code_paused":false,"table_numbers_enabled":false}'::jsonb)
  INTO v_checkin
  FROM public.venue_settings vs
  WHERE vs.venue_id = v_venue.id;

  IF v_uid IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.follows f
      WHERE f.venue_id = v_venue.id AND f.customer_id = v_uid
    ) INTO v_is_following;
  END IF;

  RETURN jsonb_build_object(
    'state', 'active',
    'venue_id', v_venue.id,
    'slug', v_venue.slug,
    'name', v_venue.name,
    'tagline', coalesce(v_venue.tagline, ''),
    'address', CASE WHEN v_venue.show_address THEN v_venue.address ELSE NULL END,
    'postcode', CASE WHEN v_venue.show_address THEN v_venue.postcode ELSE NULL END,
    'city', v_venue.city,
    'show_address', v_venue.show_address,
    'business_type', v_venue.business_type,
    'look_slug', coalesce(nullif(v_venue.look_slug, ''), 'cartoon'),
    'accent_color', coalesce(v_venue.accent_color, '#FFCB21'),
    'primo_code', v_venue.primo_code,
    'is_demo', v_venue.is_demo,
    'session_hours', coalesce((v_checkin ->> 'session_hours')::integer, 3),
    'checkin_via_code_paused', coalesce((v_checkin ->> 'checkin_via_code_paused')::boolean, false),
    'is_following', v_is_following
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_primo_code(text, text) TO anon, authenticated;
