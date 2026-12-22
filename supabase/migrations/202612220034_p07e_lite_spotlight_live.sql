-- P07e-lite — Spotlight + Live moment (reusing public.posts + P10 push fan-out)
-- Strictly additive migration (never edits 0001-0033; 0 dropped functions; 0 RLS weakening).
-- Migrations are NEVER pushed by CI or agent; Matei runs: npx supabase db push --remote
-- Per-function diffs + mechanical audit: docs/migrations/0034_p07e_lite_function_diffs.md
-- Redefined functions (4, identical signatures):
--   1. render_post_notification(uuid, text, text, text, text, text) (0032)
--   2. fanout_post_notifications()                                  (0032)
--   3. claim_push_notifications(integer)                            (0032)
--   4. venue_public_state(uuid)                                     (0030)

-- ---------------------------------------------------------------------------
-- 1. Extend public.posts for 'spotlight' and 'live' (reusing posts + P10)
-- ---------------------------------------------------------------------------
ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS stopped_at timestamptz,
  ADD COLUMN IF NOT EXISTS links jsonb NOT NULL DEFAULT '[]'::jsonb;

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
      AND c.conname NOT IN ('posts_spotlight_fields_check', 'posts_live_fields_check')
  LOOP
    EXECUTE format('ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.posts
  ADD CONSTRAINT posts_type_check
  CHECK (type IN ('update', 'offer', 'primeur', 'spotlight', 'live'));

ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_spotlight_fields_check;
ALTER TABLE public.posts
  ADD CONSTRAINT posts_spotlight_fields_check
  CHECK (
    type <> 'spotlight'
    OR (
      starts_at IS NOT NULL
      AND ends_at IS NOT NULL
      AND ends_at > starts_at
      AND char_length(btrim(title)) BETWEEN 1 AND 80
      AND char_length(body) <= 280
      AND jsonb_typeof(links) = 'array'
    )
  );

ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_live_fields_check;
ALTER TABLE public.posts
  ADD CONSTRAINT posts_live_fields_check
  CHECK (
    type <> 'live'
    OR (
      ends_at IS NOT NULL
      AND char_length(btrim(title)) BETWEEN 1 AND 80
      AND char_length(body) <= 80
    )
  );

-- Partial unique indexes guarantee concurrency-safe max-1-active per venue (paired with
-- advisory-locked sweep of expired rows ends_at <= now() inside save_spotlight / start_live_moment).
CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_one_active_spotlight
  ON public.posts (venue_id)
  WHERE type = 'spotlight' AND stopped_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_one_active_live
  ON public.posts (venue_id)
  WHERE type = 'live' AND stopped_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_posts_venue_type_active
  ON public.posts (venue_id, type, ends_at DESC)
  WHERE stopped_at IS NULL;

-- Tighten public SELECT RLS on posts: strictly adds expiry/stop restriction for spotlight & live;
-- update / offer / primeur behavior is 100% unchanged; draft venues remain invisible to public;
-- posts_select_staff (0002) remains untouched so venue members still see past items + post_stats.
DROP POLICY IF EXISTS posts_select_published_venue ON public.posts;
CREATE POLICY posts_select_published_venue ON public.posts
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.venues v
      WHERE v.id = posts.venue_id AND v.status = 'published'
    )
    AND (
      posts.type NOT IN ('spotlight', 'live')
      OR (posts.stopped_at IS NULL AND posts.ends_at > now())
    )
  );

-- ---------------------------------------------------------------------------
-- 2. spotlight_attendance ("Ik kom!" — 1 per logged-in user, venue-scoped RLS)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.spotlight_attendance (
  post_id uuid NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_spotlight_attendance_venue_post
  ON public.spotlight_attendance (venue_id, post_id);

ALTER TABLE public.spotlight_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spotlight_attendance FORCE ROW LEVEL SECURITY;

-- Customer sees ONLY their own row; never sees other customers' identities.
DROP POLICY IF EXISTS spotlight_attendance_select_own ON public.spotlight_attendance;
CREATE POLICY spotlight_attendance_select_own ON public.spotlight_attendance
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- Active members of THIS venue see attendees of THIS venue only (never other venues).
DROP POLICY IF EXISTS spotlight_attendance_select_venue_member ON public.spotlight_attendance;
CREATE POLICY spotlight_attendance_select_venue_member ON public.spotlight_attendance
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- No anon SELECT policy; no direct INSERT/UPDATE/DELETE policies (writes go via toggle_spotlight_attendance).

-- ---------------------------------------------------------------------------
-- 3. Internal helpers: link allowlist validation & live push deferral guard
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_spotlight_links(p_links jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item jsonb;
  v_platform text;
  v_url text;
  v_authority text;
  v_host text;
  v_out jsonb := '[]'::jsonb;
  v_seen text[] := ARRAY[]::text[];
  v_allowed boolean;
BEGIN
  IF p_links IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  IF jsonb_typeof(p_links) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_SPOTLIGHT_LINKS' USING ERRCODE = '22023';
  END IF;

  IF jsonb_array_length(p_links) > 8 THEN
    RAISE EXCEPTION 'TOO_MANY_SPOTLIGHT_LINKS' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_links)
  LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'INVALID_SPOTLIGHT_LINKS' USING ERRCODE = '22023';
    END IF;

    v_platform := lower(btrim(coalesce(v_item ->> 'platform', '')));
    v_url := btrim(coalesce(v_item ->> 'url', ''));

    IF v_platform NOT IN (
      'youtube', 'spotify', 'instagram', 'facebook',
      'tiktok', 'soundcloud', 'bandcamp', 'website'
    ) THEN
      RAISE EXCEPTION 'INVALID_SPOTLIGHT_LINK_PLATFORM' USING ERRCODE = '22023';
    END IF;

    IF v_url = '' OR char_length(v_url) > 512 OR v_url !~ '^https://' OR v_url ~ '[[:space:][:cntrl:]]' THEN
      RAISE EXCEPTION 'INVALID_SPOTLIGHT_LINK_URL' USING ERRCODE = '22023';
    END IF;

    v_authority := substring(v_url FROM '^https://([^/?#]+)');
    IF v_authority IS NULL OR position('@' IN v_authority) > 0 OR position(':' IN v_authority) > 0 THEN
      RAISE EXCEPTION 'INVALID_SPOTLIGHT_LINK_URL' USING ERRCODE = '22023';
    END IF;

    v_host := lower(v_authority);
    v_allowed := CASE v_platform
      WHEN 'youtube' THEN v_host IN ('youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be')
      WHEN 'spotify' THEN v_host IN ('open.spotify.com', 'spotify.com', 'www.spotify.com')
      WHEN 'instagram' THEN v_host IN ('instagram.com', 'www.instagram.com')
      WHEN 'facebook' THEN v_host IN ('facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.com', 'www.fb.com')
      WHEN 'tiktok' THEN v_host IN ('tiktok.com', 'www.tiktok.com', 'vm.tiktok.com')
      WHEN 'soundcloud' THEN v_host IN ('soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com')
      WHEN 'bandcamp' THEN (
        v_host IN ('bandcamp.com', 'www.bandcamp.com')
        OR v_host ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.bandcamp\.com$'
      )
      WHEN 'website' THEN (
        v_host ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
        AND v_host !~ '^[0-9.]+$'
        AND v_host !~ '\.(local|localhost|internal|lan|home|arpa)$'
        AND v_host <> 'localhost'
      )
      ELSE false
    END;

    IF NOT v_allowed THEN
      RAISE EXCEPTION 'DISALLOWED_SPOTLIGHT_LINK_DOMAIN' USING ERRCODE = '22023';
    END IF;

    IF NOT (v_url = ANY(v_seen)) THEN
      v_seen := array_append(v_seen, v_url);
      v_out := v_out || jsonb_build_array(jsonb_build_object('platform', v_platform, 'url', v_url));
    END IF;
  END LOOP;

  RETURN v_out;
END;
$$;

-- A live moment (or spotlight) whose push would be deferred past its ends_at is never pushed.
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
    WHEN p_type NOT IN ('live', 'spotlight') OR p_ends_at IS NULL THEN true
    ELSE public.next_push_slot(p_sent_at) < p_ends_at
  END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Owner RPCs (is_venue_editor + advisory lock + expired sweep + max-1-active)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_spotlight(
  p_venue_id uuid,
  p_title text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_body text DEFAULT '',
  p_image_url text DEFAULT NULL,
  p_links jsonb DEFAULT '[]'::jsonb,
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
  v_links jsonb;
  v_row public.posts;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_title) < 1 OR char_length(v_title) > 80 THEN
    RAISE EXCEPTION 'INVALID_SPOTLIGHT_TITLE' USING ERRCODE = '22023';
  END IF;

  IF char_length(v_body) > 280 THEN
    RAISE EXCEPTION 'INVALID_SPOTLIGHT_BODY' USING ERRCODE = '22023';
  END IF;

  IF p_starts_at IS NULL OR p_ends_at IS NULL OR p_ends_at <= p_starts_at OR p_ends_at <= now() THEN
    RAISE EXCEPTION 'INVALID_SPOTLIGHT_WINDOW' USING ERRCODE = '22023';
  END IF;

  IF p_ends_at > p_starts_at + interval '14 days' THEN
    RAISE EXCEPTION 'INVALID_SPOTLIGHT_WINDOW' USING ERRCODE = '22023';
  END IF;

  IF v_image_url IS NOT NULL THEN
    IF v_image_url !~ '^https?://' OR position('/venue-media/' || p_venue_id::text || '/' IN v_image_url) = 0 THEN
      RAISE EXCEPTION 'Post image URL must reference this venue media folder' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_links := public.validate_spotlight_links(p_links);

  -- Serialize spotlight writes per venue; first sweep expired rows so naturally expired
  -- spotlights never block creating a new one under the partial unique index.
  PERFORM pg_advisory_xact_lock(hashtextextended('primo:active_spotlight:' || p_venue_id::text, 0));

  UPDATE public.posts
  SET stopped_at = ends_at
  WHERE venue_id = p_venue_id
    AND type = 'spotlight'
    AND stopped_at IS NULL
    AND ends_at <= now();

  IF p_post_id IS NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.posts
      WHERE venue_id = p_venue_id
        AND type = 'spotlight'
        AND stopped_at IS NULL
        AND ends_at > now()
    ) THEN
      RAISE EXCEPTION 'ACTIVE_SPOTLIGHT_EXISTS' USING ERRCODE = '23505';
    END IF;

    INSERT INTO public.posts (
      venue_id, type, title, body, image_url,
      starts_at, ends_at, valid_until, links, is_sample
    )
    VALUES (
      p_venue_id, 'spotlight', v_title, v_body, v_image_url,
      p_starts_at, p_ends_at, p_ends_at, v_links, false
    )
    RETURNING * INTO v_row;

    PERFORM public.emit_venue_event(p_venue_id, 'spotlight', v_row.id::text, 'created');
    PERFORM public.write_audit_log(
      p_venue_id, 'create_spotlight', 'posts', v_row.id::text,
      jsonb_build_object('has_image', v_image_url IS NOT NULL, 'links_count', jsonb_array_length(v_links))
    );
  ELSE
    UPDATE public.posts
    SET
      title = v_title,
      body = v_body,
      image_url = v_image_url,
      starts_at = p_starts_at,
      ends_at = p_ends_at,
      valid_until = p_ends_at,
      links = v_links
    WHERE id = p_post_id
      AND venue_id = p_venue_id
      AND type = 'spotlight'
      AND stopped_at IS NULL
      AND ends_at > now()
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Active spotlight not found' USING ERRCODE = 'P0002';
    END IF;

    PERFORM public.emit_venue_event(p_venue_id, 'spotlight', v_row.id::text, 'updated');
    PERFORM public.write_audit_log(
      p_venue_id, 'update_spotlight', 'posts', v_row.id::text,
      jsonb_build_object('has_image', v_image_url IS NOT NULL, 'links_count', jsonb_array_length(v_links))
    );
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.stop_spotlight(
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

  PERFORM pg_advisory_xact_lock(hashtextextended('primo:active_spotlight:' || p_venue_id::text, 0));

  UPDATE public.posts
  SET stopped_at = now()
  WHERE venue_id = p_venue_id
    AND type = 'spotlight'
    AND stopped_at IS NULL
    AND (p_post_id IS NULL OR id = p_post_id)
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    RETURN false;
  END IF;

  PERFORM public.emit_venue_event(p_venue_id, 'spotlight', v_id::text, 'stopped');
  PERFORM public.write_audit_log(p_venue_id, 'stop_spotlight', 'posts', v_id::text, '{}'::jsonb);
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.start_live_moment(
  p_venue_id uuid,
  p_text text,
  p_duration_minutes integer DEFAULT 60,
  p_image_url text DEFAULT NULL
)
RETURNS public.posts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_text text := btrim(coalesce(p_text, ''));
  v_image_url text := nullif(btrim(coalesce(p_image_url, '')), '');
  v_now timestamptz := now();
  v_ends_at timestamptz;
  v_row public.posts;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_text) < 1 OR char_length(v_text) > 80 THEN
    RAISE EXCEPTION 'INVALID_LIVE_TEXT' USING ERRCODE = '22023';
  END IF;

  IF p_duration_minutes NOT IN (30, 60, 120, 240) THEN
    RAISE EXCEPTION 'INVALID_LIVE_DURATION' USING ERRCODE = '22023';
  END IF;

  IF v_image_url IS NOT NULL THEN
    IF v_image_url !~ '^https?://' OR position('/venue-media/' || p_venue_id::text || '/' IN v_image_url) = 0 THEN
      RAISE EXCEPTION 'Post image URL must reference this venue media folder' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Serialize live-moment writes per venue; first sweep expired rows so a live moment that
  -- expired naturally without "Stop nu" never blocks starting a new one.
  PERFORM pg_advisory_xact_lock(hashtextextended('primo:active_live:' || p_venue_id::text, 0));

  UPDATE public.posts
  SET stopped_at = ends_at
  WHERE venue_id = p_venue_id
    AND type = 'live'
    AND stopped_at IS NULL
    AND ends_at <= now();

  IF EXISTS (
    SELECT 1 FROM public.posts
    WHERE venue_id = p_venue_id
      AND type = 'live'
      AND stopped_at IS NULL
      AND ends_at > now()
  ) THEN
    RAISE EXCEPTION 'ACTIVE_LIVE_MOMENT_EXISTS' USING ERRCODE = '23505';
  END IF;

  v_ends_at := v_now + make_interval(mins => p_duration_minutes);

  INSERT INTO public.posts (
    venue_id, type, title, body, image_url,
    starts_at, ends_at, valid_until, links, is_sample
  )
  VALUES (
    p_venue_id, 'live', v_text, '', v_image_url,
    v_now, v_ends_at, v_ends_at, '[]'::jsonb, false
  )
  RETURNING * INTO v_row;

  PERFORM public.emit_venue_event(p_venue_id, 'live', v_row.id::text, 'created');
  PERFORM public.write_audit_log(
    p_venue_id, 'start_live_moment', 'posts', v_row.id::text,
    jsonb_build_object('duration_minutes', p_duration_minutes, 'has_image', v_image_url IS NOT NULL)
  );
  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.stop_live_moment(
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

  PERFORM pg_advisory_xact_lock(hashtextextended('primo:active_live:' || p_venue_id::text, 0));

  UPDATE public.posts
  SET stopped_at = now()
  WHERE venue_id = p_venue_id
    AND type = 'live'
    AND stopped_at IS NULL
    AND (p_post_id IS NULL OR id = p_post_id)
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    RETURN false;
  END IF;

  PERFORM public.emit_venue_event(p_venue_id, 'live', v_id::text, 'stopped');
  PERFORM public.write_audit_log(p_venue_id, 'stop_live_moment', 'posts', v_id::text, '{}'::jsonb);
  RETURN true;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Spotlight attendance RPCs ("Ik kom!" — count public, identities venue-members only)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.toggle_spotlight_attendance(p_post_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_venue_id uuid;
  v_going boolean;
  v_count integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.hit('spot_rsvp:' || v_uid::text, 30, 3600) THEN
    RAISE EXCEPTION 'Too many requests' USING ERRCODE = 'P0001';
  END IF;

  SELECT p.venue_id INTO v_venue_id
  FROM public.posts p
  JOIN public.venues v ON v.id = p.venue_id
  WHERE p.id = p_post_id
    AND p.type = 'spotlight'
    AND p.stopped_at IS NULL
    AND p.ends_at > now()
    AND (v.status = 'published' OR public.is_venue_member(p.venue_id));

  IF v_venue_id IS NULL THEN
    RAISE EXCEPTION 'Active spotlight not found' USING ERRCODE = 'P0002';
  END IF;

  DELETE FROM public.spotlight_attendance
  WHERE post_id = p_post_id AND user_id = v_uid;

  IF FOUND THEN
    v_going := false;
  ELSE
    INSERT INTO public.spotlight_attendance (post_id, venue_id, user_id)
    VALUES (p_post_id, v_venue_id, v_uid)
    ON CONFLICT (post_id, user_id) DO NOTHING;
    v_going := true;
  END IF;

  SELECT count(*)::integer INTO v_count
  FROM public.spotlight_attendance
  WHERE post_id = p_post_id;

  PERFORM public.emit_venue_event(
    v_venue_id, 'rsvp', p_post_id::text,
    CASE WHEN v_going THEN 'going' ELSE 'removed' END
  );

  RETURN jsonb_build_object(
    'post_id', p_post_id,
    'going', v_going,
    'count', v_count
  );
END;
$$;

-- Public count + caller's own boolean ONLY (zero attendee identities).
CREATE OR REPLACE FUNCTION public.get_spotlight_attendance_summary(p_post_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue_id uuid;
  v_count integer;
  v_user_going boolean := false;
BEGIN
  SELECT p.venue_id INTO v_venue_id
  FROM public.posts p
  JOIN public.venues v ON v.id = p.venue_id
  WHERE p.id = p_post_id
    AND p.type = 'spotlight'
    AND (
      (v.status = 'published' AND p.stopped_at IS NULL AND p.ends_at > now())
      OR public.is_venue_member(p.venue_id)
    );

  IF v_venue_id IS NULL THEN
    RETURN jsonb_build_object('post_id', p_post_id, 'count', 0, 'user_going', false);
  END IF;

  SELECT count(*)::integer INTO v_count
  FROM public.spotlight_attendance
  WHERE post_id = p_post_id;

  IF auth.uid() IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.spotlight_attendance
      WHERE post_id = p_post_id AND user_id = auth.uid()
    ) INTO v_user_going;
  END IF;

  RETURN jsonb_build_object(
    'post_id', p_post_id,
    'count', v_count,
    'user_going', v_user_going
  );
END;
$$;

-- Attendee display names: active venue members of THAT venue ONLY (anon/customers/other venues refused).
CREATE OR REPLACE FUNCTION public.list_spotlight_attendees(p_post_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue_id uuid;
  v_count integer;
  v_attendees jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT p.venue_id INTO v_venue_id
  FROM public.posts p
  WHERE p.id = p_post_id
    AND p.type = 'spotlight';

  IF v_venue_id IS NULL OR NOT public.is_venue_member(v_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT count(*)::integer INTO v_count
  FROM public.spotlight_attendance
  WHERE post_id = p_post_id;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'user_id', sub.user_id,
      'display_name', sub.display_name,
      'created_at', sub.created_at
    )
    ORDER BY sub.created_at DESC
  ), '[]'::jsonb)
  INTO v_attendees
  FROM (
    SELECT
      sa.user_id,
      coalesce(nullif(btrim(pr.display_name), ''), 'Klant') AS display_name,
      sa.created_at
    FROM public.spotlight_attendance sa
    LEFT JOIN public.profiles pr ON pr.id = sa.user_id
    WHERE sa.post_id = p_post_id
    ORDER BY sa.created_at DESC
    LIMIT 200
  ) sub;

  RETURN jsonb_build_object(
    'post_id', p_post_id,
    'count', v_count,
    'attendees', v_attendees
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Redefined P10 notification functions (3) — reuse existing fan-out & queue
-- ---------------------------------------------------------------------------

-- [1/4] render_post_notification (previous: 0032 l. 187 — adds 'spotlight' & 'live' prefixes)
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

-- [2/4] fanout_post_notifications (previous: 0032 l. 229 — sober guard for spotlight/live + live deferral past ends_at guard)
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

  SELECT * INTO v_venue FROM public.venues WHERE id = NEW.venue_id;
  IF NOT FOUND OR v_venue.status <> 'published' OR v_venue.is_demo THEN
    RETURN NEW;
  END IF;

  -- Sobere zaken (of een Look zonder primeurs) tonen acties/primeurs/spotlight/live niet: dan ook geen melding.
  IF NEW.type IN ('offer', 'primeur', 'spotlight', 'live') AND NOT public.venue_shows_primeurs(NEW.venue_id) THEN
    RETURN NEW;
  END IF;

  -- Eén fan-out tegelijk per zaak, zodat de limieten ook bij gelijktijdige posts kloppen.
  PERFORM pg_advisory_xact_lock(hashtextextended('primo:post_fanout:' || NEW.venue_id::text, 0));

  INSERT INTO public.post_stats (post_id, venue_id) VALUES (NEW.id, NEW.venue_id)
  ON CONFLICT (post_id) DO NOTHING;

  v_slot := public.next_push_slot(now());
  v_adult := public.venue_is_adult_only(NEW.venue_id);
  -- Een live moment (of spotlight) waarvan de push voorbij ends_at uitgesteld zou worden, wordt nooit gepusht.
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

-- [3/4] claim_push_notifications (previous: 0032 l. 610 — skips stopped/expired spotlight & live pushes)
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

  -- Op het verzendmoment opnieuw nakijken: zaak stil gezet / niet meer gevolgd, push uit, post weg of afgelopen, geen toestel.
  UPDATE public.notifications n
  SET status = 'skipped', locked_at = NULL,
      error = CASE
        WHEN n.template = 'post.published'
             AND NOT EXISTS (SELECT 1 FROM public.posts p WHERE p.id = (n.payload ->> 'post_id')::uuid) THEN 'post_deleted'
        WHEN n.template = 'post.published'
             AND EXISTS (
               SELECT 1 FROM public.posts p
               WHERE p.id = (n.payload ->> 'post_id')::uuid
                 AND p.type IN ('spotlight', 'live')
                 AND (p.stopped_at IS NOT NULL OR (p.ends_at IS NOT NULL AND (p.ends_at <= now() OR n.send_after >= p.ends_at)))
             ) THEN 'post_ended'
        WHEN NOT coalesce((SELECT pr.push_enabled FROM public.profiles pr WHERE pr.id = n.recipient_user_id), false) THEN 'push_off'
        WHEN n.template = 'post.published'
             AND NOT EXISTS (
               SELECT 1 FROM public.follows f
               WHERE f.venue_id = n.venue_id AND f.customer_id = n.recipient_user_id AND f.push_enabled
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
            AND p.type IN ('spotlight', 'live')
            AND (p.stopped_at IS NOT NULL OR (p.ends_at IS NOT NULL AND (p.ends_at <= now() OR n.send_after >= p.ends_at)))
        ))
      OR NOT coalesce((SELECT pr.push_enabled FROM public.profiles pr WHERE pr.id = n.recipient_user_id), false)
      OR (n.template = 'post.published'
        AND NOT EXISTS (
          SELECT 1 FROM public.follows f
          WHERE f.venue_id = n.venue_id AND f.customer_id = n.recipient_user_id AND f.push_enabled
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

-- ---------------------------------------------------------------------------
-- 7. Redefined venue_public_state (4/4) — populates active spotlight & live_moments
-- ---------------------------------------------------------------------------

-- [4/4] venue_public_state (previous: 0030 l. 3176 — populates spotlight & live_moments from active posts)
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
      'show_popart_grid', v_host.show_popart_grid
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
-- 8. Exact REVOKE / GRANT lines for every function defined in 0034 (13 total)
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.validate_spotlight_links(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.live_push_allowed(text, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.render_post_notification(uuid, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fanout_post_notifications() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.claim_push_notifications(integer) FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.save_spotlight(uuid, text, timestamptz, timestamptz, text, text, jsonb, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.stop_spotlight(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.start_live_moment(uuid, text, integer, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.stop_live_moment(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.toggle_spotlight_attendance(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.list_spotlight_attendees(uuid) FROM PUBLIC, anon;

REVOKE EXECUTE ON FUNCTION public.get_spotlight_attendance_summary(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.venue_public_state(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.save_spotlight(uuid, text, timestamptz, timestamptz, text, text, jsonb, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.stop_spotlight(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_live_moment(uuid, text, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.stop_live_moment(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.toggle_spotlight_attendance(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_spotlight_attendees(uuid) TO authenticated;

GRANT EXECUTE ON FUNCTION public.get_spotlight_attendance_summary(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.venue_public_state(uuid) TO anon, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_push_notifications(integer) TO service_role;
