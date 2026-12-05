-- Phase 05 (Step 0 & A) — RLS on looks + save_look RPC (W20) + venue_public_state look fields
-- Strictly additive migration (never edits 0001–0016).

-- ---------------------------------------------------------------------------
-- 1. Deny-by-default RLS on public.looks
-- ---------------------------------------------------------------------------
ALTER TABLE public.looks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.looks FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS looks_select_public ON public.looks;
CREATE POLICY looks_select_public
  ON public.looks
  FOR SELECT
  TO anon, authenticated
  USING (active = true OR public.is_platform_admin());

REVOKE INSERT, UPDATE, DELETE ON public.looks FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. SQL WCAG luminance & on-accent contrast helper (PRIMO_SPEC.md §14.3)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hex_relative_luminance(p_hex text)
RETURNS double precision
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean text := lower(btrim(coalesce(p_hex, '')));
  v_r double precision;
  v_g double precision;
  v_b double precision;
  v_rl double precision;
  v_gl double precision;
  v_bl double precision;
BEGIN
  IF v_clean !~ '^#[0-9a-f]{6}$' THEN
    RETURN NULL;
  END IF;

  v_r := (('x' || substr(v_clean, 2, 2))::bit(8)::integer)::double precision / 255.0;
  v_g := (('x' || substr(v_clean, 4, 2))::bit(8)::integer)::double precision / 255.0;
  v_b := (('x' || substr(v_clean, 6, 2))::bit(8)::integer)::double precision / 255.0;

  v_rl := CASE WHEN v_r <= 0.03928 THEN v_r / 12.92 ELSE power((v_r + 0.055) / 1.055, 2.4) END;
  v_gl := CASE WHEN v_g <= 0.03928 THEN v_g / 12.92 ELSE power((v_g + 0.055) / 1.055, 2.4) END;
  v_bl := CASE WHEN v_b <= 0.03928 THEN v_b / 12.92 ELSE power((v_b + 0.055) / 1.055, 2.4) END;

  RETURN 0.2126 * v_rl + 0.7152 * v_gl + 0.0722 * v_bl;
END;
$$;

CREATE OR REPLACE FUNCTION public.hex_best_on_accent_contrast(p_hex text)
RETURNS double precision
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_lum double precision := public.hex_relative_luminance(p_hex);
  v_vs_white double precision;
  v_vs_black double precision;
BEGIN
  IF v_lum IS NULL THEN
    RETURN 0;
  END IF;
  v_vs_white := (1.0 + 0.05) / (v_lum + 0.05);
  v_vs_black := (v_lum + 0.05) / 0.05;
  RETURN greatest(v_vs_white, v_vs_black);
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. save_look RPC (W20: Skin, kleuren, lettertype, motieven -> venue_settings.look & venues)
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

  v_target_look := lower(btrim(coalesce(nullif(p_look_slug, ''), v_venue.look_slug, 'bistro')));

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

  v_target_accent := upper(btrim(coalesce(nullif(p_accent_color, ''), v_venue.accent_color, '#E07A5F')));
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

-- ---------------------------------------------------------------------------
-- 4. Update venue_public_state(venue_id) to include Look settings & rules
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
  v_look_settings jsonb;
  v_settings jsonb;
  v_checkin jsonb;
  v_hours jsonb;
  v_windows jsonb;
  v_posts jsonb;
  v_products jsonb;
  v_services jsonb;
  v_program jsonb;
  v_crowd_level integer;
  v_crowd_label text;
  v_show_primeurs boolean;
BEGIN
  SELECT * INTO v_venue
  FROM public.venues v
  WHERE v.id = p_venue_id
    AND (v.status = 'published' OR public.is_venue_member(v.id));

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_look
  FROM public.looks l
  WHERE l.slug = coalesce(v_venue.look_slug, 'bistro');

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
      'category', pr.category,
      'base_price_cents', pr.base_price_cents,
      'allergens', pr.allergens,
      'age_restricted', pr.age_restricted,
      'active', pr.active
    )
    ORDER BY pr.sort_order, pr.name
  ), '[]'::jsonb)
  INTO v_products
  FROM (
    SELECT * FROM public.products
    WHERE venue_id = p_venue_id AND active = true
    ORDER BY sort_order, name
    LIMIT 50
  ) pr;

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
      'look_slug', coalesce(v_venue.look_slug, 'bistro'),
      'accent_color', coalesce(v_venue.accent_color, '#E07A5F'),
      'cover_url', v_venue.cover_url,
      'cover_focal_x', coalesce(v_venue.cover_focal_x, 0.5),
      'cover_focal_y', coalesce(v_venue.cover_focal_y, 0.5),
      'tone', coalesce(v_venue.tone, 'normal'),
      'primo_code', btrim(v_venue.primo_code),
      'is_demo', v_venue.is_demo
    ),
    'look', jsonb_build_object(
      'slug', coalesce(v_venue.look_slug, 'bistro'),
      'accent_color', coalesce(v_venue.accent_color, '#E07A5F'),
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
    'booking_windows', v_windows,
    'checkin_settings', coalesce(v_checkin, '{"session_hours":3,"checkin_via_code_paused":false,"table_numbers_enabled":false}'::jsonb),
    'posts', v_posts,
    'products', v_products,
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
      'preorder', coalesce((v_settings ->> 'order_collect_enabled')::boolean, false)
    ),
    'server_time', now()
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.venue_public_state(uuid) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Update admin_update_category to validate look_slug against public.looks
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
  v_look_slug text;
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

  IF p_status = 'live' AND v_existing.status <> 'live' AND v_attention IS NOT NULL AND NOT coalesce(p_attention_verified, false) THEN
    RAISE EXCEPTION 'Attention note must be verified before setting category to live' USING ERRCODE = '22023';
  END IF;

  v_look_slug := lower(btrim(coalesce(nullif(p_look_slug, ''), v_existing.look_slug)));
  IF NOT EXISTS (SELECT 1 FROM public.looks WHERE slug = v_look_slug AND active = true) THEN
    RAISE EXCEPTION 'Invalid Look slug' USING ERRCODE = '22023';
  END IF;

  IF p_tone = 'sober' AND v_look_slug NOT IN ('sereen', 'atelier') THEN
    RAISE EXCEPTION 'Sober categories may only use Sereen or Atelier Look' USING ERRCODE = '22023';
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
    look_slug = v_look_slug,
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
      'attention_verified', v_updated.attention_verified,
      'look_slug', v_updated.look_slug
    )
  );

  RETURN v_updated;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_update_category(uuid, text, text, text, text, boolean, boolean, boolean, text, text, text) TO authenticated;
