-- P14 — Klanten zonder login (gastflows). prompts/sessie15/P14_gastflows_zonder_login.md
-- Beslissingen Matei 18 dec 2026:
--   * Gastreservatie (tafel/afspraak): naam + e-mail verplicht, telefoon optioneel, geen code; strikte limieten.
--   * Gastbestelling vooraf: alleen na een 6-cijferige e-mailcode (geen account); max. 1 open gastbestelling per
--     e-mail per zaak; maximumbedrag instelbaar door de zaak (standaard €50); de zaak kan gastbestellingen vooraf
--     uitzetten; een no-show blokkeert dat e-mailadres voor die zaak (90 dagen).
--   * Bestelcode aan de toog (zonder aankomstuur) zonder gegevens.
--   * Geheime link per reservatie/bestelling: 128-bit willekeurig, alleen de sha256-hash bewaard, geldig tot de
--     reservatie-/afhaaltijd + 1 dag (nooit langer dan de bewaartermijn van 90 dagen).
--   * Gast → account: alleen op e-mail, nadat de gebruiker dat e-mailadres met de code bevestigde.
--   * Limieten per e-mail, per zaak en per IP-hash (Turnstile na de pilots).
--   * Bewaartermijn: 90 dagen na de reservatie-/afhaaldatum → anonimiseren (dagelijkse pg_cron-job).
--   * Mails: wachtrij public.notifications → pg_cron (elke minuut) → Edge Function notify-dispatch → Resend.
--     Max. 5 pogingen, idempotent (claim met SKIP LOCKED + Idempotency-Key), geheimen na verzending gewist.
-- Herdefinities (volledige kopie, per functie een diff in docs/migrations/0031_p14_function_diffs.md):
--   create_booking (0030), reschedule_booking (0030), create_order (0030), create_order_code (0030),
--   notify_booking_status_change (0010), notify_order_status_change (0022), render_order_notification (0022),
--   get_effective_ordering_settings (0022), save_venue_ordering_settings (0022).

-- ---------------------------------------------------------------------------
-- 0. Extensies (pg_cron + pg_net voor de mailwachtrij en de bewaartermijn-job)
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- ---------------------------------------------------------------------------
-- 1. Gastkolommen op bookings en orders
-- ---------------------------------------------------------------------------
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS guest_email text,
  ADD COLUMN IF NOT EXISTS guest_phone text,
  ADD COLUMN IF NOT EXISTS guest_locale text,
  ADD COLUMN IF NOT EXISTS guest_token_hash text,
  ADD COLUMN IF NOT EXISTS guest_token_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS guest_news_opt_in boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS guest_anonymised_at timestamptz;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS guest_email text,
  ADD COLUMN IF NOT EXISTS guest_phone text,
  ADD COLUMN IF NOT EXISTS guest_locale text,
  ADD COLUMN IF NOT EXISTS guest_token_hash text,
  ADD COLUMN IF NOT EXISTS guest_token_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS guest_news_opt_in boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS guest_anonymised_at timestamptz;

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS chk_bookings_guest_fields,
  ADD CONSTRAINT chk_bookings_guest_fields CHECK (
    (guest_email IS NULL OR char_length(guest_email) <= 254)
    AND (guest_phone IS NULL OR char_length(guest_phone) <= 20)
    AND (guest_locale IS NULL OR guest_locale IN ('nl-BE', 'en'))
    AND (guest_token_hash IS NULL OR char_length(guest_token_hash) = 64)
  );

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS chk_orders_guest_fields,
  ADD CONSTRAINT chk_orders_guest_fields CHECK (
    (guest_email IS NULL OR char_length(guest_email) <= 254)
    AND (guest_phone IS NULL OR char_length(guest_phone) <= 20)
    AND (guest_locale IS NULL OR guest_locale IN ('nl-BE', 'en'))
    AND (guest_token_hash IS NULL OR char_length(guest_token_hash) = 64)
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_guest_token_hash
  ON public.bookings (guest_token_hash) WHERE guest_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bookings_guest_email
  ON public.bookings (venue_id, lower(guest_email)) WHERE guest_email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bookings_guest_phone
  ON public.bookings (venue_id, guest_phone) WHERE guest_phone IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_guest_token_hash
  ON public.orders (guest_token_hash) WHERE guest_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_guest_email
  ON public.orders (venue_id, lower(guest_email)) WHERE guest_email IS NOT NULL;

-- Bestelcode zonder account: order_codes.customer_id mag leeg zijn (policy order_codes_select_own blijft
-- customer_id = auth.uid(), dus een lege waarde is voor niemand leesbaar behalve de zaak).
ALTER TABLE public.order_codes ALTER COLUMN customer_id DROP NOT NULL;

-- Niet afgehaald (no-show) voor bestellingen; de zaak zet dit via update_order_status.
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS chk_orders_status;
ALTER TABLE public.orders
  ADD CONSTRAINT chk_orders_status CHECK (
    status IN (
      'draft', 'placed', 'accepted', 'making', 'preparing', 'ready',
      'out_for_delivery', 'picked_up', 'completed',
      'rejected', 'cancelled', 'no_show'
    )
  );

-- ---------------------------------------------------------------------------
-- 2. Mailwachtrij: claimen, pogingen, provider-id
-- ---------------------------------------------------------------------------
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_at timestamptz,
  ADD COLUMN IF NOT EXISTS provider_id text;

DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.notifications'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%status%queued%'
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', v_con.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.notifications
  ADD CONSTRAINT chk_notifications_status CHECK (status IN ('queued', 'sending', 'sent', 'failed'));

-- ---------------------------------------------------------------------------
-- 3. Nieuwe tabellen: e-mailcodes voor gasten, blokkades per zaak, toestemmingen (§17.3)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.guest_email_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  email_hash text NOT NULL CHECK (char_length(email_hash) = 64),
  code_hash text NOT NULL CHECK (char_length(code_hash) = 64),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  expires_at timestamptz NOT NULL,
  verified_at timestamptz,
  ticket_hash text UNIQUE CHECK (ticket_hash IS NULL OR char_length(ticket_hash) = 64),
  ticket_expires_at timestamptz,
  ticket_consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_guest_email_codes_lookup
  ON public.guest_email_codes (venue_id, email_hash, created_at DESC);

ALTER TABLE public.guest_email_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_email_codes FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.guest_email_codes FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.guest_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  email_hash text NOT NULL CHECK (char_length(email_hash) = 64),
  reason text NOT NULL CHECK (reason IN ('order_no_show', 'owner')),
  source_order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  blocked_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (venue_id, email_hash)
);

ALTER TABLE public.guest_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_blocks FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.guest_blocks FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  venue_id uuid REFERENCES public.venues(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('terms', 'privacy', 'marketing', 'notes', 'share_contact', 'analytics', 'push')),
  granted boolean NOT NULL,
  text_key text NOT NULL CHECK (char_length(text_key) BETWEEN 1 AND 120),
  text_version text NOT NULL CHECK (char_length(text_version) BETWEEN 1 AND 40),
  granted_at timestamptz NOT NULL DEFAULT now(),
  withdrawn_at timestamptz,
  source text NOT NULL CHECK (source IN ('signup', 'join', 'settings', 'banner', 'guest_booking', 'guest_order')),
  ip_hash text CHECK (ip_hash IS NULL OR char_length(ip_hash) = 64),
  guest_email_hash text CHECK (guest_email_hash IS NULL OR char_length(guest_email_hash) = 64),
  -- Alleen zolang de toestemming loopt (nodig om later nieuws te kunnen sturen); gewist bij intrekken.
  contact_email text CHECK (contact_email IS NULL OR char_length(contact_email) <= 254),
  booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_consents_user ON public.consents (user_id, granted_at DESC);
CREATE INDEX IF NOT EXISTS idx_consents_venue ON public.consents (venue_id, granted_at DESC);

ALTER TABLE public.consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consents FORCE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.consents FROM anon, authenticated;

DROP POLICY IF EXISTS consents_select_own ON public.consents;
CREATE POLICY consents_select_own ON public.consents
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS consents_select_venue_owner ON public.consents;
CREATE POLICY consents_select_venue_owner ON public.consents
  FOR SELECT TO authenticated
  USING (venue_id IS NOT NULL AND public.is_venue_owner_aal2(venue_id));

-- ---------------------------------------------------------------------------
-- 4. Interne hulpfuncties (geen EXECUTE voor anon/authenticated)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guest_sha256(p_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = public, extensions, pg_temp
AS $$
  SELECT encode(extensions.digest(p_value, 'sha256'), 'hex');
$$;

CREATE OR REPLACE FUNCTION public.guest_normalize_email(p_email text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v text := lower(btrim(coalesce(p_email, '')));
BEGIN
  IF v = '' OR char_length(v) > 254 OR v !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]{2,}$' THEN
    RAISE EXCEPTION 'GUEST_EMAIL_INVALID' USING ERRCODE = '22023';
  END IF;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.guest_normalize_phone(p_phone text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v text := regexp_replace(coalesce(p_phone, ''), '[[:space:].()/-]', '', 'g');
BEGIN
  IF v = '' THEN
    RETURN NULL;
  END IF;
  IF v LIKE '00%' THEN
    v := '+' || substr(v, 3);
  END IF;
  IF v !~ '^\+?[0-9]{6,15}$' THEN
    RAISE EXCEPTION 'GUEST_PHONE_INVALID' USING ERRCODE = '22023';
  END IF;
  -- Belgisch lokaal nummer (04.., 014..) → +32
  IF v ~ '^0[1-9]' THEN
    v := '+32' || substr(v, 2);
  END IF;
  RETURN v;
END;
$$;

-- IP-adres alleen als hash (sleutel voor limieten), nooit leesbaar bewaard.
CREATE OR REPLACE FUNCTION public.guest_request_ip_hash()
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_headers jsonb;
  v_ip text;
BEGIN
  BEGIN
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  EXCEPTION WHEN others THEN
    v_headers := NULL;
  END;

  v_ip := coalesce(
    nullif(btrim(v_headers ->> 'cf-connecting-ip'), ''),
    nullif(btrim(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1)), ''),
    nullif(btrim(v_headers ->> 'x-real-ip'), ''),
    'unknown'
  );

  RETURN public.guest_sha256('primo-ip-v1:' || v_ip);
END;
$$;

CREATE OR REPLACE FUNCTION public.guest_rate(p_key text, p_max integer, p_window_seconds integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.hit('guest:' || p_key, p_max, p_window_seconds) THEN
    RAISE EXCEPTION 'GUEST_RATE_LIMIT' USING ERRCODE = 'P0001';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.guest_base_url()
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT 'https://primoapp.org'::text;
$$;

CREATE OR REPLACE FUNCTION public.guest_new_token()
RETURNS text
LANGUAGE sql
VOLATILE
SET search_path = public, extensions, pg_temp
AS $$
  -- 16 willekeurige bytes = 128 bit, hex
  SELECT encode(extensions.gen_random_bytes(16), 'hex');
$$;

CREATE OR REPLACE FUNCTION public.guest_token_hash(p_token text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN lower(btrim(coalesce(p_token, ''))) ~ '^[0-9a-f]{32}$' THEN public.guest_sha256(lower(btrim(p_token)))
    ELSE NULL
  END;
$$;

-- Persoonlijke link: geldig tot 1 dag na het moment van de reservatie/afhaling (ook als die weken vooruit ligt),
-- nooit langer dan de bewaartermijn van 90 dagen na de datum.
CREATE OR REPLACE FUNCTION public.guest_token_expiry(p_at timestamptz)
RETURNS timestamptz
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT least(p_at + interval '1 day', p_at + interval '90 days');
$$;

CREATE OR REPLACE FUNCTION public.guest_venue_address(p_venue public.venues)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT btrim(concat_ws(', ',
    nullif(btrim(coalesce(p_venue.address, '')), ''),
    nullif(btrim(concat_ws(' ', p_venue.postcode, p_venue.city)), '')
  ));
$$;

CREATE OR REPLACE FUNCTION public.guest_booking_summary(p_row public.bookings)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'id', p_row.id,
    'venue_id', p_row.venue_id,
    'kind', p_row.kind,
    'service_id', p_row.service_id,
    'staff_id', p_row.staff_id,
    'start_at', p_row.start_at,
    'end_at', p_row.end_at,
    'party_size', p_row.party_size,
    'service_name', p_row.service_name,
    'status', p_row.status,
    'place_preference', p_row.place_preference,
    'notes', p_row.notes,
    'is_group_request', p_row.is_group_request,
    'customer_name', p_row.customer_name
  );
$$;

CREATE OR REPLACE FUNCTION public.guest_booking_mail_payload(p_row public.bookings, p_venue public.venues)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tz text := coalesce(nullif(btrim(p_venue.timezone), ''), 'Europe/Brussels');
BEGIN
  RETURN jsonb_build_object(
    'guest', true,
    'booking_id', p_row.id,
    'venue_id', p_row.venue_id,
    'venue_name', p_venue.name,
    'venue_slug', p_venue.slug,
    'venue_address', public.guest_venue_address(p_venue),
    'kind', p_row.kind,
    'new_status', p_row.status,
    'start_at', p_row.start_at,
    'end_at', p_row.end_at,
    'date', to_char(p_row.start_at AT TIME ZONE v_tz, 'DD/MM/YYYY'),
    'time', to_char(p_row.start_at AT TIME ZONE v_tz, 'HH24:MI'),
    'party_size', p_row.party_size,
    'service_name', p_row.service_name,
    'customer_name', p_row.customer_name
  );
END;
$$;

-- Bevestiging (met geheime link) + herinnering 24 u vooraf (zonder link: die staat in de bevestiging).
CREATE OR REPLACE FUNCTION public.guest_enqueue_booking_mails(p_row public.bookings, p_venue public.venues, p_token text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_locale text := coalesce(p_row.guest_locale, 'nl-BE');
  v_settings jsonb := public.get_effective_booking_settings(p_row.venue_id);
  v_payload jsonb := public.guest_booking_mail_payload(p_row, p_venue);
  v_template text;
BEGIN
  IF p_row.guest_email IS NULL THEN
    RETURN;
  END IF;

  v_template := CASE
    WHEN p_row.status IN ('confirmed', 'booked', 'reserved') THEN 'booking.confirmed'
    ELSE 'booking.requested'
  END;

  PERFORM public.enqueue_notification(
    NULL, p_row.guest_email, p_row.venue_id, v_template,
    v_payload
      || public.render_booking_notification(v_template, v_locale, v_payload)
      || jsonb_build_object('secret_url', public.guest_base_url() || '/reservatie/' || p_token),
    'email', now()
  );

  IF p_row.status IN ('confirmed', 'booked', 'reserved')
     AND coalesce((v_settings ->> 'reminder_24h_enabled')::boolean, true)
     AND p_row.start_at > now() + interval '24 hours'
  THEN
    PERFORM public.enqueue_notification(
      NULL, p_row.guest_email, p_row.venue_id, 'booking.reminder_24h',
      v_payload || public.render_booking_notification('booking.reminder_24h', v_locale, v_payload),
      'email', p_row.start_at - interval '24 hours'
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.guest_order_mail_payload(p_row public.orders, p_venue public.venues)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tz text := coalesce(nullif(btrim(p_venue.timezone), ''), 'Europe/Brussels');
  v_when timestamptz := coalesce(p_row.slot_start, p_row.arrive_at);
BEGIN
  RETURN jsonb_build_object(
    'guest', true,
    'order_id', p_row.id,
    'order_code', p_row.order_code,
    'venue_id', p_row.venue_id,
    'venue_name', p_venue.name,
    'venue_slug', p_venue.slug,
    'venue_address', public.guest_venue_address(p_venue),
    'fulfilment', p_row.fulfilment,
    'delivery_date', '',
    'new_status', p_row.status,
    'slot_time', CASE WHEN v_when IS NULL THEN '' ELSE to_char(v_when AT TIME ZONE v_tz, 'HH24:MI') END,
    'total_cents', p_row.total_cents
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.guest_record_news_consent(
  p_venue_id uuid,
  p_email text,
  p_ip_hash text,
  p_source text,
  p_booking_id uuid,
  p_order_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.consents (
    user_id, venue_id, purpose, granted, text_key, text_version, source,
    ip_hash, guest_email_hash, contact_email, booking_id, order_id
  )
  VALUES (
    NULL, p_venue_id, 'marketing', true, 'guest.newsOptIn', '2026-12-18', p_source,
    p_ip_hash, public.guest_sha256(p_email), p_email, p_booking_id, p_order_id
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guest_sha256(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guest_normalize_email(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guest_normalize_phone(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guest_request_ip_hash() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guest_rate(text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guest_base_url() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guest_new_token() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guest_token_hash(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guest_token_expiry(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guest_venue_address(public.venues) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guest_booking_summary(public.bookings) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guest_booking_mail_payload(public.bookings, public.venues) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guest_enqueue_booking_mails(public.bookings, public.venues, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guest_order_mail_payload(public.orders, public.venues) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guest_record_news_consent(uuid, text, text, text, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Herdefinities (signatuur + p_guest / p_guest_token; oude signatuur eerst weg, anders twee overloads)
-- ---------------------------------------------------------------------------

-- [1/9] create_booking (vorige versie: 0030 l. 1176) — + p_guest jsonb
DROP FUNCTION IF EXISTS public.create_booking(
  uuid, text, timestamptz, timestamptz, integer, text, text, uuid, uuid, uuid, uuid, uuid, text, jsonb, integer, text, text, text[], boolean, uuid, boolean, text, text
);
CREATE OR REPLACE FUNCTION public.create_booking(
  p_venue_id uuid,
  p_kind text,
  p_start_at timestamptz,
  p_end_at timestamptz DEFAULT NULL,
  p_party_size integer DEFAULT NULL,
  p_service_name text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_service_id uuid DEFAULT NULL,
  p_staff_id uuid DEFAULT NULL,
  p_resource_id uuid DEFAULT NULL,
  p_address_id uuid DEFAULT NULL,
  p_recurrence_id uuid DEFAULT NULL,
  p_source text DEFAULT 'hub',
  p_extra_fields jsonb DEFAULT '{}'::jsonb,
  p_price_cents integer DEFAULT NULL,
  p_customer_name text DEFAULT NULL,
  p_place_preference text DEFAULT NULL,
  p_wishes text[] DEFAULT '{}'::text[],
  p_is_group_request boolean DEFAULT false,
  p_series_id uuid DEFAULT NULL,
  p_duo_booking boolean DEFAULT false,
  p_recurrence_rule text DEFAULT NULL,
  p_postcode text DEFAULT NULL,
  p_guest jsonb DEFAULT NULL
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_venue public.venues;
  v_service public.services;
  v_settings jsonb;
  v_series public.customer_series;
  v_tz text;
  v_today date;
  v_local_date date;
  v_dow smallint;
  v_effective_kind text;
  v_window_days integer;
  v_lead_min integer;
  v_step_min integer;
  v_max_party integer;
  v_max_per_slot integer;
  v_no_show_threshold integer;
  v_no_show_count integer;
  v_end_at timestamptz;
  v_eff_end_at timestamptz;
  v_buffer_min integer := 0;
  v_service_name text := nullif(btrim(coalesce(p_service_name, '')), '');
  v_price_cents integer := coalesce(p_price_cents, 0);
  v_staff_id uuid := p_staff_id;
  v_resource_id uuid := p_resource_id;
  v_resource_type text;
  v_party integer := greatest(
    coalesce(
      p_party_size,
      CASE
        WHEN p_kind IN ('appointment', 'model_slot') THEN CASE WHEN coalesce(p_duo_booking, false) THEN 2 ELSE 1 END
        ELSE 2
      END
    ),
    1
  );
  v_initial_status text;
  v_customer_name text;
  v_row public.bookings;
  v_is_staff_actor boolean := false;
  v_in_hours boolean := false;
  v_on_grid boolean := false;
  v_auto_confirm boolean;
  v_postcodes jsonb;
  -- P14: gastreservatie (geen account). Alleen bereikbaar via create_guest_booking: anon heeft geen EXECUTE
  -- op create_booking, en p_guest wordt genegeerd zodra er een ingelogde gebruiker is (v_uid IS NOT NULL).
  v_guest_mode boolean := false;
  v_guest_email text;
  v_guest_phone text;
BEGIN
  v_guest_mode := (v_uid IS NULL AND p_guest IS NOT NULL);
  IF v_guest_mode THEN
    v_guest_email := nullif(btrim(coalesce(p_guest ->> 'email', '')), '');
    v_guest_phone := nullif(btrim(coalesce(p_guest ->> 'phone', '')), '');
    IF v_guest_email IS NULL OR nullif(btrim(coalesce(p_guest ->> 'name', '')), '') IS NULL THEN
      RAISE EXCEPTION 'GUEST_DETAILS_REQUIRED' USING ERRCODE = '22023';
    END IF;
    IF p_series_id IS NOT NULL OR nullif(btrim(coalesce(p_recurrence_rule, '')), '') IS NOT NULL THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_uid IS NULL AND NOT v_guest_mode THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  -- Gasten: limieten per e-mail/telefoon/IP-hash/zaak in create_guest_booking.
  IF NOT v_guest_mode AND NOT public.hit('booking:' || v_uid::text, 20, 3600) THEN
    RAISE EXCEPTION 'Rate limit exceeded' USING ERRCODE = 'P0001';
  END IF;

  v_is_staff_actor := NOT v_guest_mode AND public.is_venue_member(p_venue_id);

  SELECT * INTO v_venue
  FROM public.venues
  WHERE id = p_venue_id
    AND (status = 'published' OR v_is_staff_actor);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  v_settings := public.get_effective_booking_settings(p_venue_id);
  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_today := (now() AT TIME ZONE v_tz)::date;

  v_effective_kind := CASE
    WHEN coalesce(p_is_group_request, false) THEN 'group'
    WHEN p_kind = 'appointment' AND nullif(btrim(coalesce(p_postcode, '')), '') IS NOT NULL THEN 'home'
    WHEN p_kind = 'visit' THEN 'quote_visit'
    ELSE coalesce(public.normalize_booking_window_kind(p_kind), p_kind)
  END;

  SELECT bw.max_days_ahead, bw.min_lead_minutes
  INTO v_window_days, v_lead_min
  FROM public.booking_window_for(p_venue_id, v_effective_kind) bw;

  v_window_days := coalesce(v_window_days, 30);
  v_lead_min := greatest(0, coalesce(v_lead_min, 0));
  v_step_min := greatest(5, least(120, coalesce((v_settings ->> 'slot_step_min')::integer, CASE WHEN p_kind = 'appointment' THEN 15 ELSE 30 END)));
  v_max_party := greatest(1, least(50, coalesce((v_settings ->> 'max_party_size')::integer, 8)));
  v_max_per_slot := NULLIF(btrim(coalesce(v_settings ->> 'max_per_slot', '')), '')::integer;
  v_no_show_threshold := greatest(0, coalesce((v_settings ->> 'no_show_block_threshold')::integer, 2));
  v_auto_confirm := coalesce((v_settings ->> 'auto_confirm')::boolean, true);

  IF p_start_at IS NULL OR p_start_at <= now() THEN
    RAISE EXCEPTION 'IN_PAST' USING ERRCODE = '22023';
  END IF;

  IF NOT v_is_staff_actor AND p_start_at < now() + make_interval(mins => v_lead_min) THEN
    RAISE EXCEPTION 'IN_PAST' USING ERRCODE = '22023';
  END IF;

  v_local_date := (p_start_at AT TIME ZONE v_tz)::date;
  v_dow := EXTRACT(DOW FROM v_local_date)::smallint;

  IF NOT v_is_staff_actor AND v_local_date > v_today + v_window_days THEN
    RAISE EXCEPTION 'OUTSIDE_BOOKING_WINDOW' USING ERRCODE = '22023';
  END IF;

  IF NOT v_is_staff_actor THEN
    IF p_kind = 'table' AND NOT p_is_group_request AND coalesce((v_settings ->> 'table_reservations_enabled')::boolean, true) = false THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;

    IF p_kind = 'table' AND NOT p_is_group_request AND v_party > v_max_party THEN
      RAISE EXCEPTION 'MAX_PARTY_EXCEEDED' USING ERRCODE = '22023';
    END IF;

    IF p_kind = 'appointment' AND coalesce((v_settings ->> 'returning_customers_only')::boolean, false) = true THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND (
            b.customer_id = v_uid
            OR (v_guest_mode AND lower(b.guest_email) = lower(v_guest_email))
          )
          AND b.status IN ('done', 'checked_in', 'seated', 'confirmed', 'booked')
      ) THEN
        RAISE EXCEPTION 'RETURNING_ONLY' USING ERRCODE = '42501';
      END IF;
    END IF;

    IF v_no_show_threshold > 0 THEN
      SELECT count(*)::integer INTO v_no_show_count
      FROM public.bookings b
      WHERE b.venue_id = p_venue_id
        AND (
          b.customer_id = v_uid
          -- P14: no-showregel geldt ook voor gasten, op e-mail of telefoon (en op een account met dat e-mailadres)
          OR (v_guest_mode AND (
            lower(b.guest_email) = lower(v_guest_email)
            OR (v_guest_phone IS NOT NULL AND b.guest_phone = v_guest_phone)
            OR b.customer_id IN (SELECT u.id FROM auth.users u WHERE lower(u.email) = lower(v_guest_email))
          ))
        )
        AND b.status = 'no_show';

      IF v_no_show_count >= v_no_show_threshold THEN
        RAISE EXCEPTION 'NO_SHOW_LIMIT' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('booking:venue:' || p_venue_id::text, 0));

  IF p_service_id IS NOT NULL THEN
    SELECT * INTO v_service
    FROM public.services
    WHERE id = p_service_id
      AND venue_id = p_venue_id
      AND active = true;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'SERVICE_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF v_service.location_mode = 'at_customer'
       OR (v_service.location_mode = 'both' AND nullif(btrim(coalesce(p_postcode, '')), '') IS NOT NULL)
    THEN
      v_postcodes := v_settings -> 'home_service_postcodes';
      IF v_postcodes IS NOT NULL AND jsonb_typeof(v_postcodes) = 'array' AND jsonb_array_length(v_postcodes) > 0 THEN
        IF nullif(btrim(coalesce(p_postcode, '')), '') IS NULL
           OR NOT EXISTS (
             SELECT 1 FROM jsonb_array_elements_text(v_postcodes) pc
             WHERE btrim(pc) = btrim(p_postcode)
           )
        THEN
          RAISE EXCEPTION 'OUTSIDE_SERVICE_AREA' USING ERRCODE = '22023';
        END IF;
      END IF;
    END IF;

    v_end_at := coalesce(p_end_at, p_start_at + make_interval(mins => v_service.duration_min));
    v_buffer_min := v_service.buffer_min;
    v_service_name := coalesce(v_service_name, v_service.name);
    v_price_cents := coalesce(p_price_cents, v_service.price_cents);
    v_resource_type := v_service.resource_type;
  ELSE
    IF p_kind = 'table' THEN
      v_end_at := coalesce(
        p_end_at,
        p_start_at + make_interval(mins => public.resolve_horeca_slot_duration(v_settings, v_party))
      );
      v_resource_type := CASE WHEN p_is_group_request THEN NULL ELSE 'table' END;
    ELSE
      v_end_at := coalesce(p_end_at, p_start_at + interval '60 minutes');
      v_resource_type := NULL;
    END IF;
  END IF;

  IF v_end_at <= p_start_at THEN
    RAISE EXCEPTION 'Invalid booking duration' USING ERRCODE = '22023';
  END IF;

  v_eff_end_at := v_end_at + make_interval(mins => v_buffer_min);

  -- Gecentraliseerde uren- & sluitingscontrole (incl. repeat_yearly, custom_hours en na middernacht)
  SELECT EXISTS (
    SELECT 1
    FROM (
      SELECT eh.win_start, eh.win_end
      FROM public.effective_hours_for(p_venue_id, v_local_date, v_tz) eh
      WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
      UNION ALL
      SELECT eh.win_start, eh.win_end
      FROM public.effective_hours_for(p_venue_id, v_local_date - 1, v_tz) eh
      WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
    ) w
    WHERE w.win_start <= p_start_at AND w.win_end >= v_end_at
  ) INTO v_in_hours;

  IF NOT v_in_hours THEN
    IF EXISTS (
      SELECT 1 FROM public.effective_hours_for(p_venue_id, v_local_date, v_tz) eh
      WHERE eh.is_closed = true
    ) THEN
      RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
    END IF;
    RAISE EXCEPTION 'OUTSIDE_HOURS' USING ERRCODE = '22023';
  END IF;

  IF NOT v_is_staff_actor AND p_kind = 'table' AND NOT p_is_group_request THEN
    SELECT EXISTS (
      SELECT 1
      FROM (
        SELECT eh.win_start, eh.win_end
        FROM public.effective_hours_for(p_venue_id, v_local_date, v_tz) eh
        WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
        UNION ALL
        SELECT eh.win_start, eh.win_end
        FROM public.effective_hours_for(p_venue_id, v_local_date - 1, v_tz) eh
        WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
      ) w
      WHERE w.win_start <= p_start_at
        AND w.win_end >= v_end_at
        AND (EXTRACT(EPOCH FROM (p_start_at - w.win_start))::bigint % (v_step_min * 60)) = 0
    ) INTO v_on_grid;

    IF NOT v_on_grid THEN
      RAISE EXCEPTION 'OUTSIDE_GRID' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF NOT v_is_staff_actor AND v_max_per_slot IS NOT NULL AND v_max_per_slot > 0 THEN
    IF (
      SELECT count(*)::integer
      FROM public.bookings b
      WHERE b.venue_id = p_venue_id
        AND b.start_at = p_start_at
        AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
    ) >= v_max_per_slot THEN
      RAISE EXCEPTION 'CAPACITY_FULL' USING ERRCODE = '23P01';
    END IF;
  END IF;

  IF p_service_id IS NOT NULL THEN
    IF v_staff_id IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.venue_staff vs
        WHERE vs.venue_id = p_venue_id
          AND vs.user_id = v_staff_id
          AND vs.active = true
          AND vs.role IN ('owner', 'staff')
          AND (
            v_service.staff_ids IS NULL
            OR cardinality(v_service.staff_ids) = 0
            OR vs.user_id = ANY (v_service.staff_ids)
          )
      ) THEN
        RAISE EXCEPTION 'STAFF_UNAVAILABLE' USING ERRCODE = '22023';
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.staff_absences ab
        WHERE ab.venue_id = p_venue_id
          AND ab.staff_id = v_staff_id
          AND tstzrange(ab.start_at, ab.end_at, '[)') && tstzrange(p_start_at, v_eff_end_at, '[)')
      ) THEN
        RAISE EXCEPTION 'STAFF_ABSENT' USING ERRCODE = '22023';
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.staff_availability sa0
        WHERE sa0.venue_id = p_venue_id AND sa0.staff_id = v_staff_id
      ) AND NOT EXISTS (
        SELECT 1 FROM public.staff_availability sa
        WHERE sa.venue_id = p_venue_id
          AND sa.staff_id = v_staff_id
          AND sa.weekday = v_dow
          AND public.local_date_time_to_tz(v_local_date, sa.start_time, v_tz) <= p_start_at
          AND public.local_date_time_to_tz(v_local_date, sa.end_time, v_tz) >= v_eff_end_at
      ) THEN
        RAISE EXCEPTION 'OUTSIDE_HOURS' USING ERRCODE = '22023';
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.staff_id = v_staff_id
          AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
          AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_start_at, v_eff_end_at, '[)')
      ) THEN
        RAISE EXCEPTION 'STAFF_SLOT_TAKEN' USING ERRCODE = '23P01';
      END IF;
    ELSIF (v_service.staff_ids IS NOT NULL AND cardinality(v_service.staff_ids) > 0)
       OR EXISTS (SELECT 1 FROM public.staff_availability sa WHERE sa.venue_id = p_venue_id)
    THEN
      SELECT vs.user_id
      INTO v_staff_id
      FROM public.venue_staff vs
      WHERE vs.venue_id = p_venue_id
        AND vs.active = true
        AND vs.role IN ('owner', 'staff')
        AND (
          v_service.staff_ids IS NULL
          OR cardinality(v_service.staff_ids) = 0
          OR vs.user_id = ANY (v_service.staff_ids)
        )
        AND (
          NOT EXISTS (
            SELECT 1 FROM public.staff_availability sa0
            WHERE sa0.venue_id = p_venue_id AND sa0.staff_id = vs.user_id
          )
          OR EXISTS (
            SELECT 1 FROM public.staff_availability sa
            WHERE sa.venue_id = p_venue_id
              AND sa.staff_id = vs.user_id
              AND sa.weekday = v_dow
              AND public.local_date_time_to_tz(v_local_date, sa.start_time, v_tz) <= p_start_at
              AND public.local_date_time_to_tz(v_local_date, sa.end_time, v_tz) >= v_eff_end_at
          )
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.staff_absences ab
          WHERE ab.venue_id = p_venue_id
            AND ab.staff_id = vs.user_id
            AND tstzrange(ab.start_at, ab.end_at, '[)') && tstzrange(p_start_at, v_eff_end_at, '[)')
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.bookings b
          WHERE b.venue_id = p_venue_id
            AND b.staff_id = vs.user_id
            AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
            AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_start_at, v_eff_end_at, '[)')
        )
      ORDER BY vs.display_name ASC, vs.user_id ASC
      LIMIT 1;

      IF v_staff_id IS NULL THEN
        RAISE EXCEPTION 'STAFF_SLOT_TAKEN' USING ERRCODE = '23P01';
      END IF;
    END IF;
  END IF;

  IF v_resource_type IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.resources r0
    WHERE r0.venue_id = p_venue_id AND r0.kind = v_resource_type AND r0.active = true
  ) THEN
    IF v_resource_id IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.resources r
        WHERE r.id = v_resource_id
          AND r.venue_id = p_venue_id
          AND r.active = true
          AND r.kind = v_resource_type
          AND r.capacity >= v_party
      ) THEN
        RAISE EXCEPTION 'CAPACITY_FULL' USING ERRCODE = '23P01';
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.resource_id = v_resource_id
          AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
          AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_start_at, v_eff_end_at, '[)')
      ) THEN
        RAISE EXCEPTION 'RESOURCE_SLOT_TAKEN' USING ERRCODE = '23P01';
      END IF;
    ELSE
      SELECT r.id
      INTO v_resource_id
      FROM public.resources r
      WHERE r.venue_id = p_venue_id
        AND r.active = true
        AND r.kind = v_resource_type
        AND r.capacity >= v_party
        AND NOT EXISTS (
          SELECT 1 FROM public.bookings b
          WHERE b.venue_id = p_venue_id
            AND b.resource_id = r.id
            AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
            AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_start_at, v_eff_end_at, '[)')
        )
      ORDER BY r.capacity ASC, r.sort_order ASC, r.id ASC
      LIMIT 1;

      IF v_resource_id IS NULL THEN
        RAISE EXCEPTION 'CAPACITY_FULL' USING ERRCODE = '23P01';
      END IF;
    END IF;
  END IF;

  IF p_series_id IS NOT NULL THEN
    SELECT * INTO v_series
    FROM public.customer_series cs
    WHERE cs.id = p_series_id
      AND cs.venue_id = p_venue_id
      AND (cs.customer_id = v_uid OR v_is_staff_actor)
    FOR UPDATE;

    IF NOT FOUND
       OR v_series.status <> 'active'
       OR v_series.remaining_sessions <= 0
       OR (v_series.expires_at IS NOT NULL AND v_series.expires_at < now())
    THEN
      RAISE EXCEPTION 'SERIES_EXHAUSTED' USING ERRCODE = '22023';
    END IF;

    UPDATE public.customer_series
    SET remaining_sessions = remaining_sessions - 1,
        status = CASE WHEN remaining_sessions - 1 <= 0 THEN 'completed' ELSE 'active' END,
        updated_at = now()
    WHERE id = v_series.id;

    v_price_cents := 0;
  END IF;

  IF p_is_group_request THEN
    v_initial_status := 'requested';
  ELSE
    v_initial_status := CASE p_kind
      WHEN 'appointment' THEN CASE WHEN v_auto_confirm THEN 'booked' ELSE 'requested' END
      WHEN 'model_slot' THEN 'booked'
      WHEN 'session' THEN 'reserved'
      WHEN 'rental' THEN 'reserved'
      WHEN 'visit' THEN 'proposed'
      WHEN 'table' THEN CASE WHEN v_auto_confirm THEN 'confirmed' ELSE 'requested' END
      ELSE 'requested'
    END;
  END IF;

  SELECT coalesce(nullif(btrim(coalesce(p_customer_name, '')), ''), p.display_name, '')
  INTO v_customer_name
  FROM public.profiles p
  WHERE p.id = v_uid;

  IF v_guest_mode THEN
    v_customer_name := left(btrim(p_guest ->> 'name'), 80);
  END IF;

  INSERT INTO public.bookings (
    venue_id, customer_id, customer_name, kind, service_id, staff_id, resource_id,
    address_id, recurrence_id, series_id, start_at, end_at, buffer_min, party_size,
    service_name, source, notes, extra_fields, price_cents, status,
    place_preference, wishes, is_group_request, duo_booking, recurrence_rule,
    guest_email, guest_phone, guest_locale, guest_token_hash, guest_token_expires_at, guest_news_opt_in
  )
  VALUES (
    p_venue_id,
    v_uid,
    coalesce(v_customer_name, ''),
    p_kind,
    p_service_id,
    v_staff_id,
    v_resource_id,
    p_address_id,
    p_recurrence_id,
    p_series_id,
    p_start_at,
    v_end_at,
    v_buffer_min,
    v_party,
    v_service_name,
    coalesce(nullif(btrim(p_source), ''), 'hub'),
    nullif(btrim(coalesce(p_notes, '')), ''),
    coalesce(p_extra_fields, '{}'::jsonb)
      || CASE WHEN nullif(btrim(coalesce(p_postcode, '')), '') IS NOT NULL
              THEN jsonb_build_object('postcode', btrim(p_postcode))
              ELSE '{}'::jsonb END,
    greatest(v_price_cents, 0),
    v_initial_status,
    nullif(btrim(coalesce(p_place_preference, '')), ''),
    coalesce(p_wishes, '{}'::text[]),
    coalesce(p_is_group_request, false),
    coalesce(p_duo_booking, false),
    nullif(btrim(coalesce(p_recurrence_rule, '')), ''),
    CASE WHEN v_guest_mode THEN v_guest_email END,
    CASE WHEN v_guest_mode THEN v_guest_phone END,
    CASE WHEN v_guest_mode THEN CASE WHEN p_guest ->> 'locale' = 'en' THEN 'en' ELSE 'nl-BE' END END,
    CASE WHEN v_guest_mode THEN nullif(p_guest ->> 'token_hash', '') END,
    CASE WHEN v_guest_mode THEN nullif(p_guest ->> 'token_expires_at', '')::timestamptz END,
    CASE WHEN v_guest_mode THEN coalesce((p_guest ->> 'news_opt_in')::boolean, false) ELSE false END
  )
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(
    p_venue_id,
    'create_booking',
    'bookings',
    v_row.id::text,
    jsonb_build_object(
      'kind', p_kind,
      'status', v_initial_status,
      'service_id', v_row.service_id,
      'staff_id', v_row.staff_id,
      'resource_id', v_row.resource_id,
      'series_id', v_row.series_id,
      'is_group_request', v_row.is_group_request,
      'guest', v_guest_mode
    )
  );

  RETURN v_row;
END;
$$;
GRANT EXECUTE ON FUNCTION public.create_booking(
  uuid, text, timestamptz, timestamptz, integer, text, text, uuid, uuid, uuid, uuid, uuid, text, jsonb, integer, text, text, text[], boolean, uuid, boolean, text, text, jsonb
) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.create_booking(
  uuid, text, timestamptz, timestamptz, integer, text, text, uuid, uuid, uuid, uuid, uuid, text, jsonb, integer, text, text, text[], boolean, uuid, boolean, text, text, jsonb
) FROM PUBLIC, anon;

-- [2/9] reschedule_booking (vorige versie: 0030 l. 1708) — + p_guest_token text, IS DISTINCT FROM-fix
DROP FUNCTION IF EXISTS public.reschedule_booking(uuid, timestamptz, timestamptz, uuid, uuid);
CREATE OR REPLACE FUNCTION public.reschedule_booking(
  p_booking_id uuid,
  p_new_start_at timestamptz,
  p_new_end_at timestamptz DEFAULT NULL,
  p_staff_id uuid DEFAULT NULL,
  p_resource_id uuid DEFAULT NULL,
  p_guest_token text DEFAULT NULL
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_old public.bookings;
  v_venue public.venues;
  v_service public.services;
  v_settings jsonb;
  v_tz text;
  v_today date;
  v_local_date date;
  v_is_staff boolean;
  v_effective_kind text;
  v_window_days integer;
  v_lead_min integer;
  v_duration interval;
  v_end_at timestamptz;
  v_eff_end_at timestamptz;
  v_staff_id uuid;
  v_resource_id uuid;
  v_resource_type text;
  v_in_hours boolean := false;
  v_row public.bookings;
  v_rendered jsonb;
  v_payload jsonb;
  v_owner record;
  -- P14: een gast verzet met de geheime link (alleen via guest_reschedule_booking; anon heeft geen EXECUTE hierop).
  v_guest_mode boolean := false;
BEGIN
  v_guest_mode := (v_uid IS NULL AND nullif(btrim(coalesce(p_guest_token, '')), '') IS NOT NULL);

  IF v_uid IS NULL AND NOT v_guest_mode THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_old FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_guest_mode THEN
    IF v_old.guest_token_hash IS NULL
       OR v_old.guest_token_hash <> encode(extensions.digest(btrim(p_guest_token), 'sha256'), 'hex')
       OR v_old.guest_token_expires_at IS NULL
       OR v_old.guest_token_expires_at <= now()
    THEN
      RAISE EXCEPTION 'TOKEN_INVALID' USING ERRCODE = '42501';
    END IF;
    v_is_staff := false;
  ELSE
    v_is_staff := public.is_venue_member(v_old.venue_id);
    -- P14: IS DISTINCT FROM, zodat een boeking zonder customer_id (gast/walk-in) niet door eender wie verzet kan worden
    IF NOT v_is_staff AND v_old.customer_id IS DISTINCT FROM v_uid THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_old.status IN ('cancelled', 'no_show', 'done', 'skipped') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_new_start_at IS NULL OR p_new_start_at <= now() THEN
    RAISE EXCEPTION 'IN_PAST' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = v_old.venue_id;
  v_settings := public.get_effective_booking_settings(v_old.venue_id);
  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_today := (now() AT TIME ZONE v_tz)::date;

  v_effective_kind := CASE
    WHEN v_old.is_group_request THEN 'group'
    WHEN v_old.kind = 'visit' THEN 'quote_visit'
    ELSE coalesce(public.normalize_booking_window_kind(v_old.kind), v_old.kind)
  END;

  SELECT bw.max_days_ahead, bw.min_lead_minutes
  INTO v_window_days, v_lead_min
  FROM public.booking_window_for(v_old.venue_id, v_effective_kind) bw;

  v_window_days := coalesce(v_window_days, 30);
  v_lead_min := greatest(0, coalesce(v_lead_min, 0));

  v_local_date := (p_new_start_at AT TIME ZONE v_tz)::date;

  IF NOT v_is_staff AND p_new_start_at < now() + make_interval(mins => v_lead_min) THEN
    RAISE EXCEPTION 'IN_PAST' USING ERRCODE = '22023';
  END IF;

  IF NOT v_is_staff AND v_local_date > v_today + v_window_days THEN
    RAISE EXCEPTION 'OUTSIDE_BOOKING_WINDOW' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('booking:venue:' || v_old.venue_id::text, 0));

  v_duration := v_old.end_at - v_old.start_at;
  v_end_at := coalesce(p_new_end_at, p_new_start_at + v_duration);
  v_eff_end_at := v_end_at + make_interval(mins => v_old.buffer_min);

  SELECT EXISTS (
    SELECT 1
    FROM (
      SELECT eh.win_start, eh.win_end
      FROM public.effective_hours_for(v_old.venue_id, v_local_date, v_tz) eh
      WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
      UNION ALL
      SELECT eh.win_start, eh.win_end
      FROM public.effective_hours_for(v_old.venue_id, v_local_date - 1, v_tz) eh
      WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
    ) w
    WHERE w.win_start <= p_new_start_at AND w.win_end >= v_end_at
  ) INTO v_in_hours;

  IF NOT v_in_hours THEN
    IF EXISTS (
      SELECT 1 FROM public.effective_hours_for(v_old.venue_id, v_local_date, v_tz) eh
      WHERE eh.is_closed = true
    ) THEN
      RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
    END IF;
    RAISE EXCEPTION 'OUTSIDE_HOURS' USING ERRCODE = '22023';
  END IF;

  v_staff_id := coalesce(p_staff_id, v_old.staff_id);
  v_resource_id := CASE WHEN v_old.is_group_request THEN NULL ELSE p_resource_id END;

  IF v_old.service_id IS NOT NULL THEN
    SELECT * INTO v_service FROM public.services WHERE id = v_old.service_id;
    v_resource_type := v_service.resource_type;

    IF v_staff_id IS NOT NULL THEN
      IF EXISTS (
        SELECT 1 FROM public.staff_absences ab
        WHERE ab.venue_id = v_old.venue_id AND ab.staff_id = v_staff_id
          AND tstzrange(ab.start_at, ab.end_at, '[)') && tstzrange(p_new_start_at, v_eff_end_at, '[)')
      ) THEN
        RAISE EXCEPTION 'STAFF_ABSENT' USING ERRCODE = '22023';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.venue_id = v_old.venue_id AND b.staff_id = v_staff_id AND b.id <> v_old.id
          AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
          AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_new_start_at, v_eff_end_at, '[)')
      ) THEN
        RAISE EXCEPTION 'STAFF_SLOT_TAKEN' USING ERRCODE = '23P01';
      END IF;
    END IF;
  ELSIF v_old.kind = 'table' AND NOT v_old.is_group_request THEN
    v_resource_type := 'table';
  END IF;

  IF v_resource_type IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.resources r0
    WHERE r0.venue_id = v_old.venue_id AND r0.kind = v_resource_type AND r0.active = true
  ) THEN
    IF v_resource_id IS NOT NULL THEN
      IF EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.venue_id = v_old.venue_id AND b.resource_id = v_resource_id AND b.id <> v_old.id
          AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
          AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_new_start_at, v_eff_end_at, '[)')
      ) THEN
        RAISE EXCEPTION 'RESOURCE_SLOT_TAKEN' USING ERRCODE = '23P01';
      END IF;
    ELSE
      SELECT r.id INTO v_resource_id
      FROM public.resources r
      WHERE r.venue_id = v_old.venue_id
        AND r.active = true
        AND r.kind = v_resource_type
        AND r.capacity >= v_old.party_size
        AND NOT EXISTS (
          SELECT 1 FROM public.bookings b
          WHERE b.venue_id = v_old.venue_id AND b.resource_id = r.id AND b.id <> v_old.id
            AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
            AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_new_start_at, v_eff_end_at, '[)')
        )
      ORDER BY r.capacity ASC, r.sort_order ASC, r.id ASC
      LIMIT 1;

      IF v_resource_id IS NULL THEN
        RAISE EXCEPTION 'CAPACITY_FULL' USING ERRCODE = '23P01';
      END IF;
    END IF;
  END IF;

  UPDATE public.bookings
  SET start_at = p_new_start_at,
      end_at = v_end_at,
      staff_id = v_staff_id,
      resource_id = v_resource_id
  WHERE id = v_old.id
  RETURNING * INTO v_row;

  DELETE FROM public.notifications
  WHERE status = 'queued'
    AND template = 'booking.reminder_24h'
    AND payload ->> 'booking_id' = v_row.id::text;

  v_payload := jsonb_build_object(
    'booking_id', v_row.id,
    'venue_id', v_row.venue_id,
    'venue_name', v_venue.name,
    'date', to_char(v_row.start_at AT TIME ZONE v_tz, 'DD/MM/YYYY'),
    'time', to_char(v_row.start_at AT TIME ZONE v_tz, 'HH24:MI'),
    'customer_name', v_row.customer_name
  );

  IF coalesce((v_settings ->> 'reminder_24h_enabled')::boolean, true)
     AND v_row.customer_id IS NOT NULL
     AND v_row.start_at > now() + interval '24 hours'
  THEN
    v_rendered := public.render_booking_notification('booking.reminder_24h', 'nl-BE', v_payload);
    PERFORM public.enqueue_notification(
      v_row.customer_id, NULL, v_row.venue_id, 'booking.reminder_24h',
      v_payload || v_rendered, 'in_app', v_row.start_at - interval '24 hours'
    );
  END IF;

  IF NOT v_is_staff THEN
    FOR v_owner IN
      SELECT vs.user_id, coalesce(p.locale, 'nl-BE') AS owner_locale
      FROM public.venue_staff vs
      LEFT JOIN public.profiles p ON p.id = vs.user_id
      WHERE vs.venue_id = v_row.venue_id AND vs.role = 'owner' AND vs.active = true
    LOOP
      v_rendered := public.render_booking_notification('booking.rescheduled', v_owner.owner_locale, v_payload);
      PERFORM public.enqueue_notification(
        v_owner.user_id, NULL, v_row.venue_id, 'booking.rescheduled',
        v_payload || v_rendered, 'in_app', now()
      );
    END LOOP;
  END IF;

  PERFORM public.write_audit_log(
    v_row.venue_id,
    'reschedule_booking',
    'bookings',
    v_row.id::text,
    jsonb_build_object('old_start', v_old.start_at, 'new_start', v_row.start_at, 'guest', v_guest_mode)
  );

  RETURN v_row;
END;
$$;
GRANT EXECUTE ON FUNCTION public.reschedule_booking(uuid, timestamptz, timestamptz, uuid, uuid, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.reschedule_booking(uuid, timestamptz, timestamptz, uuid, uuid, text) FROM PUBLIC, anon;

-- [3/9] create_order (vorige versie: 0030 l. 2296) — + p_guest jsonb
DROP FUNCTION IF EXISTS public.create_order(uuid, jsonb, timestamptz, boolean, text, text, text, date, uuid, text, jsonb);
CREATE OR REPLACE FUNCTION public.create_order(
  p_venue_id uuid,
  p_items jsonb,
  p_slot_start timestamptz DEFAULT NULL,
  p_age_confirmed boolean DEFAULT false,
  p_customer_name text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_fulfilment text DEFAULT 'pickup',
  p_delivery_date date DEFAULT NULL,
  p_address_id uuid DEFAULT NULL,
  p_gift_message text DEFAULT NULL,
  p_booking_payload jsonb DEFAULT NULL,
  p_guest jsonb DEFAULT NULL
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_venue public.venues;
  v_booking_settings jsonb;
  v_shop_settings jsonb;
  v_tz text;
  v_today date;
  v_fulfilment text := coalesce(nullif(btrim(p_fulfilment), ''), 'pickup');
  v_lead_min integer;
  v_step_min integer;
  v_slot_date date;
  v_in_hours boolean := false;
  v_item jsonb;
  v_prod public.products;
  v_var public.product_variants;
  v_bundle public.bundles;
  v_bitem record;
  v_bprod public.products;
  v_bvar public.product_variants;
  v_qty numeric(10,3);
  v_unit_cents integer;
  v_line_cents integer;
  v_subtotal_cents integer := 0;
  v_delivery_fee_cents integer := 0;
  v_total_cents integer := 0;
  v_req_age text := 'none';
  v_max_lead_days integer := 0;
  v_addr public.customer_addresses;
  v_addr_snap text := NULL;
  v_del_pc text := NULL;
  v_del_min integer := 0;
  v_code text;
  v_cust_name text;
  v_order public.orders;
  v_linked_booking public.bookings;
  v_linked_booking_id uuid := NULL;
  v_stock_changed boolean := false;
  -- P14: gastbestelling vooraf (geen account). Alleen via create_guest_order (anon heeft geen EXECUTE hierop);
  -- p_guest wordt genegeerd zodra er een ingelogde gebruiker is.
  v_guest_mode boolean := false;
BEGIN
  v_guest_mode := (v_uid IS NULL AND p_guest IS NOT NULL);

  IF v_uid IS NULL AND NOT v_guest_mode THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF v_guest_mode THEN
    IF nullif(btrim(coalesce(p_guest ->> 'email', '')), '') IS NULL
       OR nullif(btrim(coalesce(p_guest ->> 'name', '')), '') IS NULL
    THEN
      RAISE EXCEPTION 'GUEST_DETAILS_REQUIRED' USING ERRCODE = '22023';
    END IF;
    -- Gasten: alleen afhalen op een gekozen uur; geen levering, adres of gekoppelde afspraak.
    IF v_fulfilment <> 'pickup' OR p_address_id IS NOT NULL OR p_booking_payload IS NOT NULL THEN
      RAISE EXCEPTION 'GUEST_PICKUP_ONLY' USING ERRCODE = '42501';
    END IF;
    IF p_slot_start IS NULL THEN
      RAISE EXCEPTION 'PICKUP_TIME_REQUIRED' USING ERRCODE = '22023';
    END IF;
  ELSIF NOT public.hit('order:' || v_uid::text, 20, 3600) THEN
    RAISE EXCEPTION 'Rate limit exceeded' USING ERRCODE = 'P0001';
  END IF;

  IF v_fulfilment NOT IN ('pickup', 'delivery') THEN
    RAISE EXCEPTION 'Invalid fulfilment mode' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_venue
  FROM public.venues
  WHERE id = p_venue_id
    AND (status = 'published' OR public.is_venue_member(p_venue_id));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  v_booking_settings := public.get_effective_booking_settings(p_venue_id);
  v_shop_settings := public.get_effective_shop_settings(p_venue_id);
  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_today := (now() AT TIME ZONE v_tz)::date;

  IF v_venue.business_type = 'shop' THEN
    IF v_fulfilment = 'pickup' AND coalesce((v_shop_settings ->> 'pickup_enabled')::boolean, true) = false THEN
      RAISE EXCEPTION 'ORDER_COLLECT_DISABLED' USING ERRCODE = '42501';
    END IF;
    IF v_fulfilment = 'delivery' AND coalesce((v_shop_settings ->> 'delivery_enabled')::boolean, false) = false THEN
      RAISE EXCEPTION 'DELIVERY_DISABLED' USING ERRCODE = '42501';
    END IF;
    v_lead_min := greatest(5, least(1440, coalesce((v_shop_settings ->> 'pickup_lead_time_min')::integer, 30)));
    v_step_min := greatest(5, least(120, coalesce((v_shop_settings ->> 'pickup_slot_step_min')::integer, 15)));
  ELSE
    IF coalesce((v_booking_settings ->> 'order_collect_enabled')::boolean, true) = false THEN
      RAISE EXCEPTION 'ORDER_COLLECT_DISABLED' USING ERRCODE = '42501';
    END IF;
    v_lead_min := greatest(5, least(240, coalesce((v_booking_settings ->> 'pickup_lead_time_min')::integer, 20)));
    v_step_min := greatest(5, least(60, coalesce((v_booking_settings ->> 'pickup_slot_step_min')::integer, 15)));
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Cart is empty' USING ERRCODE = '22023';
  END IF;

  -- Pass 1: validate products, variants, bundles, min_order_qty, tracked stock (FOR UPDATE), subtotal, age
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := round(greatest(0.001, least(100000, coalesce((v_item ->> 'quantity')::numeric, 1))), 3);

    IF nullif(btrim(coalesce(v_item ->> 'bundle_id', '')), '') IS NOT NULL THEN
      SELECT * INTO v_bundle
      FROM public.bundles
      WHERE id = (v_item ->> 'bundle_id')::uuid
        AND venue_id = p_venue_id
        AND active = true;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'BUNDLE_NOT_FOUND' USING ERRCODE = 'P0002';
      END IF;

      FOR v_bitem IN
        SELECT bi.product_id, bi.variant_id, bi.quantity
        FROM public.bundle_items bi
        WHERE bi.bundle_id = v_bundle.id AND bi.product_id IS NOT NULL
      LOOP
        SELECT * INTO v_bprod FROM public.products WHERE id = v_bitem.product_id AND venue_id = p_venue_id FOR UPDATE;
        IF NOT FOUND OR v_bprod.active = false THEN
          RAISE EXCEPTION 'PRODUCT_NOT_FOUND' USING ERRCODE = 'P0002';
        END IF;

        IF v_bprod.made_to_order AND v_bprod.lead_time_days > v_max_lead_days THEN
          v_max_lead_days := v_bprod.lead_time_days;
        END IF;

        IF v_bprod.stock_mode = 'tracked' THEN
          IF v_bitem.variant_id IS NOT NULL THEN
            SELECT * INTO v_bvar FROM public.product_variants
            WHERE id = v_bitem.variant_id AND product_id = v_bprod.id AND venue_id = p_venue_id AND active = true FOR UPDATE;
            IF NOT FOUND OR v_bvar.stock_qty < ceil(v_bitem.quantity * v_qty) THEN
              RAISE EXCEPTION 'OUT_OF_STOCK' USING ERRCODE = '22023';
            END IF;
          ELSIF v_bprod.stock_qty < ceil(v_bitem.quantity * v_qty) THEN
            RAISE EXCEPTION 'OUT_OF_STOCK' USING ERRCODE = '22023';
          END IF;
        END IF;

        IF v_bprod.age_restricted = '18' THEN
          v_req_age := '18';
        ELSIF v_bprod.age_restricted = '16' AND v_req_age <> '18' THEN
          v_req_age := '16';
        END IF;
      END LOOP;

      v_line_cents := round(v_bundle.price_cents * v_qty)::integer;
      v_subtotal_cents := v_subtotal_cents + v_line_cents;
    ELSE
      SELECT * INTO v_prod
      FROM public.products
      WHERE id = (v_item ->> 'product_id')::uuid
        AND venue_id = p_venue_id
        AND active = true
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'PRODUCT_NOT_FOUND' USING ERRCODE = 'P0002';
      END IF;

      IF v_qty < v_prod.min_order_qty THEN
        RAISE EXCEPTION 'MIN_QTY_NOT_MET' USING ERRCODE = '22023';
      END IF;

      IF v_prod.made_to_order AND v_prod.lead_time_days > v_max_lead_days THEN
        v_max_lead_days := v_prod.lead_time_days;
      END IF;

      v_unit_cents := v_prod.base_price_cents;
      v_var := NULL;

      IF nullif(btrim(coalesce(v_item ->> 'variant_id', '')), '') IS NOT NULL THEN
        SELECT * INTO v_var
        FROM public.product_variants
        WHERE id = (v_item ->> 'variant_id')::uuid
          AND product_id = v_prod.id
          AND venue_id = p_venue_id
          AND active = true
        FOR UPDATE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'VARIANT_NOT_FOUND' USING ERRCODE = 'P0002';
        END IF;

        IF v_prod.stock_mode = 'tracked' AND v_var.stock_qty < ceil(v_qty) THEN
          RAISE EXCEPTION 'OUT_OF_STOCK' USING ERRCODE = '22023';
        END IF;

        v_unit_cents := greatest(0, v_prod.base_price_cents + v_var.price_delta_cents);
      ELSE
        IF v_prod.stock_mode = 'tracked' AND v_prod.stock_qty < ceil(v_qty) THEN
          RAISE EXCEPTION 'OUT_OF_STOCK' USING ERRCODE = '22023';
        END IF;
      END IF;

      v_line_cents := round(v_unit_cents * v_qty)::integer;
      v_subtotal_cents := v_subtotal_cents + v_line_cents;

      IF v_prod.age_restricted = '18' THEN
        v_req_age := '18';
      ELSIF v_prod.age_restricted = '16' AND v_req_age <> '18' THEN
        v_req_age := '16';
      END IF;
    END IF;
  END LOOP;

  IF v_req_age IN ('16', '18') AND coalesce(p_age_confirmed, false) = false THEN
    RAISE EXCEPTION 'AGE_CONFIRMATION_REQUIRED' USING ERRCODE = '22023';
  END IF;

  IF v_fulfilment = 'delivery' THEN
    IF p_address_id IS NULL THEN
      RAISE EXCEPTION 'ADDRESS_REQUIRED' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_addr
    FROM public.customer_addresses a
    WHERE a.id = p_address_id AND a.customer_id = v_uid;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ADDRESS_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    v_del_pc := upper(regexp_replace(v_addr.postcode, '\s+', '', 'g'));
    IF NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(coalesce(v_shop_settings -> 'delivery_postcodes', '[]'::jsonb)) AS elem
      WHERE upper(regexp_replace(elem, '\s+', '', 'g')) = v_del_pc
    ) THEN
      RAISE EXCEPTION 'POSTCODE_NOT_IN_AREA' USING ERRCODE = '22023';
    END IF;

    v_del_min := greatest(0, coalesce((v_shop_settings ->> 'delivery_min_order_cents')::integer, 0));
    IF v_subtotal_cents < v_del_min THEN
      RAISE EXCEPTION 'BELOW_DELIVERY_MINIMUM' USING ERRCODE = '22023';
    END IF;

    IF p_delivery_date IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.effective_hours_for(p_venue_id, p_delivery_date, v_tz) eh
      WHERE eh.is_closed = true
    ) THEN
      RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
    END IF;

    IF p_delivery_date IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.available_shop_delivery_days(p_venue_id, v_addr.postcode, v_max_lead_days) d
      WHERE d.delivery_day = p_delivery_date
    ) THEN
      RAISE EXCEPTION 'INVALID_DELIVERY_DAY' USING ERRCODE = '22023';
    END IF;

    v_delivery_fee_cents := greatest(0, coalesce((v_shop_settings ->> 'delivery_fee_cents')::integer, 0));
    v_addr_snap := btrim(
      v_addr.street || ' ' || v_addr.number || ', ' || v_addr.postcode || ' ' || v_addr.city
      || CASE WHEN btrim(v_addr.access_notes) <> '' THEN ' (' || btrim(v_addr.access_notes) || ')' ELSE '' END
    );
  ELSE
    IF p_slot_start IS NOT NULL THEN
      IF p_slot_start < now() + make_interval(mins => v_lead_min - 2) THEN
        RAISE EXCEPTION 'IN_PAST' USING ERRCODE = '22023';
      END IF;
      v_slot_date := (p_slot_start AT TIME ZONE v_tz)::date;

      SELECT EXISTS (
        SELECT 1
        FROM (
          SELECT eh.win_start, eh.win_end
          FROM public.effective_hours_for(p_venue_id, v_slot_date, v_tz) eh
          WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
          UNION ALL
          SELECT eh.win_start, eh.win_end
          FROM public.effective_hours_for(p_venue_id, v_slot_date - 1, v_tz) eh
          WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
        ) w
        WHERE w.win_start <= p_slot_start
          AND w.win_end >= p_slot_start + make_interval(mins => v_step_min)
      ) INTO v_in_hours;

      IF NOT v_in_hours THEN
        IF EXISTS (
          SELECT 1 FROM public.effective_hours_for(p_venue_id, v_slot_date, v_tz) eh
          WHERE eh.is_closed = true
        ) THEN
          RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
        END IF;

        IF EXISTS (SELECT 1 FROM public.opening_hours WHERE venue_id = p_venue_id)
           OR EXISTS (
             SELECT 1 FROM public.effective_hours_for(p_venue_id, v_slot_date, v_tz) eh
             WHERE eh.is_custom = true
           )
        THEN
          RAISE EXCEPTION 'OUTSIDE_HOURS' USING ERRCODE = '22023';
        END IF;
      END IF;
    ELSE
      IF EXISTS (
        SELECT 1 FROM public.effective_hours_for(p_venue_id, v_today, v_tz) eh
        WHERE eh.is_closed = true
      ) THEN
        RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  IF p_booking_payload IS NOT NULL AND jsonb_typeof(p_booking_payload) = 'object' AND (p_booking_payload ->> 'start_at') IS NOT NULL THEN
    v_linked_booking := public.create_booking(
      p_venue_id := p_venue_id,
      p_kind := 'appointment',
      p_start_at := (p_booking_payload ->> 'start_at')::timestamptz,
      p_service_id := NULLIF(btrim(coalesce(p_booking_payload ->> 'service_id', '')), '')::uuid,
      p_staff_id := NULLIF(btrim(coalesce(p_booking_payload ->> 'staff_id', '')), '')::uuid,
      p_customer_name := p_customer_name,
      p_notes := coalesce(p_booking_payload ->> 'notes', p_notes),
      p_extra_fields := coalesce(p_booking_payload -> 'extra_fields', '{}'::jsonb)
    );
    v_linked_booking_id := v_linked_booking.id;
  END IF;

  v_total_cents := v_subtotal_cents + v_delivery_fee_cents;
  v_code := lpad((floor(random() * 9000)::integer + 1000)::text, 4, '0');
  SELECT coalesce(nullif(btrim(coalesce(p_customer_name, '')), ''), p.display_name, '')
  INTO v_cust_name
  FROM public.profiles p WHERE p.id = v_uid;

  IF v_guest_mode THEN
    v_cust_name := left(btrim(p_guest ->> 'name'), 80);
  END IF;

  INSERT INTO public.orders (
    venue_id, customer_id, customer_name, order_code, fulfilment,
    slot_start, slot_end, delivery_date, address_id,
    delivery_postcode, delivery_address_snapshot,
    subtotal_cents, delivery_fee_cents, total_cents,
    requires_age, age_confirmed, status, notes, gift_message, linked_booking_id,
    guest_email, guest_phone, guest_locale, guest_token_hash, guest_token_expires_at, guest_news_opt_in
  )
  VALUES (
    p_venue_id, v_uid, coalesce(v_cust_name, ''), v_code, v_fulfilment,
    CASE WHEN v_fulfilment = 'pickup' THEN p_slot_start ELSE NULL END,
    CASE WHEN v_fulfilment = 'pickup' AND p_slot_start IS NOT NULL THEN p_slot_start + make_interval(mins => v_step_min) ELSE NULL END,
    CASE WHEN v_fulfilment = 'delivery' THEN p_delivery_date ELSE NULL END,
    CASE WHEN v_fulfilment = 'delivery' THEN p_address_id ELSE NULL END,
    v_del_pc,
    v_addr_snap,
    v_subtotal_cents, v_delivery_fee_cents, v_total_cents,
    v_req_age, coalesce(p_age_confirmed, false), 'placed',
    nullif(btrim(coalesce(p_notes, '')), ''),
    nullif(btrim(coalesce(p_gift_message, '')), ''),
    v_linked_booking_id,
    CASE WHEN v_guest_mode THEN btrim(p_guest ->> 'email') END,
    CASE WHEN v_guest_mode THEN nullif(btrim(coalesce(p_guest ->> 'phone', '')), '') END,
    CASE WHEN v_guest_mode THEN CASE WHEN p_guest ->> 'locale' = 'en' THEN 'en' ELSE 'nl-BE' END END,
    CASE WHEN v_guest_mode THEN nullif(p_guest ->> 'token_hash', '') END,
    CASE WHEN v_guest_mode THEN nullif(p_guest ->> 'token_expires_at', '')::timestamptz END,
    CASE WHEN v_guest_mode THEN coalesce((p_guest ->> 'news_opt_in')::boolean, false) ELSE false END
  )
  RETURNING * INTO v_order;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := round(greatest(0.001, least(100000, coalesce((v_item ->> 'quantity')::numeric, 1))), 3);

    IF nullif(btrim(coalesce(v_item ->> 'bundle_id', '')), '') IS NOT NULL THEN
      SELECT * INTO v_bundle FROM public.bundles WHERE id = (v_item ->> 'bundle_id')::uuid AND venue_id = p_venue_id;

      INSERT INTO public.order_items (
        order_id, venue_id, bundle_id, product_name, quantity, unit, unit_price_cents, age_restricted
      )
      VALUES (
        v_order.id, p_venue_id, v_bundle.id, v_bundle.name, v_qty, 'bundle', v_bundle.price_cents, v_req_age
      );

      FOR v_bitem IN
        SELECT bi.product_id, bi.variant_id, bi.quantity
        FROM public.bundle_items bi
        WHERE bi.bundle_id = v_bundle.id AND bi.product_id IS NOT NULL
      LOOP
        SELECT * INTO v_bprod FROM public.products WHERE id = v_bitem.product_id AND venue_id = p_venue_id;
        IF v_bprod.stock_mode = 'tracked' THEN
          v_stock_changed := true;
          IF v_bitem.variant_id IS NOT NULL THEN
            UPDATE public.product_variants
            SET stock_qty = greatest(0, stock_qty - ceil(v_bitem.quantity * v_qty)::integer)
            WHERE id = v_bitem.variant_id;
          ELSE
            UPDATE public.products
            SET stock_qty = greatest(0, stock_qty - ceil(v_bitem.quantity * v_qty)::integer)
            WHERE id = v_bprod.id;
          END IF;
        END IF;
      END LOOP;
    ELSE
      SELECT * INTO v_prod FROM public.products WHERE id = (v_item ->> 'product_id')::uuid AND venue_id = p_venue_id;
      v_unit_cents := v_prod.base_price_cents;
      v_var := NULL;

      IF nullif(btrim(coalesce(v_item ->> 'variant_id', '')), '') IS NOT NULL THEN
        SELECT * INTO v_var FROM public.product_variants
        WHERE id = (v_item ->> 'variant_id')::uuid AND product_id = v_prod.id AND venue_id = p_venue_id AND active = true;
        IF FOUND THEN
          v_unit_cents := greatest(0, v_prod.base_price_cents + v_var.price_delta_cents);
        END IF;
      END IF;

      INSERT INTO public.order_items (
        order_id, venue_id, product_id, variant_id, product_name, quantity, unit, unit_price_cents, age_restricted
      )
      VALUES (
        v_order.id, p_venue_id, v_prod.id,
        CASE WHEN v_var.id IS NOT NULL THEN v_var.id ELSE NULL END,
        CASE WHEN v_var.id IS NOT NULL THEN v_prod.name || ' (' || v_var.name || ')' ELSE v_prod.name END,
        v_qty, v_prod.unit, v_unit_cents, v_prod.age_restricted
      );

      IF v_prod.stock_mode = 'tracked' THEN
        v_stock_changed := true;
        IF v_var.id IS NOT NULL THEN
          UPDATE public.product_variants
          SET stock_qty = greatest(0, stock_qty - ceil(v_qty)::integer)
          WHERE id = v_var.id;
        ELSE
          UPDATE public.products
          SET stock_qty = greatest(0, stock_qty - ceil(v_qty)::integer)
          WHERE id = v_prod.id;
        END IF;
      END IF;
    END IF;
  END LOOP;

  IF v_stock_changed THEN
    PERFORM public.emit_venue_event(p_venue_id, 'product', p_venue_id::text, 'stock_updated');
  END IF;

  PERFORM public.write_audit_log(
    p_venue_id, 'create_order', 'orders', v_order.id::text,
    jsonb_build_object(
      'order_code', v_order.order_code,
      'fulfilment', v_fulfilment,
      'total_cents', v_total_cents,
      'requires_age', v_req_age,
      'linked_booking_id', v_linked_booking_id,
      'guest', v_guest_mode
    )
  );

  RETURN v_order;
END;
$$;
GRANT EXECUTE ON FUNCTION public.create_order(
  uuid, jsonb, timestamptz, boolean, text, text, text, date, uuid, text, jsonb, jsonb
) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.create_order(
  uuid, jsonb, timestamptz, boolean, text, text, text, date, uuid, text, jsonb, jsonb
) FROM PUBLIC, anon;

-- [4/9] create_order_code (vorige versie: 0030 l. 2739) — + p_guest jsonb
DROP FUNCTION IF EXISTS public.create_order_code(uuid, jsonb, timestamptz, boolean, text, text);
CREATE OR REPLACE FUNCTION public.create_order_code(
  p_venue_id uuid,
  p_items jsonb,
  p_arrive_at timestamptz DEFAULT NULL,
  p_age_confirmed boolean DEFAULT false,
  p_customer_name text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_guest jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_venue public.venues;
  v_tz text;
  v_check_date date;
  v_in_hours boolean := false;
  v_ord jsonb;
  v_pause timestamptz;
  v_lead integer;
  v_cap integer;
  v_exp_min integer;
  v_slot_bucket timestamptz;
  v_slot_count integer;
  v_item jsonb;
  v_prod public.products;
  v_var public.product_variants;
  v_bundle public.bundles;
  v_qty numeric(10,3);
  v_unit_cents integer;
  v_subtotal_cents integer := 0;
  v_req_age text := 'none';
  v_cust_name text;
  v_token text;
  v_token_hash text;
  v_short text;
  v_attempt integer := 0;
  v_expires_at timestamptz;
  v_order public.orders;
  v_code_row public.order_codes;
  v_items_out jsonb := '[]'::jsonb;
  v_label text;
  -- P14: Bestelcode als gast (geen account). Alleen via create_guest_order_code (anon heeft geen EXECUTE hierop);
  -- aan de toog zonder gegevens, met een aankomstuur (= vooraf bestellen) met naam + geverifieerd e-mailadres.
  v_guest_mode boolean := false;
BEGIN
  v_guest_mode := (v_uid IS NULL AND p_guest IS NOT NULL);

  IF v_uid IS NULL AND NOT v_guest_mode THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF v_guest_mode THEN
    IF p_arrive_at IS NOT NULL AND (
      nullif(btrim(coalesce(p_guest ->> 'email', '')), '') IS NULL
      OR nullif(btrim(coalesce(p_guest ->> 'name', '')), '') IS NULL
    ) THEN
      RAISE EXCEPTION 'GUEST_DETAILS_REQUIRED' USING ERRCODE = '22023';
    END IF;
  ELSIF NOT public.hit('order_code:' || v_uid::text, 30, 3600) THEN
    RAISE EXCEPTION 'Rate limit exceeded' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_venue
  FROM public.venues
  WHERE id = p_venue_id AND (status = 'published' OR public.is_venue_member(p_venue_id));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Cart is empty' USING ERRCODE = '22023';
  END IF;

  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_check_date := coalesce((p_arrive_at AT TIME ZONE v_tz)::date, (now() AT TIME ZONE v_tz)::date);

  IF p_arrive_at IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM (
        SELECT eh.win_start, eh.win_end
        FROM public.effective_hours_for(p_venue_id, v_check_date, v_tz) eh
        WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
        UNION ALL
        SELECT eh.win_start, eh.win_end
        FROM public.effective_hours_for(p_venue_id, v_check_date - 1, v_tz) eh
        WHERE eh.is_closed = false AND eh.win_start IS NOT NULL
      ) w
      WHERE w.win_start <= p_arrive_at
        AND w.win_end >= p_arrive_at + interval '15 minutes'
    ) INTO v_in_hours;

    IF NOT v_in_hours THEN
      IF EXISTS (
        SELECT 1 FROM public.effective_hours_for(p_venue_id, v_check_date, v_tz) eh
        WHERE eh.is_closed = true
      ) THEN
        RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
      END IF;
      IF EXISTS (SELECT 1 FROM public.opening_hours WHERE venue_id = p_venue_id)
         OR EXISTS (
           SELECT 1 FROM public.effective_hours_for(p_venue_id, v_check_date, v_tz) eh
           WHERE eh.is_custom = true
         )
      THEN
        RAISE EXCEPTION 'OUTSIDE_HOURS' USING ERRCODE = '22023';
      END IF;
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM public.effective_hours_for(p_venue_id, v_check_date, v_tz) eh
      WHERE eh.is_closed = true
    ) THEN
      RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_ord := public.get_effective_ordering_settings(p_venue_id);
  v_exp_min := greatest(5, least(60, coalesce((v_ord ->> 'code_expiry_min')::integer, 15)));

  IF p_arrive_at IS NOT NULL THEN
    IF coalesce((v_ord ->> 'preorder_enabled')::boolean, false) = false THEN
      RAISE EXCEPTION 'PREORDER_DISABLED' USING ERRCODE = '42501';
    END IF;

    v_pause := NULLIF(btrim(coalesce(v_ord ->> 'pause_until', '')), '')::timestamptz;
    IF v_pause IS NOT NULL AND v_pause > now() THEN
      RAISE EXCEPTION 'PREORDER_PAUSED' USING ERRCODE = '22023';
    END IF;

    v_lead := greatest(5, least(240, coalesce((v_ord ->> 'min_lead_min')::integer, 15)));
    IF p_arrive_at < now() + make_interval(mins => v_lead - 2) THEN
      RAISE EXCEPTION 'PREORDER_LEAD_TIME' USING ERRCODE = '22023';
    END IF;

    v_cap := greatest(1, least(100, coalesce((v_ord ->> 'max_per_slot')::integer, 8)));
    v_slot_bucket := date_trunc('hour', p_arrive_at) + make_interval(mins => (floor(extract(minute FROM p_arrive_at) / 15)::integer * 15));
    PERFORM pg_advisory_xact_lock(hashtext(p_venue_id::text || ':' || v_slot_bucket::text));

    SELECT count(*)::integer INTO v_slot_count
    FROM public.orders o
    WHERE o.venue_id = p_venue_id
      AND o.arrive_at >= v_slot_bucket
      AND o.arrive_at < v_slot_bucket + interval '15 minutes'
      AND o.status NOT IN ('rejected', 'cancelled');

    IF v_slot_count >= v_cap THEN
      RAISE EXCEPTION 'PREORDER_SLOT_FULL' USING ERRCODE = '22023';
    END IF;
  END IF;

  UPDATE public.order_codes
  SET status = 'expired'
  WHERE venue_id = p_venue_id AND status = 'active' AND expires_at < now();

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := round(greatest(0.001, least(100000, coalesce((v_item ->> 'quantity')::numeric, 1))), 3);

    IF nullif(btrim(coalesce(v_item ->> 'bundle_id', '')), '') IS NOT NULL THEN
      SELECT * INTO v_bundle
      FROM public.bundles
      WHERE id = (v_item ->> 'bundle_id')::uuid AND venue_id = p_venue_id AND active = true;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'BUNDLE_NOT_FOUND' USING ERRCODE = 'P0002';
      END IF;
      v_subtotal_cents := v_subtotal_cents + round(v_bundle.price_cents * v_qty)::integer;
    ELSE
      SELECT * INTO v_prod
      FROM public.products
      WHERE id = (v_item ->> 'product_id')::uuid AND venue_id = p_venue_id AND active = true;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'PRODUCT_NOT_FOUND' USING ERRCODE = 'P0002';
      END IF;

      IF v_qty < v_prod.min_order_qty THEN
        RAISE EXCEPTION 'MIN_QTY_NOT_MET' USING ERRCODE = '22023';
      END IF;

      v_unit_cents := v_prod.base_price_cents;
      IF nullif(btrim(coalesce(v_item ->> 'variant_id', '')), '') IS NOT NULL THEN
        SELECT * INTO v_var
        FROM public.product_variants
        WHERE id = (v_item ->> 'variant_id')::uuid AND product_id = v_prod.id AND venue_id = p_venue_id AND active = true;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'VARIANT_NOT_FOUND' USING ERRCODE = 'P0002';
        END IF;
        IF v_prod.stock_mode = 'tracked' AND v_var.stock_qty < ceil(v_qty) THEN
          RAISE EXCEPTION 'OUT_OF_STOCK' USING ERRCODE = '22023';
        END IF;
        v_unit_cents := greatest(0, v_prod.base_price_cents + v_var.price_delta_cents);
      ELSIF v_prod.stock_mode = 'tracked' AND v_prod.stock_qty < ceil(v_qty) THEN
        RAISE EXCEPTION 'OUT_OF_STOCK' USING ERRCODE = '22023';
      END IF;

      v_subtotal_cents := v_subtotal_cents + round(v_unit_cents * v_qty)::integer;

      IF v_prod.age_restricted = '18' THEN
        v_req_age := '18';
      ELSIF v_prod.age_restricted = '16' AND v_req_age <> '18' THEN
        v_req_age := '16';
      END IF;
    END IF;
  END LOOP;

  IF v_req_age IN ('16', '18') AND coalesce(p_age_confirmed, false) = false THEN
    RAISE EXCEPTION 'AGE_CONFIRMATION_REQUIRED' USING ERRCODE = '22023';
  END IF;

  v_token := encode(gen_random_bytes(16), 'hex');
  v_token_hash := encode(digest(v_token, 'sha256'), 'hex');
  v_expires_at := CASE
    WHEN p_arrive_at IS NOT NULL THEN greatest(now() + make_interval(mins => v_exp_min), p_arrive_at + interval '30 minutes')
    ELSE now() + make_interval(mins => v_exp_min)
  END;

  LOOP
    v_attempt := v_attempt + 1;
    v_short := lpad((floor(random() * 9000)::integer + 1000)::text, 4, '0');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.order_codes oc
      WHERE oc.venue_id = p_venue_id AND oc.status = 'active' AND oc.short_code = v_short
    );
    IF v_attempt > 40 THEN
      RAISE EXCEPTION 'Could not allocate order code' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  SELECT coalesce(nullif(btrim(coalesce(p_customer_name, '')), ''), p.display_name, '')
  INTO v_cust_name
  FROM public.profiles p WHERE p.id = v_uid;

  IF v_guest_mode THEN
    v_cust_name := left(coalesce(nullif(btrim(coalesce(p_guest ->> 'name', '')), ''), nullif(btrim(coalesce(p_customer_name, '')), ''), ''), 80);
  END IF;

  INSERT INTO public.orders (
    venue_id, customer_id, customer_name, order_code, fulfilment, order_mode,
    slot_start, arrive_at, subtotal_cents, delivery_fee_cents, total_cents,
    requires_age, age_confirmed, status, notes,
    guest_email, guest_phone, guest_locale, guest_token_hash, guest_token_expires_at, guest_news_opt_in
  )
  VALUES (
    p_venue_id, v_uid, coalesce(v_cust_name, ''), v_short, 'pickup',
    CASE WHEN p_arrive_at IS NOT NULL THEN 'pickup' ELSE 'counter' END,
    p_arrive_at, p_arrive_at, v_subtotal_cents, 0, v_subtotal_cents,
    v_req_age, coalesce(p_age_confirmed, false), 'draft',
    nullif(btrim(coalesce(p_notes, '')), ''),
    CASE WHEN v_guest_mode THEN nullif(btrim(coalesce(p_guest ->> 'email', '')), '') END,
    CASE WHEN v_guest_mode THEN nullif(btrim(coalesce(p_guest ->> 'phone', '')), '') END,
    CASE WHEN v_guest_mode THEN CASE WHEN p_guest ->> 'locale' = 'en' THEN 'en' ELSE 'nl-BE' END END,
    CASE WHEN v_guest_mode THEN nullif(p_guest ->> 'token_hash', '') END,
    CASE WHEN v_guest_mode THEN nullif(p_guest ->> 'token_expires_at', '')::timestamptz END,
    CASE WHEN v_guest_mode THEN coalesce((p_guest ->> 'news_opt_in')::boolean, false) ELSE false END
  )
  RETURNING * INTO v_order;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := round(greatest(0.001, least(100000, coalesce((v_item ->> 'quantity')::numeric, 1))), 3);

    IF nullif(btrim(coalesce(v_item ->> 'bundle_id', '')), '') IS NOT NULL THEN
      SELECT * INTO v_bundle FROM public.bundles WHERE id = (v_item ->> 'bundle_id')::uuid AND venue_id = p_venue_id;
      INSERT INTO public.order_items (
        order_id, venue_id, bundle_id, product_name, quantity, unit, unit_price_cents, age_restricted
      )
      VALUES (v_order.id, p_venue_id, v_bundle.id, v_bundle.name, v_qty, 'bundle', v_bundle.price_cents, v_req_age);
      v_items_out := v_items_out || jsonb_build_array(jsonb_build_object(
        'name', v_bundle.name, 'quantity', v_qty, 'unit', 'bundle', 'unit_price_cents', v_bundle.price_cents
      ));
    ELSE
      SELECT * INTO v_prod FROM public.products WHERE id = (v_item ->> 'product_id')::uuid AND venue_id = p_venue_id;
      v_unit_cents := v_prod.base_price_cents;
      v_var := NULL;
      IF nullif(btrim(coalesce(v_item ->> 'variant_id', '')), '') IS NOT NULL THEN
        SELECT * INTO v_var FROM public.product_variants
        WHERE id = (v_item ->> 'variant_id')::uuid AND product_id = v_prod.id AND venue_id = p_venue_id;
        IF FOUND THEN
          v_unit_cents := greatest(0, v_prod.base_price_cents + v_var.price_delta_cents);
        END IF;
      END IF;
      v_label := CASE WHEN v_var.id IS NOT NULL THEN v_prod.name || ' (' || v_var.name || ')' ELSE v_prod.name END;
      INSERT INTO public.order_items (
        order_id, venue_id, product_id, variant_id, product_name, quantity, unit, unit_price_cents, age_restricted
      )
      VALUES (
        v_order.id, p_venue_id, v_prod.id,
        CASE WHEN v_var.id IS NOT NULL THEN v_var.id ELSE NULL END,
        v_label, v_qty, v_prod.unit, v_unit_cents, v_prod.age_restricted
      );
      v_items_out := v_items_out || jsonb_build_array(jsonb_build_object(
        'name', v_label, 'quantity', v_qty, 'unit', v_prod.unit, 'unit_price_cents', v_unit_cents
      ));
    END IF;
  END LOOP;

  INSERT INTO public.order_codes (
    venue_id, basket_id, customer_id, token_hash, short_code, expires_at, status
  )
  VALUES (
    p_venue_id, v_order.id, v_uid, v_token_hash, v_short, v_expires_at, 'active'
  )
  RETURNING * INTO v_code_row;

  PERFORM public.write_audit_log(
    p_venue_id, 'create_order_code', 'order_codes', v_code_row.id::text,
    jsonb_build_object('order_id', v_order.id, 'short_code', v_short, 'arrive_at', p_arrive_at, 'guest', v_guest_mode)
  );

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'order_code_id', v_code_row.id,
    'venue_id', p_venue_id,
    'token', v_token,
    'short_code', v_short,
    'expires_at', v_expires_at,
    'arrive_at', p_arrive_at,
    'total_cents', v_subtotal_cents,
    'requires_age', v_req_age,
    'items', v_items_out
  );
END;
$$;
GRANT EXECUTE ON FUNCTION public.create_order_code(uuid, jsonb, timestamptz, boolean, text, text, jsonb) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.create_order_code(uuid, jsonb, timestamptz, boolean, text, text, jsonb) FROM PUBLIC, anon;

-- [5/9] notify_booking_status_change (vorige versie: 0010 l. 1841) — gastmails bij statuswijziging
CREATE OR REPLACE FUNCTION public.notify_booking_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_settings jsonb;
  v_tz text;
  v_local_date text;
  v_local_time text;
  v_cust_locale text := 'nl-BE';
  v_cust_name text := '';
  v_cust_email text;
  v_base_payload jsonb;
  v_rendered jsonb;
  v_template text;
  v_actor uuid := auth.uid();
  v_actor_is_staff boolean := false;
  v_owner record;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = NEW.venue_id;
  IF NOT FOUND THEN RETURN NEW; END IF;

  v_settings := public.get_effective_booking_settings(NEW.venue_id);
  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_local_date := to_char(NEW.start_at AT TIME ZONE v_tz, 'DD/MM/YYYY');
  v_local_time := to_char(NEW.start_at AT TIME ZONE v_tz, 'HH24:MI');

  IF NEW.customer_id IS NOT NULL THEN
    SELECT coalesce(p.locale, 'nl-BE'), coalesce(nullif(btrim(NEW.customer_name), ''), p.display_name, '')
    INTO v_cust_locale, v_cust_name
    FROM public.profiles p
    WHERE p.id = NEW.customer_id;

    SELECT u.email INTO v_cust_email FROM auth.users u WHERE u.id = NEW.customer_id;
  ELSE
    v_cust_name := coalesce(NEW.customer_name, '');
  END IF;

  IF v_actor IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.venue_staff vs
      WHERE vs.venue_id = NEW.venue_id AND vs.user_id = v_actor AND vs.active = true
    ) INTO v_actor_is_staff;
  END IF;

  v_base_payload := jsonb_build_object(
    'booking_id', NEW.id,
    'venue_id', NEW.venue_id,
    'venue_name', v_venue.name,
    'kind', NEW.kind,
    'old_status', CASE WHEN TG_OP = 'UPDATE' THEN OLD.status ELSE NULL END,
    'new_status', NEW.status,
    'start_at', NEW.start_at,
    'end_at', NEW.end_at,
    'date', v_local_date,
    'time', v_local_time,
    'party_size', NEW.party_size,
    'service_name', NEW.service_name,
    'customer_name', v_cust_name,
    'cancelled_reason', NEW.cancelled_reason,
    'venue_slug', v_venue.slug,
    'venue_address', btrim(concat_ws(', ', nullif(btrim(coalesce(v_venue.address, '')), ''), nullif(btrim(concat_ws(' ', v_venue.postcode, v_venue.city)), '')))
  );

  IF TG_OP = 'INSERT' THEN
    IF NEW.customer_id IS NOT NULL THEN
      v_template := CASE
        WHEN NEW.status IN ('confirmed', 'booked', 'reserved') THEN 'booking.confirmed'
        ELSE 'booking.requested'
      END;
      v_rendered := public.render_booking_notification(v_template, v_cust_locale, v_base_payload);

      PERFORM public.enqueue_notification(
        NEW.customer_id, NULL, NEW.venue_id, v_template,
        v_base_payload || v_rendered, 'in_app', now()
      );
      IF v_cust_email IS NOT NULL THEN
        PERFORM public.enqueue_notification(
          NEW.customer_id, v_cust_email, NEW.venue_id, v_template,
          v_base_payload || v_rendered, 'email', now()
        );
      END IF;

      -- Schedule 24h reminder (§5.0, §5.2) when confirmed/booked and > 24h away.
      IF NEW.status IN ('confirmed', 'booked', 'reserved')
         AND coalesce((v_settings ->> 'reminder_24h_enabled')::boolean, true)
         AND NEW.start_at > now() + interval '24 hours'
      THEN
        v_rendered := public.render_booking_notification('booking.reminder_24h', v_cust_locale, v_base_payload);
        PERFORM public.enqueue_notification(
          NEW.customer_id, NULL, NEW.venue_id, 'booking.reminder_24h',
          v_base_payload || v_rendered, 'in_app', NEW.start_at - interval '24 hours'
        );
        IF v_cust_email IS NOT NULL THEN
          PERFORM public.enqueue_notification(
            NEW.customer_id, v_cust_email, NEW.venue_id, 'booking.reminder_24h',
            v_base_payload || v_rendered, 'email', NEW.start_at - interval '24 hours'
          );
        END IF;
      END IF;
    END IF;

    IF NOT v_actor_is_staff AND NEW.source <> 'staff' THEN
      FOR v_owner IN
        SELECT vs.user_id, coalesce(p.locale, 'nl-BE') AS owner_locale
        FROM public.venue_staff vs
        LEFT JOIN public.profiles p ON p.id = vs.user_id
        WHERE vs.venue_id = NEW.venue_id AND vs.role = 'owner' AND vs.active = true
      LOOP
        v_rendered := public.render_booking_notification('booking.new_for_venue', v_owner.owner_locale, v_base_payload);
        PERFORM public.enqueue_notification(
          v_owner.user_id, NULL, NEW.venue_id, 'booking.new_for_venue',
          v_base_payload || v_rendered, 'in_app', now()
        );
      END LOOP;

      IF nullif(btrim(coalesce(v_venue.email, '')), '') IS NOT NULL THEN
        v_rendered := public.render_booking_notification('booking.new_for_venue', 'nl-BE', v_base_payload);
        PERFORM public.enqueue_notification(
          NULL, v_venue.email, NEW.venue_id, 'booking.new_for_venue',
          v_base_payload || v_rendered, 'email', now()
        );
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.status = 'cancelled' THEN
    -- P14: een gast die zelf annuleert (guest_cancel_booking zet primo.guest_actor) telt als klant-annulering.
    IF (NOT v_actor_is_staff AND v_actor IS NOT NULL AND v_actor = NEW.customer_id)
       OR (v_actor IS NULL AND NEW.customer_id IS NULL AND NEW.guest_email IS NOT NULL
           AND coalesce(current_setting('primo.guest_actor', true), '') = 'on')
    THEN
      FOR v_owner IN
        SELECT vs.user_id, coalesce(p.locale, 'nl-BE') AS owner_locale
        FROM public.venue_staff vs
        LEFT JOIN public.profiles p ON p.id = vs.user_id
        WHERE vs.venue_id = NEW.venue_id AND vs.role = 'owner' AND vs.active = true
      LOOP
        v_rendered := public.render_booking_notification('booking.cancelled_by_customer', v_owner.owner_locale, v_base_payload);
        PERFORM public.enqueue_notification(
          v_owner.user_id, NULL, NEW.venue_id, 'booking.cancelled_by_customer',
          v_base_payload || v_rendered, 'in_app', now()
        );
      END LOOP;
      IF nullif(btrim(coalesce(v_venue.email, '')), '') IS NOT NULL THEN
        v_rendered := public.render_booking_notification('booking.cancelled_by_customer', 'nl-BE', v_base_payload);
        PERFORM public.enqueue_notification(
          NULL, v_venue.email, NEW.venue_id, 'booking.cancelled_by_customer',
          v_base_payload || v_rendered, 'email', now()
        );
      END IF;
    ELSIF NEW.customer_id IS NOT NULL THEN
      v_rendered := public.render_booking_notification('booking.cancelled', v_cust_locale, v_base_payload);
      PERFORM public.enqueue_notification(
        NEW.customer_id, NULL, NEW.venue_id, 'booking.cancelled',
        v_base_payload || v_rendered, 'in_app', now()
      );
      IF v_cust_email IS NOT NULL THEN
        PERFORM public.enqueue_notification(
          NEW.customer_id, v_cust_email, NEW.venue_id, 'booking.cancelled',
          v_base_payload || v_rendered, 'email', now()
        );
      END IF;
    ELSIF NEW.guest_email IS NOT NULL THEN
      -- P14: de zaak annuleert een gastreservatie → mail naar het gast-e-mailadres
      v_rendered := public.render_booking_notification('booking.cancelled', coalesce(NEW.guest_locale, 'nl-BE'), v_base_payload);
      PERFORM public.enqueue_notification(
        NULL, NEW.guest_email, NEW.venue_id, 'booking.cancelled',
        v_base_payload || v_rendered || jsonb_build_object('guest', true), 'email', now()
      );
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.customer_id IS NOT NULL THEN
    v_template := CASE
      WHEN NEW.status IN ('confirmed', 'booked', 'reserved') THEN 'booking.confirmed'
      ELSE 'booking.' || NEW.status
    END;
    v_rendered := public.render_booking_notification(v_template, v_cust_locale, v_base_payload);
    PERFORM public.enqueue_notification(
      NEW.customer_id, NULL, NEW.venue_id, v_template,
      v_base_payload || v_rendered, 'in_app', now()
    );
    IF NEW.status IN ('confirmed', 'booked', 'reserved') AND v_cust_email IS NOT NULL THEN
      PERFORM public.enqueue_notification(
        NEW.customer_id, v_cust_email, NEW.venue_id, v_template,
        v_base_payload || v_rendered, 'email', now()
      );
    END IF;

    -- Schedule 24h reminder when an owner approves a requested booking.
    IF OLD.status = 'requested'
       AND NEW.status IN ('confirmed', 'booked')
       AND coalesce((v_settings ->> 'reminder_24h_enabled')::boolean, true)
       AND NEW.start_at > now() + interval '24 hours'
    THEN
      v_rendered := public.render_booking_notification('booking.reminder_24h', v_cust_locale, v_base_payload);
      PERFORM public.enqueue_notification(
        NEW.customer_id, NULL, NEW.venue_id, 'booking.reminder_24h',
        v_base_payload || v_rendered, 'in_app', NEW.start_at - interval '24 hours'
      );
    END IF;
  ELSIF NEW.guest_email IS NOT NULL THEN
    -- P14: statusmail voor gasten (bevestigd na goedkeuring, niet opgedaagd) + herinnering na goedkeuring
    IF NEW.status IN ('confirmed', 'booked', 'reserved', 'no_show') THEN
      v_template := CASE
        WHEN NEW.status IN ('confirmed', 'booked', 'reserved') THEN 'booking.confirmed'
        ELSE 'booking.' || NEW.status
      END;
      v_rendered := public.render_booking_notification(v_template, coalesce(NEW.guest_locale, 'nl-BE'), v_base_payload);
      PERFORM public.enqueue_notification(
        NULL, NEW.guest_email, NEW.venue_id, v_template,
        v_base_payload || v_rendered || jsonb_build_object('guest', true), 'email', now()
      );
    END IF;

    IF OLD.status = 'requested'
       AND NEW.status IN ('confirmed', 'booked')
       AND coalesce((v_settings ->> 'reminder_24h_enabled')::boolean, true)
       AND NEW.start_at > now() + interval '24 hours'
    THEN
      v_rendered := public.render_booking_notification('booking.reminder_24h', coalesce(NEW.guest_locale, 'nl-BE'), v_base_payload);
      PERFORM public.enqueue_notification(
        NULL, NEW.guest_email, NEW.venue_id, 'booking.reminder_24h',
        v_base_payload || v_rendered || jsonb_build_object('guest', true), 'email', NEW.start_at - interval '24 hours'
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- [6/9] render_order_notification (vorige versie: 0022 l. 1133) — + order.no_show
CREATE OR REPLACE FUNCTION public.render_order_notification(
  p_template text,
  p_locale text,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_en boolean := (coalesce(p_locale, 'nl-BE') = 'en');
  v_venue text := coalesce(p_payload ->> 'venue_name', '');
  v_code text := coalesce(p_payload ->> 'order_code', '');
  v_time text := coalesce(p_payload ->> 'slot_time', '');
  v_fulfilment text := coalesce(p_payload ->> 'fulfilment', 'pickup');
  v_delivery_date text := coalesce(p_payload ->> 'delivery_date', '');
  v_subject text;
  v_body text;
BEGIN
  CASE p_template
    WHEN 'order.placed' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s received at %s', v_code, v_venue) ELSE format('Bestelling #%s ontvangen bij %s', v_code, v_venue) END;
      IF v_fulfilment = 'delivery' THEN
        v_body := CASE WHEN v_en THEN format('Scheduled for delivery on %s.', v_delivery_date) ELSE format('Levering gepland op %s.', v_delivery_date) END;
      ELSE
        v_body := CASE WHEN v_en THEN format('Pickup around %s. We will notify you when it is ready.', v_time) ELSE format('Afhaling rond %s. Je krijgt bericht zodra het klaarstaat.', v_time) END;
      END IF;
    WHEN 'order.new_for_venue' THEN
      v_subject := CASE WHEN v_en THEN format('New order #%s', v_code) ELSE format('Nieuwe bestelling #%s', v_code) END;
      IF v_fulfilment = 'delivery' THEN
        v_body := CASE WHEN v_en THEN format('Delivery order #%s for %s.', v_code, v_delivery_date) ELSE format('Leverbestelling #%s voor %s.', v_code, v_delivery_date) END;
      ELSE
        v_body := CASE WHEN v_en THEN format('Order #%s for pickup at %s.', v_code, v_time) ELSE format('Bestelling #%s voor afhaling om %s.', v_code, v_time) END;
      END IF;
    WHEN 'order.making' THEN
      v_subject := CASE WHEN v_en THEN format('Confirmed: order #%s', v_code) ELSE format('Bevestigd: bestelling #%s', v_code) END;
      v_body := CASE WHEN v_en THEN format('Order #%s is being made at the counter at %s.', v_code, v_venue) ELSE format('Bestelling #%s is in de maak aan de toog bij %s.', v_code, v_venue) END;
    WHEN 'order.accepted' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s accepted by %s', v_code, v_venue) ELSE format('Bestelling #%s aanvaard door %s', v_code, v_venue) END;
      v_body := CASE WHEN v_en THEN 'Your order is confirmed.' ELSE 'Je bestelling is aanvaard.' END;
    WHEN 'order.preparing' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s is being prepared', v_code) ELSE format('Bestelling #%s is in voorbereiding', v_code) END;
      v_body := CASE WHEN v_en THEN 'Your order is now being prepared.' ELSE 'We zijn bezig met je bestelling.' END;
    WHEN 'order.ready' THEN
      v_subject := CASE WHEN v_en THEN format('Your order #%s is ready!', v_code) ELSE format('Je bestelling #%s is klaar!', v_code) END;
      v_body := CASE WHEN v_en THEN format('Ready at the counter at %s.', v_venue) ELSE format('Klaar aan de toog bij %s.', v_venue) END;
    WHEN 'order.out_for_delivery' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s is on its way!', v_code) ELSE format('Bestelling #%s is onderweg!', v_code) END;
      v_body := CASE WHEN v_en THEN format('%s is delivering order #%s.', v_venue, v_code) ELSE format('%s levert bestelling #%s.', v_venue, v_code) END;
    WHEN 'order.completed' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s completed', v_code) ELSE format('Bestelling #%s afgerond', v_code) END;
      v_body := CASE WHEN v_en THEN format('Thank you for ordering at %s.', v_venue) ELSE format('Bedankt voor je bestelling bij %s.', v_venue) END;
    WHEN 'order.no_show' THEN
      -- P14: niet afgehaald → vooraf bestellen bij deze zaak staat 90 dagen uit voor dit e-mailadres
      v_subject := CASE WHEN v_en THEN format('Order #%s was not picked up', v_code) ELSE format('Bestelling #%s niet afgehaald', v_code) END;
      v_body := CASE
        WHEN v_en THEN format('%s marked your order as not picked up. Ordering ahead at %s is paused for 90 days; ordering at the counter still works.', v_venue, v_venue)
        ELSE format('%s heeft je bestelling als niet afgehaald aangeduid. Vooraf bestellen bij %s kan 90 dagen niet; aan de toog bestellen kan wel.', v_venue, v_venue)
      END;
    WHEN 'order.rejected' THEN
      v_subject := CASE WHEN v_en THEN format('Order #%s was not accepted', v_code) ELSE format('Bestelling #%s niet aangenomen', v_code) END;
      v_body := CASE WHEN v_en THEN coalesce(p_payload ->> 'rejected_reason', 'Ask at the counter.') ELSE coalesce(p_payload ->> 'rejected_reason', 'Vraag het even aan de toog.') END;
    ELSE
      v_subject := CASE WHEN v_en THEN format('Order #%s updated', v_code) ELSE format('Update voor bestelling #%s', v_code) END;
      v_body := CASE WHEN v_en THEN format('Status: %s', coalesce(p_payload ->> 'new_status', '')) ELSE format('Status: %s', coalesce(p_payload ->> 'new_status', '')) END;
  END CASE;

  RETURN jsonb_build_object(
    'locale', CASE WHEN v_en THEN 'en' ELSE 'nl-BE' END,
    'subject', v_subject,
    'body', v_body
  );
END;
$$;

-- [7/9] notify_order_status_change (vorige versie: 0022 l. 1202) — gastmails bij statuswijziging
CREATE OR REPLACE FUNCTION public.notify_order_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_tz text;
  v_slot_time text;
  v_cust_locale text := 'nl-BE';
  v_payload jsonb;
  v_rendered jsonb;
  v_owner record;
BEGIN
  -- W41: draft counter Bestelcodes wait for scan without pushing the owner or customer
  IF TG_OP = 'INSERT' AND NEW.status = 'draft' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = NEW.venue_id;
  IF NOT FOUND THEN RETURN NEW; END IF;

  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_slot_time := CASE
    WHEN NEW.slot_start IS NOT NULL THEN to_char(NEW.slot_start AT TIME ZONE v_tz, 'HH24:MI')
    ELSE ''
  END;

  IF NEW.customer_id IS NOT NULL THEN
    SELECT coalesce(p.locale, 'nl-BE') INTO v_cust_locale
    FROM public.profiles p WHERE p.id = NEW.customer_id;
  END IF;

  v_payload := jsonb_build_object(
    'order_id', NEW.id,
    'order_code', NEW.order_code,
    'venue_id', NEW.venue_id,
    'venue_name', v_venue.name,
    'fulfilment', NEW.fulfilment,
    'delivery_date', coalesce(NEW.delivery_date::text, ''),
    'new_status', NEW.status,
    'slot_time', v_slot_time,
    'rejected_reason', NEW.rejected_reason
  );

  IF TG_OP = 'INSERT' THEN
    IF NEW.customer_id IS NOT NULL THEN
      v_rendered := public.render_order_notification('order.placed', v_cust_locale, v_payload);
      PERFORM public.enqueue_notification(
        NEW.customer_id, NULL, NEW.venue_id, 'order.placed',
        v_payload || v_rendered, 'in_app', now()
      );
    END IF;

    FOR v_owner IN
      SELECT vs.user_id, coalesce(p.locale, 'nl-BE') AS owner_locale
      FROM public.venue_staff vs
      LEFT JOIN public.profiles p ON p.id = vs.user_id
      WHERE vs.venue_id = NEW.venue_id AND vs.role IN ('owner', 'staff') AND vs.active = true
    LOOP
      v_rendered := public.render_order_notification('order.new_for_venue', v_owner.owner_locale, v_payload);
      PERFORM public.enqueue_notification(
        v_owner.user_id, NULL, NEW.venue_id, 'order.new_for_venue',
        v_payload || v_rendered, 'in_app', now()
      );
    END LOOP;

    RETURN NEW;
  END IF;

  IF NEW.customer_id IS NOT NULL THEN
    v_rendered := public.render_order_notification('order.' || NEW.status, v_cust_locale, v_payload);
    PERFORM public.enqueue_notification(
      NEW.customer_id, NULL, NEW.venue_id, 'order.' || NEW.status,
      v_payload || v_rendered, 'in_app', now()
    );
  ELSIF NEW.guest_email IS NOT NULL
        AND NEW.status IN ('accepted', 'making', 'ready', 'rejected', 'no_show')
        AND coalesce(current_setting('primo.guest_actor', true), '') <> 'on'
  THEN
    -- P14: gastbestelling (geen account): statusmail naar het gast-e-mailadres
    v_rendered := public.render_order_notification('order.' || NEW.status, coalesce(NEW.guest_locale, 'nl-BE'), v_payload);
    PERFORM public.enqueue_notification(
      NULL, NEW.guest_email, NEW.venue_id, 'order.' || NEW.status,
      v_payload || v_rendered || jsonb_build_object('guest', true), 'email', now()
    );
  END IF;

  RETURN NEW;
END;
$$;

-- [8/9] get_effective_ordering_settings (vorige versie: 0022 l. 208) — + gast-standaarden
CREATE OR REPLACE FUNCTION public.get_effective_ordering_settings(p_venue_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_saved jsonb;
  v_cat_default text := 'option_off';
  v_default_preorder boolean;
  v_defaults jsonb;
BEGIN
  SELECT coalesce(vs.ordering, '{}'::jsonb)
  INTO v_saved
  FROM public.venue_settings vs
  WHERE vs.venue_id = p_venue_id;

  SELECT coalesce(c.preorder_default, 'option_off')
  INTO v_cat_default
  FROM public.venues v
  LEFT JOIN public.categories c ON c.id = v.category_id
  WHERE v.id = p_venue_id;

  v_default_preorder := (v_cat_default = 'on_timed');

  v_defaults := jsonb_build_object(
    'preorder_enabled', v_default_preorder,
    'min_lead_min', 15,
    'max_per_slot', 8,
    'pause_until', NULL,
    'code_expiry_min', 15,
    -- P14: gasten mogen vooraf bestellen na een e-mailcode; de zaak kan dit uitzetten en een maximumbedrag kiezen
    'guest_preorder_enabled', true,
    'guest_preorder_max_cents', 5000
  );

  RETURN v_defaults || coalesce(v_saved, '{}'::jsonb);
END;
$$;

-- [9/9] save_venue_ordering_settings (vorige versie: 0022 l. 248) — gastinstellingen begrenzen
CREATE OR REPLACE FUNCTION public.save_venue_ordering_settings(
  p_venue_id uuid,
  p_ordering jsonb
)
RETURNS public.venue_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.venue_settings;
  v_merged jsonb;
  v_lead integer;
  v_cap integer;
  v_exp integer;
  v_guest_max integer;
BEGIN
  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_ordering IS NULL OR jsonb_typeof(p_ordering) <> 'object' THEN
    RAISE EXCEPTION 'Ordering settings must be a JSON object' USING ERRCODE = '22023';
  END IF;

  v_lead := greatest(5, least(240, coalesce((p_ordering ->> 'min_lead_min')::integer, 15)));
  v_cap := greatest(1, least(100, coalesce((p_ordering ->> 'max_per_slot')::integer, 8)));
  v_exp := greatest(5, least(60, coalesce((p_ordering ->> 'code_expiry_min')::integer, 15)));
  -- P14: maximumbedrag voor gastbestellingen vooraf tussen €5 en €500 (standaard €50)
  v_guest_max := greatest(500, least(50000, coalesce((p_ordering ->> 'guest_preorder_max_cents')::integer, 5000)));

  v_merged := p_ordering || jsonb_build_object(
    'min_lead_min', v_lead,
    'max_per_slot', v_cap,
    'code_expiry_min', v_exp,
    'guest_preorder_max_cents', v_guest_max
  );

  IF p_ordering ? 'guest_preorder_enabled' THEN
    v_merged := v_merged || jsonb_build_object('guest_preorder_enabled', coalesce((p_ordering ->> 'guest_preorder_enabled')::boolean, true));
  END IF;

  INSERT INTO public.venue_settings (venue_id, ordering)
  VALUES (p_venue_id, v_merged)
  ON CONFLICT (venue_id) DO UPDATE
    SET ordering = public.venue_settings.ordering || EXCLUDED.ordering,
        updated_at = now()
  RETURNING * INTO v_row;

  PERFORM public.emit_venue_event(p_venue_id, 'ordering', p_venue_id::text, 'ordering_settings_updated');
  PERFORM public.write_audit_log(
    p_venue_id,
    'save_venue_ordering_settings',
    'venue_settings',
    p_venue_id::text,
    jsonb_build_object(
      'preorder_enabled', v_merged -> 'preorder_enabled',
      'max_per_slot', v_cap,
      'guest_preorder_enabled', v_merged -> 'guest_preorder_enabled',
      'guest_preorder_max_cents', v_guest_max
    )
  );
  RETURN v_row;
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Gast-RPC's: reserveren (geen code)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_guest_booking(
  p_venue_id uuid,
  p_kind text,
  p_start_at timestamptz,
  p_guest_name text,
  p_guest_email text,
  p_guest_phone text DEFAULT NULL,
  p_end_at timestamptz DEFAULT NULL,
  p_party_size integer DEFAULT NULL,
  p_service_name text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_service_id uuid DEFAULT NULL,
  p_staff_id uuid DEFAULT NULL,
  p_resource_id uuid DEFAULT NULL,
  p_extra_fields jsonb DEFAULT '{}'::jsonb,
  p_place_preference text DEFAULT NULL,
  p_wishes text[] DEFAULT '{}'::text[],
  p_is_group_request boolean DEFAULT false,
  p_duo_booking boolean DEFAULT false,
  p_postcode text DEFAULT NULL,
  p_news_opt_in boolean DEFAULT false,
  p_locale text DEFAULT 'nl-BE'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_name text := left(btrim(coalesce(p_guest_name, '')), 80);
  v_email text;
  v_phone text;
  v_email_hash text;
  v_ip text;
  v_token text;
  v_locale text := CASE WHEN p_locale = 'en' THEN 'en' ELSE 'nl-BE' END;
  v_row public.bookings;
  v_venue public.venues;
  v_err text;
  v_state text;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'USE_ACCOUNT' USING ERRCODE = '42501';
  END IF;

  IF v_name = '' THEN
    RAISE EXCEPTION 'GUEST_NAME_REQUIRED' USING ERRCODE = '22023';
  END IF;

  v_email := public.guest_normalize_email(p_guest_email);
  v_phone := public.guest_normalize_phone(p_guest_phone);
  v_email_hash := public.guest_sha256(v_email);
  v_ip := public.guest_request_ip_hash();

  -- Strikte limieten: per IP-hash, per e-mail, per e-mail bij deze zaak, per telefoon, per zaak.
  PERFORM public.guest_rate('booking:ip:' || v_ip, 10, 3600);
  PERFORM public.guest_rate('booking:email:' || v_email_hash, 5, 86400);
  PERFORM public.guest_rate('booking:email-venue:' || v_email_hash || ':' || p_venue_id::text, 3, 86400);
  IF v_phone IS NOT NULL THEN
    PERFORM public.guest_rate('booking:phone:' || public.guest_sha256(v_phone), 5, 86400);
  END IF;
  PERFORM public.guest_rate('booking:venue:' || p_venue_id::text, 60, 3600);

  v_token := public.guest_new_token();

  -- Eigen blok: een mislukte poging (vol, gesloten …) wordt teruggedraaid, maar telt wel mee in de limieten
  -- hierboven. De fout komt terug als {"error": "<CODE>"} in plaats van een exception.
  BEGIN
  SELECT * INTO v_row
  FROM public.create_booking(
    p_venue_id := p_venue_id,
    p_kind := p_kind,
    p_start_at := p_start_at,
    p_end_at := p_end_at,
    p_party_size := p_party_size,
    p_service_name := p_service_name,
    p_notes := p_notes,
    p_service_id := p_service_id,
    p_staff_id := p_staff_id,
    p_resource_id := p_resource_id,
    p_source := 'hub',
    p_extra_fields := coalesce(p_extra_fields, '{}'::jsonb),
    p_customer_name := v_name,
    p_place_preference := p_place_preference,
    p_wishes := coalesce(p_wishes, '{}'::text[]),
    p_is_group_request := coalesce(p_is_group_request, false),
    p_duo_booking := coalesce(p_duo_booking, false),
    p_postcode := p_postcode,
    p_guest := jsonb_build_object(
      'name', v_name,
      'email', v_email,
      'phone', v_phone,
      'locale', v_locale,
      'token_hash', public.guest_sha256(v_token),
      'token_expires_at', public.guest_token_expiry(coalesce(p_end_at, p_start_at)),
      'news_opt_in', coalesce(p_news_opt_in, false)
    )
  );

  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT, v_state = RETURNED_SQLSTATE;
    RETURN jsonb_build_object('error', v_err, 'code', v_state);
  END;

  SELECT * INTO v_venue FROM public.venues WHERE id = v_row.venue_id;

  IF coalesce(p_news_opt_in, false) THEN
    PERFORM public.guest_record_news_consent(p_venue_id, v_email, v_ip, 'guest_booking', v_row.id, NULL);
  END IF;

  PERFORM public.guest_enqueue_booking_mails(v_row, v_venue, v_token);

  RETURN jsonb_build_object('booking', public.guest_booking_summary(v_row), 'token', v_token);
END;
$$;

CREATE OR REPLACE FUNCTION public.guest_booking_by_token(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_hash text := public.guest_token_hash(p_token);
  v_row public.bookings;
  v_venue public.venues;
  v_settings jsonb;
BEGIN
  IF v_hash IS NULL THEN
    RETURN NULL;
  END IF;

  PERFORM public.guest_rate('token:ip:' || public.guest_request_ip_hash(), 120, 3600);

  SELECT * INTO v_row FROM public.bookings WHERE guest_token_hash = v_hash;
  IF NOT FOUND OR v_row.guest_token_expires_at IS NULL OR v_row.guest_token_expires_at <= now() THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = v_row.venue_id;
  v_settings := public.get_effective_booking_settings(v_row.venue_id);

  RETURN public.guest_booking_summary(v_row) || jsonb_build_object(
    'venue', jsonb_build_object(
      'id', v_venue.id,
      'slug', v_venue.slug,
      'name', v_venue.name,
      'address', public.guest_venue_address(v_venue),
      'look_slug', v_venue.look_slug,
      'business_type', v_venue.business_type,
      'timezone', v_venue.timezone
    ),
    'free_cancel_hours', coalesce((v_settings ->> 'free_cancel_hours')::integer, 24),
    'can_change', (v_row.status NOT IN ('cancelled', 'no_show', 'done', 'skipped') AND v_row.start_at > now()),
    'news_opt_in', v_row.guest_news_opt_in,
    'linked_to_account', v_row.customer_id IS NOT NULL
  );
END;
$$;

-- Annulering via de persoonlijke link → bevestigingsmail naar de gast (veiligheidssignaal), zonder link.
CREATE OR REPLACE FUNCTION public.guest_enqueue_cancel_confirmation(
  p_kind text,
  p_venue_id uuid,
  p_email text,
  p_locale text,
  p_payload jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_en boolean := (coalesce(p_locale, 'nl-BE') = 'en');
  v_venue text := coalesce(p_payload ->> 'venue_name', '');
  v_subject text;
  v_body text;
BEGIN
  IF p_email IS NULL THEN
    RETURN;
  END IF;

  IF p_kind = 'order' THEN
    v_subject := CASE
      WHEN v_en THEN format('Order #%s cancelled', p_payload ->> 'order_code')
      ELSE format('Bestelling #%s geannuleerd', p_payload ->> 'order_code')
    END;
    v_body := CASE
      WHEN v_en THEN format('Your order #%s at %s was cancelled with your personal link. Wasn''t this you? Please contact %s right away.', p_payload ->> 'order_code', v_venue, v_venue)
      ELSE format('Je bestelling #%s bij %s is geannuleerd via je persoonlijke link. Was jij dit niet? Neem dan meteen contact op met %s.', p_payload ->> 'order_code', v_venue, v_venue)
    END;
  ELSE
    v_subject := CASE
      WHEN v_en THEN format('Cancelled: %s, %s at %s', v_venue, p_payload ->> 'date', p_payload ->> 'time')
      ELSE format('Geannuleerd: %s, %s om %s', v_venue, p_payload ->> 'date', p_payload ->> 'time')
    END;
    v_body := CASE
      WHEN v_en THEN format('Your booking at %s on %s at %s was cancelled with your personal link. Wasn''t this you? Please contact %s right away.', v_venue, p_payload ->> 'date', p_payload ->> 'time', v_venue)
      ELSE format('Je reservatie bij %s op %s om %s is geannuleerd via je persoonlijke link. Was jij dit niet? Neem dan meteen contact op met %s.', v_venue, p_payload ->> 'date', p_payload ->> 'time', v_venue)
    END;
  END IF;

  PERFORM public.enqueue_notification(
    NULL, p_email, p_venue_id, p_kind || '.cancelled_by_guest',
    p_payload || jsonb_build_object(
      'guest', true,
      'locale', CASE WHEN v_en THEN 'en' ELSE 'nl-BE' END,
      'subject', v_subject,
      'body', v_body,
      'footer', CASE WHEN v_en THEN format('You receive this email via Primo on behalf of %s.', v_venue) ELSE format('Je krijgt deze e-mail via Primo namens %s.', v_venue) END
    ),
    'email', now()
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guest_enqueue_cancel_confirmation(text, uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guest_cancel_booking(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_hash text := public.guest_token_hash(p_token);
  v_old public.bookings;
  v_row public.bookings;
BEGIN
  PERFORM public.guest_rate('cancel:ip:' || public.guest_request_ip_hash(), 20, 3600);

  SELECT * INTO v_old FROM public.bookings WHERE guest_token_hash = v_hash FOR UPDATE;
  IF v_hash IS NULL OR NOT FOUND OR v_old.guest_token_expires_at IS NULL OR v_old.guest_token_expires_at <= now() THEN
    RAISE EXCEPTION 'TOKEN_INVALID' USING ERRCODE = '42501';
  END IF;

  IF v_old.status IN ('cancelled', 'no_show', 'done', 'skipped') OR v_old.start_at <= now() THEN
    RAISE EXCEPTION 'NOT_CANCELLABLE' USING ERRCODE = '22023';
  END IF;

  -- De trigger notify_booking_status_change ziet dit als annulering door de klant (zaak krijgt bericht).
  PERFORM set_config('primo.guest_actor', 'on', true);
  UPDATE public.bookings SET status = 'cancelled' WHERE id = v_old.id RETURNING * INTO v_row;
  PERFORM set_config('primo.guest_actor', '', true);

  DELETE FROM public.notifications
  WHERE status = 'queued'
    AND template = 'booking.reminder_24h'
    AND payload ->> 'booking_id' = v_row.id::text;

  -- Bevestiging naar de gast (ook een veiligheidssignaal als iemand anders de link gebruikte).
  PERFORM public.guest_enqueue_cancel_confirmation('booking', v_row.venue_id, v_row.guest_email, v_row.guest_locale,
    public.guest_booking_mail_payload(v_row, (SELECT v FROM public.venues v WHERE v.id = v_row.venue_id)));

  PERFORM public.write_audit_log(
    v_row.venue_id, 'guest_cancel_booking', 'bookings', v_row.id::text,
    jsonb_build_object('old_status', v_old.status, 'status', v_row.status)
  );

  RETURN public.guest_booking_summary(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.guest_reschedule_booking(
  p_token text,
  p_new_start_at timestamptz,
  p_new_end_at timestamptz DEFAULT NULL,
  p_staff_id uuid DEFAULT NULL,
  p_resource_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_hash text := public.guest_token_hash(p_token);
  v_id uuid;
  v_row public.bookings;
  v_venue public.venues;
BEGIN
  PERFORM public.guest_rate('reschedule:ip:' || public.guest_request_ip_hash(), 20, 3600);

  SELECT id INTO v_id FROM public.bookings WHERE guest_token_hash = v_hash;
  IF v_hash IS NULL OR v_id IS NULL THEN
    RAISE EXCEPTION 'TOKEN_INVALID' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row
  FROM public.reschedule_booking(
    p_booking_id := v_id,
    p_new_start_at := p_new_start_at,
    p_new_end_at := p_new_end_at,
    p_staff_id := p_staff_id,
    p_resource_id := p_resource_id,
    p_guest_token := lower(btrim(p_token))
  );

  UPDATE public.bookings
  SET guest_token_expires_at = public.guest_token_expiry(v_row.end_at)
  WHERE id = v_row.id
  RETURNING * INTO v_row;

  SELECT * INTO v_venue FROM public.venues WHERE id = v_row.venue_id;
  PERFORM public.guest_enqueue_booking_mails(v_row, v_venue, lower(btrim(p_token)));

  RETURN public.guest_booking_summary(v_row);
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Gast-RPC's: e-mailcode (6 cijfers) vóór vooraf bestellen
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guest_preorder_check(p_venue_id uuid, p_email_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ord jsonb := public.get_effective_ordering_settings(p_venue_id);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.venues WHERE id = p_venue_id AND status = 'published') THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;
  IF coalesce((v_ord ->> 'guest_preorder_enabled')::boolean, true) = false THEN
    RAISE EXCEPTION 'GUEST_PREORDER_DISABLED' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.guest_blocks gb
    WHERE gb.venue_id = p_venue_id AND gb.email_hash = p_email_hash AND gb.blocked_until > now()
  ) THEN
    RAISE EXCEPTION 'GUEST_BLOCKED' USING ERRCODE = '42501';
  END IF;
  RETURN v_ord;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guest_preorder_check(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.request_guest_email_code(
  p_venue_id uuid,
  p_email text,
  p_locale text DEFAULT 'nl-BE'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_email text := public.guest_normalize_email(p_email);
  v_hash text := public.guest_sha256(v_email);
  v_ip text := public.guest_request_ip_hash();
  v_locale text := CASE WHEN p_locale = 'en' THEN 'en' ELSE 'nl-BE' END;
  v_en boolean := (v_locale = 'en');
  v_venue public.venues;
  v_bytes bytea;
  v_code text;
  v_id uuid := gen_random_uuid();
  v_expires timestamptz := now() + interval '10 minutes';
BEGIN
  PERFORM public.guest_preorder_check(p_venue_id, v_hash);
  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;

  PERFORM public.guest_rate('code:email:' || v_hash, 3, 900);
  PERFORM public.guest_rate('code:email-day:' || v_hash, 8, 86400);
  PERFORM public.guest_rate('code:ip:' || v_ip, 10, 3600);
  PERFORM public.guest_rate('code:venue:' || p_venue_id::text, 200, 3600);

  -- Alleen de nieuwste code werkt.
  UPDATE public.guest_email_codes
  SET expires_at = now()
  WHERE venue_id = p_venue_id AND email_hash = v_hash AND verified_at IS NULL AND expires_at > now();

  v_bytes := extensions.gen_random_bytes(4);
  v_code := lpad((
    ((get_byte(v_bytes, 0)::bigint << 24) | (get_byte(v_bytes, 1)::bigint << 16)
      | (get_byte(v_bytes, 2)::bigint << 8) | get_byte(v_bytes, 3)::bigint) % 1000000
  )::text, 6, '0');

  INSERT INTO public.guest_email_codes (id, venue_id, email_hash, code_hash, expires_at)
  VALUES (v_id, p_venue_id, v_hash, public.guest_sha256(v_code || ':' || v_id::text), v_expires);

  PERFORM public.enqueue_notification(
    NULL, v_email, p_venue_id, 'guest.email_code',
    jsonb_build_object(
      'guest', true,
      'locale', v_locale,
      'venue_id', p_venue_id,
      'venue_name', v_venue.name,
      'code', v_code,
      'subject', CASE WHEN v_en THEN format('Your Primo code for %s', v_venue.name) ELSE format('Je Primo-code voor %s', v_venue.name) END,
      'body', CASE
        WHEN v_en THEN format('Enter this code to confirm your order at %s. It is valid for 10 minutes. Didn''t ask for it? You can ignore this email.', v_venue.name)
        ELSE format('Vul deze code in om je bestelling bij %s te bevestigen. Ze blijft 10 minuten geldig. Heb je niets gevraagd? Dan mag je deze mail negeren.', v_venue.name)
      END,
      'footer', CASE WHEN v_en THEN format('You receive this email via Primo on behalf of %s.', v_venue.name) ELSE format('Je krijgt deze e-mail via Primo namens %s.', v_venue.name) END
    ),
    'email', now()
  );

  RETURN jsonb_build_object('ok', true, 'expires_at', v_expires);
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_guest_email_code(
  p_venue_id uuid,
  p_email text,
  p_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text := public.guest_normalize_email(p_email);
  v_hash text := public.guest_sha256(v_email);
  v_row public.guest_email_codes;
  v_ticket text;
  v_expires timestamptz := now() + interval '30 minutes';
BEGIN
  PERFORM public.guest_rate('verify:ip:' || public.guest_request_ip_hash(), 30, 3600);

  SELECT * INTO v_row
  FROM public.guest_email_codes
  WHERE venue_id = p_venue_id AND email_hash = v_hash AND verified_at IS NULL AND expires_at > now()
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'expired');
  END IF;

  IF v_row.attempts >= 5 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'too_many');
  END IF;

  -- Geen RAISE bij een foute code: zo blijft de pogingenteller bewaard.
  IF public.guest_sha256(regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g') || ':' || v_row.id::text) <> v_row.code_hash THEN
    UPDATE public.guest_email_codes SET attempts = attempts + 1 WHERE id = v_row.id;
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid', 'attempts_left', greatest(0, 4 - v_row.attempts));
  END IF;

  v_ticket := public.guest_new_token();
  UPDATE public.guest_email_codes
  SET verified_at = now(),
      ticket_hash = public.guest_sha256(v_ticket),
      ticket_expires_at = v_expires
  WHERE id = v_row.id;

  RETURN jsonb_build_object('ok', true, 'ticket', v_ticket, 'expires_at', v_expires);
END;
$$;

-- Limieten voor een gastbestelling vooraf (per e-mail, IP-hash, zaak) — vóór het eigen blok, zodat ze tellen.
CREATE OR REPLACE FUNCTION public.guest_preorder_rate(p_venue_id uuid, p_email text, p_ip_hash text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_hash text := public.guest_sha256(p_email);
BEGIN
  PERFORM public.guest_rate('order:email:' || v_hash, 5, 3600);
  PERFORM public.guest_rate('order:ip:' || p_ip_hash, 10, 3600);
  PERFORM public.guest_rate('order:venue:' || p_venue_id::text, 60, 3600);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guest_preorder_rate(uuid, text, text) FROM PUBLIC, anon, authenticated;

-- Gedeelde controles voor een gastbestelling vooraf (aan, niet geblokkeerd, 1 open, geldig ticket).
CREATE OR REPLACE FUNCTION public.guest_preorder_guard(
  p_venue_id uuid,
  p_email text,
  p_ticket text,
  p_ip_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_hash text := public.guest_sha256(p_email);
  v_ord jsonb;
  v_code_id uuid;
BEGIN
  v_ord := public.guest_preorder_check(p_venue_id, v_hash);

  PERFORM pg_advisory_xact_lock(hashtextextended('guest-order:' || p_venue_id::text || ':' || v_hash, 0));

  IF EXISTS (
    SELECT 1
    FROM public.orders o
    WHERE o.venue_id = p_venue_id
      AND o.customer_id IS NULL
      AND o.guest_email = p_email
      AND o.status IN ('draft', 'placed', 'accepted', 'making', 'preparing', 'ready')
      AND coalesce(o.slot_start, o.arrive_at, o.created_at) > now() - interval '12 hours'
      AND NOT (
        o.status = 'draft'
        AND NOT EXISTS (
          SELECT 1 FROM public.order_codes oc
          WHERE oc.basket_id = o.id AND oc.status = 'active' AND oc.expires_at > now()
        )
      )
  ) THEN
    RAISE EXCEPTION 'GUEST_ORDER_OPEN' USING ERRCODE = '22023';
  END IF;

  UPDATE public.guest_email_codes
  SET ticket_consumed_at = now()
  WHERE venue_id = p_venue_id
    AND email_hash = v_hash
    AND ticket_hash = public.guest_token_hash(p_ticket)
    AND ticket_consumed_at IS NULL
    AND ticket_expires_at > now()
  RETURNING id INTO v_code_id;

  IF v_code_id IS NULL THEN
    RAISE EXCEPTION 'GUEST_VERIFICATION_REQUIRED' USING ERRCODE = '42501';
  END IF;

  RETURN v_ord;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guest_preorder_guard(uuid, text, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_guest_order(
  p_venue_id uuid,
  p_items jsonb,
  p_slot_start timestamptz,
  p_guest_name text,
  p_guest_email text,
  p_ticket text,
  p_guest_phone text DEFAULT NULL,
  p_age_confirmed boolean DEFAULT false,
  p_notes text DEFAULT NULL,
  p_news_opt_in boolean DEFAULT false,
  p_locale text DEFAULT 'nl-BE'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_name text := left(btrim(coalesce(p_guest_name, '')), 80);
  v_email text;
  v_phone text;
  v_ip text := public.guest_request_ip_hash();
  v_locale text := CASE WHEN p_locale = 'en' THEN 'en' ELSE 'nl-BE' END;
  v_ord jsonb;
  v_max integer;
  v_token text;
  v_order public.orders;
  v_venue public.venues;
  v_payload jsonb;
  v_err text;
  v_state text;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'USE_ACCOUNT' USING ERRCODE = '42501';
  END IF;
  IF v_name = '' THEN
    RAISE EXCEPTION 'GUEST_NAME_REQUIRED' USING ERRCODE = '22023';
  END IF;
  IF p_slot_start IS NULL THEN
    RAISE EXCEPTION 'PICKUP_TIME_REQUIRED' USING ERRCODE = '22023';
  END IF;

  v_email := public.guest_normalize_email(p_guest_email);
  v_phone := public.guest_normalize_phone(p_guest_phone);
  PERFORM public.guest_preorder_rate(p_venue_id, v_email, v_ip);

  -- Eigen blok: bij een fout wordt alles (ook het verbruikte ticket) teruggedraaid, de limieten blijven tellen.
  BEGIN
  v_ord := public.guest_preorder_guard(p_venue_id, v_email, p_ticket, v_ip);
  v_max := greatest(500, least(50000, coalesce((v_ord ->> 'guest_preorder_max_cents')::integer, 5000)));

  v_token := public.guest_new_token();

  SELECT * INTO v_order
  FROM public.create_order(
    p_venue_id := p_venue_id,
    p_items := p_items,
    p_slot_start := p_slot_start,
    p_age_confirmed := coalesce(p_age_confirmed, false),
    p_customer_name := v_name,
    p_notes := p_notes,
    p_fulfilment := 'pickup',
    p_guest := jsonb_build_object(
      'name', v_name,
      'email', v_email,
      'phone', v_phone,
      'locale', v_locale,
      'token_hash', public.guest_sha256(v_token),
      'token_expires_at', public.guest_token_expiry(p_slot_start),
      'news_opt_in', coalesce(p_news_opt_in, false)
    )
  );

  -- Bedrag wordt door de server berekend; te hoog → alles terugdraaien (ook het ticket blijft geldig).
  IF v_order.total_cents > v_max THEN
    RAISE EXCEPTION 'GUEST_PREORDER_MAX_AMOUNT' USING ERRCODE = '22023';
  END IF;
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT, v_state = RETURNED_SQLSTATE;
    RETURN jsonb_build_object('error', v_err, 'code', v_state, 'max_cents', v_max);
  END;

  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;

  IF coalesce(p_news_opt_in, false) THEN
    PERFORM public.guest_record_news_consent(p_venue_id, v_email, v_ip, 'guest_order', NULL, v_order.id);
  END IF;

  v_payload := public.guest_order_mail_payload(v_order, v_venue);
  PERFORM public.enqueue_notification(
    NULL, v_email, p_venue_id, 'order.placed',
    v_payload
      || public.render_order_notification('order.placed', v_locale, v_payload)
      || jsonb_build_object('secret_url', public.guest_base_url() || '/bestelling/' || v_token),
    'email', now()
  );

  RETURN jsonb_build_object(
    'order', jsonb_build_object(
      'id', v_order.id,
      'order_code', v_order.order_code,
      'status', v_order.status,
      'slot_start', v_order.slot_start,
      'total_cents', v_order.total_cents,
      'requires_age', v_order.requires_age
    ),
    'token', v_token
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_guest_order_code(
  p_venue_id uuid,
  p_items jsonb,
  p_arrive_at timestamptz DEFAULT NULL,
  p_age_confirmed boolean DEFAULT false,
  p_customer_name text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_guest_email text DEFAULT NULL,
  p_guest_phone text DEFAULT NULL,
  p_ticket text DEFAULT NULL,
  p_news_opt_in boolean DEFAULT false,
  p_locale text DEFAULT 'nl-BE'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_name text := left(btrim(coalesce(p_customer_name, '')), 80);
  v_email text;
  v_phone text;
  v_ip text := public.guest_request_ip_hash();
  v_locale text := CASE WHEN p_locale = 'en' THEN 'en' ELSE 'nl-BE' END;
  v_ord jsonb;
  v_max integer;
  v_token text;
  v_res jsonb;
  v_order public.orders;
  v_venue public.venues;
  v_payload jsonb;
  v_err text;
  v_state text;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'USE_ACCOUNT' USING ERRCODE = '42501';
  END IF;

  IF p_arrive_at IS NULL THEN
    -- Aan de toog: geen gegevens nodig, wel limieten per IP-hash en per zaak.
    PERFORM public.guest_rate('code:ip-venue:' || v_ip || ':' || p_venue_id::text, 6, 900);
    PERFORM public.guest_rate('code:counter-venue:' || p_venue_id::text, 300, 3600);
    BEGIN
      RETURN public.create_order_code(
        p_venue_id := p_venue_id,
        p_items := p_items,
        p_arrive_at := NULL,
        p_age_confirmed := coalesce(p_age_confirmed, false),
        p_customer_name := v_name,
        p_notes := p_notes,
        p_guest := jsonb_build_object('name', v_name)
      );
    EXCEPTION WHEN others THEN
      GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT, v_state = RETURNED_SQLSTATE;
      RETURN jsonb_build_object('error', v_err, 'code', v_state);
    END;
  END IF;

  -- Met aankomstuur = vooraf bestellen: naam + geverifieerd e-mailadres (ticket) en de gastregels.
  IF v_name = '' THEN
    RAISE EXCEPTION 'GUEST_NAME_REQUIRED' USING ERRCODE = '22023';
  END IF;
  v_email := public.guest_normalize_email(p_guest_email);
  v_phone := public.guest_normalize_phone(p_guest_phone);
  PERFORM public.guest_preorder_rate(p_venue_id, v_email, v_ip);

  BEGIN
  v_ord := public.guest_preorder_guard(p_venue_id, v_email, p_ticket, v_ip);
  v_max := greatest(500, least(50000, coalesce((v_ord ->> 'guest_preorder_max_cents')::integer, 5000)));
  v_token := public.guest_new_token();

  v_res := public.create_order_code(
    p_venue_id := p_venue_id,
    p_items := p_items,
    p_arrive_at := p_arrive_at,
    p_age_confirmed := coalesce(p_age_confirmed, false),
    p_customer_name := v_name,
    p_notes := p_notes,
    p_guest := jsonb_build_object(
      'name', v_name,
      'email', v_email,
      'phone', v_phone,
      'locale', v_locale,
      'token_hash', public.guest_sha256(v_token),
      'token_expires_at', public.guest_token_expiry(p_arrive_at),
      'news_opt_in', coalesce(p_news_opt_in, false)
    )
  );

  IF coalesce((v_res ->> 'total_cents')::integer, 0) > v_max THEN
    RAISE EXCEPTION 'GUEST_PREORDER_MAX_AMOUNT' USING ERRCODE = '22023';
  END IF;
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT, v_state = RETURNED_SQLSTATE;
    RETURN jsonb_build_object('error', v_err, 'code', v_state, 'max_cents', v_max);
  END;

  SELECT * INTO v_order FROM public.orders WHERE id = (v_res ->> 'order_id')::uuid;
  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;

  IF coalesce(p_news_opt_in, false) THEN
    PERFORM public.guest_record_news_consent(p_venue_id, v_email, v_ip, 'guest_order', NULL, v_order.id);
  END IF;

  v_payload := public.guest_order_mail_payload(v_order, v_venue);
  PERFORM public.enqueue_notification(
    NULL, v_email, p_venue_id, 'order.placed',
    v_payload
      || public.render_order_notification('order.placed', v_locale, v_payload)
      || jsonb_build_object('secret_url', public.guest_base_url() || '/bestelling/' || v_token),
    'email', now()
  );

  RETURN v_res || jsonb_build_object('guest_token', v_token);
END;
$$;

CREATE OR REPLACE FUNCTION public.guest_order_by_token(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_hash text := public.guest_token_hash(p_token);
  v_row public.orders;
  v_venue public.venues;
  v_items jsonb;
BEGIN
  IF v_hash IS NULL THEN
    RETURN NULL;
  END IF;

  PERFORM public.guest_rate('token:ip:' || public.guest_request_ip_hash(), 120, 3600);

  SELECT * INTO v_row FROM public.orders WHERE guest_token_hash = v_hash;
  IF NOT FOUND OR v_row.guest_token_expires_at IS NULL OR v_row.guest_token_expires_at <= now() THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = v_row.venue_id;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'name', oi.product_name,
    'quantity', oi.quantity,
    'unit', oi.unit,
    'unit_price_cents', oi.unit_price_cents
  ) ORDER BY oi.product_name), '[]'::jsonb)
  INTO v_items
  FROM public.order_items oi WHERE oi.order_id = v_row.id;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'order_code', v_row.order_code,
    'status', v_row.status,
    'order_mode', v_row.order_mode,
    'slot_start', v_row.slot_start,
    'arrive_at', v_row.arrive_at,
    'total_cents', v_row.total_cents,
    'requires_age', v_row.requires_age,
    'customer_name', v_row.customer_name,
    'items', v_items,
    'venue', jsonb_build_object(
      'id', v_venue.id,
      'slug', v_venue.slug,
      'name', v_venue.name,
      'address', public.guest_venue_address(v_venue),
      'look_slug', v_venue.look_slug,
      'business_type', v_venue.business_type,
      'timezone', v_venue.timezone
    ),
    'can_cancel', v_row.status IN ('draft', 'placed'),
    'news_opt_in', v_row.guest_news_opt_in,
    'linked_to_account', v_row.customer_id IS NOT NULL
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.guest_cancel_order(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_hash text := public.guest_token_hash(p_token);
  v_old public.orders;
  v_row public.orders;
BEGIN
  PERFORM public.guest_rate('cancel:ip:' || public.guest_request_ip_hash(), 20, 3600);

  SELECT * INTO v_old FROM public.orders WHERE guest_token_hash = v_hash FOR UPDATE;
  IF v_hash IS NULL OR NOT FOUND OR v_old.guest_token_expires_at IS NULL OR v_old.guest_token_expires_at <= now() THEN
    RAISE EXCEPTION 'TOKEN_INVALID' USING ERRCODE = '42501';
  END IF;

  IF v_old.status NOT IN ('draft', 'placed') THEN
    RAISE EXCEPTION 'NOT_CANCELLABLE' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('primo.guest_actor', 'on', true);
  UPDATE public.orders SET status = 'cancelled' WHERE id = v_old.id RETURNING * INTO v_row;
  PERFORM set_config('primo.guest_actor', '', true);

  UPDATE public.order_codes SET status = 'expired' WHERE basket_id = v_row.id AND status = 'active';

  PERFORM public.guest_enqueue_cancel_confirmation('order', v_row.venue_id, v_row.guest_email, v_row.guest_locale,
    public.guest_order_mail_payload(v_row, (SELECT v FROM public.venues v WHERE v.id = v_row.venue_id)));

  PERFORM public.write_audit_log(
    v_row.venue_id, 'guest_cancel_order', 'orders', v_row.id::text,
    jsonb_build_object('old_status', v_old.status, 'status', v_row.status)
  );

  RETURN jsonb_build_object('id', v_row.id, 'status', v_row.status);
END;
$$;

-- Nieuws van de zaak afzetten (aparte toestemming intrekken) via de geheime link.
CREATE OR REPLACE FUNCTION public.guest_withdraw_news(p_token text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_hash text := public.guest_token_hash(p_token);
  v_booking_id uuid;
  v_order_id uuid;
BEGIN
  IF v_hash IS NULL THEN
    RAISE EXCEPTION 'TOKEN_INVALID' USING ERRCODE = '42501';
  END IF;
  PERFORM public.guest_rate('cancel:ip:' || public.guest_request_ip_hash(), 20, 3600);

  UPDATE public.bookings SET guest_news_opt_in = false
  WHERE guest_token_hash = v_hash AND guest_token_expires_at > now()
  RETURNING id INTO v_booking_id;

  UPDATE public.orders SET guest_news_opt_in = false
  WHERE guest_token_hash = v_hash AND guest_token_expires_at > now()
  RETURNING id INTO v_order_id;

  IF v_booking_id IS NULL AND v_order_id IS NULL THEN
    RAISE EXCEPTION 'TOKEN_INVALID' USING ERRCODE = '42501';
  END IF;

  UPDATE public.consents
  SET withdrawn_at = now(), contact_email = NULL
  WHERE purpose = 'marketing'
    AND withdrawn_at IS NULL
    AND (booking_id = v_booking_id OR order_id = v_order_id);

  RETURN true;
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. Gast → account (alleen op een bevestigd e-mailadres)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guest_records_to_claim()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmed timestamptz;
  v_bookings integer := 0;
  v_orders integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT lower(u.email), u.email_confirmed_at INTO v_email, v_confirmed FROM auth.users u WHERE u.id = v_uid;
  IF v_email IS NULL OR v_confirmed IS NULL THEN
    RETURN jsonb_build_object('bookings', 0, 'orders', 0, 'email_verified', false);
  END IF;

  SELECT count(*)::integer INTO v_bookings FROM public.bookings b
  WHERE b.customer_id IS NULL AND b.guest_email = v_email AND b.guest_anonymised_at IS NULL;

  SELECT count(*)::integer INTO v_orders FROM public.orders o
  WHERE o.customer_id IS NULL AND o.guest_email = v_email AND o.guest_anonymised_at IS NULL;

  RETURN jsonb_build_object('bookings', v_bookings, 'orders', v_orders, 'email_verified', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_guest_records()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmed timestamptz;
  v_bookings integer := 0;
  v_orders integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT lower(u.email), u.email_confirmed_at INTO v_email, v_confirmed FROM auth.users u WHERE u.id = v_uid;
  IF v_email IS NULL OR v_confirmed IS NULL THEN
    RAISE EXCEPTION 'EMAIL_NOT_VERIFIED' USING ERRCODE = '42501';
  END IF;

  WITH upd AS (
    UPDATE public.bookings b
    SET customer_id = v_uid, guest_email = NULL, guest_phone = NULL
    WHERE b.customer_id IS NULL AND b.guest_email = v_email AND b.guest_anonymised_at IS NULL
    RETURNING b.id
  )
  SELECT count(*)::integer INTO v_bookings FROM upd;

  WITH upd AS (
    UPDATE public.orders o
    SET customer_id = v_uid, guest_email = NULL, guest_phone = NULL
    WHERE o.customer_id IS NULL AND o.guest_email = v_email AND o.guest_anonymised_at IS NULL
    RETURNING o.id
  )
  SELECT count(*)::integer INTO v_orders FROM upd;

  UPDATE public.order_codes oc
  SET customer_id = v_uid
  FROM public.orders o
  WHERE oc.basket_id = o.id AND oc.customer_id IS NULL AND o.customer_id = v_uid;

  UPDATE public.consents c
  SET user_id = v_uid
  WHERE c.user_id IS NULL AND c.guest_email_hash = public.guest_sha256(v_email);

  PERFORM public.write_audit_log(
    NULL, 'claim_guest_records', 'profiles', v_uid::text,
    jsonb_build_object('bookings', v_bookings, 'orders', v_orders)
  );

  RETURN jsonb_build_object('bookings', v_bookings, 'orders', v_orders);
END;
$$;

-- ---------------------------------------------------------------------------
-- 9. No-show bij een gastbestelling → e-mailadres 90 dagen geblokkeerd voor vooraf bestellen bij die zaak
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guest_block_on_order_no_show()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.status = 'no_show' AND OLD.status IS DISTINCT FROM 'no_show' AND NEW.guest_email IS NOT NULL THEN
    INSERT INTO public.guest_blocks (venue_id, email_hash, reason, source_order_id, blocked_until)
    VALUES (NEW.venue_id, public.guest_sha256(lower(NEW.guest_email)), 'order_no_show', NEW.id, now() + interval '90 days')
    ON CONFLICT (venue_id, email_hash) DO UPDATE
      SET blocked_until = greatest(public.guest_blocks.blocked_until, EXCLUDED.blocked_until),
          reason = EXCLUDED.reason,
          source_order_id = EXCLUDED.source_order_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_guest_no_show_block ON public.orders;
CREATE TRIGGER trg_orders_guest_no_show_block
  AFTER UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guest_block_on_order_no_show();

-- ---------------------------------------------------------------------------
-- 10. Mailwachtrij voor notify-dispatch (alleen service_role)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_email_notifications(p_limit integer DEFAULT 25)
RETURNS SETOF public.notifications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Oude wachtrij (bv. van vóór de echte verzending) nooit alsnog versturen.
  UPDATE public.notifications
  SET status = 'failed', error = 'stale', locked_at = NULL, payload = payload - 'secret_url' - 'code'
  WHERE channel = 'email' AND status = 'queued' AND send_after < now() - interval '6 hours';

  -- Vastgelopen verzendingen: opnieuw proberen, of opgeven na 5 pogingen.
  UPDATE public.notifications
  SET status = 'failed', error = coalesce(error, 'max_attempts'), locked_at = NULL, payload = payload - 'secret_url' - 'code'
  WHERE channel = 'email' AND status = 'sending' AND locked_at < now() - interval '10 minutes' AND attempts >= 5;

  RETURN QUERY
  UPDATE public.notifications n
  SET status = 'sending', attempts = n.attempts + 1, locked_at = now()
  WHERE n.id IN (
    SELECT q.id
    FROM public.notifications q
    WHERE q.channel = 'email'
      AND (
        (q.status = 'queued' AND q.send_after <= now())
        OR (q.status = 'sending' AND q.locked_at < now() - interval '10 minutes')
      )
    ORDER BY q.send_after
    LIMIT greatest(1, least(100, coalesce(p_limit, 25)))
    FOR UPDATE SKIP LOCKED
  )
  RETURNING n.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_email_notification(
  p_id uuid,
  p_ok boolean,
  p_error text DEFAULT NULL,
  p_provider_id text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_ok THEN
    UPDATE public.notifications
    SET status = 'sent', sent_at = now(), locked_at = NULL, error = NULL,
        provider_id = left(p_provider_id, 100),
        payload = payload - 'secret_url' - 'code'
    WHERE id = p_id AND status = 'sending';
  ELSE
    UPDATE public.notifications
    SET status = CASE WHEN attempts >= 5 THEN 'failed' ELSE 'queued' END,
        send_after = CASE WHEN attempts >= 5 THEN send_after ELSE now() + make_interval(mins => power(2, attempts)::integer) END,
        locked_at = NULL,
        error = left(coalesce(nullif(btrim(p_error), ''), 'error'), 200),
        payload = CASE WHEN attempts >= 5 THEN payload - 'secret_url' - 'code' ELSE payload END
    WHERE id = p_id AND status = 'sending';
  END IF;
END;
$$;

-- In-app/push: zelfde gedrag als de vroegere stub (geen externe verzending).
CREATE OR REPLACE FUNCTION public.mark_non_email_notifications_sent()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.notifications
  SET status = 'sent', sent_at = now()
  WHERE channel <> 'email' AND status = 'queued' AND send_after <= now();
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- pg_cron → pg_net → Edge Function. URL en geheim staan in Supabase Vault (door Matei gezet, nooit in de repo):
--   select vault.create_secret('https://<ref>.supabase.co/functions/v1/notify-dispatch', 'notify_dispatch_url');
--   select vault.create_secret('<zelfde waarde als NOTIFY_DISPATCH_SECRET>', 'notify_dispatch_secret');
-- Zonder die geheimen doet de job niets.
CREATE OR REPLACE FUNCTION public.dispatch_notifications_tick()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_url text;
  v_secret text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.notifications
    WHERE status = 'queued' AND send_after <= now()
  ) AND NOT EXISTS (
    SELECT 1 FROM public.notifications
    WHERE status = 'sending' AND locked_at < now() - interval '10 minutes'
  ) THEN
    RETURN;
  END IF;

  SELECT ds.decrypted_secret INTO v_url FROM vault.decrypted_secrets ds WHERE ds.name = 'notify_dispatch_url' LIMIT 1;
  SELECT ds.decrypted_secret INTO v_secret FROM vault.decrypted_secrets ds WHERE ds.name = 'notify_dispatch_secret' LIMIT 1;

  IF nullif(btrim(coalesce(v_url, '')), '') IS NULL OR nullif(btrim(coalesce(v_secret, '')), '') IS NULL THEN
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-dispatch-secret', v_secret),
    timeout_milliseconds := 25000
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_email_notifications(integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.complete_email_notification(uuid, boolean, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.mark_non_email_notifications_sent() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dispatch_notifications_tick() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_email_notifications(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_email_notification(uuid, boolean, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_non_email_notifications_sent() TO service_role;

-- ---------------------------------------------------------------------------
-- 11. Bewaartermijn: 90 dagen na de datum → anonimiseren (dagelijks, pg_cron)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purge_guest_data()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_bookings integer := 0;
  v_orders integer := 0;
  v_notifications integer := 0;
  v_result jsonb;
BEGIN
  WITH upd AS (
    UPDATE public.bookings b
    SET customer_name = 'Gast',
        guest_email = NULL,
        guest_phone = NULL,
        guest_token_hash = NULL,
        guest_token_expires_at = NULL,
        guest_news_opt_in = false,
        notes = NULL,
        extra_fields = '{}'::jsonb,
        wishes = '{}'::text[],
        guest_anonymised_at = now()
    WHERE b.customer_id IS NULL
      AND b.guest_anonymised_at IS NULL
      AND (b.guest_email IS NOT NULL OR b.guest_phone IS NOT NULL OR b.guest_token_hash IS NOT NULL)
      AND coalesce(b.end_at, b.start_at) < now() - interval '90 days'
    RETURNING b.id
  )
  SELECT count(*)::integer INTO v_bookings FROM upd;

  WITH upd AS (
    UPDATE public.orders o
    SET customer_name = 'Gast',
        guest_email = NULL,
        guest_phone = NULL,
        guest_token_hash = NULL,
        guest_token_expires_at = NULL,
        guest_news_opt_in = false,
        notes = NULL,
        gift_message = NULL,
        guest_anonymised_at = now()
    WHERE o.customer_id IS NULL
      AND o.guest_anonymised_at IS NULL
      AND (o.guest_email IS NOT NULL OR o.guest_phone IS NOT NULL OR o.guest_token_hash IS NOT NULL)
      AND coalesce(o.slot_end, o.slot_start, o.arrive_at, o.created_at) < now() - interval '90 days'
    RETURNING o.id
  )
  SELECT count(*)::integer INTO v_orders FROM upd;

  -- Gastmails (inhoud + adres) na 90 dagen weg; geheimen in de wachtrij na 1 dag weg.
  WITH del AS (
    DELETE FROM public.notifications n
    WHERE n.recipient_user_id IS NULL
      AND n.payload ->> 'guest' = 'true'
      AND n.created_at < now() - interval '90 days'
    RETURNING n.id
  )
  SELECT count(*)::integer INTO v_notifications FROM del;

  UPDATE public.notifications
  SET payload = payload - 'secret_url' - 'code'
  WHERE (payload ? 'secret_url' OR payload ? 'code') AND created_at < now() - interval '1 day';

  DELETE FROM public.guest_email_codes WHERE created_at < now() - interval '1 day';
  DELETE FROM public.guest_blocks WHERE blocked_until < now();
  DELETE FROM public.rate_counters WHERE key LIKE 'guest:%' AND window_start < now() - interval '2 days';

  v_result := jsonb_build_object('bookings', v_bookings, 'orders', v_orders, 'notifications', v_notifications);

  INSERT INTO public.job_heartbeats (job_name, last_run_at, status, details)
  VALUES ('guest-purge', now(), 'ok', v_result)
  ON CONFLICT (job_name) DO UPDATE
    SET last_run_at = EXCLUDED.last_run_at, status = EXCLUDED.status, details = EXCLUDED.details;

  RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.purge_guest_data() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 12. Rechten voor de publieke gast-RPC's (alleen anon; ingelogd gebruikt de gewone RPC's)
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.create_guest_booking(uuid, text, timestamptz, text, text, text, timestamptz, integer, text, text, uuid, uuid, uuid, jsonb, text, text[], boolean, boolean, text, boolean, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.request_guest_email_code(uuid, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.verify_guest_email_code(uuid, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.create_guest_order(uuid, jsonb, timestamptz, text, text, text, text, boolean, text, boolean, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.create_guest_order_code(uuid, jsonb, timestamptz, boolean, text, text, text, text, text, boolean, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.guest_booking_by_token(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.guest_cancel_booking(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.guest_reschedule_booking(text, timestamptz, timestamptz, uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.guest_order_by_token(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.guest_cancel_order(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.guest_withdraw_news(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.guest_records_to_claim() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.claim_guest_records() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.guest_block_on_order_no_show() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_guest_booking(uuid, text, timestamptz, text, text, text, timestamptz, integer, text, text, uuid, uuid, uuid, jsonb, text, text[], boolean, boolean, text, boolean, text) TO anon;
GRANT EXECUTE ON FUNCTION public.request_guest_email_code(uuid, text, text) TO anon;
GRANT EXECUTE ON FUNCTION public.verify_guest_email_code(uuid, text, text) TO anon;
GRANT EXECUTE ON FUNCTION public.create_guest_order(uuid, jsonb, timestamptz, text, text, text, text, boolean, text, boolean, text) TO anon;
GRANT EXECUTE ON FUNCTION public.create_guest_order_code(uuid, jsonb, timestamptz, boolean, text, text, text, text, text, boolean, text) TO anon;
-- De geheime link werkt ook als je (later) ingelogd bent.
GRANT EXECUTE ON FUNCTION public.guest_booking_by_token(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guest_cancel_booking(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guest_reschedule_booking(text, timestamptz, timestamptz, uuid, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guest_order_by_token(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guest_cancel_order(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guest_withdraw_news(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guest_records_to_claim() TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_guest_records() TO authenticated;

-- ---------------------------------------------------------------------------
-- 13. Geplande jobs (pg_cron)
-- ---------------------------------------------------------------------------
SELECT cron.schedule('primo-guest-purge', '30 2 * * *', 'SELECT public.purge_guest_data();');
SELECT cron.schedule('primo-notify-dispatch', '* * * * *', 'SELECT public.dispatch_notifications_tick();');
