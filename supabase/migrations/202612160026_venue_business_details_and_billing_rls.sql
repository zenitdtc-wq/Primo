-- P13 — Zaakgegevens bij aanmaken: KBO BE-prefix fix + canonieke normalisatie,
-- private venue_billing tabel met strikte owner/admin RLS (+ aal2 bij wijzigingen),
-- uitgebreide create_venue_onboarding(), Studio RPCs en admin_list_venues() KBO-kolom.
-- Strictly additive & idempotent (safe on fresh 0001->latest and re-runs).
-- Migrations are NEVER pushed by CI or agent; Matei runs: npx supabase db push --remote

-- ---------------------------------------------------------------------------
-- 1. Canonical KBO normalization + BE-prefix aware modulo-97 validation (§7.8)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_kbo(p_kbo text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  cleaned text;
  digits text;
BEGIN
  IF p_kbo IS NULL THEN
    RETURN NULL;
  END IF;

  cleaned := btrim(p_kbo);
  IF cleaned = '' THEN
    RETURN NULL;
  END IF;

  -- Strip optional leading BE prefix (case-insensitive) and separators
  digits := regexp_replace(cleaned, '^BE', '', 'i');
  digits := regexp_replace(digits, '[.\s-]', '', 'g');

  IF digits ~ '^[01][0-9]{9}$' THEN
    RETURN substring(digits FROM 1 FOR 4) || '.' ||
           substring(digits FROM 5 FOR 3) || '.' ||
           substring(digits FROM 8 FOR 3);
  END IF;

  -- Return trimmed input so CHECK constraints reject invalid values cleanly
  RETURN cleaned;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_valid_kbo(p_kbo text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  digits text;
  prefix_num bigint;
  check_digits int;
  expected int;
BEGIN
  IF p_kbo IS NULL THEN
    RETURN false;
  END IF;

  digits := regexp_replace(btrim(p_kbo), '^BE', '', 'i');
  digits := regexp_replace(digits, '[.\s-]', '', 'g');
  IF digits !~ '^[01][0-9]{9}$' THEN
    RETURN false;
  END IF;

  prefix_num := substring(digits FROM 1 FOR 8)::bigint;
  check_digits := substring(digits FROM 9 FOR 2)::int;
  expected := 97 - (prefix_num % 97)::int;

  RETURN check_digits = expected;
END;
$$;

-- Normalize all existing venue KBO numbers to one canonical format (0xxx.xxx.xxx)
-- and verify every existing row remains valid after the migration.
UPDATE public.venues
SET kbo_number = public.normalize_kbo(kbo_number)
WHERE kbo_number IS NOT NULL
  AND kbo_number IS DISTINCT FROM public.normalize_kbo(kbo_number);

DO $$
DECLARE
  v_invalid_count integer;
BEGIN
  SELECT count(*) INTO v_invalid_count
  FROM public.venues
  WHERE kbo_number IS NOT NULL
    AND NOT public.is_valid_kbo(kbo_number);

  IF v_invalid_count > 0 THEN
    RAISE EXCEPTION 'Found % invalid existing venues.kbo_number rows after KBO normalization', v_invalid_count;
  END IF;
END $$;

-- Enforce canonical KBO formatting on every INSERT/UPDATE into public.venues
CREATE OR REPLACE FUNCTION public.normalize_venue_kbo_trigger()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.kbo_number IS NOT NULL THEN
    NEW.kbo_number := public.normalize_kbo(NEW.kbo_number);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_venues_normalize_kbo ON public.venues;
CREATE TRIGGER trg_venues_normalize_kbo
  BEFORE INSERT OR UPDATE OF kbo_number ON public.venues
  FOR EACH ROW EXECUTE FUNCTION public.normalize_venue_kbo_trigger();

-- ---------------------------------------------------------------------------
-- 2. Belgian phone validation helper (mobile 04xx 10 digits or landline 0x 9 digits)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_valid_belgian_phone(p_phone text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  cleaned text;
  local_num text;
BEGIN
  IF p_phone IS NULL OR btrim(p_phone) = '' THEN
    RETURN true;
  END IF;

  cleaned := regexp_replace(btrim(p_phone), '[\s.\-/()]', '', 'g');

  IF cleaned ~ '^\+32[0-9]+$' THEN
    local_num := '0' || substring(cleaned FROM 4);
  ELSIF cleaned ~ '^0032[0-9]+$' THEN
    local_num := '0' || substring(cleaned FROM 5);
  ELSIF cleaned ~ '^0[0-9]+$' THEN
    local_num := cleaned;
  ELSE
    RETURN false;
  END IF;

  -- Belgian mobile (04xx xx xx xx = 10 digits) or landline (0x xxx xx xx = 9 digits)
  RETURN local_num ~ '^04[0-9]{8}$' OR local_num ~ '^0[1-9][0-9]{7}$';
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Private 1:1 table public.venue_billing — strict owner/admin RLS
--    Separate from public.venues so customers, anon, staff & viewer NEVER read billing fields.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.venue_billing (
  venue_id uuid PRIMARY KEY REFERENCES public.venues(id) ON DELETE CASCADE,
  contact_email text,
  billing_email text,
  legal_name text,
  billing_address text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_touch_venue_billing_updated_at ON public.venue_billing;
CREATE TRIGGER trg_touch_venue_billing_updated_at
  BEFORE UPDATE ON public.venue_billing
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.venue_billing ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_billing FORCE ROW LEVEL SECURITY;

-- Only active venue owner or platform admin (with aal2) may read billing data.
-- Manager/staff/viewer/anon get 0 rows.
DROP POLICY IF EXISTS venue_billing_select_owner_or_admin ON public.venue_billing;
CREATE POLICY venue_billing_select_owner_or_admin
  ON public.venue_billing
  FOR SELECT
  TO authenticated
  USING (public.is_venue_owner(venue_id) OR public.is_platform_admin());

-- Direct writes to venue_billing require active venue owner + 2FA (aal2) or platform admin.
-- Initial creation during onboarding happens inside SECURITY DEFINER create_venue_onboarding().
DROP POLICY IF EXISTS venue_billing_insert_owner_aal2 ON public.venue_billing;
CREATE POLICY venue_billing_insert_owner_aal2
  ON public.venue_billing
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_venue_owner_aal2(venue_id) OR public.is_platform_admin());

DROP POLICY IF EXISTS venue_billing_update_owner_aal2 ON public.venue_billing;
CREATE POLICY venue_billing_update_owner_aal2
  ON public.venue_billing
  FOR UPDATE
  TO authenticated
  USING (public.is_venue_owner_aal2(venue_id) OR public.is_platform_admin())
  WITH CHECK (public.is_venue_owner_aal2(venue_id) OR public.is_platform_admin());

-- Backfill private contact_email from primary owner's login email for existing venues (never into public venues.email)
INSERT INTO public.venue_billing (venue_id, contact_email)
SELECT
  v.id,
  (
    SELECT u.email::text
    FROM public.venue_staff vs
    JOIN auth.users u ON u.id = vs.user_id
    WHERE vs.venue_id = v.id
      AND vs.role = 'owner'
      AND vs.active = true
    ORDER BY vs.created_at ASC
    LIMIT 1
  )
FROM public.venues v
WHERE NOT EXISTS (
  SELECT 1 FROM public.venue_billing vb WHERE vb.venue_id = v.id
)
ON CONFLICT (venue_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. Upgraded create_venue_onboarding(): stores public contact fields on venues
--    and private Primo/billing fields in venue_billing; schedules day 21/27/30 KBO reminders
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.create_venue_onboarding(uuid, text, text, text, boolean, text, text);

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
        v_cat.look_slug,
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
-- 5. Studio RPCs: get_venue_business_details() & update_venue_business_details()
--    - Staff/viewer NEVER receive venue_billing fields (always NULL).
--    - Changing KBO or any venue_billing field strictly requires owner + aal2 (2FA).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_venue_business_details(p_venue_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_billing public.venue_billing;
  v_can_view_billing boolean;
  v_fallback_email text;
BEGIN
  IF NOT (public.is_venue_member(p_venue_id) OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  v_can_view_billing := public.is_venue_owner(p_venue_id) OR public.is_platform_admin();

  IF v_can_view_billing THEN
    SELECT * INTO v_billing FROM public.venue_billing WHERE venue_id = p_venue_id;
    IF v_billing.contact_email IS NULL THEN
      SELECT nullif(lower(btrim(coalesce(u.email, ''))), '')
      INTO v_fallback_email
      FROM auth.users u
      WHERE u.id = auth.uid();
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'venue_id', v_venue.id,
    'public_email', v_venue.email,
    'phone', v_venue.phone,
    'whatsapp', v_venue.whatsapp,
    'address', v_venue.address,
    'postcode', v_venue.postcode,
    'city', v_venue.city,
    'kbo_number', v_venue.kbo_number,
    'kbo_status', v_venue.kbo_status,
    'pilot_status', v_venue.pilot_status,
    'plan', v_venue.plan,
    'is_demo', v_venue.is_demo,
    'created_at', v_venue.created_at,
    'can_view_billing', v_can_view_billing,
    'primo_email', CASE WHEN v_can_view_billing THEN coalesce(v_billing.contact_email, v_fallback_email) ELSE NULL END,
    'billing_email', CASE WHEN v_can_view_billing THEN v_billing.billing_email ELSE NULL END,
    'legal_name', CASE WHEN v_can_view_billing THEN v_billing.legal_name ELSE NULL END,
    'billing_address', CASE WHEN v_can_view_billing THEN v_billing.billing_address ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_venue_business_details(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_venue_business_details(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_venue_business_details(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_venue_business_details(
  p_venue_id uuid,
  p_public_email text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_whatsapp text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_postcode text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_kbo_number text DEFAULT NULL,
  p_primo_email text DEFAULT NULL,
  p_billing_email text DEFAULT NULL,
  p_legal_name text DEFAULT NULL,
  p_billing_address text DEFAULT NULL,
  p_update_billing boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_billing public.venue_billing;
  v_public_email text := nullif(lower(btrim(coalesce(p_public_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_whatsapp text := nullif(btrim(coalesce(p_whatsapp, '')), '');
  v_address text := nullif(btrim(coalesce(p_address, '')), '');
  v_postcode text := nullif(btrim(coalesce(p_postcode, '')), '');
  v_city text := nullif(btrim(coalesce(p_city, '')), '');
  v_new_kbo text := public.normalize_kbo(p_kbo_number);
  v_primo_email text := nullif(lower(btrim(coalesce(p_primo_email, ''))), '');
  v_billing_email text := nullif(lower(btrim(coalesce(p_billing_email, ''))), '');
  v_legal_name text := nullif(btrim(coalesce(p_legal_name, '')), '');
  v_billing_address text := nullif(btrim(coalesce(p_billing_address, '')), '');
  v_kbo_changed boolean := false;
  v_billing_changed boolean := false;
  v_final_kbo text;
BEGIN
  IF NOT (public.is_venue_owner(p_venue_id) OR public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_billing FROM public.venue_billing WHERE venue_id = p_venue_id;

  IF p_update_billing THEN
    v_kbo_changed := v_new_kbo IS DISTINCT FROM v_venue.kbo_number;
    v_billing_changed :=
      v_primo_email IS DISTINCT FROM v_billing.contact_email
      OR v_billing_email IS DISTINCT FROM v_billing.billing_email
      OR v_legal_name IS DISTINCT FROM v_billing.legal_name
      OR v_billing_address IS DISTINCT FROM v_billing.billing_address;
  END IF;

  -- Strictly enforce owner + 2FA (aal2) whenever KBO or venue_billing is modified
  IF v_kbo_changed OR v_billing_changed THEN
    IF NOT (public.is_venue_owner_aal2(p_venue_id) OR public.is_platform_admin()) THEN
      RAISE EXCEPTION 'Owner with 2FA (aal2) required' USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Validate formats
  IF v_public_email IS NOT NULL AND v_public_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Invalid public email' USING ERRCODE = '22023';
  END IF;

  IF NOT public.is_valid_belgian_phone(v_phone) THEN
    RAISE EXCEPTION 'Invalid Belgian phone number' USING ERRCODE = '22023';
  END IF;

  IF NOT public.is_valid_belgian_phone(v_whatsapp) THEN
    RAISE EXCEPTION 'Invalid Belgian WhatsApp number' USING ERRCODE = '22023';
  END IF;

  IF p_update_billing THEN
    IF v_new_kbo IS NOT NULL AND NOT public.is_valid_kbo(v_new_kbo) THEN
      RAISE EXCEPTION 'Invalid KBO number' USING ERRCODE = '22023';
    END IF;

    IF v_primo_email IS NOT NULL AND v_primo_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
      RAISE EXCEPTION 'Invalid Primo contact email' USING ERRCODE = '22023';
    END IF;

    IF v_billing_email IS NOT NULL AND v_billing_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
      RAISE EXCEPTION 'Invalid billing email' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_final_kbo := CASE WHEN p_update_billing THEN v_new_kbo ELSE v_venue.kbo_number END;

  UPDATE public.venues
  SET
    email = v_public_email,
    phone = v_phone,
    whatsapp = v_whatsapp,
    address = v_address,
    postcode = v_postcode,
    city = coalesce(v_city, v_venue.city),
    kbo_number = v_final_kbo,
    kbo_status = CASE WHEN v_kbo_changed THEN 'unverified' ELSE v_venue.kbo_status END
  WHERE id = p_venue_id;

  IF p_update_billing AND (v_billing_changed OR v_billing.venue_id IS NULL) THEN
    INSERT INTO public.venue_billing (
      venue_id,
      contact_email,
      billing_email,
      legal_name,
      billing_address
    )
    VALUES (
      p_venue_id,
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
  END IF;

  -- Cancel unsent KBO trial reminders once a valid KBO number is stored
  IF v_final_kbo IS NOT NULL THEN
    DELETE FROM public.notifications
    WHERE venue_id = p_venue_id
      AND template = 'trial.kbo_reminder'
      AND status = 'queued';
  END IF;

  PERFORM public.write_audit_log(
    p_venue_id,
    'update_venue_business_details',
    'venues',
    p_venue_id::text,
    jsonb_build_object(
      'kbo_changed', v_kbo_changed,
      'billing_changed', v_billing_changed,
      'kbo_filled', (v_final_kbo IS NOT NULL)
    )
  );

  RETURN public.get_venue_business_details(p_venue_id);
END;
$$;

REVOKE ALL ON FUNCTION public.update_venue_business_details(
  uuid, text, text, text, text, text, text, text, text, text, text, text, boolean
) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_venue_business_details(
  uuid, text, text, text, text, text, text, text, text, text, text, text, boolean
) FROM anon;
GRANT EXECUTE ON FUNCTION public.update_venue_business_details(
  uuid, text, text, text, text, text, text, text, text, text, text, text, boolean
) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Admin venues list (P06 + P13): include kbo_filled & kbo_status columns
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.admin_list_venues();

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
  is_demo boolean,
  kbo_filled boolean,
  kbo_status text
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
    coalesce(btrim(v.primo_code), '')::text AS primo_code,
    coalesce(v.accent_color, '#E07A5F') AS accent_color,
    coalesce(
      nullif(btrim(vb.contact_email), ''),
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
    v.is_demo,
    (v.kbo_number IS NOT NULL AND btrim(v.kbo_number) <> '') AS kbo_filled,
    v.kbo_status
  FROM public.venues v
  LEFT JOIN public.categories c ON c.id = v.category_id
  LEFT JOIN public.venue_billing vb ON vb.venue_id = v.id
  ORDER BY v.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_venues() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_list_venues() FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_list_venues() TO authenticated;
