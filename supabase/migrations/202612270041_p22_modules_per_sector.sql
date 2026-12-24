-- P22 — Optional modules per venue + sector defaults (Vandaag-deal, Deze week, Recept/Tip) + Venue emblem (reusing venues.logo_url)
-- Strictly additive migration (never edits 0001-0040; 0 dropped functions; 0 dropped tables; 0 dropped columns; 0 RLS weakenings).
-- Migrations are NEVER pushed by CI or agent; Matei runs: npx supabase db push --remote
-- Per-function diffs + mechanical audit: docs/migrations/0041_p22_modules_per_sector_diffs.md
-- Redefined functions (5, identical signatures):
--   1. live_push_allowed(text, timestamptz, timestamptz)            (0034)
--   2. render_post_notification(uuid, text, text, text, text, text) (0034)
--   3. fanout_post_notifications()                                  (0034)
--   4. claim_push_notifications(integer)                            (0038)
--   5. venue_public_state(uuid)                                     (0038)

-- ---------------------------------------------------------------------------
-- 1. Extend public.venue_settings with modules jsonb (venues.features in 0036 is text[] for Over ons amenities)
-- ---------------------------------------------------------------------------
ALTER TABLE public.venue_settings
  ADD COLUMN IF NOT EXISTS modules jsonb NOT NULL DEFAULT '{}'::jsonb;

-- ---------------------------------------------------------------------------
-- 2. Sector defaults helper (real categories.slug keys; unmapped/NULL -> all OFF)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.default_modules_for_category(p_category_slug text)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE lower(btrim(coalesce(p_category_slug, '')))
    -- Food retail (bakker, slager, kaas, delicatessen, voedingswinkels, van de boer)
    WHEN 'bakker' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'patisserie-taartenmaker' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'slager' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'viswinkel' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'kaaswinkel' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'groente-en-fruit' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'exotische-winkel' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'delicatessen' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'chocolatier' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'bio-zero-waste-winkel' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'theezaak' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'koffiebranderij' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'wijnhandel' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'speciaalbierwinkel' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'drankhandelaar' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'hoevewinkel' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'fruitteler' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'hoeve-ijs' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'zuivelboerderij' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'groentepakket' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'hoeveslagerij' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'imker' THEN '{"today_deal":true,"week_deals":true,"posts_tips":true,"posts_tips_label":"recipe"}'::jsonb

    -- Horeca (café, bar, restaurant, etc.)
    WHEN 'cafe' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'bar-cocktailbar' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'restaurant' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'brasserie' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'pizzeria' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'snackbar-frituur' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'broodjeszaak' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'tearoom' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'ijssalon' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"recipe"}'::jsonb
    WHEN 'sportcafe' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"recipe"}'::jsonb

    -- Retail / Shops (winkel)
    WHEN 'kledingwinkel' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'schoenwinkel' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'textielverkoper-stoffen' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'bloemist' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'boekhandel' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'speelgoedwinkel' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'hobby-wol-en-brei' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'dierenwinkel' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'tuincentrum-lokaal' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'platenwinkel' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'kringwinkel-tweedehands' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'dagbladhandel' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'algemene-winkel' THEN '{"today_deal":true,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb

    -- Auto & Tyre (bandencentrale, garage)
    WHEN 'bandenzaak' THEN '{"today_deal":false,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'garage-onderhoud' THEN '{"today_deal":false,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'car-detailing' THEN '{"today_deal":false,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'mobiele-car-detailing' THEN '{"today_deal":false,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'car-wash-handwas' THEN '{"today_deal":false,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'fietsenmaker' THEN '{"today_deal":false,"week_deals":true,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb

    -- Hair & Beauty (kapper, schoonheid)
    WHEN 'kapper' THEN '{"today_deal":true,"week_deals":false,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'barbier' THEN '{"today_deal":true,"week_deals":false,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'schoonheidssalon' THEN '{"today_deal":true,"week_deals":false,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'nagelstudio' THEN '{"today_deal":true,"week_deals":false,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'pedicure-manicure' THEN '{"today_deal":true,"week_deals":false,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'ontharing' THEN '{"today_deal":true,"week_deals":false,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'wenkbrauwen-en-wimpers' THEN '{"today_deal":true,"week_deals":false,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'visagie-make-up' THEN '{"today_deal":true,"week_deals":false,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'wellnessmassage' THEN '{"today_deal":true,"week_deals":false,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'zonnecentrum' THEN '{"today_deal":true,"week_deals":false,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'ambulante-kapper' THEN '{"today_deal":true,"week_deals":false,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'pedicure-aan-huis' THEN '{"today_deal":true,"week_deals":false,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
    WHEN 'schoonheidsspecialist-aan-huis' THEN '{"today_deal":true,"week_deals":false,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb

    -- Trades / Vakman & all other / unmapped / sober categories -> all OFF
    ELSE '{"today_deal":false,"week_deals":false,"posts_tips":false,"posts_tips_label":"tip"}'::jsonb
  END;
$$;

-- One-time idempotent backfill for all existing venues whose modules were not yet initialized.
INSERT INTO public.venue_settings (venue_id, modules)
SELECT
  v.id,
  public.default_modules_for_category(c.slug)
    || jsonb_build_object('modules_initialized_at', to_jsonb(now()))
FROM public.venues v
LEFT JOIN public.categories c ON c.id = v.category_id
ON CONFLICT (venue_id) DO UPDATE
SET modules = EXCLUDED.modules
WHERE (public.venue_settings.modules ->> 'modules_initialized_at') IS NULL;

-- Trigger: apply sector defaults ONCE on first category assignment (works even when venue_settings does not exist yet).
-- Changing category_id later NEVER overwrites once modules_initialized_at is set.
CREATE OR REPLACE FUNCTION public.init_venue_sector_modules_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cat_slug text;
  v_defaults jsonb;
BEGIN
  IF NEW.category_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.venue_settings vs
    WHERE vs.venue_id = NEW.id
      AND (vs.modules ->> 'modules_initialized_at') IS NOT NULL
  ) THEN
    RETURN NEW;
  END IF;

  SELECT c.slug INTO v_cat_slug
  FROM public.categories c
  WHERE c.id = NEW.category_id;

  v_defaults := public.default_modules_for_category(v_cat_slug)
    || jsonb_build_object('modules_initialized_at', to_jsonb(now()));

  INSERT INTO public.venue_settings (venue_id, modules)
  VALUES (NEW.id, v_defaults)
  ON CONFLICT (venue_id) DO UPDATE
    SET modules = EXCLUDED.modules
    WHERE (public.venue_settings.modules ->> 'modules_initialized_at') IS NULL;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_venues_init_sector_modules ON public.venues;
CREATE TRIGGER trg_venues_init_sector_modules
  AFTER INSERT OR UPDATE OF category_id ON public.venues
  FOR EACH ROW
  EXECUTE FUNCTION public.init_venue_sector_modules_trigger();

-- ---------------------------------------------------------------------------
-- 3. Module read helpers (venue_module_enabled is used in posts RLS -> granted to anon, authenticated)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_effective_venue_modules(p_venue_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_cat_slug text;
  v_saved jsonb;
  v_defaults jsonb;
  v_merged jsonb;
  v_primeurs boolean;
BEGIN
  SELECT * INTO v_venue
  FROM public.venues v
  WHERE v.id = p_venue_id
    AND (v.status = 'published' OR public.is_venue_member(v.id) OR public.is_platform_admin());

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT c.slug INTO v_cat_slug
  FROM public.categories c
  WHERE c.id = v_venue.category_id;

  v_defaults := public.default_modules_for_category(v_cat_slug);

  SELECT vs.modules INTO v_saved
  FROM public.venue_settings vs
  WHERE vs.venue_id = p_venue_id;

  IF v_saved IS NOT NULL AND (v_saved ->> 'modules_initialized_at') IS NOT NULL THEN
    v_merged := v_defaults || v_saved;
  ELSE
    v_merged := v_defaults;
  END IF;

  v_primeurs := public.venue_shows_primeurs(p_venue_id);

  RETURN jsonb_build_object(
    'today_deal', coalesce((v_merged ->> 'today_deal')::boolean, false),
    'week_deals', coalesce((v_merged ->> 'week_deals')::boolean, false),
    'posts_tips', coalesce((v_merged ->> 'posts_tips')::boolean, false),
    'posts_tips_label', CASE
      WHEN (v_merged ->> 'posts_tips_label') IN ('recipe', 'tip') THEN (v_merged ->> 'posts_tips_label')
      ELSE coalesce(v_defaults ->> 'posts_tips_label', 'tip')
    END,
    'modules_initialized_at', v_merged -> 'modules_initialized_at',
    'primeurs_allowed', v_primeurs
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.venue_module_enabled(
  p_venue_id uuid,
  p_module text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_saved jsonb;
  v_cat_slug text;
  v_effective jsonb;
  v_enabled boolean;
BEGIN
  IF p_module NOT IN ('today_deal', 'week_deals', 'posts_tips') THEN
    RETURN false;
  END IF;

  SELECT vs.modules INTO v_saved
  FROM public.venue_settings vs
  WHERE vs.venue_id = p_venue_id;

  IF v_saved IS NOT NULL AND (v_saved ->> 'modules_initialized_at') IS NOT NULL THEN
    v_effective := v_saved;
  ELSE
    SELECT c.slug INTO v_cat_slug
    FROM public.venues v
    LEFT JOIN public.categories c ON c.id = v.category_id
    WHERE v.id = p_venue_id;
    v_effective := public.default_modules_for_category(v_cat_slug);
  END IF;

  v_enabled := coalesce((v_effective ->> p_module)::boolean, false);
  IF NOT v_enabled THEN
    RETURN false;
  END IF;

  IF p_module IN ('today_deal', 'week_deals') THEN
    RETURN public.venue_shows_primeurs(p_venue_id);
  END IF;

  RETURN true;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Extend public.posts for 'today_deal' and 'tip' (reusing ends_at, stopped_at, valid_until from 0034)
-- ---------------------------------------------------------------------------
ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS send_push boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS meta jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'posts'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%type%'
      AND c.conname NOT IN (
        'posts_spotlight_fields_check',
        'posts_live_fields_check',
        'posts_today_deal_fields_check',
        'posts_tip_fields_check'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.posts
  ADD CONSTRAINT posts_type_check
  CHECK (type IN ('update', 'offer', 'primeur', 'spotlight', 'live', 'today_deal', 'tip'));

ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_today_deal_fields_check;
ALTER TABLE public.posts
  ADD CONSTRAINT posts_today_deal_fields_check
  CHECK (
    type <> 'today_deal'
    OR (
      ends_at IS NOT NULL
      AND char_length(btrim(title)) BETWEEN 1 AND 80
      AND char_length(body) <= 280
    )
  );

ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_tip_fields_check;
ALTER TABLE public.posts
  ADD CONSTRAINT posts_tip_fields_check
  CHECK (
    type <> 'tip'
    OR (
      char_length(btrim(title)) BETWEEN 1 AND 80
      AND char_length(body) BETWEEN 1 AND 600
      AND jsonb_typeof(meta) = 'object'
      AND coalesce(meta ->> 'label_kind', 'tip') IN ('recipe', 'tip')
    )
  );

-- Concurrency-safe max-1-active Vandaag-deal per venue (paired with advisory lock + expired sweep in save_today_deal)
CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_one_active_today_deal
  ON public.posts (venue_id)
  WHERE type = 'today_deal' AND stopped_at IS NULL;

-- Strictly additive RLS restriction on posts_select_published_venue:
-- update/offer/primeur and spotlight/live behavior is 100% unchanged;
-- today_deal requires published venue + today_deal module ON + active window;
-- tip requires published venue + posts_tips module ON + not stopped.
-- posts_select_staff (0002) remains untouched.
DROP POLICY IF EXISTS posts_select_published_venue ON public.posts;
CREATE POLICY posts_select_published_venue ON public.posts
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.venues v
      WHERE v.id = posts.venue_id AND v.status = 'published'
    )
    AND (
      posts.type IN ('update', 'offer', 'primeur')
      OR (
        posts.type IN ('spotlight', 'live')
        AND posts.stopped_at IS NULL
        AND posts.ends_at > now()
      )
      OR (
        posts.type = 'today_deal'
        AND posts.stopped_at IS NULL
        AND posts.ends_at > now()
        AND public.venue_module_enabled(posts.venue_id, 'today_deal')
      )
      OR (
        posts.type = 'tip'
        AND posts.stopped_at IS NULL
        AND public.venue_module_enabled(posts.venue_id, 'posts_tips')
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 5. Owner-only RPCs: save_venue_modules & save_venue_emblem
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_venue_modules(
  p_venue_id uuid,
  p_today_deal boolean,
  p_week_deals boolean,
  p_posts_tips boolean,
  p_posts_tips_label text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing jsonb;
  v_cat_slug text;
  v_defaults jsonb;
  v_label text;
  v_init_at jsonb;
  v_next jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT (public.is_venue_owner(p_venue_id) OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.venues WHERE id = p_venue_id) THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_posts_tips_label IS NOT NULL AND p_posts_tips_label NOT IN ('recipe', 'tip') THEN
    RAISE EXCEPTION 'INVALID_POSTS_TIPS_LABEL' USING ERRCODE = '22023';
  END IF;

  SELECT c.slug INTO v_cat_slug
  FROM public.venues v
  LEFT JOIN public.categories c ON c.id = v.category_id
  WHERE v.id = p_venue_id;

  v_defaults := public.default_modules_for_category(v_cat_slug);

  SELECT vs.modules INTO v_existing
  FROM public.venue_settings vs
  WHERE vs.venue_id = p_venue_id;

  v_label := coalesce(
    nullif(btrim(coalesce(p_posts_tips_label, '')), ''),
    nullif(v_existing ->> 'posts_tips_label', ''),
    v_defaults ->> 'posts_tips_label',
    'tip'
  );
  IF v_label NOT IN ('recipe', 'tip') THEN
    v_label := 'tip';
  END IF;

  v_init_at := coalesce(v_existing -> 'modules_initialized_at', to_jsonb(now()));

  v_next := jsonb_build_object(
    'today_deal', coalesce(p_today_deal, false),
    'week_deals', coalesce(p_week_deals, false),
    'posts_tips', coalesce(p_posts_tips, false),
    'posts_tips_label', v_label,
    'modules_initialized_at', v_init_at
  );

  INSERT INTO public.venue_settings (venue_id, modules)
  VALUES (p_venue_id, v_next)
  ON CONFLICT (venue_id) DO UPDATE
    SET modules = EXCLUDED.modules;

  PERFORM public.emit_venue_event(p_venue_id, 'page', p_venue_id::text, 'modules_updated');
  PERFORM public.write_audit_log(
    p_venue_id,
    'save_venue_modules',
    'venue_settings',
    p_venue_id::text,
    jsonb_build_object(
      'today_deal', coalesce(p_today_deal, false),
      'week_deals', coalesce(p_week_deals, false),
      'posts_tips', coalesce(p_posts_tips, false),
      'posts_tips_label', v_label
    )
  );

  RETURN public.get_effective_venue_modules(p_venue_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.save_venue_emblem(
  p_venue_id uuid,
  p_logo_url text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_url text := nullif(btrim(coalesce(p_logo_url, '')), '');
  v_storage_path text;
  v_prev_path text := NULL;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT (public.is_venue_owner(p_venue_id) OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_venue
  FROM public.venues
  WHERE id = p_venue_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_url IS NOT NULL THEN
    IF v_url !~ '^https?://' OR position('/venue-media/' || p_venue_id::text || '/emblem-' IN v_url) = 0 THEN
      RAISE EXCEPTION 'INVALID_EMBLEM_URL' USING ERRCODE = '22023';
    END IF;

    v_storage_path := split_part(split_part(v_url, '/venue-media/', 2), '?', 1);
    IF left(v_storage_path, 44) <> p_venue_id::text || '/emblem-'
       OR position('..' IN v_storage_path) > 0
       OR v_storage_path !~* '\.(png|webp)$'
    THEN
      RAISE EXCEPTION 'INVALID_EMBLEM_PATH' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_venue.logo_url IS NOT NULL
     AND position('/venue-media/' || p_venue_id::text || '/emblem-' IN v_venue.logo_url) > 0
     AND v_venue.logo_url IS DISTINCT FROM v_url
  THEN
    v_prev_path := split_part(split_part(v_venue.logo_url, '/venue-media/', 2), '?', 1);
  END IF;

  UPDATE public.venues
  SET logo_url = v_url
  WHERE id = p_venue_id;

  PERFORM public.emit_venue_event(p_venue_id, 'page', p_venue_id::text, 'emblem_updated');
  PERFORM public.write_audit_log(
    p_venue_id,
    'save_venue_emblem',
    'venues',
    p_venue_id::text,
    jsonb_build_object('has_emblem', v_url IS NOT NULL)
  );

  RETURN jsonb_build_object(
    'venue_id', p_venue_id,
    'logo_url', v_url,
    'previous_storage_path', v_prev_path
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Editor RPCs: save_today_deal, stop_today_deal, save_tip_post
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_today_deal(
  p_venue_id uuid,
  p_title text,
  p_ends_at timestamptz,
  p_body text DEFAULT '',
  p_image_url text DEFAULT NULL,
  p_post_id uuid DEFAULT NULL
)
RETURNS public.posts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_image_url text := nullif(btrim(coalesce(p_image_url, '')), '');
  v_now timestamptz := now();
  v_today_bxl date := (v_now AT TIME ZONE 'Europe/Brussels')::date;
  v_end_bxl date;
  v_row public.posts;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_title) < 1 OR char_length(v_title) > 80 THEN
    RAISE EXCEPTION 'INVALID_TODAY_DEAL_TITLE' USING ERRCODE = '22023';
  END IF;

  IF char_length(v_body) > 280 THEN
    RAISE EXCEPTION 'INVALID_TODAY_DEAL_BODY' USING ERRCODE = '22023';
  END IF;

  IF p_ends_at IS NULL OR p_ends_at <= v_now THEN
    RAISE EXCEPTION 'INVALID_TODAY_DEAL_WINDOW' USING ERRCODE = '22023';
  END IF;

  v_end_bxl := (p_ends_at AT TIME ZONE 'Europe/Brussels')::date;
  IF v_end_bxl <> v_today_bxl THEN
    RAISE EXCEPTION 'INVALID_TODAY_DEAL_WINDOW' USING ERRCODE = '22023';
  END IF;

  IF v_image_url IS NOT NULL THEN
    IF v_image_url !~ '^https?://' OR position('/venue-media/' || p_venue_id::text || '/' IN v_image_url) = 0 THEN
      RAISE EXCEPTION 'Post image URL must reference this venue media folder' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Serialize today_deal writes per venue; first sweep expired rows (exact P07e pattern).
  PERFORM pg_advisory_xact_lock(hashtextextended('primo:active_today_deal:' || p_venue_id::text, 0));

  UPDATE public.posts
  SET stopped_at = ends_at
  WHERE venue_id = p_venue_id
    AND type = 'today_deal'
    AND stopped_at IS NULL
    AND ends_at <= v_now;

  IF p_post_id IS NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.posts
      WHERE venue_id = p_venue_id
        AND type = 'today_deal'
        AND stopped_at IS NULL
        AND ends_at > v_now
    ) THEN
      RAISE EXCEPTION 'ACTIVE_TODAY_DEAL_EXISTS' USING ERRCODE = '23505';
    END IF;

    INSERT INTO public.posts (
      venue_id, type, title, body, image_url,
      starts_at, ends_at, valid_until, links, send_push, meta, is_sample
    )
    VALUES (
      p_venue_id, 'today_deal', v_title, v_body, v_image_url,
      v_now, p_ends_at, p_ends_at, '[]'::jsonb, true, '{}'::jsonb, false
    )
    RETURNING * INTO v_row;

    PERFORM public.emit_venue_event(p_venue_id, 'promo', v_row.id::text, 'created');
    PERFORM public.write_audit_log(
      p_venue_id, 'create_today_deal', 'posts', v_row.id::text,
      jsonb_build_object('has_image', v_image_url IS NOT NULL, 'ends_at', p_ends_at)
    );
  ELSE
    UPDATE public.posts
    SET
      title = v_title,
      body = v_body,
      image_url = v_image_url,
      ends_at = p_ends_at,
      valid_until = p_ends_at
    WHERE id = p_post_id
      AND venue_id = p_venue_id
      AND type = 'today_deal'
      AND stopped_at IS NULL
      AND ends_at > v_now
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Active today deal not found' USING ERRCODE = 'P0002';
    END IF;

    PERFORM public.emit_venue_event(p_venue_id, 'promo', v_row.id::text, 'updated');
    PERFORM public.write_audit_log(
      p_venue_id, 'update_today_deal', 'posts', v_row.id::text,
      jsonb_build_object('has_image', v_image_url IS NOT NULL, 'ends_at', p_ends_at)
    );
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.stop_today_deal(
  p_venue_id uuid,
  p_post_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('primo:active_today_deal:' || p_venue_id::text, 0));

  UPDATE public.posts
  SET stopped_at = now()
  WHERE venue_id = p_venue_id
    AND type = 'today_deal'
    AND stopped_at IS NULL
    AND (p_post_id IS NULL OR id = p_post_id)
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    RETURN false;
  END IF;

  PERFORM public.emit_venue_event(p_venue_id, 'promo', v_id::text, 'stopped');
  PERFORM public.write_audit_log(p_venue_id, 'stop_today_deal', 'posts', v_id::text, '{}'::jsonb);
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_tip_post(
  p_venue_id uuid,
  p_title text,
  p_body text,
  p_label_kind text DEFAULT NULL,
  p_ingredients text[] DEFAULT '{}'::text[],
  p_image_url text DEFAULT NULL,
  p_linked_product_id uuid DEFAULT NULL,
  p_linked_post_id uuid DEFAULT NULL,
  p_send_push boolean DEFAULT false,
  p_post_id uuid DEFAULT NULL
)
RETURNS public.posts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_image_url text := nullif(btrim(coalesce(p_image_url, '')), '');
  v_modules jsonb;
  v_label text;
  v_ingredients text[] := '{}'::text[];
  v_raw_ing text;
  v_clean_ing text;
  v_meta jsonb;
  v_row public.posts;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_title) < 1 OR char_length(v_title) > 80 THEN
    RAISE EXCEPTION 'INVALID_TIP_TITLE' USING ERRCODE = '22023';
  END IF;

  IF char_length(v_body) < 1 OR char_length(v_body) > 600 THEN
    RAISE EXCEPTION 'INVALID_TIP_BODY' USING ERRCODE = '22023';
  END IF;

  IF p_label_kind IS NOT NULL AND p_label_kind NOT IN ('recipe', 'tip') THEN
    RAISE EXCEPTION 'INVALID_TIP_LABEL' USING ERRCODE = '22023';
  END IF;

  v_modules := public.get_effective_venue_modules(p_venue_id);
  v_label := coalesce(
    nullif(btrim(coalesce(p_label_kind, '')), ''),
    nullif(v_modules ->> 'posts_tips_label', ''),
    'tip'
  );
  IF v_label NOT IN ('recipe', 'tip') THEN
    v_label := 'tip';
  END IF;

  IF v_image_url IS NOT NULL THEN
    IF v_image_url !~ '^https?://' OR position('/venue-media/' || p_venue_id::text || '/' IN v_image_url) = 0 THEN
      RAISE EXCEPTION 'Post image URL must reference this venue media folder' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p_linked_product_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.products pr
      WHERE pr.id = p_linked_product_id AND pr.venue_id = p_venue_id
    ) THEN
      RAISE EXCEPTION 'LINKED_PRODUCT_NOT_FOUND' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p_linked_post_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.posts po
      WHERE po.id = p_linked_post_id AND po.venue_id = p_venue_id
    ) THEN
      RAISE EXCEPTION 'LINKED_POST_NOT_FOUND' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_label = 'recipe' AND p_ingredients IS NOT NULL THEN
    FOREACH v_raw_ing IN ARRAY p_ingredients LOOP
      v_clean_ing := left(btrim(coalesce(v_raw_ing, '')), 120);
      IF v_clean_ing <> '' AND coalesce(array_length(v_ingredients, 1), 0) < 30 THEN
        v_ingredients := array_append(v_ingredients, v_clean_ing);
      END IF;
    END LOOP;
  END IF;

  v_meta := jsonb_build_object(
    'label_kind', v_label,
    'ingredients', to_jsonb(v_ingredients),
    'linked_product_id', p_linked_product_id,
    'linked_post_id', p_linked_post_id
  );

  IF p_post_id IS NULL THEN
    INSERT INTO public.posts (
      venue_id, type, title, body, image_url,
      links, send_push, meta, is_sample
    )
    VALUES (
      p_venue_id, 'tip', v_title, v_body, v_image_url,
      '[]'::jsonb, coalesce(p_send_push, false), v_meta, false
    )
    RETURNING * INTO v_row;

    PERFORM public.emit_venue_event(p_venue_id, 'page', v_row.id::text, 'created');
    PERFORM public.write_audit_log(
      p_venue_id, 'create_tip_post', 'posts', v_row.id::text,
      jsonb_build_object(
        'label_kind', v_label,
        'ingredients_count', coalesce(array_length(v_ingredients, 1), 0),
        'send_push', coalesce(p_send_push, false)
      )
    );
  ELSE
    UPDATE public.posts
    SET
      title = v_title,
      body = v_body,
      image_url = v_image_url,
      meta = v_meta
    WHERE id = p_post_id
      AND venue_id = p_venue_id
      AND type = 'tip'
      AND stopped_at IS NULL
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Tip post not found' USING ERRCODE = 'P0002';
    END IF;

    PERFORM public.emit_venue_event(p_venue_id, 'page', v_row.id::text, 'updated');
    PERFORM public.write_audit_log(
      p_venue_id, 'update_tip_post', 'posts', v_row.id::text,
      jsonb_build_object(
        'label_kind', v_label,
        'ingredients_count', coalesce(array_length(v_ingredients, 1), 0)
      )
    );
  END IF;

  RETURN v_row;
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Redefined functions (5, identical signatures)
-- ---------------------------------------------------------------------------

-- [1/5] live_push_allowed (previous: 0034 l. 225 — adds 'today_deal')
CREATE OR REPLACE FUNCTION public.live_push_allowed(
  p_type text,
  p_sent_at timestamptz,
  p_ends_at timestamptz
)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_type NOT IN ('live', 'spotlight', 'today_deal') OR p_ends_at IS NULL THEN true
    ELSE public.next_push_slot(p_sent_at) < p_ends_at
  END;
$$;

-- [2/5] render_post_notification (previous: 0034 l. 704 — adds 'today_deal' & 'tip')
CREATE OR REPLACE FUNCTION public.render_post_notification(
  p_post_id uuid,
  p_type text,
  p_title text,
  p_venue_name text,
  p_venue_slug text,
  p_locale text
)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_en boolean := p_locale = 'en';
  v_title text := left(btrim(coalesce(p_title, '')), 80);
  v_prefix text;
  v_body text;
BEGIN
  v_prefix := CASE p_type
    WHEN 'offer' THEN CASE WHEN v_en THEN 'New offer: ' ELSE 'Nieuwe actie: ' END
    WHEN 'primeur' THEN CASE WHEN v_en THEN 'First look: ' ELSE 'Primeur: ' END
    WHEN 'spotlight' THEN CASE WHEN v_en THEN 'Spotlight: ' ELSE 'In de spotlight: ' END
    WHEN 'live' THEN 'Live: '
    WHEN 'today_deal' THEN CASE WHEN v_en THEN 'Today''s deal: ' ELSE 'Vandaag-deal: ' END
    WHEN 'tip' THEN CASE WHEN v_en THEN 'Tip: ' ELSE 'Tip: ' END
    ELSE CASE WHEN v_en THEN 'News: ' ELSE 'Nieuws: ' END
  END;
  v_body := v_prefix || v_title;
  RETURN jsonb_build_object(
    'title', left(coalesce(p_venue_name, 'Primo'), 60),
    'body', v_body,
    'message', v_body,
    'post_id', p_post_id,
    'post_type', p_type,
    'venue_name', p_venue_name,
    'venue_slug', p_venue_slug,
    'url', '/v/' || p_venue_slug || '?via=push&post=' || p_post_id::text,
    'locale', CASE WHEN v_en THEN 'en' ELSE 'nl-BE' END
  );
END;
$$;

-- [3/5] fanout_post_notifications (previous: 0034 l. 746 — respects send_push flag + module guards for today_deal & tip)
CREATE OR REPLACE FUNCTION public.fanout_post_notifications()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_slot timestamptz;
  v_adult boolean;
  v_venue_cap_ok boolean;
  v_push_timing_ok boolean;
  v_recipients integer := 0;
  v_pushes integer := 0;
  v_payload jsonb;
  r record;
BEGIN
  IF NEW.is_sample THEN
    RETURN NEW;
  END IF;

  IF NOT coalesce(NEW.send_push, true) THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = NEW.venue_id;
  IF NOT FOUND OR v_venue.status <> 'published' OR v_venue.is_demo THEN
    RETURN NEW;
  END IF;

  -- Sobere zaken (of een Look zonder primeurs) tonen acties/primeurs/spotlight/live/today_deal niet: dan ook geen melding.
  IF NEW.type IN ('offer', 'primeur', 'spotlight', 'live', 'today_deal') AND NOT public.venue_shows_primeurs(NEW.venue_id) THEN
    RETURN NEW;
  END IF;

  -- Uitgeschakelde modules sturen geen meldingen.
  IF NEW.type = 'today_deal' AND NOT public.venue_module_enabled(NEW.venue_id, 'today_deal') THEN
    RETURN NEW;
  END IF;
  IF NEW.type = 'tip' AND NOT public.venue_module_enabled(NEW.venue_id, 'posts_tips') THEN
    RETURN NEW;
  END IF;

  -- Eén fan-out tegelijk per zaak, zodat de limieten ook bij gelijktijdige posts kloppen.
  PERFORM pg_advisory_xact_lock(hashtextextended('primo:post_fanout:' || NEW.venue_id::text, 0));

  INSERT INTO public.post_stats (post_id, venue_id) VALUES (NEW.id, NEW.venue_id)
  ON CONFLICT (post_id) DO NOTHING;

  v_slot := public.next_push_slot(now());
  v_adult := public.venue_is_adult_only(NEW.venue_id);
  -- Een live moment / spotlight / today_deal waarvan de push voorbij ends_at uitgesteld zou worden, wordt nooit gepusht.
  v_push_timing_ok := public.live_push_allowed(NEW.type, now(), NEW.ends_at);
  -- Plafond per zaak: max 3 posts met push per rollende 7 dagen (§16.3).
  v_venue_cap_ok := (
    SELECT count(*) FROM public.post_stats s
    WHERE s.venue_id = NEW.venue_id AND s.push_queued > 0 AND s.post_id <> NEW.id
      AND s.created_at > now() - interval '7 days'
  ) < 3;

  FOR r IN
    SELECT f.customer_id,
           coalesce(p.locale, 'nl-BE') AS locale,
           coalesce(p.push_enabled, true) AS global_push,
           EXISTS (SELECT 1 FROM public.push_subscriptions ps WHERE ps.user_id = f.customer_id) AS has_sub
    FROM public.follows f
    LEFT JOIN public.profiles p ON p.id = f.customer_id
    WHERE f.venue_id = NEW.venue_id
      AND f.push_enabled
      AND NOT EXISTS (
        SELECT 1 FROM public.venue_staff vs
        WHERE vs.venue_id = NEW.venue_id AND vs.user_id = f.customer_id AND vs.active
      )
  LOOP
    v_payload := public.render_post_notification(NEW.id, NEW.type, NEW.title, v_venue.name, v_venue.slug, r.locale);

    -- Altijd een inbox-item.
    PERFORM public.enqueue_notification(r.customer_id, NULL, NEW.venue_id, 'post.published', v_payload, 'in_app', now());
    v_recipients := v_recipients + 1;

    -- Push alleen als alles toestaat.
    IF r.has_sub AND r.global_push AND v_venue_cap_ok AND v_push_timing_ok
       AND (NOT v_adult OR public.profile_is_confirmed_adult(r.customer_id))
       -- max 1 push per zaak per klant per (Brusselse) verzenddag
       AND NOT EXISTS (
         SELECT 1 FROM public.notifications n
         WHERE n.channel = 'push' AND n.template = 'post.published'
           AND n.recipient_user_id = r.customer_id AND n.venue_id = NEW.venue_id
           AND n.status IN ('queued', 'sending', 'sent')
           AND (n.send_after AT TIME ZONE 'Europe/Brussels')::date = (v_slot AT TIME ZONE 'Europe/Brussels')::date
       )
       -- en nooit meer dan 3 per zaak per klant in 7 dagen
       AND (
         SELECT count(*) FROM public.notifications n
         WHERE n.channel = 'push' AND n.template = 'post.published'
           AND n.recipient_user_id = r.customer_id AND n.venue_id = NEW.venue_id
           AND n.status IN ('queued', 'sending', 'sent')
           AND n.send_after > v_slot - interval '7 days'
       ) < 3
    THEN
      PERFORM public.enqueue_notification(
        r.customer_id, NULL, NEW.venue_id, 'post.published',
        v_payload || jsonb_build_object('due_at', v_slot),
        'push', v_slot
      );
      v_pushes := v_pushes + 1;
    END IF;
  END LOOP;

  UPDATE public.post_stats
  SET recipients = v_recipients, push_queued = v_pushes, updated_at = now()
  WHERE post_id = NEW.id;

  RETURN NEW;
END;
$$;

-- [4/5] claim_push_notifications (previous: 0038 l. 2137 — preserves all chat checks; adds 'today_deal' to post_ended)
CREATE OR REPLACE FUNCTION public.claim_push_notifications(p_limit integer DEFAULT 50)
RETURNS TABLE (
  notification_id uuid,
  attempt integer,
  message jsonb,
  subscriptions jsonb,
  unread integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Geen achterstand: wat al meer dan 1 uur over zijn verzendmoment is, vertrekt nooit meer.
  UPDATE public.notifications n
  SET status = 'skipped', error = 'too_old', locked_at = NULL
  WHERE n.channel = 'push' AND n.status IN ('queued', 'sending')
    AND coalesce((n.payload ->> 'due_at')::timestamptz, n.send_after) < now() - interval '1 hour';

  -- Vastgelopen na 5 pogingen: opgeven.
  UPDATE public.notifications n
  SET status = 'failed', error = coalesce(n.error, 'max_attempts'), locked_at = NULL
  WHERE n.channel = 'push' AND n.status = 'sending' AND n.locked_at < now() - interval '10 minutes' AND n.attempts >= 5;

  -- Op het verzendmoment opnieuw nakijken: zaak stil gezet / niet meer gevolgd, push uit, post weg of afgelopen, chat al gelezen/gedempt, geen toestel.
  UPDATE public.notifications n
  SET status = 'skipped', locked_at = NULL,
      error = CASE
        WHEN n.template = 'post.published'
             AND NOT EXISTS (SELECT 1 FROM public.posts p WHERE p.id = (n.payload ->> 'post_id')::uuid) THEN 'post_deleted'
        WHEN n.template = 'post.published'
             AND EXISTS (
               SELECT 1 FROM public.posts p
               WHERE p.id = (n.payload ->> 'post_id')::uuid
                 AND p.type IN ('spotlight', 'live', 'today_deal')
                 AND (p.stopped_at IS NOT NULL OR (p.ends_at IS NOT NULL AND (p.ends_at <= now() OR n.send_after >= p.ends_at)))
             ) THEN 'post_ended'
        WHEN n.template IN ('chat.message_for_customer', 'chat.message_for_venue')
             AND NOT EXISTS (
               SELECT 1 FROM public.messages m
               WHERE m.id = (n.payload ->> 'message_id')::uuid AND m.read_at IS NULL
             ) THEN 'already_read'
        WHEN NOT coalesce((SELECT pr.push_enabled FROM public.profiles pr WHERE pr.id = n.recipient_user_id), false) THEN 'push_off'
        WHEN n.template = 'post.published'
             AND NOT EXISTS (
               SELECT 1 FROM public.follows f
               WHERE f.venue_id = n.venue_id AND f.customer_id = n.recipient_user_id AND f.push_enabled
             ) THEN 'muted'
        WHEN n.template = 'chat.message_for_customer'
             AND (
               EXISTS (
                 SELECT 1 FROM public.conversations c
                 WHERE c.id = (n.payload ->> 'conversation_id')::uuid
                   AND (c.customer_muted OR c.customer_deleted_at IS NOT NULL)
               )
               OR EXISTS (
                 SELECT 1 FROM public.follows f
                 WHERE f.venue_id = n.venue_id AND f.customer_id = n.recipient_user_id AND f.push_enabled = false
               )
             ) THEN 'muted'
        ELSE 'no_subscription'
      END
  WHERE n.channel = 'push' AND n.status = 'queued' AND n.send_after <= now()
    AND (
      (n.template = 'post.published'
        AND NOT EXISTS (SELECT 1 FROM public.posts p WHERE p.id = (n.payload ->> 'post_id')::uuid))
      OR (n.template = 'post.published'
        AND EXISTS (
          SELECT 1 FROM public.posts p
          WHERE p.id = (n.payload ->> 'post_id')::uuid
            AND p.type IN ('spotlight', 'live', 'today_deal')
            AND (p.stopped_at IS NOT NULL OR (p.ends_at IS NOT NULL AND (p.ends_at <= now() OR n.send_after >= p.ends_at)))
        ))
      OR (n.template IN ('chat.message_for_customer', 'chat.message_for_venue')
        AND NOT EXISTS (
          SELECT 1 FROM public.messages m
          WHERE m.id = (n.payload ->> 'message_id')::uuid AND m.read_at IS NULL
        ))
      OR NOT coalesce((SELECT pr.push_enabled FROM public.profiles pr WHERE pr.id = n.recipient_user_id), false)
      OR (n.template = 'post.published'
        AND NOT EXISTS (
          SELECT 1 FROM public.follows f
          WHERE f.venue_id = n.venue_id AND f.customer_id = n.recipient_user_id AND f.push_enabled
        ))
      OR (n.template = 'chat.message_for_customer'
        AND (
          EXISTS (
            SELECT 1 FROM public.conversations c
            WHERE c.id = (n.payload ->> 'conversation_id')::uuid
              AND (c.customer_muted OR c.customer_deleted_at IS NOT NULL)
          )
          OR EXISTS (
            SELECT 1 FROM public.follows f
            WHERE f.venue_id = n.venue_id AND f.customer_id = n.recipient_user_id AND f.push_enabled = false
          )
        ))
      OR NOT EXISTS (SELECT 1 FROM public.push_subscriptions ps WHERE ps.user_id = n.recipient_user_id)
    );

  RETURN QUERY
  WITH claimed AS (
    UPDATE public.notifications n
    SET status = 'sending', attempts = n.attempts + 1, locked_at = now()
    WHERE n.id IN (
      SELECT q.id
      FROM public.notifications q
      WHERE q.channel = 'push'
        AND (
          (q.status = 'queued' AND q.send_after <= now())
          OR (q.status = 'sending' AND q.locked_at < now() - interval '10 minutes')
        )
      ORDER BY q.send_after
      LIMIT greatest(1, least(200, coalesce(p_limit, 50)))
      FOR UPDATE SKIP LOCKED
    )
    RETURNING n.id, n.attempts, n.payload, n.recipient_user_id
  )
  SELECT
    c.id,
    c.attempts,
    c.payload,
    coalesce((
      SELECT jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.keys ->> 'p256dh', 'auth', ps.keys ->> 'auth'))
      FROM public.push_subscriptions ps
      WHERE ps.user_id = c.recipient_user_id
    ), '[]'::jsonb),
    (
      SELECT count(*)::integer FROM public.notifications u
      WHERE u.recipient_user_id = c.recipient_user_id AND u.channel = 'in_app' AND u.read_at IS NULL
    )
  FROM claimed c;
END;
$$;

-- [5/5] venue_public_state (previous: 0038 l. 2273 — preserves all 0038 fields; adds venue.logo_url, modules, today_deal, week_deals, tips)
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
  v_chat_public jsonb;
  v_modules jsonb;
  v_today_deal_enabled boolean := false;
  v_week_deals_enabled boolean := false;
  v_posts_tips_enabled boolean := false;
  v_checkin jsonb;
  v_hours jsonb;
  v_closures jsonb;
  v_windows jsonb;
  v_posts jsonb;
  v_spotlight jsonb := NULL;
  v_live_moments jsonb := '[]'::jsonb;
  v_today_deal jsonb := NULL;
  v_week_deals jsonb := '[]'::jsonb;
  v_week_deals_count integer := 0;
  v_tips jsonb := '[]'::jsonb;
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

  v_modules := public.get_effective_venue_modules(p_venue_id);
  v_today_deal_enabled := v_show_primeurs AND public.venue_module_enabled(p_venue_id, 'today_deal');
  v_week_deals_enabled := v_show_primeurs AND public.venue_module_enabled(p_venue_id, 'week_deals');
  v_posts_tips_enabled := public.venue_module_enabled(p_venue_id, 'posts_tips');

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
  v_chat_public := public.get_venue_chat_public_info(p_venue_id);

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

  IF v_today_deal_enabled THEN
    SELECT jsonb_build_object(
      'id', td.id,
      'title', td.title,
      'body', td.body,
      'image_url', td.image_url,
      'starts_at', td.starts_at,
      'ends_at', td.ends_at,
      'created_at', td.created_at
    )
    INTO v_today_deal
    FROM public.posts td
    WHERE td.venue_id = p_venue_id
      AND td.type = 'today_deal'
      AND td.stopped_at IS NULL
      AND td.ends_at > now()
    ORDER BY td.created_at DESC
    LIMIT 1;
  END IF;

  IF v_week_deals_enabled THEN
    SELECT count(*)::integer,
           coalesce(jsonb_agg(
             jsonb_build_object(
               'id', wd.id,
               'title', wd.title,
               'body', wd.body,
               'image_url', wd.image_url,
               'ends_at', coalesce(wd.ends_at, wd.valid_until),
               'valid_until', wd.valid_until,
               'is_sample', wd.is_sample,
               'created_at', wd.created_at
             )
             ORDER BY coalesce(wd.ends_at, wd.valid_until) ASC NULLS LAST, wd.created_at DESC
           ), '[]'::jsonb)
    INTO v_week_deals_count, v_week_deals
    FROM public.posts wd
    WHERE wd.venue_id = p_venue_id
      AND wd.type = 'offer'
      AND wd.stopped_at IS NULL
      AND (coalesce(wd.ends_at, wd.valid_until) IS NULL OR coalesce(wd.ends_at, wd.valid_until) > now());

    IF v_week_deals_count < 2 THEN
      v_week_deals := '[]'::jsonb;
    END IF;
  END IF;

  IF v_posts_tips_enabled THEN
    SELECT coalesce(jsonb_agg(
      jsonb_build_object(
        'id', tp.id,
        'title', tp.title,
        'body', tp.body,
        'image_url', tp.image_url,
        'meta', tp.meta,
        'created_at', tp.created_at
      )
      ORDER BY tp.created_at DESC
    ), '[]'::jsonb)
    INTO v_tips
    FROM (
      SELECT * FROM public.posts
      WHERE venue_id = p_venue_id
        AND type = 'tip'
        AND stopped_at IS NULL
      ORDER BY created_at DESC
      LIMIT 12
    ) tp;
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
      'logo_url', v_venue.logo_url,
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
    'modules', jsonb_build_object(
      'today_deal', v_today_deal_enabled,
      'week_deals', v_week_deals_enabled,
      'posts_tips', v_posts_tips_enabled,
      'posts_tips_label', coalesce(v_modules ->> 'posts_tips_label', 'tip')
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
    'chat', v_chat_public,
    'posts', v_posts,
    'today_deal', v_today_deal,
    'week_deals', v_week_deals,
    'tips', v_tips,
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
-- 8. Exact REVOKE / GRANT lines for every function defined in 0041 (14 total)
-- ---------------------------------------------------------------------------
-- Internal helpers & trigger functions (0 grants to anon/authenticated)
REVOKE EXECUTE ON FUNCTION public.init_venue_sector_modules_trigger() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.live_push_allowed(text, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.render_post_notification(uuid, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fanout_post_notifications() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.claim_push_notifications(integer) FROM PUBLIC, anon, authenticated;

-- Owner-only & editor-only write RPCs (authenticated only)
REVOKE EXECUTE ON FUNCTION public.save_venue_modules(uuid, boolean, boolean, boolean, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.save_venue_emblem(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.save_today_deal(uuid, text, timestamptz, text, text, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.stop_today_deal(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.save_tip_post(uuid, text, text, text, text[], text, uuid, uuid, boolean, uuid) FROM PUBLIC, anon;

-- Public read & RLS policy helpers (anon, authenticated)
REVOKE EXECUTE ON FUNCTION public.default_modules_for_category(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_effective_venue_modules(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.venue_module_enabled(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.venue_public_state(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.save_venue_modules(uuid, boolean, boolean, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_venue_emblem(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_today_deal(uuid, text, timestamptz, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.stop_today_deal(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_tip_post(uuid, text, text, text, text[], text, uuid, uuid, boolean, uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.default_modules_for_category(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_effective_venue_modules(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.venue_module_enabled(uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.venue_public_state(uuid) TO anon, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_push_notifications(integer) TO service_role;
