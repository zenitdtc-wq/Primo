-- Admin Zaken list with Primo-code, owner email & pilot status + new-venue notification support.
-- Strictly additive & idempotent (safe on fresh 0001->latest and re-runs).
-- Migrations are NEVER pushed by CI or agent; Matei runs: npx supabase db push --remote

-- ---------------------------------------------------------------------------
-- 0. Ensure public.require_aal2() exists (used by admin_list_welcome_packs & admin_list_venues)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.require_aal2()
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_aal2() THEN
    RAISE EXCEPTION '2FA (aal2) required' USING ERRCODE = '42501';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 1. Pilot status column on public.venues
-- ---------------------------------------------------------------------------
ALTER TABLE public.venues
  ADD COLUMN IF NOT EXISTS pilot_status text NOT NULL DEFAULT 'pilot';

ALTER TABLE public.venues
  DROP CONSTRAINT IF EXISTS chk_venues_pilot_status;

ALTER TABLE public.venues
  ADD CONSTRAINT chk_venues_pilot_status CHECK (
    pilot_status IN ('pilot', 'active', 'paused', 'demo')
  );

UPDATE public.venues
SET pilot_status = 'demo'
WHERE is_demo = true AND pilot_status = 'pilot';

-- ---------------------------------------------------------------------------
-- 2. Platform-admin RPC: admin_list_venues()
--    Strictly restricted to platform admin + 2FA (aal2). Never readable by venue owners/staff.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_venues()
RETURNS TABLE (
  venue_id uuid,
  venue_name text,
  slug text,
  sector_name_nl text,
  sector_name_en text,
  sector_slug text,
  primo_code text,
  accent_color text,
  owner_email text,
  created_at timestamptz,
  status text,
  pilot_status text,
  plan text,
  is_demo boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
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
    coalesce(c.name_nl, v.business_type, '') AS sector_name_nl,
    coalesce(nullif(btrim(c.name_en), ''), c.name_nl, v.business_type, '') AS sector_name_en,
    coalesce(c.slug, v.business_type, '') AS sector_slug,
    btrim(v.primo_code)::text AS primo_code,
    coalesce(v.accent_color, '#E07A5F') AS accent_color,
    coalesce(
      (
        SELECT u.email::text
        FROM public.venue_staff vs
        JOIN auth.users u ON u.id = vs.user_id
        WHERE vs.venue_id = v.id
          AND vs.role = 'owner'
          AND vs.active = true
        ORDER BY vs.created_at ASC
        LIMIT 1
      ),
      coalesce(v.email, '')
    ) AS owner_email,
    v.created_at,
    v.status,
    v.pilot_status,
    v.plan,
    v.is_demo
  FROM public.venues v
  LEFT JOIN public.categories c ON c.id = v.category_id
  ORDER BY v.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_venues() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_list_venues() FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_list_venues() TO authenticated;
