-- Phase 03c — Primo-code van de zaak en welkomstpakket (§16.7.22, §16.7.18, §16.7.21)
-- Strictly additive migration (never edits 0001–0013).

-- ---------------------------------------------------------------------------
-- 1. Reserved Primo-codes table (deleted venues keep their code reserved forever)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reserved_primo_codes (
  code char(6) PRIMARY KEY CHECK (code ~ '^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$'),
  original_venue_id uuid NULL,
  original_venue_name text NOT NULL DEFAULT '',
  reserved_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.reserved_primo_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reserved_primo_codes FORCE ROW LEVEL SECURITY;

-- Deny-by-default: only platform admin (aal2) may inspect reserved codes directly;
-- public /q/:code lookups go strictly through resolve_primo_code() which returns only 'inactive'.
DROP POLICY IF EXISTS reserved_primo_codes_admin_select ON public.reserved_primo_codes;
CREATE POLICY reserved_primo_codes_admin_select
  ON public.reserved_primo_codes
  FOR SELECT
  TO authenticated
  USING (public.is_platform_admin());

-- ---------------------------------------------------------------------------
-- 2. Unique random 6-char Crockford base32 allocator with collision retry
--    Alphabet excludes look-alikes: 0, O, 1, I, L, U
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.allocate_unique_primo_code(
  p_forced_first_candidate text DEFAULT NULL
)
RETURNS char(6)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_candidate text;
  v_attempt integer := 0;
BEGIN
  LOOP
    v_attempt := v_attempt + 1;
    IF v_attempt > 32 THEN
      RAISE EXCEPTION 'Could not allocate unique Primo-code after retries' USING ERRCODE = 'P0001';
    END IF;

    IF v_attempt = 1 AND p_forced_first_candidate IS NOT NULL AND p_forced_first_candidate ~ '^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$' THEN
      v_candidate := p_forced_first_candidate;
    ELSE
      v_candidate := public.generate_crockford_code(6, false);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.venues v WHERE v.primo_code = v_candidate)
       AND NOT EXISTS (SELECT 1 FROM public.reserved_primo_codes r WHERE r.code = v_candidate)
    THEN
      RETURN v_candidate::char(6);
    END IF;
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. venues.primo_code char(6) unique not null + backfill + immutability & reserve triggers
-- ---------------------------------------------------------------------------
ALTER TABLE public.venues
  ADD COLUMN IF NOT EXISTS primo_code char(6);

-- Backfill any existing venues that do not have a primo_code yet
DO $$
DECLARE
  v_rec record;
BEGIN
  FOR v_rec IN SELECT id FROM public.venues WHERE primo_code IS NULL LOOP
    UPDATE public.venues
    SET primo_code = public.allocate_unique_primo_code()
    WHERE id = v_rec.id;
  END LOOP;
END;
$$;

ALTER TABLE public.venues
  ALTER COLUMN primo_code SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'venues_primo_code_format_chk'
      AND conrelid = 'public.venues'::regclass
  ) THEN
    ALTER TABLE public.venues
      ADD CONSTRAINT venues_primo_code_format_chk
      CHECK (primo_code ~ '^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'venues_primo_code_unique'
      AND conrelid = 'public.venues'::regclass
  ) THEN
    ALTER TABLE public.venues
      ADD CONSTRAINT venues_primo_code_unique UNIQUE (primo_code);
  END IF;
END;
$$;

-- Assign unique Primo-code automatically on INSERT when omitted, and block reuse of reserved codes
CREATE OR REPLACE FUNCTION public.assign_venue_primo_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
  IF NEW.primo_code IS NULL OR btrim(NEW.primo_code) = '' THEN
    NEW.primo_code := public.allocate_unique_primo_code();
  ELSE
    NEW.primo_code := upper(btrim(NEW.primo_code))::char(6);
    IF EXISTS (SELECT 1 FROM public.reserved_primo_codes r WHERE r.code = NEW.primo_code) THEN
      RAISE EXCEPTION 'PRIMO_CODE_RESERVED' USING ERRCODE = '23505';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_venues_assign_primo_code ON public.venues;
CREATE TRIGGER trg_venues_assign_primo_code
  BEFORE INSERT ON public.venues
  FOR EACH ROW EXECUTE FUNCTION public.assign_venue_primo_code();

-- Immutability guard: venues.primo_code can NEVER change once created (§16.7.22)
CREATE OR REPLACE FUNCTION public.enforce_immutable_venue_primo_code()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.primo_code IS DISTINCT FROM OLD.primo_code THEN
    RAISE EXCEPTION 'PRIMO_CODE_IMMUTABLE' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_venues_immutable_primo_code ON public.venues;
CREATE TRIGGER trg_venues_immutable_primo_code
  BEFORE UPDATE ON public.venues
  FOR EACH ROW EXECUTE FUNCTION public.enforce_immutable_venue_primo_code();

-- Reserve code permanently when a venue is deleted so it is never reused
CREATE OR REPLACE FUNCTION public.reserve_deleted_venue_primo_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.reserved_primo_codes (code, original_venue_id, original_venue_name)
  VALUES (OLD.primo_code, OLD.id, coalesce(OLD.name, ''))
  ON CONFLICT (code) DO NOTHING;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_venues_reserve_primo_code ON public.venues;
CREATE TRIGGER trg_venues_reserve_primo_code
  AFTER DELETE ON public.venues
  FOR EACH ROW EXECUTE FUNCTION public.reserve_deleted_venue_primo_code();

-- ---------------------------------------------------------------------------
-- 4. welcome_packs table + checkin settings + cookieless primo_code_scans
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.welcome_packs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL UNIQUE REFERENCES public.venues(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'ordered', 'ready', 'delivered')),
  delivery_method text NULL CHECK (delivery_method IS NULL OR delivery_method IN ('hand', 'post')),
  delivered_at timestamptz NULL,
  reorder_requested_at timestamptz NULL,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_welcome_packs_status ON public.welcome_packs (status, created_at DESC);

DROP TRIGGER IF EXISTS trg_touch_welcome_packs_updated_at ON public.welcome_packs;
CREATE TRIGGER trg_touch_welcome_packs_updated_at
  BEFORE UPDATE ON public.welcome_packs
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.welcome_packs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.welcome_packs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS welcome_packs_select ON public.welcome_packs;
CREATE POLICY welcome_packs_select
  ON public.welcome_packs
  FOR SELECT
  TO authenticated
  USING (
    public.is_venue_member(venue_id)
    OR public.is_platform_admin()
  );

-- Auto-create a 'todo' welcome_pack whenever a new venue is inserted + backfill existing venues
CREATE OR REPLACE FUNCTION public.ensure_venue_welcome_pack()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.welcome_packs (venue_id, status)
  VALUES (NEW.id, 'todo')
  ON CONFLICT (venue_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_venues_create_welcome_pack ON public.venues;
CREATE TRIGGER trg_venues_create_welcome_pack
  AFTER INSERT ON public.venues
  FOR EACH ROW EXECUTE FUNCTION public.ensure_venue_welcome_pack();

INSERT INTO public.welcome_packs (venue_id, status)
SELECT v.id, 'todo'
FROM public.venues v
ON CONFLICT (venue_id) DO NOTHING;

-- Check-in settings on venue_settings (session_hours: 2/3/4, table_numbers_enabled, checkin_via_code_paused)
ALTER TABLE public.venue_settings
  ADD COLUMN IF NOT EXISTS checkin jsonb NOT NULL DEFAULT '{"session_hours":3,"checkin_via_code_paused":false,"table_numbers_enabled":false}'::jsonb;

-- Cookieless source counts per QR item (?via=raam|toog|tafel|flyer|kaart|pakket|affiche|wa|direct)
CREATE TABLE IF NOT EXISTS public.primo_code_scans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  via text NOT NULL DEFAULT 'direct' CHECK (via IN ('raam', 'toog', 'tafel', 'flyer', 'kaart', 'pakket', 'affiche', 'wa', 'direct')),
  scanned_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_primo_code_scans_venue_at ON public.primo_code_scans (venue_id, scanned_at DESC);

ALTER TABLE public.primo_code_scans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.primo_code_scans FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS primo_code_scans_select ON public.primo_code_scans;
CREATE POLICY primo_code_scans_select
  ON public.primo_code_scans
  FOR SELECT
  TO authenticated
  USING (public.is_venue_member(venue_id) OR public.is_platform_admin());

-- ---------------------------------------------------------------------------
-- 5. Upgraded create_venue_onboarding(): creates venue + unique primo_code + welcome_pack in one tx
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_venue_onboarding(
  p_category_id uuid,
  p_name text,
  p_city text,
  p_kbo_number text DEFAULT NULL,
  p_is_starter boolean DEFAULT false,
  p_licence_note text DEFAULT NULL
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
        primo_code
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
        v_code
      )
      RETURNING * INTO v_venue;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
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
    'primo_code', v_venue.primo_code,
    'business_type', v_venue.business_type,
    'status', v_venue.status
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_venue_onboarding(uuid, text, text, text, boolean, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Public RPC: resolve_primo_code(p_code, p_via) — powers /q/:code
-- ---------------------------------------------------------------------------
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
    'look_slug', coalesce(v_venue.look_slug, 'bistro'),
    'accent_color', coalesce(v_venue.accent_color, '#E07A5F'),
    'primo_code', v_venue.primo_code,
    'is_demo', v_venue.is_demo,
    'session_hours', coalesce((v_checkin ->> 'session_hours')::integer, 3),
    'checkin_via_code_paused', coalesce((v_checkin ->> 'checkin_via_code_paused')::boolean, false),
    'is_following', v_is_following
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_primo_code(text, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. Owner RPCs: save_venue_checkin_settings & request_welcome_pack_reorder
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_venue_checkin_settings(
  p_venue_id uuid,
  p_session_hours integer DEFAULT 3,
  p_table_numbers_enabled boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_hours integer := coalesce(p_session_hours, 3);
  v_next jsonb;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF v_hours NOT IN (2, 3, 4) THEN
    RAISE EXCEPTION 'session_hours must be 2, 3, or 4' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.venue_settings (venue_id, checkin)
  VALUES (
    p_venue_id,
    jsonb_build_object(
      'session_hours', v_hours,
      'table_numbers_enabled', coalesce(p_table_numbers_enabled, false),
      'checkin_via_code_paused', false
    )
  )
  ON CONFLICT (venue_id) DO UPDATE
    SET checkin = coalesce(public.venue_settings.checkin, '{}'::jsonb) || jsonb_build_object(
      'session_hours', v_hours,
      'table_numbers_enabled', coalesce(p_table_numbers_enabled, false)
    ),
    updated_at = now()
  RETURNING checkin INTO v_next;

  PERFORM public.write_audit_log(
    p_venue_id,
    'save_venue_checkin_settings',
    'venue_settings',
    p_venue_id::text,
    v_next
  );

  RETURN v_next;
END;
$$;

CREATE OR REPLACE FUNCTION public.request_welcome_pack_reorder(
  p_venue_id uuid
)
RETURNS public.welcome_packs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.welcome_packs;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.welcome_packs (venue_id, status, reorder_requested_at)
  VALUES (p_venue_id, 'todo', now())
  ON CONFLICT (venue_id) DO UPDATE
    SET reorder_requested_at = now(),
        updated_at = now()
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(
    p_venue_id,
    'request_welcome_pack_reorder',
    'welcome_packs',
    v_row.id::text,
    jsonb_build_object('status', v_row.status)
  );

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_venue_checkin_settings(uuid, integer, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_welcome_pack_reorder(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 8. Admin RPCs (platform admin + aal2): Welkomstpakketten list & status flow
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_welcome_packs()
RETURNS TABLE (
  venue_id uuid,
  venue_name text,
  slug text,
  primo_code text,
  look_slug text,
  accent_color text,
  address text,
  postcode text,
  city text,
  venue_created_at timestamptz,
  status text,
  delivery_method text,
  delivered_at timestamptz,
  reorder_requested_at timestamptz,
  notes text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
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
    btrim(v.primo_code)::text AS primo_code,
    coalesce(v.look_slug, 'bistro') AS look_slug,
    coalesce(v.accent_color, '#E07A5F') AS accent_color,
    coalesce(v.address, '') AS address,
    coalesce(v.postcode, '') AS postcode,
    coalesce(v.city, '') AS city,
    v.created_at AS venue_created_at,
    coalesce(wp.status, 'todo') AS status,
    wp.delivery_method,
    wp.delivered_at,
    wp.reorder_requested_at,
    coalesce(wp.notes, '') AS notes
  FROM public.venues v
  LEFT JOIN public.welcome_packs wp ON wp.venue_id = v.id
  ORDER BY
    CASE coalesce(wp.status, 'todo')
      WHEN 'todo' THEN 1
      WHEN 'ordered' THEN 2
      WHEN 'ready' THEN 3
      ELSE 4
    END,
    v.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_welcome_pack(
  p_venue_id uuid,
  p_status text,
  p_delivery_method text DEFAULT NULL,
  p_delivered_at timestamptz DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.welcome_packs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.welcome_packs;
  v_method text := nullif(btrim(coalesce(p_delivery_method, '')), '');
  v_delivered timestamptz := p_delivered_at;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  PERFORM public.require_aal2();

  IF p_status NOT IN ('todo', 'ordered', 'ready', 'delivered') THEN
    RAISE EXCEPTION 'Invalid welcome pack status' USING ERRCODE = '22023';
  END IF;

  IF v_method IS NOT NULL AND v_method NOT IN ('hand', 'post') THEN
    RAISE EXCEPTION 'Invalid delivery method' USING ERRCODE = '22023';
  END IF;

  IF p_status = 'delivered' AND v_delivered IS NULL THEN
    v_delivered := now();
  END IF;

  INSERT INTO public.welcome_packs (venue_id, status, delivery_method, delivered_at, notes)
  VALUES (p_venue_id, p_status, v_method, v_delivered, coalesce(p_notes, ''))
  ON CONFLICT (venue_id) DO UPDATE
    SET status = EXCLUDED.status,
        delivery_method = coalesce(EXCLUDED.delivery_method, public.welcome_packs.delivery_method),
        delivered_at = CASE WHEN EXCLUDED.status = 'delivered' THEN coalesce(EXCLUDED.delivered_at, now()) ELSE EXCLUDED.delivered_at END,
        notes = CASE WHEN p_notes IS NOT NULL THEN p_notes ELSE public.welcome_packs.notes END,
        updated_at = now()
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(
    p_venue_id,
    'admin_update_welcome_pack',
    'welcome_packs',
    v_row.id::text,
    jsonb_build_object(
      'status', v_row.status,
      'delivery_method', v_row.delivery_method,
      'delivered_at', v_row.delivered_at
    )
  );

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_list_welcome_packs() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_welcome_pack(uuid, text, text, timestamptz, text) TO authenticated;
