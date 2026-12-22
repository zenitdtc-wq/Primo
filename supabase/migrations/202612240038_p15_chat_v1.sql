-- P15 — Chat v1 (klant <-> zaak, zonder AI, zonder bijlagen).
-- prompts/sessie15/P15_chat_v1.md · docs/SESSIE_17_DEC_OCHTEND.md (B36) · docs/PRIMO_SPEC.md §16.2, §16.4, §16.4.1
-- Beslissingen Matei (17 & 22 dec 2026):
--   * Geen AI, geen bijlagen in v1, tekst max 1000 tekens.
--   * Account vereist; eerste keer "Hoe mag de zaak je noemen?" (2–30 tekens, geen e-mail/telefoon).
--   * Blokkeren/deblokkeren en chatmodus/-uren: alleen eigenaar (is_venue_owner, zonder aal2).
--   * Personeel (owner/staff = is_venue_editor): antwoorden, sluiten/heropenen, toewijzen, snelle antwoorden,
--     gesprek starten bij open reservatie/bestelling of marketing-toestemming, en "Melden aan eigenaar".
--   * Viewer: strikt alleen lezen.
--   * Open chatmodus: ingelogde niet-volger mag chatten zonder automatisch te volgen.
--   * Meldingen hergebruiken P10 (in_app + push, stille uren 22–08, per-zaak stil) en P14 (mailwachtrij).
--   * E-mail-terugval na 10 min ongelezen, ZONDER berichttekst, max 1/gesprek/6u, stil tussen 22:00 en 08:00 Brussel.
--   * Bewaartermijn 12 maanden + dagelijkse opschoonjob (pg_cron).
-- Herdefinities (volledige kopie, diff + mechanische audit in docs/migrations/0038_p15_chat_function_diffs.md):
--   claim_push_notifications (0034), venue_public_state (0037), export_my_data (0021), anonymize_my_account (0024).
-- Migrations are NEVER pushed by CI or agent; Matei runs: npx supabase db push --remote

-- ---------------------------------------------------------------------------
-- 1. Display name validator & additive columns on profiles and venue_settings
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_valid_chat_display_name(p_name text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT
    p_name IS NOT NULL
    AND char_length(btrim(p_name)) BETWEEN 2 AND 30
    AND p_name !~ '@'
    AND p_name !~* '(https?://|www\.)'
    AND regexp_replace(p_name, '[^0-9]', '', 'g') !~ '[0-9]{6,}';
$$;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS chat_display_name text;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS chk_profiles_chat_display_name;
ALTER TABLE public.profiles
  ADD CONSTRAINT chk_profiles_chat_display_name CHECK (
    chat_display_name IS NULL OR public.is_valid_chat_display_name(chat_display_name)
  );

ALTER TABLE public.venue_settings
  ADD COLUMN IF NOT EXISTS chat jsonb NOT NULL DEFAULT '{
    "mode": "bookings_only",
    "hours_enabled": false,
    "hours_from": "10:00",
    "hours_until": "17:00",
    "auto_reply_text": "",
    "quick_replies": []
  }'::jsonb;

-- ---------------------------------------------------------------------------
-- 2. New tables: conversations, messages, chat_blocks, chat_reports, chat_user_venue_prefs
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  booking_id uuid NULL REFERENCES public.bookings(id) ON DELETE SET NULL,
  order_id uuid NULL REFERENCES public.orders(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  assigned_staff_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  flagged_for_owner_at timestamptz NULL,
  flagged_for_owner_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  flagged_for_owner_note text NOT NULL DEFAULT '' CHECK (char_length(flagged_for_owner_note) <= 200),
  customer_display_name text NOT NULL DEFAULT '' CHECK (char_length(customer_display_name) <= 30),
  last_message_at timestamptz NOT NULL DEFAULT now(),
  last_message_preview text NOT NULL DEFAULT '' CHECK (char_length(last_message_preview) <= 120),
  last_sender text NOT NULL DEFAULT 'customer' CHECK (last_sender IN ('customer', 'venue', 'auto_reply')),
  venue_unread integer NOT NULL DEFAULT 0 CHECK (venue_unread >= 0),
  customer_unread integer NOT NULL DEFAULT 0 CHECK (customer_unread >= 0),
  customer_last_read_at timestamptz NULL,
  venue_last_read_at timestamptz NULL,
  customer_deleted_at timestamptz NULL,
  customer_muted boolean NOT NULL DEFAULT false,
  customer_email_fallback_sent_at timestamptz NULL,
  venue_email_fallback_sent_at timestamptz NULL,
  first_customer_message_at timestamptz NULL,
  first_venue_reply_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_conversations_venue_status_last
  ON public.conversations (venue_id, status, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_customer_last
  ON public.conversations (customer_id, last_message_at DESC)
  WHERE customer_deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_conversations_venue_customer_open
  ON public.conversations (venue_id, customer_id)
  WHERE status = 'open' AND customer_deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_conversations_customer_unread_fallback
  ON public.conversations (last_message_at)
  WHERE customer_unread > 0 AND customer_deleted_at IS NULL AND customer_muted = false;
CREATE INDEX IF NOT EXISTS idx_conversations_venue_unread_fallback
  ON public.conversations (last_message_at)
  WHERE venue_unread > 0;
CREATE INDEX IF NOT EXISTS idx_conversations_response_stats
  ON public.conversations (venue_id, first_customer_message_at DESC)
  WHERE first_customer_message_at IS NOT NULL AND first_venue_reply_at IS NOT NULL;

DROP TRIGGER IF EXISTS trg_touch_conversations_updated_at ON public.conversations;
CREATE TRIGGER trg_touch_conversations_updated_at
  BEFORE UPDATE ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  sender text NOT NULL CHECK (sender IN ('customer', 'venue', 'auto_reply')),
  sender_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  sender_label text NOT NULL DEFAULT '' CHECK (char_length(sender_label) <= 80),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000),
  read_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
  ON public.messages (conversation_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_messages_venue_created
  ON public.messages (venue_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_created_purge
  ON public.messages (created_at);

CREATE TABLE IF NOT EXISTS public.chat_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  blocked_by text NOT NULL CHECK (blocked_by IN ('venue', 'customer')),
  actor_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (venue_id, customer_id, blocked_by)
);

CREATE INDEX IF NOT EXISTS idx_chat_blocks_lookup
  ON public.chat_blocks (venue_id, customer_id);

CREATE TABLE IF NOT EXISTS public.chat_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  message_id uuid NULL REFERENCES public.messages(id) ON DELETE SET NULL,
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  reporter_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reporter_side text NOT NULL CHECK (reporter_side IN ('customer', 'venue')),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 300),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz NULL,
  reviewed_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_reports_status_created
  ON public.chat_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_reports_conversation
  ON public.chat_reports (conversation_id);

CREATE TABLE IF NOT EXISTS public.chat_user_venue_prefs (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  email_fallback_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, venue_id)
);

DROP TRIGGER IF EXISTS trg_touch_chat_user_venue_prefs_updated_at ON public.chat_user_venue_prefs;
CREATE TRIGGER trg_touch_chat_user_venue_prefs_updated_at
  BEFORE UPDATE ON public.chat_user_venue_prefs
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Strict deny-by-default RLS (ENABLE + FORCE) & table grants
-- ---------------------------------------------------------------------------
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.conversations FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON public.conversations FROM authenticated;
GRANT SELECT ON public.conversations TO authenticated;

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.messages FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON public.messages FROM authenticated;
GRANT SELECT ON public.messages TO authenticated;

ALTER TABLE public.chat_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_blocks FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_blocks FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON public.chat_blocks FROM authenticated;
GRANT SELECT ON public.chat_blocks TO authenticated;

ALTER TABLE public.chat_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_reports FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_reports FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON public.chat_reports FROM authenticated;
GRANT SELECT ON public.chat_reports TO authenticated;

ALTER TABLE public.chat_user_venue_prefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_user_venue_prefs FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_user_venue_prefs FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON public.chat_user_venue_prefs FROM authenticated;
GRANT SELECT ON public.chat_user_venue_prefs TO authenticated;

-- conversations RLS policies
DROP POLICY IF EXISTS conversations_select_customer ON public.conversations;
CREATE POLICY conversations_select_customer ON public.conversations
  FOR SELECT TO authenticated
  USING (customer_id = auth.uid() AND customer_deleted_at IS NULL);

DROP POLICY IF EXISTS conversations_select_venue_member ON public.conversations;
CREATE POLICY conversations_select_venue_member ON public.conversations
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

DROP POLICY IF EXISTS conversations_select_admin_reported ON public.conversations;
CREATE POLICY conversations_select_admin_reported ON public.conversations
  FOR SELECT TO authenticated
  USING (
    public.is_platform_admin()
    AND EXISTS (
      SELECT 1 FROM public.chat_reports r
      WHERE r.conversation_id = conversations.id
    )
  );

-- messages RLS policies
DROP POLICY IF EXISTS messages_select_customer ON public.messages;
CREATE POLICY messages_select_customer ON public.messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND c.customer_id = auth.uid()
        AND c.customer_deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS messages_select_venue_member ON public.messages;
CREATE POLICY messages_select_venue_member ON public.messages
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

DROP POLICY IF EXISTS messages_select_admin_reported ON public.messages;
CREATE POLICY messages_select_admin_reported ON public.messages
  FOR SELECT TO authenticated
  USING (
    public.is_platform_admin()
    AND EXISTS (
      SELECT 1 FROM public.chat_reports r
      WHERE r.conversation_id = messages.conversation_id
    )
  );

-- chat_blocks RLS policies (each side sees only its own blocks; RPC checks both sides internally)
DROP POLICY IF EXISTS chat_blocks_select_customer ON public.chat_blocks;
CREATE POLICY chat_blocks_select_customer ON public.chat_blocks
  FOR SELECT TO authenticated
  USING (customer_id = auth.uid() AND blocked_by = 'customer');

DROP POLICY IF EXISTS chat_blocks_select_venue_member ON public.chat_blocks;
CREATE POLICY chat_blocks_select_venue_member ON public.chat_blocks
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id) AND blocked_by = 'venue');

-- chat_reports RLS policies
DROP POLICY IF EXISTS chat_reports_select_own_or_admin ON public.chat_reports;
CREATE POLICY chat_reports_select_own_or_admin ON public.chat_reports
  FOR SELECT TO authenticated
  USING (reporter_user_id = auth.uid() OR public.is_platform_admin());

-- chat_user_venue_prefs RLS policies
DROP POLICY IF EXISTS chat_user_venue_prefs_select_own ON public.chat_user_venue_prefs;
CREATE POLICY chat_user_venue_prefs_select_own ON public.chat_user_venue_prefs
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- Add conversations & messages to supabase_realtime publication (RLS-enforced per subscriber)
DO $$
DECLARE
  v_tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_tbl IN ARRAY ARRAY['conversations', 'messages'] LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
      END IF;
    END LOOP;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Internal chat helpers (no EXECUTE for anon/authenticated)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_effective_chat_settings(p_venue_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_saved jsonb;
  v_mode text;
  v_hours_enabled boolean;
  v_from text;
  v_until text;
  v_auto text;
  v_quick jsonb;
BEGIN
  SELECT vs.chat INTO v_saved
  FROM public.venue_settings vs
  WHERE vs.venue_id = p_venue_id;

  v_mode := coalesce(v_saved ->> 'mode', 'bookings_only');
  IF v_mode NOT IN ('off', 'bookings_only', 'open') THEN
    v_mode := 'bookings_only';
  END IF;

  v_hours_enabled := coalesce((v_saved ->> 'hours_enabled')::boolean, false);
  v_from := coalesce(v_saved ->> 'hours_from', '10:00');
  IF v_from !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    v_from := '10:00';
  END IF;
  v_until := coalesce(v_saved ->> 'hours_until', '17:00');
  IF v_until !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    v_until := '17:00';
  END IF;

  v_auto := left(btrim(coalesce(v_saved ->> 'auto_reply_text', '')), 300);
  v_quick := CASE
    WHEN jsonb_typeof(v_saved -> 'quick_replies') = 'array' THEN v_saved -> 'quick_replies'
    ELSE '[]'::jsonb
  END;

  RETURN jsonb_build_object(
    'mode', v_mode,
    'hours_enabled', v_hours_enabled,
    'hours_from', v_from,
    'hours_until', v_until,
    'auto_reply_text', v_auto,
    'quick_replies', v_quick
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.is_within_chat_hours(
  p_chat jsonb,
  p_timezone text DEFAULT 'Europe/Brussels',
  p_at timestamptz DEFAULT now()
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tz text := coalesce(nullif(btrim(p_timezone), ''), 'Europe/Brussels');
  v_local time;
  v_from time;
  v_until time;
BEGIN
  IF NOT coalesce((p_chat ->> 'hours_enabled')::boolean, false) THEN
    RETURN true;
  END IF;

  v_local := (p_at AT TIME ZONE v_tz)::time;
  v_from := coalesce(nullif(p_chat ->> 'hours_from', ''), '10:00')::time;
  v_until := coalesce(nullif(p_chat ->> 'hours_until', ''), '17:00')::time;

  IF v_from = v_until THEN
    RETURN true;
  ELSIF v_from < v_until THEN
    RETURN v_local >= v_from AND v_local < v_until;
  ELSE
    -- Overnight window (e.g. 18:00–02:00)
    RETURN v_local >= v_from OR v_local < v_until;
  END IF;
END;
$$;

-- 30-day median reply time in minutes; returns NULL when fewer than 10 answered conversations exist.
CREATE OR REPLACE FUNCTION public.venue_chat_response_badge(p_venue_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer;
  v_median_minutes double precision;
BEGIN
  SELECT
    count(*)::integer,
    percentile_cont(0.5) WITHIN GROUP (
      ORDER BY greatest(1, extract(epoch FROM (c.first_venue_reply_at - c.first_customer_message_at)) / 60.0)
    )
  INTO v_count, v_median_minutes
  FROM public.conversations c
  WHERE c.venue_id = p_venue_id
    AND c.first_customer_message_at IS NOT NULL
    AND c.first_venue_reply_at IS NOT NULL
    AND c.first_venue_reply_at >= c.first_customer_message_at
    AND c.first_customer_message_at >= now() - interval '30 days';

  IF coalesce(v_count, 0) < 10 OR v_median_minutes IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'sample_count', v_count,
    'median_minutes', round(v_median_minutes)::integer
  );
END;
$$;

-- Reuses P10 notifications table + next_push_slot (quiet hours 22:00–08:00 Europe/Brussels) + per-venue mute.
CREATE OR REPLACE FUNCTION public.enqueue_chat_message_notifications(
  p_conversation_id uuid,
  p_message_id uuid,
  p_sender text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_conv public.conversations;
  v_venue public.venues;
  v_chat jsonb;
  v_slot timestamptz;
  v_within_hours boolean;
  v_customer_locale text;
  v_customer_global_push boolean;
  v_customer_has_sub boolean;
  v_customer_venue_muted boolean;
  v_en boolean;
  v_payload jsonb;
  r record;
BEGIN
  IF p_sender NOT IN ('customer', 'venue') THEN
    RETURN;
  END IF;

  SELECT * INTO v_conv FROM public.conversations WHERE id = p_conversation_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = v_conv.venue_id;
  IF NOT FOUND OR v_venue.is_demo THEN
    RETURN;
  END IF;

  v_chat := public.get_effective_chat_settings(v_venue.id);
  v_slot := public.next_push_slot(now());

  IF p_sender = 'customer' THEN
    v_within_hours := public.is_within_chat_hours(v_chat, v_venue.timezone, now());

    FOR r IN
      SELECT vs.user_id,
             coalesce(pr.locale, 'nl-BE') AS locale,
             coalesce(pr.push_enabled, true) AS global_push,
             EXISTS (SELECT 1 FROM public.push_subscriptions ps WHERE ps.user_id = vs.user_id) AS has_sub
      FROM public.venue_staff vs
      LEFT JOIN public.profiles pr ON pr.id = vs.user_id
      WHERE vs.venue_id = v_venue.id
        AND vs.active = true
        AND vs.role IN ('owner', 'staff')
        AND vs.user_id <> v_conv.customer_id
    LOOP
      v_en := r.locale = 'en';
      v_payload := jsonb_build_object(
        'title', left(v_venue.name, 60),
        'body', CASE WHEN v_en
          THEN coalesce(nullif(v_conv.customer_display_name, ''), 'Customer') || ': new message'
          ELSE coalesce(nullif(v_conv.customer_display_name, ''), 'Klant') || ': nieuw bericht'
        END,
        'message', CASE WHEN v_en
          THEN coalesce(nullif(v_conv.customer_display_name, ''), 'Customer') || ': new message'
          ELSE coalesce(nullif(v_conv.customer_display_name, ''), 'Klant') || ': nieuw bericht'
        END,
        'conversation_id', v_conv.id,
        'message_id', p_message_id,
        'venue_id', v_venue.id,
        'venue_name', v_venue.name,
        'venue_slug', v_venue.slug,
        'url', '/studio/' || v_venue.slug || '?tab=messages&thread=' || v_conv.id::text,
        'locale', CASE WHEN v_en THEN 'en' ELSE 'nl-BE' END
      );

      PERFORM public.enqueue_notification(
        r.user_id, NULL, v_venue.id, 'chat.message_for_venue', v_payload, 'in_app', now()
      );

      -- Push to venue staff only within chat hours (W47), honoring quiet hours 22:00–08:00 and 5-min throttle.
      IF r.has_sub AND r.global_push AND v_within_hours
         AND NOT EXISTS (
           SELECT 1 FROM public.notifications n
           WHERE n.channel = 'push'
             AND n.template = 'chat.message_for_venue'
             AND n.recipient_user_id = r.user_id
             AND n.payload ->> 'conversation_id' = v_conv.id::text
             AND n.status IN ('queued', 'sending', 'sent')
             AND n.created_at > now() - interval '5 minutes'
         )
      THEN
        PERFORM public.enqueue_notification(
          r.user_id, NULL, v_venue.id, 'chat.message_for_venue',
          v_payload || jsonb_build_object('due_at', v_slot),
          'push', v_slot
        );
      END IF;
    END LOOP;
  ELSE
    -- Venue replied -> notify customer (unless conversation muted or deleted).
    IF v_conv.customer_deleted_at IS NOT NULL OR v_conv.customer_muted THEN
      RETURN;
    END IF;

    SELECT coalesce(pr.locale, 'nl-BE'), coalesce(pr.push_enabled, true)
    INTO v_customer_locale, v_customer_global_push
    FROM public.profiles pr
    WHERE pr.id = v_conv.customer_id;

    v_en := coalesce(v_customer_locale, 'nl-BE') = 'en';
    v_customer_has_sub := EXISTS (
      SELECT 1 FROM public.push_subscriptions ps WHERE ps.user_id = v_conv.customer_id
    );
    v_customer_venue_muted := EXISTS (
      SELECT 1 FROM public.follows f
      WHERE f.venue_id = v_venue.id AND f.customer_id = v_conv.customer_id AND f.push_enabled = false
    );

    v_payload := jsonb_build_object(
      'title', left(v_venue.name, 60),
      'body', CASE WHEN v_en THEN 'New reply from ' || v_venue.name ELSE 'Nieuw antwoord van ' || v_venue.name END,
      'message', CASE WHEN v_en THEN 'New reply from ' || v_venue.name ELSE 'Nieuw antwoord van ' || v_venue.name END,
      'conversation_id', v_conv.id,
      'message_id', p_message_id,
      'venue_id', v_venue.id,
      'venue_name', v_venue.name,
      'venue_slug', v_venue.slug,
      'url', '/v/' || v_venue.slug || '?chat=1&thread=' || v_conv.id::text,
      'locale', CASE WHEN v_en THEN 'en' ELSE 'nl-BE' END
    );

    PERFORM public.enqueue_notification(
      v_conv.customer_id, NULL, v_venue.id, 'chat.message_for_customer', v_payload, 'in_app', now()
    );

    IF v_customer_has_sub AND coalesce(v_customer_global_push, true) AND NOT v_customer_venue_muted
       AND NOT EXISTS (
         SELECT 1 FROM public.notifications n
         WHERE n.channel = 'push'
           AND n.template = 'chat.message_for_customer'
           AND n.recipient_user_id = v_conv.customer_id
           AND n.payload ->> 'conversation_id' = v_conv.id::text
           AND n.status IN ('queued', 'sending', 'sent')
           AND n.created_at > now() - interval '5 minutes'
       )
    THEN
      PERFORM public.enqueue_notification(
        v_conv.customer_id, NULL, v_venue.id, 'chat.message_for_customer',
        v_payload || jsonb_build_object('due_at', v_slot),
        'push', v_slot
      );
    END IF;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Public / Authenticated Chat RPCs
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_venue_chat_public_info(p_venue_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_chat jsonb;
  v_badge jsonb;
BEGIN
  SELECT * INTO v_venue
  FROM public.venues v
  WHERE v.id = p_venue_id
    AND (v.status = 'published' OR public.is_venue_member(v.id));

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  v_chat := public.get_effective_chat_settings(p_venue_id);
  v_badge := public.venue_chat_response_badge(p_venue_id);

  RETURN jsonb_build_object(
    'mode', v_chat ->> 'mode',
    'hours_enabled', coalesce((v_chat ->> 'hours_enabled')::boolean, false),
    'hours_from', v_chat ->> 'hours_from',
    'hours_until', v_chat ->> 'hours_until',
    'is_within_hours', public.is_within_chat_hours(v_chat, v_venue.timezone, now()),
    'auto_reply_text', v_chat ->> 'auto_reply_text',
    'response_badge', v_badge
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.set_chat_display_name(p_name text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean text := btrim(coalesce(p_name, ''));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_valid_chat_display_name(v_clean) THEN
    RAISE EXCEPTION 'CHAT_NAME_INVALID' USING ERRCODE = '22023';
  END IF;

  IF NOT public.hit('chat:name:' || v_uid::text, 15, 3600) THEN
    RAISE EXCEPTION 'CHAT_RATE_LIMIT' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.profiles
  SET chat_display_name = v_clean
  WHERE id = v_uid;

  -- Keep active/existing conversations displaying the customer's updated name.
  UPDATE public.conversations
  SET customer_display_name = v_clean
  WHERE customer_id = v_uid;

  RETURN v_clean;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_venue_chat_email_enabled(p_venue_id uuid, p_enabled boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_val boolean := coalesce(p_enabled, false);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.venues WHERE id = p_venue_id) THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.chat_user_venue_prefs (user_id, venue_id, email_fallback_enabled)
  VALUES (v_uid, p_venue_id, v_val)
  ON CONFLICT (user_id, venue_id) DO UPDATE
    SET email_fallback_enabled = EXCLUDED.email_fallback_enabled,
        updated_at = now();

  RETURN v_val;
END;
$$;

CREATE OR REPLACE FUNCTION public.send_chat_message(
  p_venue_id uuid,
  p_body text,
  p_conversation_id uuid DEFAULT NULL,
  p_booking_id uuid DEFAULT NULL,
  p_order_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean_body text := btrim(coalesce(p_body, ''));
  v_venue public.venues;
  v_conv public.conversations;
  v_chat jsonb;
  v_side text;
  v_sender_label text;
  v_customer_name text;
  v_staff_name text;
  v_open_count integer;
  v_msg public.messages;
  v_auto_msg public.messages;
  v_auto_text text;
  v_has_recent_auto boolean;
  v_booking_id uuid := p_booking_id;
  v_order_id uuid := p_order_id;
  v_locale text := 'nl-BE';
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_clean_body) = 0 THEN
    RAISE EXCEPTION 'CHAT_EMPTY' USING ERRCODE = '22023';
  END IF;

  IF char_length(v_clean_body) > 1000 THEN
    RAISE EXCEPTION 'CHAT_TOO_LONG' USING ERRCODE = '22023';
  END IF;

  IF p_conversation_id IS NOT NULL THEN
    SELECT * INTO v_conv FROM public.conversations WHERE id = p_conversation_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
    END IF;

    SELECT * INTO v_venue FROM public.venues WHERE id = v_conv.venue_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_conv.customer_id = v_uid THEN
      v_side := 'customer';
    ELSIF public.is_venue_editor(v_conv.venue_id) THEN
      v_side := 'venue';
    ELSE
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  ELSE
    SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id AND status = 'published';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
    END IF;
    v_side := 'customer';
  END IF;

  v_chat := public.get_effective_chat_settings(v_venue.id);

  -- Enforce blocks in both directions.
  IF v_side = 'customer' THEN
    IF EXISTS (
      SELECT 1 FROM public.chat_blocks b
      WHERE b.venue_id = v_venue.id AND b.customer_id = v_uid AND b.blocked_by = 'venue'
    ) THEN
      RAISE EXCEPTION 'CHAT_BLOCKED' USING ERRCODE = '42501';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.chat_blocks b
      WHERE b.venue_id = v_venue.id AND b.customer_id = v_uid AND b.blocked_by = 'customer'
    ) THEN
      RAISE EXCEPTION 'CHAT_VENUE_BLOCKED' USING ERRCODE = '42501';
    END IF;

    IF (v_chat ->> 'mode') = 'off' THEN
      RAISE EXCEPTION 'CHAT_MODE_OFF' USING ERRCODE = '42501';
    END IF;

    SELECT p.chat_display_name, coalesce(p.locale, 'nl-BE')
    INTO v_customer_name, v_locale
    FROM public.profiles p
    WHERE p.id = v_uid;

    IF NOT public.is_valid_chat_display_name(v_customer_name) THEN
      RAISE EXCEPTION 'CHAT_NAME_REQUIRED' USING ERRCODE = '22023';
    END IF;
    v_sender_label := btrim(v_customer_name);

    -- Validate optional booking / order ownership.
    IF v_booking_id IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.bookings bk
        WHERE bk.id = v_booking_id AND bk.venue_id = v_venue.id AND bk.customer_id = v_uid
      ) THEN
        RAISE EXCEPTION 'Booking not found' USING ERRCODE = '42501';
      END IF;
    END IF;

    IF v_order_id IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.orders od
        WHERE od.id = v_order_id AND od.venue_id = v_venue.id AND od.customer_id = v_uid
      ) THEN
        RAISE EXCEPTION 'Order not found' USING ERRCODE = '42501';
      END IF;
    END IF;

    IF p_conversation_id IS NULL THEN
      -- Enforce bookings_only mode when creating a new thread.
      IF (v_chat ->> 'mode') = 'bookings_only' AND v_booking_id IS NULL AND v_order_id IS NULL THEN
        RAISE EXCEPTION 'CHAT_BOOKING_REQUIRED' USING ERRCODE = '42501';
      END IF;

      -- Reuse an existing open thread for the exact same booking/order if present.
      IF v_booking_id IS NOT NULL THEN
        SELECT * INTO v_conv FROM public.conversations
        WHERE venue_id = v_venue.id AND customer_id = v_uid
          AND booking_id = v_booking_id AND status = 'open' AND customer_deleted_at IS NULL
        ORDER BY last_message_at DESC LIMIT 1;
      ELSIF v_order_id IS NOT NULL THEN
        SELECT * INTO v_conv FROM public.conversations
        WHERE venue_id = v_venue.id AND customer_id = v_uid
          AND order_id = v_order_id AND status = 'open' AND customer_deleted_at IS NULL
        ORDER BY last_message_at DESC LIMIT 1;
      END IF;

      IF v_conv.id IS NULL THEN
        SELECT count(*)::integer INTO v_open_count
        FROM public.conversations
        WHERE venue_id = v_venue.id AND customer_id = v_uid
          AND status = 'open' AND customer_deleted_at IS NULL;

        IF v_open_count >= 3 THEN
          RAISE EXCEPTION 'CHAT_MAX_OPEN_THREADS' USING ERRCODE = 'P0001';
        END IF;

        -- Note: per decision (3), do NOT auto-follow the customer in open mode.
        INSERT INTO public.conversations (
          venue_id, customer_id, booking_id, order_id, status,
          customer_display_name, last_message_at, last_message_preview,
          last_sender, venue_unread, customer_unread, first_customer_message_at
        )
        VALUES (
          v_venue.id, v_uid, v_booking_id, v_order_id, 'open',
          v_sender_label, now(), left(v_clean_body, 120),
          'customer', 0, 0, now()
        )
        RETURNING * INTO v_conv;
      END IF;
    ELSE
      IF v_conv.customer_deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
      END IF;
      -- If closed, reopen only if customer stays within max 3 open threads.
      IF v_conv.status = 'closed' THEN
        SELECT count(*)::integer INTO v_open_count
        FROM public.conversations
        WHERE venue_id = v_venue.id AND customer_id = v_uid
          AND status = 'open' AND customer_deleted_at IS NULL;
        IF v_open_count >= 3 THEN
          RAISE EXCEPTION 'CHAT_MAX_OPEN_THREADS' USING ERRCODE = 'P0001';
        END IF;
      END IF;
    END IF;
  ELSE
    -- Venue editor replying
    IF EXISTS (
      SELECT 1 FROM public.chat_blocks b
      WHERE b.venue_id = v_venue.id AND b.customer_id = v_conv.customer_id
    ) THEN
      RAISE EXCEPTION 'CHAT_BLOCKED' USING ERRCODE = '42501';
    END IF;

    SELECT nullif(btrim(vs.display_name), '') INTO v_staff_name
    FROM public.venue_staff vs
    WHERE vs.venue_id = v_venue.id AND vs.user_id = v_uid AND vs.active = true
    LIMIT 1;

    v_sender_label := CASE
      WHEN v_staff_name IS NOT NULL THEN left(v_staff_name || ' · ' || v_venue.name, 80)
      ELSE left(v_venue.name, 80)
    END;
  END IF;

  -- Rate limits:
  --  * Customer side: max 5 msg/min and 20 msg/hr per customer per venue (allows normal chat bursts) + 40 msg/hr global user cap.
  --  * Venue side: max 20 msg/hr per conversation + 40 msg/hr per staff user.
  --  * Venue-wide (both sides): max 60 msg/min and 200 msg/hr per venue.
  IF v_side = 'customer' THEN
    IF NOT public.hit('chat:cust_min:' || v_venue.id::text || ':' || v_uid::text, 5, 60) THEN
      RAISE EXCEPTION 'CHAT_RATE_LIMIT' USING ERRCODE = 'P0001';
    END IF;
    IF NOT public.hit('chat:cust_hr:' || v_venue.id::text || ':' || v_uid::text, 20, 3600) THEN
      RAISE EXCEPTION 'CHAT_RATE_LIMIT' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    IF NOT public.hit('chat:conv:' || v_conv.id::text || ':venue', 20, 3600) THEN
      RAISE EXCEPTION 'CHAT_RATE_LIMIT' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF NOT public.hit('chat:user:' || v_uid::text, 40, 3600) THEN
    RAISE EXCEPTION 'CHAT_RATE_LIMIT' USING ERRCODE = 'P0001';
  END IF;
  IF NOT public.hit('chat:venue_min:' || v_venue.id::text, 60, 60) THEN
    RAISE EXCEPTION 'CHAT_RATE_LIMIT' USING ERRCODE = 'P0001';
  END IF;
  IF NOT public.hit('chat:venue:' || v_venue.id::text, 200, 3600) THEN
    RAISE EXCEPTION 'CHAT_RATE_LIMIT' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.messages (conversation_id, venue_id, sender, sender_user_id, sender_label, body)
  VALUES (v_conv.id, v_venue.id, v_side, v_uid, v_sender_label, v_clean_body)
  RETURNING * INTO v_msg;

  IF v_side = 'customer' THEN
    UPDATE public.conversations
    SET status = 'open',
        customer_display_name = v_sender_label,
        last_message_at = v_msg.created_at,
        last_message_preview = left(v_clean_body, 120),
        last_sender = 'customer',
        venue_unread = venue_unread + 1,
        first_customer_message_at = coalesce(first_customer_message_at, v_msg.created_at)
    WHERE id = v_conv.id
    RETURNING * INTO v_conv;

    -- Outside chat hours -> insert at most one auto-reply per 6 hours; message still arrives for venue.
    IF coalesce((v_chat ->> 'hours_enabled')::boolean, false)
       AND NOT public.is_within_chat_hours(v_chat, v_venue.timezone, now())
    THEN
      v_has_recent_auto := EXISTS (
        SELECT 1 FROM public.messages m
        WHERE m.conversation_id = v_conv.id
          AND m.sender = 'auto_reply'
          AND m.created_at > now() - interval '6 hours'
      );

      IF NOT v_has_recent_auto THEN
        v_auto_text := nullif(btrim(coalesce(v_chat ->> 'auto_reply_text', '')), '');
        IF v_auto_text IS NULL THEN
          v_auto_text := CASE WHEN v_locale = 'en'
            THEN 'Thanks for your message! We reply during our chat hours (' || (v_chat ->> 'hours_from') || '–' || (v_chat ->> 'hours_until') || ').'
            ELSE 'Bedankt voor je bericht! We antwoorden tijdens onze chaturen (' || (v_chat ->> 'hours_from') || '–' || (v_chat ->> 'hours_until') || ').'
          END;
        END IF;

        INSERT INTO public.messages (conversation_id, venue_id, sender, sender_user_id, sender_label, body)
        VALUES (v_conv.id, v_venue.id, 'auto_reply', NULL, left(v_venue.name, 80), left(v_auto_text, 1000))
        RETURNING * INTO v_auto_msg;
      END IF;
    END IF;
  ELSE
    UPDATE public.conversations
    SET status = 'open',
        last_message_at = v_msg.created_at,
        last_message_preview = left(v_clean_body, 120),
        last_sender = 'venue',
        customer_unread = customer_unread + 1,
        venue_unread = 0,
        venue_last_read_at = now(),
        first_venue_reply_at = CASE
          WHEN first_customer_message_at IS NOT NULL AND first_venue_reply_at IS NULL THEN v_msg.created_at
          ELSE first_venue_reply_at
        END
    WHERE id = v_conv.id
    RETURNING * INTO v_conv;
  END IF;

  PERFORM public.enqueue_chat_message_notifications(v_conv.id, v_msg.id, v_side);
  PERFORM public.emit_venue_event(v_venue.id, 'chat', v_conv.id::text, 'message');

  RETURN jsonb_build_object(
    'conversation_id', v_conv.id,
    'message', to_jsonb(v_msg),
    'auto_reply', CASE WHEN v_auto_msg.id IS NOT NULL THEN to_jsonb(v_auto_msg) ELSE NULL END
  );
END;
$$;

-- Venue can start a conversation ONLY with customers having an open booking/order or active marketing consent.
CREATE OR REPLACE FUNCTION public.venue_start_conversation(
  p_venue_id uuid,
  p_customer_id uuid,
  p_body text,
  p_booking_id uuid DEFAULT NULL,
  p_order_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean_body text := btrim(coalesce(p_body, ''));
  v_venue public.venues;
  v_eligible boolean := false;
  v_conv public.conversations;
  v_msg public.messages;
  v_customer_name text;
  v_staff_name text;
  v_sender_label text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_clean_body) = 0 THEN
    RAISE EXCEPTION 'CHAT_EMPTY' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_clean_body) > 1000 THEN
    RAISE EXCEPTION 'CHAT_TOO_LONG' USING ERRCODE = '22023';
  END IF;

  IF p_customer_id IS NULL OR p_customer_id = v_uid THEN
    RAISE EXCEPTION 'Invalid customer' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.chat_blocks b
    WHERE b.venue_id = p_venue_id AND b.customer_id = p_customer_id
  ) THEN
    RAISE EXCEPTION 'CHAT_BLOCKED' USING ERRCODE = '42501';
  END IF;

  -- Eligibility check: open booking OR open order OR active marketing consent.
  v_eligible :=
    EXISTS (
      SELECT 1 FROM public.bookings bk
      WHERE bk.venue_id = p_venue_id AND bk.customer_id = p_customer_id
        AND bk.status IN ('requested', 'confirmed', 'booked', 'seated', 'checked_in')
        AND (p_booking_id IS NULL OR bk.id = p_booking_id)
    )
    OR EXISTS (
      SELECT 1 FROM public.orders od
      WHERE od.venue_id = p_venue_id AND od.customer_id = p_customer_id
        AND od.status NOT IN ('completed', 'cancelled', 'rejected', 'no_show', 'picked_up')
        AND (p_order_id IS NULL OR od.id = p_order_id)
    )
    OR EXISTS (
      SELECT 1 FROM public.consents c
      WHERE c.venue_id = p_venue_id AND c.user_id = p_customer_id
        AND c.purpose = 'marketing' AND c.granted = true AND c.withdrawn_at IS NULL
    );

  IF NOT v_eligible THEN
    RAISE EXCEPTION 'CHAT_CUSTOMER_NOT_ELIGIBLE' USING ERRCODE = '42501';
  END IF;

  IF NOT public.hit('chat:user:' || v_uid::text, 40, 3600)
     OR NOT public.hit('chat:venue_min:' || p_venue_id::text, 60, 60)
     OR NOT public.hit('chat:venue:' || p_venue_id::text, 200, 3600)
  THEN
    RAISE EXCEPTION 'CHAT_RATE_LIMIT' USING ERRCODE = 'P0001';
  END IF;

  SELECT coalesce(nullif(btrim(p.chat_display_name), ''), nullif(btrim(p.display_name), ''), 'Klant')
  INTO v_customer_name
  FROM public.profiles p WHERE p.id = p_customer_id;

  -- Strip email/phone if legacy display_name was used
  IF NOT public.is_valid_chat_display_name(v_customer_name) THEN
    v_customer_name := 'Klant';
  END IF;

  SELECT nullif(btrim(vs.display_name), '') INTO v_staff_name
  FROM public.venue_staff vs
  WHERE vs.venue_id = p_venue_id AND vs.user_id = v_uid AND vs.active = true
  LIMIT 1;

  v_sender_label := CASE
    WHEN v_staff_name IS NOT NULL THEN left(v_staff_name || ' · ' || v_venue.name, 80)
    ELSE left(v_venue.name, 80)
  END;

  INSERT INTO public.conversations (
    venue_id, customer_id, booking_id, order_id, status,
    customer_display_name, last_message_at, last_message_preview,
    last_sender, venue_unread, customer_unread, venue_last_read_at
  )
  VALUES (
    p_venue_id, p_customer_id, p_booking_id, p_order_id, 'open',
    left(v_customer_name, 30), now(), left(v_clean_body, 120),
    'venue', 0, 1, now()
  )
  RETURNING * INTO v_conv;

  INSERT INTO public.messages (conversation_id, venue_id, sender, sender_user_id, sender_label, body)
  VALUES (v_conv.id, p_venue_id, 'venue', v_uid, v_sender_label, v_clean_body)
  RETURNING * INTO v_msg;

  PERFORM public.enqueue_chat_message_notifications(v_conv.id, v_msg.id, 'venue');
  PERFORM public.emit_venue_event(p_venue_id, 'chat', v_conv.id::text, 'message');

  RETURN jsonb_build_object(
    'conversation_id', v_conv.id,
    'message', to_jsonb(v_msg)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_conversation_read(p_conversation_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_conv public.conversations;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_conv FROM public.conversations WHERE id = p_conversation_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_conv.customer_id = v_uid AND v_conv.customer_deleted_at IS NULL THEN
    UPDATE public.messages
    SET read_at = now()
    WHERE conversation_id = p_conversation_id
      AND sender IN ('venue', 'auto_reply')
      AND read_at IS NULL;

    UPDATE public.conversations
    SET customer_unread = 0, customer_last_read_at = now()
    WHERE id = p_conversation_id;

    UPDATE public.notifications
    SET read_at = now()
    WHERE recipient_user_id = v_uid
      AND channel = 'in_app'
      AND template = 'chat.message_for_customer'
      AND payload ->> 'conversation_id' = p_conversation_id::text
      AND read_at IS NULL;
  ELSIF public.is_venue_editor(v_conv.venue_id) THEN
    UPDATE public.messages
    SET read_at = now()
    WHERE conversation_id = p_conversation_id
      AND sender = 'customer'
      AND read_at IS NULL;

    UPDATE public.conversations
    SET venue_unread = 0, venue_last_read_at = now()
    WHERE id = p_conversation_id;

    UPDATE public.notifications
    SET read_at = now()
    WHERE recipient_user_id = v_uid
      AND channel = 'in_app'
      AND template IN ('chat.message_for_venue', 'chat.flagged_for_owner')
      AND payload ->> 'conversation_id' = p_conversation_id::text
      AND read_at IS NULL;
  ELSIF public.is_venue_member(v_conv.venue_id) THEN
    -- Viewer is strictly read-only: does not mutate shared conversation/message read state.
    RETURN;
  ELSE
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
END;
$$;

-- Owner-only for chat mode/hours/auto-reply; staff (editor) may update quick_replies only.
CREATE OR REPLACE FUNCTION public.save_chat_settings(
  p_venue_id uuid,
  p_mode text DEFAULT NULL,
  p_hours_enabled boolean DEFAULT NULL,
  p_hours_from text DEFAULT NULL,
  p_hours_until text DEFAULT NULL,
  p_auto_reply_text text DEFAULT NULL,
  p_quick_replies text[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_owner boolean := public.is_venue_owner(p_venue_id);
  v_is_editor boolean := public.is_venue_editor(p_venue_id);
  v_current jsonb;
  v_next_mode text;
  v_next_hours_enabled boolean;
  v_next_from text;
  v_next_until text;
  v_next_auto text;
  v_next_quick jsonb;
  v_clean_quick text[];
  v_item text;
  v_saved jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT v_is_editor THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  -- Changing mode, hours, or auto-reply is strictly owner-only (decision 1).
  IF NOT v_is_owner AND (
    p_mode IS NOT NULL
    OR p_hours_enabled IS NOT NULL
    OR p_hours_from IS NOT NULL
    OR p_hours_until IS NOT NULL
    OR p_auto_reply_text IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Owner role required' USING ERRCODE = '42501';
  END IF;

  v_current := public.get_effective_chat_settings(p_venue_id);

  v_next_mode := coalesce(p_mode, v_current ->> 'mode');
  IF v_next_mode NOT IN ('off', 'bookings_only', 'open') THEN
    RAISE EXCEPTION 'Invalid chat mode' USING ERRCODE = '22023';
  END IF;

  v_next_hours_enabled := coalesce(p_hours_enabled, (v_current ->> 'hours_enabled')::boolean);

  v_next_from := coalesce(p_hours_from, v_current ->> 'hours_from');
  IF v_next_from !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RAISE EXCEPTION 'Invalid chat hours_from' USING ERRCODE = '22023';
  END IF;

  v_next_until := coalesce(p_hours_until, v_current ->> 'hours_until');
  IF v_next_until !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RAISE EXCEPTION 'Invalid chat hours_until' USING ERRCODE = '22023';
  END IF;

  v_next_auto := left(btrim(coalesce(p_auto_reply_text, v_current ->> 'auto_reply_text')), 300);

  IF p_quick_replies IS NOT NULL THEN
    v_clean_quick := '{}'::text[];
    FOREACH v_item IN ARRAY p_quick_replies LOOP
      v_item := left(btrim(coalesce(v_item, '')), 200);
      IF v_item <> '' AND coalesce(array_length(v_clean_quick, 1), 0) < 8 THEN
        v_clean_quick := array_append(v_clean_quick, v_item);
      END IF;
    END LOOP;
    v_next_quick := to_jsonb(v_clean_quick);
  ELSE
    v_next_quick := coalesce(v_current -> 'quick_replies', '[]'::jsonb);
  END IF;

  v_saved := jsonb_build_object(
    'mode', v_next_mode,
    'hours_enabled', v_next_hours_enabled,
    'hours_from', v_next_from,
    'hours_until', v_next_until,
    'auto_reply_text', v_next_auto,
    'quick_replies', v_next_quick
  );

  INSERT INTO public.venue_settings (venue_id, chat)
  VALUES (p_venue_id, v_saved)
  ON CONFLICT (venue_id) DO UPDATE
    SET chat = EXCLUDED.chat,
        updated_at = now();

  PERFORM public.emit_venue_event(p_venue_id, 'chat', p_venue_id::text, 'settings_updated');
  PERFORM public.write_audit_log(p_venue_id, 'save_chat_settings', 'venue_settings', p_venue_id::text, jsonb_build_object('mode', v_next_mode, 'hours_enabled', v_next_hours_enabled));

  RETURN v_saved;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_conversation_status(p_conversation_id uuid, p_status text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_conv public.conversations;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('open', 'closed') THEN
    RAISE EXCEPTION 'Invalid status' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_conv FROM public.conversations WHERE id = p_conversation_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.is_venue_editor(v_conv.venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  UPDATE public.conversations
  SET status = p_status
  WHERE id = p_conversation_id
  RETURNING * INTO v_conv;

  PERFORM public.emit_venue_event(v_conv.venue_id, 'chat', v_conv.id::text, 'status_' || p_status);
  RETURN jsonb_build_object('id', v_conv.id, 'status', v_conv.status);
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_conversation(p_conversation_id uuid, p_staff_user_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_conv public.conversations;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_conv FROM public.conversations WHERE id = p_conversation_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.is_venue_editor(v_conv.venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_staff_user_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.venue_staff vs
      WHERE vs.venue_id = v_conv.venue_id
        AND vs.user_id = p_staff_user_id
        AND vs.active = true
        AND vs.role IN ('owner', 'staff')
    ) THEN
      RAISE EXCEPTION 'Invalid assignee' USING ERRCODE = '22023';
    END IF;
  END IF;

  UPDATE public.conversations
  SET assigned_staff_user_id = p_staff_user_id
  WHERE id = p_conversation_id
  RETURNING * INTO v_conv;

  PERFORM public.emit_venue_event(v_conv.venue_id, 'chat', v_conv.id::text, 'assigned');
  RETURN jsonb_build_object('id', v_conv.id, 'assigned_staff_user_id', v_conv.assigned_staff_user_id);
END;
$$;

-- Staff (editor) "report to owner": flags thread for owner review and notifies active venue owners.
CREATE OR REPLACE FUNCTION public.flag_conversation_for_owner(p_conversation_id uuid, p_note text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_conv public.conversations;
  v_venue public.venues;
  v_note text := left(btrim(coalesce(p_note, '')), 200);
  v_owner record;
  v_en boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_conv FROM public.conversations WHERE id = p_conversation_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.is_venue_editor(v_conv.venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_venue FROM public.venues WHERE id = v_conv.venue_id;

  UPDATE public.conversations
  SET flagged_for_owner_at = now(),
      flagged_for_owner_by = v_uid,
      flagged_for_owner_note = v_note
  WHERE id = p_conversation_id
  RETURNING * INTO v_conv;

  FOR v_owner IN
    SELECT vs.user_id, coalesce(pr.locale, 'nl-BE') AS locale
    FROM public.venue_staff vs
    LEFT JOIN public.profiles pr ON pr.id = vs.user_id
    WHERE vs.venue_id = v_conv.venue_id AND vs.role = 'owner' AND vs.active = true
      AND vs.user_id <> v_uid
  LOOP
    v_en := v_owner.locale = 'en';
    PERFORM public.enqueue_notification(
      v_owner.user_id,
      NULL,
      v_conv.venue_id,
      'chat.flagged_for_owner',
      jsonb_build_object(
        'title', left(v_venue.name, 60),
        'body', CASE WHEN v_en
          THEN 'Team flagged a chat with ' || coalesce(nullif(v_conv.customer_display_name, ''), 'a customer')
          ELSE 'Team meldde een gesprek met ' || coalesce(nullif(v_conv.customer_display_name, ''), 'een klant')
        END,
        'message', CASE WHEN v_en
          THEN 'Team flagged a chat with ' || coalesce(nullif(v_conv.customer_display_name, ''), 'a customer')
          ELSE 'Team meldde een gesprek met ' || coalesce(nullif(v_conv.customer_display_name, ''), 'een klant')
        END,
        'conversation_id', v_conv.id,
        'venue_id', v_venue.id,
        'venue_slug', v_venue.slug,
        'url', '/studio/' || v_venue.slug || '?tab=messages&thread=' || v_conv.id::text
      ),
      'in_app',
      now()
    );
  END LOOP;

  PERFORM public.write_audit_log(v_conv.venue_id, 'flag_chat_for_owner', 'conversations', v_conv.id::text, jsonb_build_object('note_len', char_length(v_note)));
  PERFORM public.emit_venue_event(v_conv.venue_id, 'chat', v_conv.id::text, 'flagged');

  RETURN jsonb_build_object(
    'id', v_conv.id,
    'flagged_for_owner_at', v_conv.flagged_for_owner_at,
    'flagged_for_owner_note', v_conv.flagged_for_owner_note
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.clear_conversation_owner_flag(p_conversation_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_conv public.conversations;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_conv FROM public.conversations WHERE id = p_conversation_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF NOT public.is_venue_owner(v_conv.venue_id) THEN
    RAISE EXCEPTION 'Owner role required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.conversations
  SET flagged_for_owner_at = NULL,
      flagged_for_owner_by = NULL,
      flagged_for_owner_note = ''
  WHERE id = p_conversation_id;

  PERFORM public.emit_venue_event(v_conv.venue_id, 'chat', v_conv.id::text, 'unflagged');
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_conversation_muted(p_conversation_id uuid, p_muted boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_val boolean := coalesce(p_muted, false);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.conversations
  SET customer_muted = v_val
  WHERE id = p_conversation_id AND customer_id = auth.uid() AND customer_deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN v_val;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_my_conversation_side(p_conversation_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.conversations
  SET customer_deleted_at = now(),
      customer_unread = 0
  WHERE id = p_conversation_id
    AND customer_id = v_uid
    AND customer_deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  UPDATE public.notifications
  SET read_at = now()
  WHERE recipient_user_id = v_uid
    AND channel = 'in_app'
    AND template = 'chat.message_for_customer'
    AND payload ->> 'conversation_id' = p_conversation_id::text
    AND read_at IS NULL;

  RETURN true;
END;
$$;

-- Owner-only (no aal2, decision 1 & 2): block or unblock a customer from chatting with this venue.
CREATE OR REPLACE FUNCTION public.block_chat_customer(
  p_venue_id uuid,
  p_customer_id uuid,
  p_blocked boolean,
  p_reason text DEFAULT ''
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_blocked boolean := coalesce(p_blocked, true);
  v_reason text := left(btrim(coalesce(p_reason, '')), 200);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_venue_owner(p_venue_id) THEN
    RAISE EXCEPTION 'Owner role required' USING ERRCODE = '42501';
  END IF;

  IF p_customer_id IS NULL THEN
    RAISE EXCEPTION 'Invalid customer' USING ERRCODE = '22023';
  END IF;

  IF v_blocked THEN
    INSERT INTO public.chat_blocks (venue_id, customer_id, blocked_by, actor_user_id, reason)
    VALUES (p_venue_id, p_customer_id, 'venue', v_uid, v_reason)
    ON CONFLICT (venue_id, customer_id, blocked_by) DO UPDATE
      SET actor_user_id = EXCLUDED.actor_user_id,
          reason = EXCLUDED.reason,
          created_at = now();

    UPDATE public.conversations
    SET status = 'closed',
        flagged_for_owner_at = NULL,
        flagged_for_owner_by = NULL,
        flagged_for_owner_note = ''
    WHERE venue_id = p_venue_id AND customer_id = p_customer_id AND status = 'open';
  ELSE
    DELETE FROM public.chat_blocks
    WHERE venue_id = p_venue_id AND customer_id = p_customer_id AND blocked_by = 'venue';
  END IF;

  PERFORM public.write_audit_log(
    p_venue_id,
    CASE WHEN v_blocked THEN 'block_chat_customer' ELSE 'unblock_chat_customer' END,
    'chat_blocks',
    p_customer_id::text,
    jsonb_build_object('blocked', v_blocked)
  );
  PERFORM public.emit_venue_event(p_venue_id, 'chat', p_customer_id::text, CASE WHEN v_blocked THEN 'blocked' ELSE 'unblocked' END);

  RETURN v_blocked;
END;
$$;

-- Customer blocks or unblocks a venue.
CREATE OR REPLACE FUNCTION public.block_chat_venue(
  p_venue_id uuid,
  p_blocked boolean,
  p_reason text DEFAULT ''
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_blocked boolean := coalesce(p_blocked, true);
  v_reason text := left(btrim(coalesce(p_reason, '')), 200);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.venues WHERE id = p_venue_id) THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_blocked THEN
    INSERT INTO public.chat_blocks (venue_id, customer_id, blocked_by, actor_user_id, reason)
    VALUES (p_venue_id, v_uid, 'customer', v_uid, v_reason)
    ON CONFLICT (venue_id, customer_id, blocked_by) DO UPDATE
      SET reason = EXCLUDED.reason,
          created_at = now();
  ELSE
    DELETE FROM public.chat_blocks
    WHERE venue_id = p_venue_id AND customer_id = v_uid AND blocked_by = 'customer';
  END IF;

  PERFORM public.write_audit_log(
    p_venue_id,
    CASE WHEN v_blocked THEN 'customer_block_venue' ELSE 'customer_unblock_venue' END,
    'chat_blocks',
    v_uid::text,
    jsonb_build_object('blocked', v_blocked)
  );

  RETURN v_blocked;
END;
$$;

CREATE OR REPLACE FUNCTION public.report_chat(
  p_conversation_id uuid,
  p_reason text,
  p_message_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_conv public.conversations;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_side text;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_reason) < 3 OR char_length(v_reason) > 300 THEN
    RAISE EXCEPTION 'Invalid report reason' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_conv FROM public.conversations WHERE id = p_conversation_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_conv.customer_id = v_uid AND v_conv.customer_deleted_at IS NULL THEN
    v_side := 'customer';
  ELSIF public.is_venue_member(v_conv.venue_id) THEN
    v_side := 'venue';
  ELSE
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_message_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.id = p_message_id AND m.conversation_id = p_conversation_id
    ) THEN
      RAISE EXCEPTION 'Message not found' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF NOT public.hit('chat:report:' || v_uid::text, 5, 86400) THEN
    RAISE EXCEPTION 'CHAT_RATE_LIMIT' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.chat_reports (conversation_id, message_id, venue_id, reporter_user_id, reporter_side, reason)
  VALUES (p_conversation_id, p_message_id, v_conv.venue_id, v_uid, v_side, v_reason)
  RETURNING id INTO v_id;

  PERFORM public.write_audit_log(v_conv.venue_id, 'report_chat', 'chat_reports', v_id::text, jsonb_build_object('side', v_side));

  RETURN v_id;
END;
$$;

-- Customer overview across all venues (used in /me -> "Mijn berichten")
CREATE OR REPLACE FUNCTION public.get_my_chat_conversations()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(row_json ORDER BY last_message_at DESC), '[]'::jsonb)
  FROM (
    SELECT
      c.last_message_at,
      jsonb_build_object(
        'id', c.id,
        'venue_id', c.venue_id,
        'venue_name', v.name,
        'venue_slug', v.slug,
        'venue_accent_color', coalesce(v.accent_color, '#FFCB21'),
        'booking_id', c.booking_id,
        'order_id', c.order_id,
        'status', c.status,
        'last_message_at', c.last_message_at,
        'last_message_preview', c.last_message_preview,
        'last_sender', c.last_sender,
        'customer_unread', c.customer_unread,
        'customer_muted', c.customer_muted,
        'email_fallback_enabled', coalesce(p.email_fallback_enabled, true),
        'is_following', EXISTS (
          SELECT 1 FROM public.follows f
          WHERE f.venue_id = c.venue_id AND f.customer_id = auth.uid()
        )
      ) AS row_json
    FROM public.conversations c
    JOIN public.venues v ON v.id = c.venue_id
    LEFT JOIN public.chat_user_venue_prefs p
      ON p.user_id = auth.uid() AND p.venue_id = c.venue_id
    WHERE c.customer_id = auth.uid()
      AND c.customer_deleted_at IS NULL
    ORDER BY c.last_message_at DESC
    LIMIT 100
  ) s;
$$;

-- Eligible customers whom venue staff may initiate a chat with (open booking/order or marketing consent; NO email/phone).
CREATE OR REPLACE FUNCTION public.list_venue_chat_eligible_customers(p_venue_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_venue_editor(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN coalesce((
    WITH candidates AS (
      SELECT bk.customer_id, 'booking'::text AS reason, bk.id AS booking_id, NULL::uuid AS order_id, bk.start_at AS sort_at
      FROM public.bookings bk
      WHERE bk.venue_id = p_venue_id AND bk.customer_id IS NOT NULL
        AND bk.status IN ('requested', 'confirmed', 'booked', 'seated', 'checked_in')
      UNION ALL
      SELECT od.customer_id, 'order'::text AS reason, NULL::uuid AS booking_id, od.id AS order_id, od.created_at AS sort_at
      FROM public.orders od
      WHERE od.venue_id = p_venue_id AND od.customer_id IS NOT NULL
        AND od.status NOT IN ('completed', 'cancelled', 'rejected', 'no_show', 'picked_up')
      UNION ALL
      SELECT cs.user_id AS customer_id, 'consent'::text AS reason, NULL::uuid AS booking_id, NULL::uuid AS order_id, cs.granted_at AS sort_at
      FROM public.consents cs
      WHERE cs.venue_id = p_venue_id AND cs.user_id IS NOT NULL
        AND cs.purpose = 'marketing' AND cs.granted = true AND cs.withdrawn_at IS NULL
    ),
    dedup AS (
      SELECT DISTINCT ON (c.customer_id)
        c.customer_id, c.reason, c.booking_id, c.order_id, c.sort_at
      FROM candidates c
      WHERE NOT EXISTS (
        SELECT 1 FROM public.chat_blocks b
        WHERE b.venue_id = p_venue_id AND b.customer_id = c.customer_id
      )
      ORDER BY c.customer_id, c.sort_at DESC
    )
    SELECT jsonb_agg(
      jsonb_build_object(
        'customer_id', d.customer_id,
        'display_name', CASE
          WHEN public.is_valid_chat_display_name(pr.chat_display_name) THEN btrim(pr.chat_display_name)
          WHEN public.is_valid_chat_display_name(pr.display_name) THEN btrim(pr.display_name)
          ELSE 'Klant'
        END,
        'reason', d.reason,
        'booking_id', d.booking_id,
        'order_id', d.order_id
      )
      ORDER BY d.sort_at DESC
    )
    FROM dedup d
    LEFT JOIN public.profiles pr ON pr.id = d.customer_id
  ), '[]'::jsonb);
END;
$$;

-- Platform admin report queue (strictly requires is_platform_admin() = is_admin AND aal2).
CREATE OR REPLACE FUNCTION public.admin_list_chat_reports(p_status text DEFAULT 'open')
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN coalesce((
    SELECT jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'conversation_id', r.conversation_id,
        'message_id', r.message_id,
        'venue_id', r.venue_id,
        'venue_name', v.name,
        'venue_slug', v.slug,
        'reporter_side', r.reporter_side,
        'reason', r.reason,
        'status', r.status,
        'created_at', r.created_at,
        'reviewed_at', r.reviewed_at,
        'customer_display_name', c.customer_display_name
      )
      ORDER BY r.created_at DESC
    )
    FROM public.chat_reports r
    JOIN public.venues v ON v.id = r.venue_id
    JOIN public.conversations c ON c.id = r.conversation_id
    WHERE p_status IS NULL OR p_status = 'all' OR r.status = p_status
  ), '[]'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_resolve_chat_report(p_report_id uuid, p_status text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('reviewed', 'dismissed') THEN
    RAISE EXCEPTION 'Invalid status' USING ERRCODE = '22023';
  END IF;

  UPDATE public.chat_reports
  SET status = p_status,
      reviewed_at = now(),
      reviewed_by = auth.uid()
  WHERE id = p_report_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  PERFORM public.write_audit_log(NULL, 'resolve_chat_report', 'chat_reports', p_report_id::text, jsonb_build_object('status', p_status));
  RETURN true;
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Scheduled Jobs: 10-min e-mail fallback (no message text, quiet hours 22–08) & 12-month purge
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enqueue_chat_email_fallbacks(p_now timestamptz DEFAULT now())
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_local_time time := (p_now AT TIME ZONE 'Europe/Brussels')::time;
  v_queued integer := 0;
  v_en boolean;
  r record;
BEGIN
  -- Quiet hours 22:00–08:00 Europe/Brussels: no chat fallback e-mails (messages still arrive in-app).
  IF v_local_time >= time '22:00' OR v_local_time < time '08:00' THEN
    RETURN 0;
  END IF;

  -- A. Customer fallback e-mails (unread venue message > 10 min, max 1/conversation/6h, no message text).
  FOR r IN
    SELECT
      c.id AS conversation_id,
      c.venue_id,
      c.customer_id,
      v.name AS venue_name,
      v.slug AS venue_slug,
      u.email AS recipient_email,
      coalesce(pr.locale, 'nl-BE') AS locale
    FROM public.conversations c
    JOIN public.venues v ON v.id = c.venue_id
    JOIN auth.users u ON u.id = c.customer_id
    LEFT JOIN public.profiles pr ON pr.id = c.customer_id
    LEFT JOIN public.chat_user_venue_prefs prefs
      ON prefs.user_id = c.customer_id AND prefs.venue_id = c.venue_id
    LEFT JOIN public.follows f
      ON f.venue_id = c.venue_id AND f.customer_id = c.customer_id
    WHERE c.customer_unread > 0
      AND c.customer_deleted_at IS NULL
      AND c.customer_muted = false
      AND NOT v.is_demo
      AND u.email IS NOT NULL AND btrim(u.email) <> ''
      AND coalesce(prefs.email_fallback_enabled, true) = true
      AND coalesce(f.push_enabled, true) = true
      AND (c.customer_email_fallback_sent_at IS NULL OR c.customer_email_fallback_sent_at <= p_now - interval '6 hours')
      AND NOT EXISTS (
        SELECT 1 FROM public.chat_blocks b
        WHERE b.venue_id = c.venue_id AND b.customer_id = c.customer_id
      )
      AND EXISTS (
        SELECT 1 FROM public.messages m
        WHERE m.conversation_id = c.id
          AND m.sender = 'venue'
          AND m.read_at IS NULL
          AND m.created_at <= p_now - interval '10 minutes'
          AND m.created_at > p_now - interval '24 hours'
      )
    FOR UPDATE OF c SKIP LOCKED
    LIMIT 100
  LOOP
    v_en := r.locale = 'en';

    -- Strictly NO message text in payload.
    PERFORM public.enqueue_notification(
      NULL,
      r.recipient_email,
      r.venue_id,
      'chat.unread_for_customer',
      jsonb_build_object(
        'locale', CASE WHEN v_en THEN 'en' ELSE 'nl-BE' END,
        'venue_name', r.venue_name,
        'venue_slug', r.venue_slug,
        'conversation_id', r.conversation_id,
        'subject', CASE WHEN v_en
          THEN 'You have a new message from ' || r.venue_name
          ELSE 'Je hebt een nieuw bericht van ' || r.venue_name
        END,
        'body', CASE WHEN v_en
          THEN 'There is an unread message waiting for you in Primo. Open the conversation to read and reply.'
          ELSE 'Er staat een ongelezen bericht voor je klaar in Primo. Open het gesprek om het te lezen en te antwoorden.'
        END,
        'chat_url', 'https://primoapp.org/v/' || r.venue_slug || '?chat=1&thread=' || r.conversation_id::text,
        'footer', CASE WHEN v_en
          THEN 'Turn off chat e-mails for this business anytime in Primo → My profile.'
          ELSE 'E-mails voor chat bij deze zaak kan je altijd uitzetten in Primo → Mijn profiel.'
        END
      ),
      'email',
      p_now
    );

    UPDATE public.conversations
    SET customer_email_fallback_sent_at = p_now
    WHERE id = r.conversation_id;

    v_queued := v_queued + 1;
  END LOOP;

  -- B. Venue fallback e-mails -> venue_billing.contact_email (fallback: primary active owner email).
  FOR r IN
    SELECT
      c.id AS conversation_id,
      c.venue_id,
      v.name AS venue_name,
      v.slug AS venue_slug,
      coalesce(
        nullif(btrim(vb.contact_email), ''),
        (
          SELECT u.email
          FROM public.venue_staff vs
          JOIN auth.users u ON u.id = vs.user_id
          WHERE vs.venue_id = c.venue_id AND vs.role = 'owner' AND vs.active = true
            AND u.email IS NOT NULL AND btrim(u.email) <> ''
          ORDER BY vs.created_at ASC
          LIMIT 1
        )
      ) AS recipient_email,
      coalesce(
        (
          SELECT pr.locale
          FROM public.venue_staff vs
          JOIN public.profiles pr ON pr.id = vs.user_id
          WHERE vs.venue_id = c.venue_id AND vs.role = 'owner' AND vs.active = true
          ORDER BY vs.created_at ASC
          LIMIT 1
        ),
        'nl-BE'
      ) AS locale
    FROM public.conversations c
    JOIN public.venues v ON v.id = c.venue_id
    LEFT JOIN public.venue_billing vb ON vb.venue_id = c.venue_id
    WHERE c.venue_unread > 0
      AND NOT v.is_demo
      AND (c.venue_email_fallback_sent_at IS NULL OR c.venue_email_fallback_sent_at <= p_now - interval '6 hours')
      AND NOT EXISTS (
        SELECT 1 FROM public.chat_blocks b
        WHERE b.venue_id = c.venue_id AND b.customer_id = c.customer_id
      )
      AND EXISTS (
        SELECT 1 FROM public.messages m
        WHERE m.conversation_id = c.id
          AND m.sender = 'customer'
          AND m.read_at IS NULL
          AND m.created_at <= p_now - interval '10 minutes'
          AND m.created_at > p_now - interval '24 hours'
      )
    FOR UPDATE OF c SKIP LOCKED
    LIMIT 100
  LOOP
    IF r.recipient_email IS NULL OR btrim(r.recipient_email) = '' THEN
      CONTINUE;
    END IF;

    v_en := r.locale = 'en';

    -- Strictly NO message text in payload.
    PERFORM public.enqueue_notification(
      NULL,
      r.recipient_email,
      r.venue_id,
      'chat.unread_for_venue',
      jsonb_build_object(
        'locale', CASE WHEN v_en THEN 'en' ELSE 'nl-BE' END,
        'venue_name', r.venue_name,
        'venue_slug', r.venue_slug,
        'conversation_id', r.conversation_id,
        'subject', CASE WHEN v_en
          THEN 'New message for ' || r.venue_name
          ELSE 'Je hebt een nieuw bericht voor ' || r.venue_name
        END,
        'body', CASE WHEN v_en
          THEN 'A customer sent a message via Primo. Open your inbox to read and reply.'
          ELSE 'Een klant stuurde een bericht via Primo. Open je berichten om te lezen en te antwoorden.'
        END,
        'chat_url', 'https://primoapp.org/studio/' || r.venue_slug || '?tab=messages&thread=' || r.conversation_id::text,
        'footer', CASE WHEN v_en
          THEN 'You receive this because chat is enabled for ' || r.venue_name || ' on Primo.'
          ELSE 'Je krijgt deze e-mail omdat chat aanstaat voor ' || r.venue_name || ' op Primo.'
        END
      ),
      'email',
      p_now
    );

    UPDATE public.conversations
    SET venue_email_fallback_sent_at = p_now
    WHERE id = r.conversation_id;

    v_queued := v_queued + 1;
  END LOOP;

  RETURN v_queued;
END;
$$;

-- 12-month retention purge job.
CREATE OR REPLACE FUNCTION public.purge_expired_chat_data(p_now timestamptz DEFAULT now())
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cutoff timestamptz := p_now - interval '12 months';
  v_messages integer := 0;
  v_conversations integer := 0;
  v_notifications integer := 0;
  v_result jsonb;
BEGIN
  WITH del_msg AS (
    DELETE FROM public.messages
    WHERE created_at < v_cutoff
    RETURNING id
  )
  SELECT count(*)::integer INTO v_messages FROM del_msg;

  WITH del_conv AS (
    DELETE FROM public.conversations c
    WHERE c.last_message_at < v_cutoff
      AND NOT EXISTS (
        SELECT 1 FROM public.messages m WHERE m.conversation_id = c.id
      )
    RETURNING c.id
  )
  SELECT count(*)::integer INTO v_conversations FROM del_conv;

  WITH del_notif AS (
    DELETE FROM public.notifications
    WHERE template LIKE 'chat.%'
      AND created_at < v_cutoff
    RETURNING id
  )
  SELECT count(*)::integer INTO v_notifications FROM del_notif;

  DELETE FROM public.rate_counters
  WHERE key LIKE 'chat:%' AND window_start < p_now - interval '2 days';

  v_result := jsonb_build_object(
    'messages', v_messages,
    'conversations', v_conversations,
    'notifications', v_notifications
  );

  INSERT INTO public.job_heartbeats (job_name, last_run_at, status, details)
  VALUES ('chat-purge', now(), 'ok', v_result)
  ON CONFLICT (job_name) DO UPDATE
    SET last_run_at = EXCLUDED.last_run_at,
        status = EXCLUDED.status,
        details = EXCLUDED.details;

  RETURN v_result;
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Redefined existing functions (4 total; per-function diffs in 0038_p15_chat_function_diffs.md)
-- ---------------------------------------------------------------------------

-- [1/4] public.claim_push_notifications(integer) — previous: 0034 l. 852
-- Preserves 0034 spotlight/live post_ended check; adds send-time skip check for chat pushes whose message was already read or thread/venue muted.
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

  -- Op het verzendmoment opnieuw nakijken: zaak stil gezet / niet meer gevolgd, push uit, post weg of afgelopen, chat al gelezen/gedempt, geen toestel.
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
        WHEN n.template IN ('chat.message_for_customer', 'chat.message_for_venue')
             AND NOT EXISTS (
               SELECT 1 FROM public.messages m
               WHERE m.id = (n.payload ->> 'message_id')::uuid AND m.read_at IS NULL
             ) THEN 'already_read'
        WHEN NOT coalesce((SELECT pr.push_enabled FROM public.profiles pr WHERE pr.id = n.recipient_user_id), false) THEN 'push_off'
        WHEN n.template = 'post.published'
             AND NOT EXISTS (
               SELECT 1 FROM public.follows f
               WHERE f.venue_id = n.venue_id AND f.customer_id = n.recipient_user_id AND f.push_enabled
             ) THEN 'muted'
        WHEN n.template = 'chat.message_for_customer'
             AND (
               EXISTS (
                 SELECT 1 FROM public.conversations c
                 WHERE c.id = (n.payload ->> 'conversation_id')::uuid
                   AND (c.customer_muted OR c.customer_deleted_at IS NOT NULL)
               )
               OR EXISTS (
                 SELECT 1 FROM public.follows f
                 WHERE f.venue_id = n.venue_id AND f.customer_id = n.recipient_user_id AND f.push_enabled = false
               )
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
      OR (n.template IN ('chat.message_for_customer', 'chat.message_for_venue')
        AND NOT EXISTS (
          SELECT 1 FROM public.messages m
          WHERE m.id = (n.payload ->> 'message_id')::uuid AND m.read_at IS NULL
        ))
      OR NOT coalesce((SELECT pr.push_enabled FROM public.profiles pr WHERE pr.id = n.recipient_user_id), false)
      OR (n.template = 'post.published'
        AND NOT EXISTS (
          SELECT 1 FROM public.follows f
          WHERE f.venue_id = n.venue_id AND f.customer_id = n.recipient_user_id AND f.push_enabled
        ))
      OR (n.template = 'chat.message_for_customer'
        AND (
          EXISTS (
            SELECT 1 FROM public.conversations c
            WHERE c.id = (n.payload ->> 'conversation_id')::uuid
              AND (c.customer_muted OR c.customer_deleted_at IS NOT NULL)
          )
          OR EXISTS (
            SELECT 1 FROM public.follows f
            WHERE f.venue_id = n.venue_id AND f.customer_id = n.recipient_user_id AND f.push_enabled = false
          )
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

-- [2/4] public.venue_public_state(uuid) — previous: 0037 l. 691
-- Preserves all 0037 fields; adds 'chat' public metadata (mode, hours, is_within_hours, response_badge).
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
  v_feature_visible boolean := false;
  v_look_settings jsonb;
  v_settings jsonb;
  v_shop_settings jsonb;
  v_ordering_settings jsonb;
  v_chat_public jsonb;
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
    v_feature_visible :=
      coalesce(v_host.show_feature, false)
      AND v_host.feature_image_url IS NOT NULL
      AND (NOT coalesce(v_host.feature_has_people, false) OR v_host.feature_consent_at IS NOT NULL);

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
      'show_popart_grid', v_host.show_popart_grid,
      'feature_image_url', CASE WHEN v_feature_visible THEN v_host.feature_image_url ELSE NULL END,
      'feature_image_mode', CASE WHEN v_feature_visible THEN v_host.feature_image_mode ELSE 'none' END,
      'feature_layout', CASE WHEN v_feature_visible THEN v_host.feature_layout ELSE 'single' END,
      'feature_caption', CASE WHEN v_feature_visible THEN v_host.feature_caption ELSE '' END,
      'show_feature', v_feature_visible,
      'feature_has_people', CASE WHEN v_feature_visible THEN v_host.feature_has_people ELSE false END,
      'feature_consent_confirmed', CASE WHEN v_feature_visible THEN (v_host.feature_consent_at IS NOT NULL) ELSE false END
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
  v_chat_public := public.get_venue_chat_public_info(p_venue_id);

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
      'bg_mode', coalesce(v_look_settings ->> 'bg_mode', 'sfeer'),
      'bg_image_url', v_look_settings ->> 'bg_image_url',
      'bg_focal_x', coalesce((v_look_settings ->> 'bg_focal_x')::numeric, 0.5),
      'bg_focal_y', coalesce((v_look_settings ->> 'bg_focal_y')::numeric, 0.5),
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
    'chat', v_chat_public,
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

-- [3/4] public.export_my_data() — previous: 0021 l. 2003
-- Adds customer's non-deleted chat conversations/messages and own venue blocks to GDPR export.
CREATE OR REPLACE FUNCTION public.export_my_data()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  PERFORM public.write_audit_log(NULL, 'export_own_data', 'profiles', v_uid::text, '{}'::jsonb);

  RETURN jsonb_build_object(
    'exported_at', now(),
    'profile', (SELECT to_jsonb(p.*) FROM public.profiles p WHERE p.id = v_uid),
    'addresses', coalesce((
      SELECT jsonb_agg(to_jsonb(a.*) ORDER BY a.created_at DESC)
      FROM public.customer_addresses a WHERE a.customer_id = v_uid
    ), '[]'::jsonb),
    'follows', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'venue_id', f.venue_id, 'venue_name', v.name,
        'push_enabled', f.push_enabled, 'created_at', f.created_at
      ))
      FROM public.follows f JOIN public.venues v ON v.id = f.venue_id
      WHERE f.customer_id = v_uid
    ), '[]'::jsonb),
    'bookings', coalesce((
      SELECT jsonb_agg(to_jsonb(b.*) ORDER BY b.start_at DESC)
      FROM public.bookings b WHERE b.customer_id = v_uid
    ), '[]'::jsonb),
    'orders', coalesce((
      SELECT jsonb_agg(to_jsonb(o.*) ORDER BY o.created_at DESC)
      FROM public.orders o WHERE o.customer_id = v_uid
    ), '[]'::jsonb),
    'product_holds', coalesce((
      SELECT jsonb_agg(to_jsonb(h.*) ORDER BY h.created_at DESC)
      FROM public.product_holds h WHERE h.customer_id = v_uid
    ), '[]'::jsonb),
    'waitlist', coalesce((
      SELECT jsonb_agg(to_jsonb(w.*) ORDER BY w.created_at DESC)
      FROM public.booking_waitlist w WHERE w.customer_id = v_uid
    ), '[]'::jsonb),
    'series', coalesce((
      SELECT jsonb_agg(to_jsonb(s.*) ORDER BY s.created_at DESC)
      FROM public.customer_series s WHERE s.customer_id = v_uid
    ), '[]'::jsonb),
    'loyalty_cards', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'venue_id', lc.venue_id, 'venue_name', v.name,
        'stamps', lc.stamps, 'redeemed_count', lc.redeemed_count
      ))
      FROM public.loyalty_cards lc JOIN public.venues v ON v.id = lc.venue_id
      WHERE lc.customer_id = v_uid
    ), '[]'::jsonb),
    'push_subscriptions', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', ps.id, 'user_agent', ps.user_agent,
        'created_at', ps.created_at, 'last_ok_at', ps.last_ok_at
      ))
      FROM public.push_subscriptions ps WHERE ps.user_id = v_uid
    ), '[]'::jsonb),
    'conversations', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'venue_id', c.venue_id,
          'venue_name', v.name,
          'status', c.status,
          'created_at', c.created_at,
          'last_message_at', c.last_message_at,
          'messages', coalesce((
            SELECT jsonb_agg(
              jsonb_build_object(
                'id', m.id,
                'sender', m.sender,
                'sender_label', m.sender_label,
                'body', m.body,
                'created_at', m.created_at
              )
              ORDER BY m.created_at ASC
            )
            FROM public.messages m WHERE m.conversation_id = c.id
          ), '[]'::jsonb)
        )
        ORDER BY c.last_message_at DESC
      )
      FROM public.conversations c
      JOIN public.venues v ON v.id = c.venue_id
      WHERE c.customer_id = v_uid AND c.customer_deleted_at IS NULL
    ), '[]'::jsonb),
    'chat_blocks', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'venue_id', cb.venue_id, 'created_at', cb.created_at
      ))
      FROM public.chat_blocks cb
      WHERE cb.customer_id = v_uid AND cb.blocked_by = 'customer'
    ), '[]'::jsonb)
  );
END;
$$;

-- [4/4] public.anonymize_my_account() — previous: 0024 l. 69
-- Removes customer's chat conversations, blocks, reports, and email prefs on account deletion.
CREATE OR REPLACE FUNCTION public.anonymize_my_account()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = v_uid AND is_admin = true
  ) THEN
    RAISE EXCEPTION 'Platform admin account cannot be self-deleted' USING ERRCODE = '42501';
  END IF;

  UPDATE public.bookings
  SET customer_id = NULL, customer_name = '', address_id = NULL, notes = NULL, extra_fields = '{}'::jsonb
  WHERE customer_id = v_uid;

  UPDATE public.orders
  SET customer_id = NULL, customer_name = '', address_id = NULL, delivery_address_snapshot = NULL, notes = NULL, gift_message = NULL
  WHERE customer_id = v_uid;

  DELETE FROM public.chat_reports WHERE reporter_user_id = v_uid;
  DELETE FROM public.chat_blocks WHERE customer_id = v_uid;
  DELETE FROM public.chat_user_venue_prefs WHERE user_id = v_uid;
  DELETE FROM public.conversations WHERE customer_id = v_uid;

  DELETE FROM public.product_holds WHERE customer_id = v_uid;
  DELETE FROM public.booking_waitlist WHERE customer_id = v_uid;
  DELETE FROM public.customer_series WHERE customer_id = v_uid;
  DELETE FROM public.customer_addresses WHERE customer_id = v_uid;
  DELETE FROM public.follows WHERE customer_id = v_uid;
  DELETE FROM public.loyalty_cards WHERE customer_id = v_uid;
  DELETE FROM public.push_subscriptions WHERE user_id = v_uid;

  PERFORM public.write_audit_log(NULL, 'delete_own_account', 'profiles', v_uid::text, '{}'::jsonb);

  -- Intentionally do NOT delete public.profiles here.
  -- public.profiles.id references auth.users(id) ON DELETE CASCADE, so the profile
  -- disappears atomically when the account-delete Edge Function deletes the auth user.
  RETURN true;
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. Exact REVOKE / GRANT for EVERY function defined in 0038 (28 functions total)
-- ---------------------------------------------------------------------------
-- Internal helpers (no GRANT to anon/authenticated)
REVOKE EXECUTE ON FUNCTION public.is_valid_chat_display_name(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_effective_chat_settings(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.is_within_chat_hours(jsonb, text, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.venue_chat_response_badge(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enqueue_chat_message_notifications(uuid, uuid, text) FROM PUBLIC, anon, authenticated;

-- Public metadata RPCs (anon + authenticated)
REVOKE EXECUTE ON FUNCTION public.get_venue_chat_public_info(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_venue_chat_public_info(uuid) TO anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.venue_public_state(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.venue_public_state(uuid) TO anon, authenticated;

-- Authenticated-only RPCs
REVOKE EXECUTE ON FUNCTION public.set_chat_display_name(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_chat_display_name(text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.set_venue_chat_email_enabled(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_venue_chat_email_enabled(uuid, boolean) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.send_chat_message(uuid, text, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_chat_message(uuid, text, uuid, uuid, uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.venue_start_conversation(uuid, uuid, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.venue_start_conversation(uuid, uuid, text, uuid, uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.mark_conversation_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_conversation_read(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.save_chat_settings(uuid, text, boolean, text, text, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_chat_settings(uuid, text, boolean, text, text, text, text[]) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.update_conversation_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_conversation_status(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.assign_conversation(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_conversation(uuid, uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.flag_conversation_for_owner(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.flag_conversation_for_owner(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.clear_conversation_owner_flag(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_conversation_owner_flag(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.set_conversation_muted(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_conversation_muted(uuid, boolean) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.delete_my_conversation_side(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_conversation_side(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.block_chat_customer(uuid, uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.block_chat_customer(uuid, uuid, boolean, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.block_chat_venue(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.block_chat_venue(uuid, boolean, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.report_chat(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_chat(uuid, text, uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.get_my_chat_conversations() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_chat_conversations() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.list_venue_chat_eligible_customers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_venue_chat_eligible_customers(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.admin_list_chat_reports(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_chat_reports(text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.admin_resolve_chat_report(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_resolve_chat_report(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.export_my_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.export_my_data() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.anonymize_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anonymize_my_account() TO authenticated;

-- Service-role / pg_cron jobs only
REVOKE EXECUTE ON FUNCTION public.enqueue_chat_email_fallbacks(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_chat_email_fallbacks(timestamptz) TO service_role;

REVOKE EXECUTE ON FUNCTION public.purge_expired_chat_data(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_chat_data(timestamptz) TO service_role;

REVOKE EXECUTE ON FUNCTION public.claim_push_notifications(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_push_notifications(integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 9. Scheduled pg_cron jobs (idempotent)
-- ---------------------------------------------------------------------------
SELECT cron.schedule('primo-chat-email-fallback', '*/2 * * * *', 'SELECT public.enqueue_chat_email_fallbacks();');
SELECT cron.schedule('primo-chat-purge', '15 3 * * *', 'SELECT public.purge_expired_chat_data();');
