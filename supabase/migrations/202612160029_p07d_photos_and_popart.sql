-- P07d — Photo pipeline + filters (MediaPipe Selfie Segmenter, Filter A+, Pop Art 4-vak)
-- Strictly additive & idempotent (safe on fresh 0001->latest and re-runs).
-- Migrations are NEVER pushed by CI or agent; Matei runs: npx supabase db push --remote

-- ---------------------------------------------------------------------------
-- 1. Tighten Storage SELECT RLS on venue-media (published venues publicly; members always)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects') THEN
    DROP POLICY IF EXISTS venue_media_select_public ON storage.objects;
    CREATE POLICY venue_media_select_public ON storage.objects
      FOR SELECT TO anon, authenticated
      USING (
        bucket_id = 'venue-media'
        AND CASE
          WHEN split_part(storage.objects.name, '/', 1) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
            EXISTS (
              SELECT 1
              FROM public.venues v
              WHERE v.id = split_part(storage.objects.name, '/', 1)::uuid
                AND v.status = 'published'
            )
            OR public.is_venue_member(split_part(storage.objects.name, '/', 1)::uuid)
          ELSE false
        END
      );
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Extend public.posts.type to ('update', 'offer', 'primeur') & upgrade RPCs
-- ---------------------------------------------------------------------------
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
  LOOP
    EXECUTE format('ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.posts
  ADD CONSTRAINT posts_type_check CHECK (type IN ('update', 'offer', 'primeur'));

DROP FUNCTION IF EXISTS public.create_post(uuid, text, text, text, timestamptz);
DROP FUNCTION IF EXISTS public.create_post(uuid, text, text, text, timestamptz, text);

CREATE OR REPLACE FUNCTION public.create_post(
  p_venue_id uuid,
  p_type text,
  p_title text,
  p_body text,
  p_valid_until timestamptz DEFAULT NULL,
  p_image_url text DEFAULT NULL
)
RETURNS public.posts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_type text := lower(btrim(coalesce(p_type, 'update')));
  v_image_url text := nullif(btrim(coalesce(p_image_url, '')), '');
  v_row public.posts;
BEGIN
  IF NOT public.is_venue_member(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_type NOT IN ('update', 'offer', 'primeur') THEN
    RAISE EXCEPTION 'Invalid post type' USING ERRCODE = '22023';
  END IF;

  IF v_image_url IS NOT NULL THEN
    IF v_image_url !~ '^https?://' OR position('/venue-media/' || p_venue_id::text || '/' IN v_image_url) = 0 THEN
      RAISE EXCEPTION 'Post image URL must reference this venue media folder' USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.posts (venue_id, type, title, body, image_url, valid_until, is_sample)
  VALUES (p_venue_id, v_type, btrim(p_title), btrim(p_body), v_image_url, p_valid_until, false)
  RETURNING * INTO v_row;

  PERFORM public.emit_venue_event(p_venue_id, 'page', v_row.id::text, 'created');
  PERFORM public.write_audit_log(p_venue_id, 'create', 'posts', v_row.id::text, jsonb_build_object('type', v_type, 'has_image', v_image_url IS NOT NULL));
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_post(uuid, text, text, text, timestamptz, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Extend public.venue_hosts with photo_popart mode & optional 4-vak grid
-- ---------------------------------------------------------------------------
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
      AND t.relname = 'venue_hosts'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%avatar_mode%'
  LOOP
    EXECUTE format('ALTER TABLE public.venue_hosts DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.venue_hosts
  ADD CONSTRAINT venue_hosts_avatar_mode_check
  CHECK (avatar_mode IN ('svg', 'photo_popart', 'photo_cartoon', 'photo_plain'));

ALTER TABLE public.venue_hosts
  ADD COLUMN IF NOT EXISTS avatar_popart_grid_url text;

ALTER TABLE public.venue_hosts
  ADD COLUMN IF NOT EXISTS show_popart_grid boolean NOT NULL DEFAULT false;

DROP FUNCTION IF EXISTS public.save_venue_host(
  uuid, text, text, text, text, text, text, text, text, text[], text, jsonb, text, boolean
);
DROP FUNCTION IF EXISTS public.save_venue_host(
  uuid, text, text, text, text, text, text, text, text, text[], text, jsonb, text, boolean, text, boolean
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
  p_show_popart_grid boolean DEFAULT false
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

  IF v_mode NOT IN ('svg', 'photo_popart', 'photo_cartoon', 'photo_plain') THEN
    RAISE EXCEPTION 'Invalid avatar mode' USING ERRCODE = '22023';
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
    facts, avatar_mode, avatar_config, avatar_url, avatar_popart_grid_url, show_popart_grid, published
  )
  VALUES (
    p_venue_id, v_name, v_role, v_since, v_hello, v_pick, v_pick_why, v_why, v_note,
    v_facts, v_mode, v_config, v_avatar_url, v_popart_grid_url, v_show_popart_grid, v_published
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
    'published', v_row.published,
    'updated_at', v_row.updated_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_venue_host(
  uuid, text, text, text, text, text, text, text, text, text[], text, jsonb, text, boolean, text, boolean
) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Update venue_public_state() with post image_url, primeur filtering, and Pop art 4-vak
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
      AND (v_show_primeurs OR type NOT IN ('offer', 'primeur'))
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

GRANT EXECUTE ON FUNCTION public.venue_public_state(uuid) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Add public.posts to Realtime publication (idempotent)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'posts'
    ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.posts;
  END IF;
END;
$$;
