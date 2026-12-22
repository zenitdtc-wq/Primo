-- P07d2 Part 2 — Three separate images (feature image on Over ons with people consent)
-- + Background clarity modes (Sfeer / Herkenbaar / Duidelijk) & optional separate background photo.
-- Strictly additive & idempotent (safe on fresh 0001->latest and re-runs).
-- Migrations are NEVER pushed by CI or agent; Matei runs: npx supabase db push --remote

-- ---------------------------------------------------------------------------
-- 1. Extend public.venue_hosts with separate Featured Image columns & checks
-- ---------------------------------------------------------------------------
ALTER TABLE public.venue_hosts
  ADD COLUMN IF NOT EXISTS feature_image_url text,
  ADD COLUMN IF NOT EXISTS feature_image_mode text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS feature_layout text NOT NULL DEFAULT 'single',
  ADD COLUMN IF NOT EXISTS feature_caption text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS show_feature boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS feature_has_people boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS feature_consent_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.venue_hosts'::regclass
      AND conname = 'venue_hosts_feature_image_mode_check'
  ) THEN
    ALTER TABLE public.venue_hosts
      ADD CONSTRAINT venue_hosts_feature_image_mode_check
      CHECK (feature_image_mode IN ('none', 'photo_plain', 'photo_cartoon', 'photo_popart'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.venue_hosts'::regclass
      AND conname = 'venue_hosts_feature_layout_check'
  ) THEN
    ALTER TABLE public.venue_hosts
      ADD CONSTRAINT venue_hosts_feature_layout_check
      CHECK (
        feature_layout IN ('single', 'grid')
        AND (feature_layout = 'single' OR feature_image_mode = 'photo_popart')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.venue_hosts'::regclass
      AND conname = 'venue_hosts_feature_caption_check'
  ) THEN
    ALTER TABLE public.venue_hosts
      ADD CONSTRAINT venue_hosts_feature_caption_check
      CHECK (char_length(feature_caption) <= 80);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.venue_hosts'::regclass
      AND conname = 'venue_hosts_feature_consent_check'
  ) THEN
    ALTER TABLE public.venue_hosts
      ADD CONSTRAINT venue_hosts_feature_consent_check
      CHECK (NOT feature_has_people OR feature_consent_at IS NOT NULL);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.venue_hosts'::regclass
      AND conname = 'venue_hosts_feature_url_check'
  ) THEN
    ALTER TABLE public.venue_hosts
      ADD CONSTRAINT venue_hosts_feature_url_check
      CHECK (
        feature_image_url IS NULL
        OR (
          (
            feature_image_url ~ '^https://'
            OR feature_image_url ~ '^http://(127\.0\.0\.1|localhost)(:[0-9]+)?/'
          )
          AND position('/venue-media/' || venue_id::text || '/' IN feature_image_url) > 0
          AND left(split_part(split_part(feature_image_url, '/venue-media/', 2), '?', 1), 37) = venue_id::text || '/'
          AND position('..' IN feature_image_url) = 0
          AND position('%2e' IN lower(feature_image_url)) = 0
        )
      );
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Idempotent backfill: existing avatar_popart_grid_url -> feature_image_url
--    Only touches rows with show_popart_grid = true AND avatar_popart_grid_url IS NOT NULL
--    where feature_image_url is not yet set. Legacy columns remain intact for fallback.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_migrated integer := 0;
BEGIN
  UPDATE public.venue_hosts
  SET
    feature_image_url = avatar_popart_grid_url,
    feature_image_mode = 'photo_popart',
    feature_layout = 'grid',
    show_feature = true,
    updated_at = now()
  WHERE feature_image_url IS NULL
    AND show_popart_grid = true
    AND avatar_popart_grid_url IS NOT NULL
    AND (
      avatar_popart_grid_url ~ '^https://'
      OR avatar_popart_grid_url ~ '^http://(127\.0\.0\.1|localhost)(:[0-9]+)?/'
    )
    AND position('/venue-media/' || venue_id::text || '/' IN avatar_popart_grid_url) > 0
    AND left(split_part(split_part(avatar_popart_grid_url, '/venue-media/', 2), '?', 1), 37) = venue_id::text || '/'
    AND position('..' IN avatar_popart_grid_url) = 0
    AND position('%2e' IN lower(avatar_popart_grid_url)) = 0;

  GET DIAGNOSTICS v_migrated = ROW_COUNT;
  RAISE NOTICE 'P07d2 backfill: migrated % venue_hosts row(s) from avatar_popart_grid_url to feature_image_url', v_migrated;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Redefined RPC [1/3]: public.save_venue_host (previous: 0029 l. 143)
--    Keeps owner-only permission check (auth.uid() + is_venue_owner) unchanged;
--    adds optional featured-image parameters with URL/path/consent validation.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.save_venue_host(
  uuid, text, text, text, text, text, text, text, text, text[], text, jsonb, text, boolean, text, boolean
);
DROP FUNCTION IF EXISTS public.save_venue_host(
  uuid, text, text, text, text, text, text, text, text, text[], text, jsonb, text, boolean, text, boolean,
  text, text, text, text, boolean, boolean, boolean
);

CREATE OR REPLACE FUNCTION public.save_venue_host(
  p_venue_id uuid,
  p_name text DEFAULT '',
  p_role text DEFAULT '',
  p_since text DEFAULT '',
  p_hello text DEFAULT '',
  p_pick text DEFAULT '',
  p_pick_why text DEFAULT '',
  p_why text DEFAULT '',
  p_note text DEFAULT '',
  p_facts text[] DEFAULT '{}'::text[],
  p_avatar_mode text DEFAULT 'svg',
  p_avatar_config jsonb DEFAULT '{}'::jsonb,
  p_avatar_url text DEFAULT NULL,
  p_published boolean DEFAULT true,
  p_avatar_popart_grid_url text DEFAULT NULL,
  p_show_popart_grid boolean DEFAULT false,
  p_feature_image_url text DEFAULT NULL,
  p_feature_image_mode text DEFAULT 'none',
  p_feature_layout text DEFAULT 'single',
  p_feature_caption text DEFAULT '',
  p_show_feature boolean DEFAULT false,
  p_feature_has_people boolean DEFAULT false,
  p_feature_people_consent boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_name text := left(btrim(coalesce(p_name, '')), 40);
  v_role text := left(btrim(coalesce(p_role, '')), 40);
  v_since text := left(btrim(coalesce(p_since, '')), 60);
  v_hello text := left(btrim(coalesce(p_hello, '')), 120);
  v_pick text := left(btrim(coalesce(p_pick, '')), 60);
  v_pick_why text := left(btrim(coalesce(p_pick_why, '')), 140);
  v_why text := btrim(coalesce(p_why, ''));
  v_note text := left(btrim(coalesce(p_note, '')), 200);
  v_mode text := lower(btrim(coalesce(nullif(p_avatar_mode, ''), 'svg')));
  v_config jsonb := CASE
    WHEN p_avatar_config IS NOT NULL AND jsonb_typeof(p_avatar_config) = 'object' THEN p_avatar_config
    ELSE '{}'::jsonb
  END;
  v_avatar_url text := nullif(btrim(coalesce(p_avatar_url, '')), '');
  v_show_popart_grid boolean := coalesce(p_show_popart_grid, false);
  v_popart_grid_url text := nullif(btrim(coalesce(p_avatar_popart_grid_url, '')), '');
  v_feature_url text := nullif(btrim(coalesce(p_feature_image_url, '')), '');
  v_feature_mode text := lower(btrim(coalesce(nullif(p_feature_image_mode, ''), 'none')));
  v_feature_layout text := lower(btrim(coalesce(nullif(p_feature_layout, ''), 'single')));
  v_feature_caption text := btrim(coalesce(p_feature_caption, ''));
  v_show_feature boolean := coalesce(p_show_feature, false);
  v_feature_has_people boolean := coalesce(p_feature_has_people, false);
  v_feature_consent boolean := coalesce(p_feature_people_consent, false);
  v_feature_consent_at timestamptz := NULL;
  v_feature_storage_path text;
  v_facts text[] := '{}'::text[];
  v_raw_fact text;
  v_clean_fact text;
  v_published boolean := coalesce(p_published, true);
  v_row public.venue_hosts;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_venue_owner(p_venue_id) THEN
    RAISE EXCEPTION 'Only the venue owner can update host profile' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.venues WHERE id = p_venue_id) THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  IF char_length(v_why) > 600 THEN
    RAISE EXCEPTION 'Story must be at most 600 characters' USING ERRCODE = '22023';
  END IF;

  IF char_length(v_feature_caption) > 80 THEN
    RAISE EXCEPTION 'Feature caption must be at most 80 characters' USING ERRCODE = '22023';
  END IF;

  IF v_mode NOT IN ('svg', 'photo_popart', 'photo_cartoon', 'photo_plain') THEN
    RAISE EXCEPTION 'Invalid avatar mode' USING ERRCODE = '22023';
  END IF;

  IF v_feature_mode NOT IN ('none', 'photo_plain', 'photo_cartoon', 'photo_popart') THEN
    RAISE EXCEPTION 'Invalid feature image mode' USING ERRCODE = '22023';
  END IF;

  IF v_feature_layout NOT IN ('single', 'grid') THEN
    RAISE EXCEPTION 'Invalid feature layout' USING ERRCODE = '22023';
  END IF;

  IF v_mode = 'svg' THEN
    v_avatar_url := NULL;
    v_popart_grid_url := NULL;
    v_show_popart_grid := false;
  ELSE
    IF v_avatar_url IS NOT NULL THEN
      IF v_avatar_url !~ '^https?://' OR position('/venue-media/' || p_venue_id::text || '/' IN v_avatar_url) = 0 THEN
        RAISE EXCEPTION 'Avatar URL must reference this venue media folder' USING ERRCODE = '22023';
      END IF;
    END IF;

    IF v_mode = 'photo_popart' AND v_show_popart_grid THEN
      IF v_popart_grid_url IS NOT NULL THEN
        IF v_popart_grid_url !~ '^https?://' OR position('/venue-media/' || p_venue_id::text || '/' IN v_popart_grid_url) = 0 THEN
          RAISE EXCEPTION 'Pop art grid URL must reference this venue media folder' USING ERRCODE = '22023';
        END IF;
      END IF;
    ELSE
      v_popart_grid_url := NULL;
      v_show_popart_grid := false;
    END IF;
  END IF;

  -- Validate separate featured image (https only + local loopback, own venue-media/<venue_id>/, no "..")
  IF v_feature_url IS NULL OR v_feature_mode = 'none' THEN
    v_feature_url := NULL;
    v_feature_mode := 'none';
    v_feature_layout := 'single';
    v_show_feature := false;
    v_feature_has_people := false;
    v_feature_consent_at := NULL;
  ELSE
    IF NOT (
      v_feature_url ~ '^https://'
      OR v_feature_url ~ '^http://(127\.0\.0\.1|localhost)(:[0-9]+)?/'
    ) THEN
      RAISE EXCEPTION 'Feature image URL must use https' USING ERRCODE = '22023';
    END IF;

    IF position('/venue-media/' || p_venue_id::text || '/' IN v_feature_url) = 0 THEN
      RAISE EXCEPTION 'Feature image URL must reference this venue media folder' USING ERRCODE = '22023';
    END IF;

    v_feature_storage_path := split_part(split_part(v_feature_url, '/venue-media/', 2), '?', 1);
    IF left(v_feature_storage_path, 37) <> p_venue_id::text || '/'
       OR position('..' IN v_feature_url) > 0
       OR position('%2e' IN lower(v_feature_url)) > 0 THEN
      RAISE EXCEPTION 'Feature image storage path must belong to this venue' USING ERRCODE = '22023';
    END IF;

    IF v_feature_layout = 'grid' AND v_feature_mode <> 'photo_popart' THEN
      v_feature_layout := 'single';
    END IF;

    IF v_feature_has_people THEN
      IF NOT v_feature_consent THEN
        RAISE EXCEPTION 'People consent confirmation is required when people appear in the featured photo' USING ERRCODE = '22023';
      END IF;
      v_feature_consent_at := now();
    ELSE
      v_feature_consent_at := NULL;
    END IF;
  END IF;

  IF p_facts IS NOT NULL THEN
    FOREACH v_raw_fact IN ARRAY p_facts LOOP
      v_clean_fact := left(btrim(coalesce(v_raw_fact, '')), 100);
      IF v_clean_fact <> '' AND coalesce(array_length(v_facts, 1), 0) < 3 THEN
        v_facts := array_append(v_facts, v_clean_fact);
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.venue_hosts (
    venue_id, name, role, since, hello, pick, pick_why, why, note,
    facts, avatar_mode, avatar_config, avatar_url, avatar_popart_grid_url, show_popart_grid,
    feature_image_url, feature_image_mode, feature_layout, feature_caption,
    show_feature, feature_has_people, feature_consent_at,
    published
  )
  VALUES (
    p_venue_id, v_name, v_role, v_since, v_hello, v_pick, v_pick_why, v_why, v_note,
    v_facts, v_mode, v_config, v_avatar_url, v_popart_grid_url, v_show_popart_grid,
    v_feature_url, v_feature_mode, v_feature_layout, v_feature_caption,
    v_show_feature, v_feature_has_people, v_feature_consent_at,
    v_published
  )
  ON CONFLICT (venue_id) DO UPDATE SET
    name = EXCLUDED.name,
    role = EXCLUDED.role,
    since = EXCLUDED.since,
    hello = EXCLUDED.hello,
    pick = EXCLUDED.pick,
    pick_why = EXCLUDED.pick_why,
    why = EXCLUDED.why,
    note = EXCLUDED.note,
    facts = EXCLUDED.facts,
    avatar_mode = EXCLUDED.avatar_mode,
    avatar_config = EXCLUDED.avatar_config,
    avatar_url = EXCLUDED.avatar_url,
    avatar_popart_grid_url = EXCLUDED.avatar_popart_grid_url,
    show_popart_grid = EXCLUDED.show_popart_grid,
    feature_image_url = EXCLUDED.feature_image_url,
    feature_image_mode = EXCLUDED.feature_image_mode,
    feature_layout = EXCLUDED.feature_layout,
    feature_caption = EXCLUDED.feature_caption,
    show_feature = EXCLUDED.show_feature,
    feature_has_people = EXCLUDED.feature_has_people,
    feature_consent_at = EXCLUDED.feature_consent_at,
    published = EXCLUDED.published,
    updated_at = now()
  RETURNING * INTO v_row;

  PERFORM public.emit_venue_event(p_venue_id, 'page', p_venue_id::text, 'updated');

  PERFORM public.write_audit_log(
    p_venue_id,
    'save_venue_host',
    'venue_hosts',
    p_venue_id::text,
    jsonb_build_object(
      'avatar_mode', v_row.avatar_mode,
      'show_popart_grid', v_row.show_popart_grid,
      'show_feature', v_row.show_feature,
      'feature_image_mode', v_row.feature_image_mode,
      'feature_layout', v_row.feature_layout,
      'feature_has_people', v_row.feature_has_people,
      'published', v_row.published,
      'has_name', v_row.name <> '',
      'has_why', v_row.why <> ''
    )
  );

  RETURN jsonb_build_object(
    'venue_id', v_row.venue_id,
    'name', v_row.name,
    'role', v_row.role,
    'since', v_row.since,
    'hello', v_row.hello,
    'pick', v_row.pick,
    'pick_why', v_row.pick_why,
    'why', v_row.why,
    'note', v_row.note,
    'facts', to_jsonb(v_row.facts),
    'avatar_mode', v_row.avatar_mode,
    'avatar_config', v_row.avatar_config,
    'avatar_url', v_row.avatar_url,
    'avatar_popart_grid_url', v_row.avatar_popart_grid_url,
    'show_popart_grid', v_row.show_popart_grid,
    'feature_image_url', v_row.feature_image_url,
    'feature_image_mode', v_row.feature_image_mode,
    'feature_layout', v_row.feature_layout,
    'feature_caption', v_row.feature_caption,
    'show_feature', v_row.show_feature,
    'feature_has_people', v_row.feature_has_people,
    'feature_consent_at', v_row.feature_consent_at,
    'published', v_row.published,
    'updated_at', v_row.updated_at
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Redefined RPC [2/3]: public.save_look (previous: 0028 l. 228)
--    Keeps editor permission check (auth.uid() + is_venue_editor) unchanged;
--    adds bg_mode (sfeer|herkenbaar|duidelijk) + optional separate bg_image_url.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.save_look(
  uuid, text, text, text, boolean, numeric, numeric, text, text, text, text, text, boolean
);
DROP FUNCTION IF EXISTS public.save_look(
  uuid, text, text, text, boolean, numeric, numeric, text, text, text, text, text, boolean,
  text, text, boolean, numeric, numeric
);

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
  p_mode text DEFAULT 'publish',
  p_motifs boolean DEFAULT NULL,
  p_bg_mode text DEFAULT NULL,
  p_bg_image_url text DEFAULT NULL,
  p_clear_bg_image boolean DEFAULT false,
  p_bg_focal_x numeric DEFAULT NULL,
  p_bg_focal_y numeric DEFAULT NULL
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
  v_motifs boolean;
  v_bg_mode text;
  v_bg_image_url text;
  v_bg_storage_path text;
  v_bg_focal_x numeric(4,3);
  v_bg_focal_y numeric(4,3);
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

  v_bg_mode := lower(btrim(coalesce(nullif(p_bg_mode, ''), v_existing_look ->> 'bg_mode', 'sfeer')));
  IF v_bg_mode NOT IN ('sfeer', 'herkenbaar', 'duidelijk') THEN
    RAISE EXCEPTION 'Invalid background clarity mode' USING ERRCODE = '22023';
  END IF;

  v_edges := lower(btrim(coalesce(nullif(p_edges, ''), v_existing_look ->> 'edges', 'spin')));
  IF v_edges NOT IN ('spin', 'pulse', 'off') THEN
    RAISE EXCEPTION 'Invalid edges setting' USING ERRCODE = '22023';
  END IF;

  v_motifs := coalesce(p_motifs, (v_existing_look ->> 'motifs')::boolean, true);

  v_target_cover := CASE
    WHEN coalesce(p_clear_cover, false) THEN NULL
    WHEN p_cover_url IS NOT NULL THEN nullif(btrim(p_cover_url), '')
    ELSE v_venue.cover_url
  END;

  v_focal_x := least(1.000, greatest(0.000, coalesce(p_focal_x, v_venue.cover_focal_x, 0.500)))::numeric(4,3);
  v_focal_y := least(1.000, greatest(0.000, coalesce(p_focal_y, v_venue.cover_focal_y, 0.500)))::numeric(4,3);

  v_bg_image_url := CASE
    WHEN coalesce(p_clear_bg_image, false) THEN NULL
    WHEN p_bg_image_url IS NOT NULL THEN nullif(btrim(p_bg_image_url), '')
    ELSE nullif(btrim(coalesce(v_existing_look ->> 'bg_image_url', '')), '')
  END;

  IF v_bg_image_url IS NOT NULL THEN
    IF NOT (
      v_bg_image_url ~ '^https://'
      OR v_bg_image_url ~ '^http://(127\.0\.0\.1|localhost)(:[0-9]+)?/'
    ) THEN
      RAISE EXCEPTION 'Background image URL must use https' USING ERRCODE = '22023';
    END IF;

    IF position('/venue-media/' || p_venue_id::text || '/' IN v_bg_image_url) = 0 THEN
      RAISE EXCEPTION 'Background image URL must reference this venue media folder' USING ERRCODE = '22023';
    END IF;

    v_bg_storage_path := split_part(split_part(v_bg_image_url, '/venue-media/', 2), '?', 1);
    IF left(v_bg_storage_path, 37) <> p_venue_id::text || '/'
       OR position('..' IN v_bg_image_url) > 0
       OR position('%2e' IN lower(v_bg_image_url)) > 0 THEN
      RAISE EXCEPTION 'Background image storage path must belong to this venue' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_bg_focal_x := least(1.000, greatest(0.000, coalesce(p_bg_focal_x, (v_existing_look ->> 'bg_focal_x')::numeric, 0.500)))::numeric(4,3);
  v_bg_focal_y := least(1.000, greatest(0.000, coalesce(p_bg_focal_y, (v_existing_look ->> 'bg_focal_y')::numeric, 0.500)))::numeric(4,3);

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
        'bg_mode', v_bg_mode,
        'bg_image_url', v_bg_image_url,
        'bg_focal_x', v_bg_focal_x,
        'bg_focal_y', v_bg_focal_y,
        'edges', v_edges,
        'motifs', v_motifs,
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
      'bg_mode', v_bg_mode,
      'bg_image_url', v_bg_image_url,
      'bg_focal_x', v_bg_focal_x,
      'bg_focal_y', v_bg_focal_y,
      'edges', v_edges,
      'motifs', v_motifs,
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
      'bg_mode', v_bg_mode,
      'has_bg_image', v_bg_image_url IS NOT NULL,
      'edges', v_edges,
      'motifs', v_motifs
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
    'bg_mode', v_bg_mode,
    'bg_image_url', v_bg_image_url,
    'bg_focal_x', v_bg_focal_x,
    'bg_focal_y', v_bg_focal_y,
    'edges', v_edges,
    'motifs', v_motifs
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Redefined RPC [3/3]: public.venue_public_state (previous: 0034 l. 957)
--    Preserves all 0034 fields; adds host.feature_* (gated by show_feature +
--    consent) and look.bg_mode / bg_image_url / bg_focal_x / bg_focal_y.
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
  v_host public.venue_hosts;
  v_host_json jsonb := NULL;
  v_feature_visible boolean := false;
  v_look_settings jsonb;
  v_settings jsonb;
  v_shop_settings jsonb;
  v_ordering_settings jsonb;
  v_checkin jsonb;
  v_hours jsonb;
  v_closures jsonb;
  v_windows jsonb;
  v_posts jsonb;
  v_spotlight jsonb := NULL;
  v_live_moments jsonb := '[]'::jsonb;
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

  SELECT * INTO v_host
  FROM public.venue_hosts vh
  WHERE vh.venue_id = p_venue_id
    AND vh.published = true;

  IF FOUND THEN
    v_feature_visible :=
      coalesce(v_host.show_feature, false)
      AND v_host.feature_image_url IS NOT NULL
      AND (NOT coalesce(v_host.feature_has_people, false) OR v_host.feature_consent_at IS NOT NULL);

    v_host_json := jsonb_build_object(
      'name', v_host.name,
      'role', v_host.role,
      'since', v_host.since,
      'hello', v_host.hello,
      'pick', v_host.pick,
      'pick_why', v_host.pick_why,
      'why', v_host.why,
      'note', v_host.note,
      'facts', to_jsonb(v_host.facts),
      'avatar_mode', v_host.avatar_mode,
      'avatar_config', v_host.avatar_config,
      'avatar_url', v_host.avatar_url,
      'avatar_popart_grid_url', v_host.avatar_popart_grid_url,
      'show_popart_grid', v_host.show_popart_grid,
      'feature_image_url', CASE WHEN v_feature_visible THEN v_host.feature_image_url ELSE NULL END,
      'feature_image_mode', CASE WHEN v_feature_visible THEN v_host.feature_image_mode ELSE 'none' END,
      'feature_layout', CASE WHEN v_feature_visible THEN v_host.feature_layout ELSE 'single' END,
      'feature_caption', CASE WHEN v_feature_visible THEN v_host.feature_caption ELSE '' END,
      'show_feature', v_feature_visible,
      'feature_has_people', CASE WHEN v_feature_visible THEN v_host.feature_has_people ELSE false END,
      'feature_consent_confirmed', CASE WHEN v_feature_visible THEN (v_host.feature_consent_at IS NOT NULL) ELSE false END
    );
  END IF;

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
      'id', c.id,
      'date_from', c.date_from,
      'date_to', c.date_to,
      'reason', c.reason,
      'repeat_yearly', c.repeat_yearly,
      'kind', c.kind,
      'opens', c.opens,
      'closes', c.closes
    )
    ORDER BY c.date_from ASC
  ), '[]'::jsonb)
  INTO v_closures
  FROM public.closures c
  WHERE c.venue_id = p_venue_id
    AND (
      c.repeat_yearly = true
      OR c.date_to >= (now() AT TIME ZONE 'Europe/Brussels')::date
    );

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
      'image_url', p.image_url,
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
      AND type IN ('update', 'offer', 'primeur')
      AND (v_show_primeurs OR type NOT IN ('offer', 'primeur'))
    ORDER BY created_at DESC
    LIMIT 12
  ) p;

  IF v_show_primeurs THEN
    SELECT jsonb_build_object(
      'id', sp.id,
      'title', sp.title,
      'name', sp.title,
      'body', sp.body,
      'image_url', sp.image_url,
      'starts_at', sp.starts_at,
      'ends_at', sp.ends_at,
      'time', to_char(sp.starts_at AT TIME ZONE 'Europe/Brussels', 'HH24:MI'),
      'links', sp.links,
      'going_count', (SELECT count(*)::integer FROM public.spotlight_attendance sa WHERE sa.post_id = sp.id),
      'user_going', CASE
        WHEN auth.uid() IS NULL THEN false
        ELSE EXISTS (
          SELECT 1 FROM public.spotlight_attendance sa
          WHERE sa.post_id = sp.id AND sa.user_id = auth.uid()
        )
      END,
      'created_at', sp.created_at
    )
    INTO v_spotlight
    FROM public.posts sp
    WHERE sp.venue_id = p_venue_id
      AND sp.type = 'spotlight'
      AND sp.stopped_at IS NULL
      AND sp.ends_at > now()
    ORDER BY sp.created_at DESC
    LIMIT 1;

    SELECT coalesce(jsonb_agg(
      jsonb_build_object(
        'id', lm.id,
        'title', lm.title,
        'text', lm.title,
        'body', lm.body,
        'image_url', lm.image_url,
        'starts_at', lm.starts_at,
        'ends_at', lm.ends_at,
        'until', lm.ends_at,
        'created_at', lm.created_at
      )
      ORDER BY lm.created_at DESC
    ), '[]'::jsonb)
    INTO v_live_moments
    FROM public.posts lm
    WHERE lm.venue_id = p_venue_id
      AND lm.type = 'live'
      AND lm.stopped_at IS NULL
      AND lm.ends_at > now();
  END IF;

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
      'bg_mode', coalesce(v_look_settings ->> 'bg_mode', 'sfeer'),
      'bg_image_url', v_look_settings ->> 'bg_image_url',
      'bg_focal_x', coalesce((v_look_settings ->> 'bg_focal_x')::numeric, 0.5),
      'bg_focal_y', coalesce((v_look_settings ->> 'bg_focal_y')::numeric, 0.5),
      'edges', coalesce(v_look_settings ->> 'edges', 'spin'),
      'motifs', coalesce((v_look_settings ->> 'motifs')::boolean, true),
      'premium', coalesce(v_look.premium, false),
      'no_cartoon', coalesce(v_look.no_cartoon, false),
      'show_primeurs', v_show_primeurs,
      'starter_badge', coalesce((v_look.rules ->> 'starter_badge')::boolean, false)
    ),
    'host', v_host_json,
    'crowd', jsonb_build_object(
      'level', v_crowd_level,
      'label', v_crowd_label,
      'bubble', coalesce(v_live.bubble, ''),
      'updated_at', coalesce(v_live.updated_at, v_venue.created_at, now())
    ),
    'opening_hours', v_hours,
    'closures', v_closures,
    'booking_settings', v_settings,
    'shop_settings', v_shop_settings,
    'booking_windows', v_windows,
    'checkin_settings', coalesce(v_checkin, '{"session_hours":3,"checkin_via_code_paused":false,"table_numbers_enabled":false}'::jsonb),
    'posts', v_posts,
    'products', v_products,
    'bundles', v_bundles,
    'services', v_services,
    'loyalty_program', v_program,
    'spotlight', v_spotlight,
    'promos', '[]'::jsonb,
    'live_moments', v_live_moments,
    'portal_messages', '[]'::jsonb,
    'gigs', '[]'::jsonb,
    'features', '[]'::jsonb,
    'gallery', '[]'::jsonb,
    'story', coalesce(nullif(v_host.why, ''), v_venue.tagline, ''),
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

-- ---------------------------------------------------------------------------
-- 6. Exact REVOKE / GRANT lines for every function defined in 0037 (3 total)
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.save_venue_host(
  uuid, text, text, text, text, text, text, text, text, text[], text, jsonb, text, boolean, text, boolean,
  text, text, text, text, boolean, boolean, boolean
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_venue_host(
  uuid, text, text, text, text, text, text, text, text, text[], text, jsonb, text, boolean, text, boolean,
  text, text, text, text, boolean, boolean, boolean
) TO authenticated;

REVOKE ALL ON FUNCTION public.save_look(
  uuid, text, text, text, boolean, numeric, numeric, text, text, text, text, text, boolean,
  text, text, boolean, numeric, numeric
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_look(
  uuid, text, text, text, boolean, numeric, numeric, text, text, text, text, text, boolean,
  text, text, boolean, numeric, numeric
) TO authenticated;

REVOKE ALL ON FUNCTION public.venue_public_state(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.venue_public_state(uuid) TO anon, authenticated;
