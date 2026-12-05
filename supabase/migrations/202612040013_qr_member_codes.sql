-- Phase 03b — QR-motor en scanner: per-venue member_codes table + RLS + privacy-minimal staff scan RPCs (§16.7.19, §16.1)
-- Strictly additive migration (never edits 0001–0012).

-- ---------------------------------------------------------------------------
-- 1. Crockford base32 generator (no look-alikes: 0, O, 1, I, L, U)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_crockford_code(
  p_len integer,
  p_require_letter boolean DEFAULT false
)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_alphabet constant text := '23456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_letters  constant text := 'ABCDEFGHJKMNPQRSTVWXYZ';
  v_bytes bytea;
  v_out text := '';
  v_i integer;
  v_idx integer;
BEGIN
  IF p_len IS NULL OR p_len < 1 OR p_len > 64 THEN
    RAISE EXCEPTION 'Invalid code length' USING ERRCODE = '22023';
  END IF;

  v_bytes := gen_random_bytes(p_len);
  FOR v_i IN 0 .. (p_len - 1) LOOP
    IF p_require_letter AND v_i = 0 THEN
      -- Guarantee at least one letter so 4-char member codes never collide with 4-digit Bestelcodes
      v_idx := (get_byte(v_bytes, v_i) % length(v_letters)) + 1;
      v_out := v_out || substr(v_letters, v_idx, 1);
    ELSE
      v_idx := (get_byte(v_bytes, v_i) % length(v_alphabet)) + 1;
      v_out := v_out || substr(v_alphabet, v_idx, 1);
    END IF;
  END LOOP;

  RETURN v_out;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. member_codes table (one opaque random token + 4-char short_code per member per venue)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE CHECK (length(token) >= 16 AND length(token) <= 48),
  short_code char(4) NOT NULL CHECK (short_code ~ '^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{4}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_member_codes_venue_customer UNIQUE (venue_id, customer_id),
  CONSTRAINT uq_member_codes_venue_short UNIQUE (venue_id, short_code)
);

CREATE INDEX IF NOT EXISTS idx_member_codes_venue ON public.member_codes (venue_id);
CREATE INDEX IF NOT EXISTS idx_member_codes_customer ON public.member_codes (customer_id);

DROP TRIGGER IF EXISTS trg_touch_member_codes_updated_at ON public.member_codes;
CREATE TRIGGER trg_touch_member_codes_updated_at
  BEFORE UPDATE ON public.member_codes
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.member_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_codes FORCE ROW LEVEL SECURITY;

-- Deny-by-default RLS: customer reads ONLY own row; active venue staff reads rows for their venue only.
DROP POLICY IF EXISTS member_codes_select ON public.member_codes;
CREATE POLICY member_codes_select
  ON public.member_codes
  FOR SELECT
  TO authenticated
  USING (
    customer_id = auth.uid()
    OR public.is_venue_member(venue_id)
  );

-- Writes are strictly through SECURITY DEFINER RPCs (no direct client INSERT/UPDATE/DELETE).

-- ---------------------------------------------------------------------------
-- 3. Customer RPC: get_or_create_my_member_code(p_venue_id)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_or_create_my_member_code(
  p_venue_id uuid
)
RETURNS public.member_codes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.member_codes;
  v_token text;
  v_short text;
  v_attempt integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.venues v
    WHERE v.id = p_venue_id
      AND (v.status = 'published' OR public.is_venue_member(v.id))
  ) THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_row
  FROM public.member_codes mc
  WHERE mc.venue_id = p_venue_id
    AND mc.customer_id = v_uid;

  IF FOUND THEN
    RETURN v_row;
  END IF;

  -- Retry loop on rare short_code/token collision inside the transaction
  LOOP
    v_attempt := v_attempt + 1;
    IF v_attempt > 12 THEN
      RAISE EXCEPTION 'Could not generate unique member code' USING ERRCODE = 'P0001';
    END IF;

    v_token := encode(gen_random_bytes(16), 'hex');
    v_short := public.generate_crockford_code(4, true);

    BEGIN
      INSERT INTO public.member_codes (venue_id, customer_id, token, short_code)
      VALUES (p_venue_id, v_uid, v_token, v_short)
      ON CONFLICT (venue_id, customer_id) DO NOTHING
      RETURNING * INTO v_row;

      IF FOUND THEN
        RETURN v_row;
      END IF;

      -- Concurrent request created the row for this (venue_id, customer_id)
      SELECT * INTO v_row
      FROM public.member_codes mc
      WHERE mc.venue_id = p_venue_id
        AND mc.customer_id = v_uid;
      IF FOUND THEN
        RETURN v_row;
      END IF;
    EXCEPTION WHEN unique_violation THEN
      -- Retry with fresh random token/short_code
      CONTINUE;
    END;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_or_create_my_member_code(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Staff RPC: resolve_member_code_for_staff(p_venue_id, p_value)
--    Returns ONLY privacy-minimal member card (§16.7.19): first name, level, stamps.
--    Refuses codes belonging to another venue with OTHER_VENUE.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_member_code_for_staff(
  p_venue_id uuid,
  p_value text
)
RETURNS TABLE (
  venue_id uuid,
  customer_id uuid,
  short_code text,
  first_name text,
  level_name text,
  stamps integer,
  stamps_required integer,
  reward_text text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean text := regexp_replace(btrim(coalesce(p_value, '')), '[\s-]+', '', 'g');
  v_upper text := upper(v_clean);
  v_lower text := lower(v_clean);
  v_mc public.member_codes;
  v_display text;
  v_first text;
  v_stamps integer := 0;
  v_req integer := 10;
  v_reward text := '';
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_venue_member(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF length(v_clean) < 4 THEN
    RAISE EXCEPTION 'CODE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- First look up inside the caller's venue (by full token OR 4-char short_code)
  SELECT * INTO v_mc
  FROM public.member_codes mc
  WHERE mc.venue_id = p_venue_id
    AND (mc.token = v_lower OR mc.token = v_clean OR mc.short_code = v_upper)
  LIMIT 1;

  IF NOT FOUND THEN
    -- Check if this full token belongs to another venue (never leak venue/user info, only OTHER_VENUE error)
    IF length(v_clean) >= 16 AND EXISTS (
      SELECT 1 FROM public.member_codes mc2
      WHERE (mc2.token = v_lower OR mc2.token = v_clean)
        AND mc2.venue_id <> p_venue_id
    ) THEN
      RAISE EXCEPTION 'OTHER_VENUE' USING ERRCODE = '42501';
    END IF;

    RAISE EXCEPTION 'CODE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- Privacy rule (§16.7.19): first name only, never email/phone/surname
  SELECT coalesce(nullif(btrim(p.display_name), ''), 'Klant')
  INTO v_display
  FROM public.profiles p
  WHERE p.id = v_mc.customer_id;

  v_first := split_part(coalesce(v_display, 'Klant'), ' ', 1);

  SELECT coalesce(lc.stamps, 0)
  INTO v_stamps
  FROM public.loyalty_cards lc
  WHERE lc.venue_id = p_venue_id
    AND lc.customer_id = v_mc.customer_id;

  SELECT lp.stamps_required, lp.reward_text
  INTO v_req, v_reward
  FROM public.loyalty_programs lp
  WHERE lp.venue_id = p_venue_id
    AND lp.active = true
  LIMIT 1;

  venue_id := v_mc.venue_id;
  customer_id := v_mc.customer_id;
  short_code := btrim(v_mc.short_code);
  first_name := v_first;
  level_name := CASE
    WHEN coalesce(v_stamps, 0) >= 30 THEN 'Ereklant'
    WHEN coalesce(v_stamps, 0) >= 10 THEN 'Vaste stamgast'
    ELSE 'Stamgast'
  END;
  stamps := coalesce(v_stamps, 0);
  stamps_required := coalesce(v_req, 10);
  reward_text := coalesce(v_reward, '');
  RETURN NEXT;
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_member_code_for_staff(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Staff RPC: scan_member_stamp(p_venue_id, p_customer_id)
--    Gives +1 loyalty stamp at the counter after scanning "Mijn code"
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.scan_member_stamp(
  p_venue_id uuid,
  p_customer_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_new_stamps integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_venue_member(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.member_codes mc
    WHERE mc.venue_id = p_venue_id
      AND mc.customer_id = p_customer_id
  ) THEN
    RAISE EXCEPTION 'CODE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.loyalty_cards (venue_id, customer_id, stamps)
  VALUES (p_venue_id, p_customer_id, 1)
  ON CONFLICT (venue_id, customer_id) DO UPDATE
    SET stamps = public.loyalty_cards.stamps + 1,
        updated_at = now()
  RETURNING stamps INTO v_new_stamps;

  PERFORM public.write_audit_log(
    p_venue_id,
    'scan_member_stamp',
    'loyalty_cards',
    p_customer_id::text,
    jsonb_build_object('stamps', v_new_stamps)
  );

  RETURN v_new_stamps;
END;
$$;

GRANT EXECUTE ON FUNCTION public.scan_member_stamp(uuid, uuid) TO authenticated;
