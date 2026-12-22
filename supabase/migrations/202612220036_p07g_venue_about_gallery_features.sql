-- P07g — Over ons tab: banner_sticker + validated feature keys on venues, and venue_gallery_photos for all sectors.
-- Strictly additive & idempotent (safe on fresh 0001->latest and re-runs).
-- Migrations are NEVER pushed by CI or agent; Matei runs: npx supabase db push --remote

-- ---------------------------------------------------------------------------
-- 1. Predefined feature-key validator (no free text; keys map to i18n nl-BE/en)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_valid_venue_feature_keys(p_features text[])
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT
    p_features IS NOT NULL
    AND coalesce(array_length(p_features, 1), 0) <= 12
    AND NOT EXISTS (
      SELECT 1
      FROM unnest(p_features) AS f(val)
      WHERE f.val IS NULL
        OR f.val <> ALL (ARRAY[
          'speciaalbier',
          'terras',
          'live_muziek',
          'biljart',
          'rolstoeltoegankelijk',
          'payconiq',
          'honden_welkom',
          'wifi',
          'groepen',
          'darts',
          'vegetarisch',
          'bancontact',
          'desembrood',
          'glutenvrij',
          'ontbijtmanden',
          'taarten_op_bestelling',
          'verse_koffie',
          'walk_in',
          'baard',
          'kinderen_welkom',
          'fade',
          'warme_handdoek',
          'cadeauverpakking',
          'levering',
          'lokaal_aanbod',
          'proeverijen',
          'navulstation',
          'kindvriendelijk'
        ]::text[])
    );
$$;

REVOKE ALL ON FUNCTION public.is_valid_venue_feature_keys(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_valid_venue_feature_keys(text[]) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Extend public.venues with banner_sticker (<=20, no URLs) & features (keys)
--    Host story & greeting remain exclusively in public.venue_hosts (one source per text).
-- ---------------------------------------------------------------------------
ALTER TABLE public.venues
  ADD COLUMN IF NOT EXISTS banner_sticker text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS features text[] NOT NULL DEFAULT '{}'::text[];

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.venues'::regclass
      AND conname = 'venues_banner_sticker_check'
  ) THEN
    ALTER TABLE public.venues
      ADD CONSTRAINT venues_banner_sticker_check CHECK (
        char_length(banner_sticker) <= 20
        AND banner_sticker !~* '(https?://|www\.|[a-z0-9-]+\.(com|be|org|net|eu|nl|io|co|fr|de|uk)\y)'
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.venues'::regclass
      AND conname = 'venues_features_check'
  ) THEN
    ALTER TABLE public.venues
      ADD CONSTRAINT venues_features_check CHECK (
        public.is_valid_venue_feature_keys(features)
      );
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Cross-sector photo gallery table (max 12 per venue, people consent enforced)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.venue_gallery_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  image_url text NOT NULL CHECK (char_length(btrim(image_url)) > 0),
  storage_path text NOT NULL CHECK (char_length(btrim(storage_path)) > 0),
  caption text NOT NULL DEFAULT '' CHECK (char_length(caption) <= 60),
  sort_order integer NOT NULL DEFAULT 0,
  has_people boolean NOT NULL DEFAULT false,
  people_consent_confirmed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT venue_gallery_photos_consent_check CHECK (
    NOT has_people OR people_consent_confirmed
  ),
  CONSTRAINT venue_gallery_photos_path_check CHECK (
    left(storage_path, 37) = venue_id::text || '/'
    AND position('..' IN storage_path) = 0
  )
);

CREATE INDEX IF NOT EXISTS idx_venue_gallery_photos_venue_sort
  ON public.venue_gallery_photos (venue_id, sort_order, created_at);

ALTER TABLE public.venue_gallery_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_gallery_photos FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS venue_gallery_photos_select_public ON public.venue_gallery_photos;
CREATE POLICY venue_gallery_photos_select_public ON public.venue_gallery_photos
  FOR SELECT TO anon, authenticated
  USING (
    (NOT has_people OR people_consent_confirmed)
    AND EXISTS (
      SELECT 1
      FROM public.venues v
      WHERE v.id = venue_gallery_photos.venue_id
        AND v.status = 'published'
    )
  );

DROP POLICY IF EXISTS venue_gallery_photos_select_member ON public.venue_gallery_photos;
CREATE POLICY venue_gallery_photos_select_member ON public.venue_gallery_photos
  FOR SELECT TO authenticated
  USING (
    public.is_venue_member(venue_id)
    OR public.is_platform_admin()
  );

-- ---------------------------------------------------------------------------
-- 4. RPC: update_venue_about (banner_sticker + predefined feature keys)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_venue_about(
  p_venue_id uuid,
  p_banner_sticker text DEFAULT NULL,
  p_features text[] DEFAULT NULL
)
RETURNS public.venues
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.venues;
  v_sticker text;
  v_features text[];
BEGIN
  IF NOT (public.is_venue_editor(p_venue_id) OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM public.venues WHERE id = p_venue_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_banner_sticker IS NOT NULL THEN
    v_sticker := btrim(p_banner_sticker);
    IF char_length(v_sticker) > 20 THEN
      RAISE EXCEPTION 'Banner sticker must be at most 20 characters' USING ERRCODE = '22023';
    END IF;
    IF v_sticker ~* '(https?://|www\.|[a-z0-9-]+\.(com|be|org|net|eu|nl|io|co|fr|de|uk)\y)' THEN
      RAISE EXCEPTION 'Banner sticker cannot contain URLs' USING ERRCODE = '22023';
    END IF;
  ELSE
    v_sticker := v_row.banner_sticker;
  END IF;

  IF p_features IS NOT NULL THEN
    SELECT coalesce(array_agg(f.val ORDER BY f.ord), '{}'::text[])
    INTO v_features
    FROM (
      SELECT lower(btrim(val)) AS val, min(ord) AS ord
      FROM unnest(p_features) WITH ORDINALITY AS u(val, ord)
      WHERE nullif(btrim(val), '') IS NOT NULL
      GROUP BY lower(btrim(val))
    ) f;

    IF NOT public.is_valid_venue_feature_keys(v_features) THEN
      RAISE EXCEPTION 'Invalid or too many feature keys' USING ERRCODE = '22023';
    END IF;
  ELSE
    v_features := v_row.features;
  END IF;

  UPDATE public.venues
  SET
    banner_sticker = v_sticker,
    features = v_features
  WHERE id = p_venue_id
  RETURNING * INTO v_row;

  PERFORM public.emit_venue_event(p_venue_id, 'page', p_venue_id::text, 'about_updated');
  PERFORM public.write_audit_log(
    p_venue_id,
    'update',
    'venues',
    p_venue_id::text,
    jsonb_build_object(
      'banner_sticker_set', char_length(v_sticker) > 0,
      'features_count', coalesce(array_length(v_features, 1), 0)
    )
  );

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.update_venue_about(uuid, text, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_venue_about(uuid, text, text[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.update_venue_about(uuid, text, text[]) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. RPC: add_venue_gallery_photo (max 12, venue-media/<venue_id>/, people consent)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.add_venue_gallery_photo(
  p_venue_id uuid,
  p_image_url text,
  p_caption text DEFAULT '',
  p_has_people boolean DEFAULT false,
  p_people_consent_confirmed boolean DEFAULT false
)
RETURNS public.venue_gallery_photos
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_image_url text := btrim(coalesce(p_image_url, ''));
  v_storage_path text;
  v_caption text := left(btrim(coalesce(p_caption, '')), 60);
  v_has_people boolean := coalesce(p_has_people, false);
  v_consent boolean := coalesce(p_people_consent_confirmed, false);
  v_count integer;
  v_next_sort integer;
  v_row public.venue_gallery_photos;
BEGIN
  IF NOT (public.is_venue_editor(p_venue_id) OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  -- Lock parent venue row to prevent concurrent uploads exceeding max 12
  PERFORM 1 FROM public.venues WHERE id = p_venue_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_image_url !~ '^https?://' OR position('/venue-media/' || p_venue_id::text || '/' IN v_image_url) = 0 THEN
    RAISE EXCEPTION 'Gallery image URL must reference this venue media folder' USING ERRCODE = '22023';
  END IF;

  v_storage_path := split_part(split_part(v_image_url, '/venue-media/', 2), '?', 1);
  IF left(v_storage_path, 37) <> p_venue_id::text || '/' OR position('..' IN v_storage_path) > 0 THEN
    RAISE EXCEPTION 'Gallery storage path must belong to this venue' USING ERRCODE = '22023';
  END IF;

  IF v_has_people AND NOT v_consent THEN
    RAISE EXCEPTION 'People consent confirmation is required when people appear in the photo' USING ERRCODE = '22023';
  END IF;

  SELECT count(*), coalesce(max(sort_order) + 1, 0)
  INTO v_count, v_next_sort
  FROM public.venue_gallery_photos
  WHERE venue_id = p_venue_id;

  IF v_count >= 12 THEN
    RAISE EXCEPTION 'Maximum of 12 gallery photos reached' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.venue_gallery_photos (
    venue_id,
    image_url,
    storage_path,
    caption,
    sort_order,
    has_people,
    people_consent_confirmed
  )
  VALUES (
    p_venue_id,
    v_image_url,
    v_storage_path,
    v_caption,
    v_next_sort,
    v_has_people,
    v_consent
  )
  RETURNING * INTO v_row;

  PERFORM public.emit_venue_event(p_venue_id, 'page', v_row.id::text, 'gallery_added');
  PERFORM public.write_audit_log(
    p_venue_id,
    'create',
    'venue_gallery_photos',
    v_row.id::text,
    jsonb_build_object('has_people', v_has_people, 'people_consent_confirmed', v_consent)
  );

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.add_venue_gallery_photo(uuid, text, text, boolean, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.add_venue_gallery_photo(uuid, text, text, boolean, boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.add_venue_gallery_photo(uuid, text, text, boolean, boolean) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. RPC: update_venue_gallery_photo (caption update)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_venue_gallery_photo(
  p_photo_id uuid,
  p_caption text
)
RETURNS public.venue_gallery_photos
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.venue_gallery_photos;
  v_caption text := left(btrim(coalesce(p_caption, '')), 60);
BEGIN
  SELECT * INTO v_row FROM public.venue_gallery_photos WHERE id = p_photo_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Photo not found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (public.is_venue_editor(v_row.venue_id) OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  UPDATE public.venue_gallery_photos
  SET caption = v_caption
  WHERE id = p_photo_id
  RETURNING * INTO v_row;

  PERFORM public.emit_venue_event(v_row.venue_id, 'page', v_row.id::text, 'gallery_updated');
  PERFORM public.write_audit_log(
    v_row.venue_id,
    'update',
    'venue_gallery_photos',
    v_row.id::text,
    jsonb_build_object('has_caption', char_length(v_caption) > 0)
  );

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.update_venue_gallery_photo(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_venue_gallery_photo(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.update_venue_gallery_photo(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. RPC: reorder_venue_gallery_photos (atomic sort_order update)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reorder_venue_gallery_photos(
  p_venue_id uuid,
  p_photo_ids uuid[]
)
RETURNS SETOF public.venue_gallery_photos
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT (public.is_venue_editor(p_venue_id) OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  UPDATE public.venue_gallery_photos g
  SET sort_order = u.ord - 1
  FROM unnest(coalesce(p_photo_ids, '{}'::uuid[])) WITH ORDINALITY AS u(photo_id, ord)
  WHERE g.id = u.photo_id
    AND g.venue_id = p_venue_id;

  PERFORM public.emit_venue_event(p_venue_id, 'page', p_venue_id::text, 'gallery_reordered');
  PERFORM public.write_audit_log(
    p_venue_id,
    'update',
    'venue_gallery_photos',
    p_venue_id::text,
    jsonb_build_object('reordered_count', coalesce(array_length(p_photo_ids, 1), 0))
  );

  RETURN QUERY
    SELECT *
    FROM public.venue_gallery_photos
    WHERE venue_id = p_venue_id
    ORDER BY sort_order ASC, created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.reorder_venue_gallery_photos(uuid, uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reorder_venue_gallery_photos(uuid, uuid[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.reorder_venue_gallery_photos(uuid, uuid[]) TO authenticated;

-- ---------------------------------------------------------------------------
-- 8. RPC: delete_venue_gallery_photo (deletes DB row & returns storage_path
--    so the caller removes the object via Supabase Storage API, which enforces
--    venue_media_delete_editor RLS and respects storage.protect_delete)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_venue_gallery_photo(
  p_photo_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.venue_gallery_photos;
BEGIN
  SELECT * INTO v_row FROM public.venue_gallery_photos WHERE id = p_photo_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Photo not found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (public.is_venue_editor(v_row.venue_id) OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.venue_gallery_photos WHERE id = p_photo_id;

  PERFORM public.emit_venue_event(v_row.venue_id, 'page', v_row.id::text, 'gallery_deleted');
  PERFORM public.write_audit_log(
    v_row.venue_id,
    'delete',
    'venue_gallery_photos',
    v_row.id::text,
    jsonb_build_object('storage_path', v_row.storage_path)
  );

  RETURN v_row.storage_path;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_venue_gallery_photo(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_venue_gallery_photo(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.delete_venue_gallery_photo(uuid) TO authenticated;
