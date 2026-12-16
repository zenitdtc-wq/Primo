-- P07c — "De mens achter de zaak" (venue_hosts) + Cartoon motifs toggle in save_look/venue_public_state
-- Strictly additive & idempotent (safe on fresh 0001->latest and re-runs).
-- Migrations are NEVER pushed by CI or agent; Matei runs: npx supabase db push --remote

-- ---------------------------------------------------------------------------
-- 1. venue_hosts table (1-to-1 with venues; owner writes via RPC, public reads published)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.venue_hosts (
  venue_id uuid PRIMARY KEY REFERENCES public.venues(id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT '' CHECK (char_length(name) <= 40),
  role text NOT NULL DEFAULT '' CHECK (char_length(role) <= 40),
  since text NOT NULL DEFAULT '' CHECK (char_length(since) <= 60),
  hello text NOT NULL DEFAULT '' CHECK (char_length(hello) <= 120),
  pick text NOT NULL DEFAULT '' CHECK (char_length(pick) <= 60),
  pick_why text NOT NULL DEFAULT '' CHECK (char_length(pick_why) <= 140),
  why text NOT NULL DEFAULT '' CHECK (char_length(why) <= 600),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
  facts text[] NOT NULL DEFAULT '{}'::text[] CHECK (coalesce(array_length(facts, 1), 0) <= 3),
  avatar_mode text NOT NULL DEFAULT 'svg' CHECK (avatar_mode IN ('svg', 'photo_cartoon', 'photo_plain')),
  avatar_config jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(avatar_config) = 'object'),
  avatar_url text,
  published boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_touch_venue_hosts_updated_at ON public.venue_hosts;
CREATE TRIGGER trg_touch_venue_hosts_updated_at
  BEFORE UPDATE ON public.venue_hosts
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.venue_hosts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_hosts FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS venue_hosts_select_public ON public.venue_hosts;
CREATE POLICY venue_hosts_select_public ON public.venue_hosts
  FOR SELECT TO anon, authenticated
  USING (
    published = true
    AND EXISTS (
      SELECT 1
      FROM public.venues v
      WHERE v.id = venue_hosts.venue_id
        AND v.status = 'published'
    )
  );

DROP POLICY IF EXISTS venue_hosts_select_member ON public.venue_hosts;
CREATE POLICY venue_hosts_select_member ON public.venue_hosts
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- ---------------------------------------------------------------------------
-- 2. Storage RLS update policy on venue-media (allows safe upsert for P07c & P07d)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects') THEN
    DROP POLICY IF EXISTS venue_media_update_editor ON storage.objects;
    CREATE POLICY venue_media_update_editor ON storage.objects
      FOR UPDATE TO authenticated
      USING (
        bucket_id = 'venue-media'
        AND split_part(name, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
        AND public.is_venue_editor(split_part(name, '/', 1)::uuid)
      )
      WITH CHECK (
        bucket_id = 'venue-media'
        AND split_part(name, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
        AND public.is_venue_editor(split_part(name, '/', 1)::uuid)
      );
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. save_venue_host() RPC — owner-only write, validates lengths/URL, emits Realtime event
-- ---------------------------------------------------------------------------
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
  p_published boolean DEFAULT true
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

  IF v_mode NOT IN ('svg', 'photo_cartoon', 'photo_plain') THEN
    RAISE EXCEPTION 'Invalid avatar mode' USING ERRCODE = '22023';
  END IF;

  IF v_mode = 'svg' THEN
    v_avatar_url := NULL;
  ELSIF v_avatar_url IS NOT NULL THEN
    IF v_avatar_url !~ '^https?://' OR position('/venue-media/' || p_venue_id::text || '/' IN v_avatar_url) = 0 THEN
      RAISE EXCEPTION 'Avatar URL must reference this venue media folder' USING ERRCODE = '22023';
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
    facts, avatar_mode, avatar_config, avatar_url, published
  )
  VALUES (
    p_venue_id, v_name, v_role, v_since, v_hello, v_pick, v_pick_why, v_why, v_note,
    v_facts, v_mode, v_config, v_avatar_url, v_published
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
    'published', v_row.published,
    'updated_at', v_row.updated_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_venue_host(
  uuid, text, text, text, text, text, text, text, text, text[], text, jsonb, text, boolean
) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Update save_look() with optional p_motifs boolean (backwards-compatible)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.save_look(
  uuid, text, text, text, boolean, numeric, numeric, text, text, text, text, text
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
  p_motifs boolean DEFAULT NULL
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

  v_motifs := coalesce(p_motifs, (v_existing_look ->> 'motifs')::boolean, true);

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
    'edges', v_edges,
    'motifs', v_motifs
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_look(
  uuid, text, text, text, boolean, numeric, numeric, text, text, text, text, text, boolean
) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Update venue_public_state() with published host profile & look.motifs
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
      'avatar_url', v_host.avatar_url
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
-- 6. Add venue_hosts to Realtime publication (idempotent)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'venue_hosts'
    ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.venue_hosts;
  END IF;
END;
$$;
