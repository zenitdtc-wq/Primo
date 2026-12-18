-- P10 Deel B — Web push, meldingen bij nieuwe acties/primeurs/nieuws, bereikcijfers en weekoverzicht (B50).
-- prompts/sessie15/P10_pwa_installeren.md (Deel B) · spec §16.3, §16.4, §16.4.1 · beslissingen Matei 18 dec 2026:
--   * Elke volger met "Meldingen" aan voor die zaak krijgt bij een nieuwe post (actie/primeur/nieuws) altijd een
--     inbox-item; push alleen als toegestaan: max 1 push per zaak per klant per dag, max 3 pushes per zaak per
--     7 dagen (rollend), stille uren 22:00–08:00 (uitgesteld tot 08:00), per-zaak stil, algemene schakelaar.
--   * Geen push (en geen inbox-item) voor acties/primeurs van sobere zaken (die posts tonen we daar ook niet).
--   * 18+: zaken met een 18+-categorie (categories.adult_only) of met de 18+-schakelaar van de uitbater
--     (venue_settings.adult_only_override) pushen alleen naar klanten met een bevestigde geboortedatum ≥ 18 jaar;
--     anderen krijgen alleen het inbox-item.
--   * Geen achterstand: alleen meldingen die na deze migratie ontstaan en waarvan het verzendmoment hooguit 1 uur
--     geleden is, mogen als push vertrekken; oudere wachtrij-rijen (push/in_app) worden 'skipped'.
--   * Bereik per post: alleen geaggregeerde tellers (post_stats), zichtbaar voor leden van de zaak.
--   * Weekoverzicht: maandag ±08:30 Europe/Brussels naar de eigenaar(s), alleen echte cijfers, niets bij nul activiteit.
-- Herdefinities (volledige kopie, diff + audit in docs/migrations/0032_p10_function_diffs.md):
--   mark_non_email_notifications_sent (0031).

-- ---------------------------------------------------------------------------
-- 0. Wachtrij: status 'skipped', gelezen-tijdstip, achterstand weg
-- ---------------------------------------------------------------------------
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS chk_notifications_status;
ALTER TABLE public.notifications
  ADD CONSTRAINT chk_notifications_status CHECK (status IN ('queued', 'sending', 'sent', 'failed', 'skipped'));

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS read_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_notifications_unread
  ON public.notifications (recipient_user_id)
  WHERE channel = 'in_app' AND read_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_push_recipient_venue
  ON public.notifications (recipient_user_id, venue_id, send_after)
  WHERE channel = 'push';

-- Geen "backlog blast": alles wat vóór deze migratie in de wachtrij stond voor push/in_app vertrekt nooit meer.
UPDATE public.notifications
SET status = 'skipped', error = 'before_p10', locked_at = NULL
WHERE status IN ('queued', 'sending') AND channel IN ('push', 'in_app');

-- Bestaande inbox-items tellen niet plots als ongelezen (één bron van waarheid voor bel + app-icoon: read_at).
UPDATE public.notifications
SET read_at = coalesce(sent_at, created_at)
WHERE channel = 'in_app' AND read_at IS NULL;

-- ---------------------------------------------------------------------------
-- 1. Instellingen: algemene push-schakelaar, 18+-categorieën, uitbater-schakelaars
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS push_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS adult_only boolean NOT NULL DEFAULT false;

-- Bevestigd door Matei (18 dec): café, bar/cocktailbar, sportcafé, wijnhandel, speciaalbierwinkel, drankhandel,
-- plus nachtclub/club en brouwerij/proeflokaal (die categorieën bestaan nog niet: de slugs hieronder staan klaar).
UPDATE public.categories
SET adult_only = true
WHERE slug IN (
  'cafe', 'bar-cocktailbar', 'cocktailbar', 'sportcafe', 'wijnhandel', 'speciaalbierwinkel', 'drankhandelaar',
  'drankenhandel', 'slijterij', 'nachtclub', 'club', 'discotheek', 'brouwerij', 'brouwerij-proeflokaal', 'proeflokaal'
);

ALTER TABLE public.venue_settings
  ADD COLUMN IF NOT EXISTS adult_only_override boolean,
  ADD COLUMN IF NOT EXISTS weekly_digest_enabled boolean NOT NULL DEFAULT true;

INSERT INTO public.platform_settings (key, value, public_readable)
VALUES ('push_post_limits', '{"per_customer_per_day": 1, "per_venue_per_7_days": 3, "quiet_from": "22:00", "quiet_until": "08:00"}'::jsonb, false)
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Push-abonnementen: alleen via RPC, nep-toestelrecords weg
-- ---------------------------------------------------------------------------
DELETE FROM public.push_subscriptions WHERE endpoint NOT LIKE 'https://%';
DROP POLICY IF EXISTS push_subscriptions_insert_own ON public.push_subscriptions;

-- ---------------------------------------------------------------------------
-- 3. Bereikcijfers (alleen tellers, geen personen) en weekoverzicht-runs
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.post_stats (
  post_id uuid PRIMARY KEY REFERENCES public.posts(id) ON DELETE CASCADE,
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  recipients integer NOT NULL DEFAULT 0 CHECK (recipients >= 0),
  push_queued integer NOT NULL DEFAULT 0 CHECK (push_queued >= 0),
  push_sent integer NOT NULL DEFAULT 0 CHECK (push_sent >= 0),
  opened integer NOT NULL DEFAULT 0 CHECK (opened >= 0),
  viewed integer NOT NULL DEFAULT 0 CHECK (viewed >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_post_stats_venue_created ON public.post_stats (venue_id, created_at DESC);

ALTER TABLE public.post_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_stats FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS post_stats_select_member ON public.post_stats;
CREATE POLICY post_stats_select_member ON public.post_stats
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

CREATE TABLE IF NOT EXISTS public.weekly_digest_runs (
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  week_start date NOT NULL,
  emails_queued integer NOT NULL DEFAULT 0,
  skipped_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (venue_id, week_start)
);

ALTER TABLE public.weekly_digest_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weekly_digest_runs FORCE ROW LEVEL SECURITY;
-- Geen policies: alleen de cron-functie (SECURITY DEFINER) leest en schrijft.

-- ---------------------------------------------------------------------------
-- 4. Hulpfuncties
-- ---------------------------------------------------------------------------
-- Stille uren 22:00–08:00 Europe/Brussels: push wordt uitgesteld tot 08:00 (zomer- en wintertijd correct).
CREATE OR REPLACE FUNCTION public.next_push_slot(p_at timestamptz)
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN (p_at AT TIME ZONE 'Europe/Brussels')::time >= time '22:00'
      THEN (((p_at AT TIME ZONE 'Europe/Brussels')::date + 1) + time '08:00') AT TIME ZONE 'Europe/Brussels'
    WHEN (p_at AT TIME ZONE 'Europe/Brussels')::time < time '08:00'
      THEN ((p_at AT TIME ZONE 'Europe/Brussels')::date + time '08:00') AT TIME ZONE 'Europe/Brussels'
    ELSE p_at
  END;
$$;

-- Zelfde regel als de klantpagina (VenueHubPage: Look-regel show_primeurs en effectieve toon = zaak óf categorie
-- sober): acties/primeurs alleen zichtbaar als de Look ze toont en de zaak niet sober is.
CREATE OR REPLACE FUNCTION public.venue_shows_primeurs(p_venue_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce((
    SELECT coalesce((l.rules ->> 'show_primeurs')::boolean, true)
       AND coalesce(v.tone, 'normal') <> 'sober'
       AND coalesce(c.tone, 'normal') <> 'sober'
    FROM public.venues v
    LEFT JOIN public.categories c ON c.id = v.category_id
    LEFT JOIN public.looks l ON l.slug = coalesce(nullif(v.look_slug, ''), 'cartoon')
    WHERE v.id = p_venue_id
  ), false);
$$;

-- 18+-zaak: schakelaar van de uitbater wint, anders de categorie.
CREATE OR REPLACE FUNCTION public.venue_is_adult_only(p_venue_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(
    (SELECT vs.adult_only_override FROM public.venue_settings vs WHERE vs.venue_id = p_venue_id),
    (SELECT c.adult_only FROM public.venues v JOIN public.categories c ON c.id = v.category_id WHERE v.id = p_venue_id),
    false
  );
$$;

-- Bevestigd 18+-profiel: geboortedatum ingevuld én vergrendeld (P04) en minstens 18 jaar (datum in Brussel).
CREATE OR REPLACE FUNCTION public.profile_is_confirmed_adult(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce((
    SELECT p.birth_date_locked
       AND p.birth_date IS NOT NULL
       AND p.birth_date <= ((now() AT TIME ZONE 'Europe/Brussels')::date - interval '18 years')::date
    FROM public.profiles p
    WHERE p.id = p_user_id
  ), false);
$$;

-- Tekst van de melding (nl-BE / en) met zaaknaam; tik opent de post op de zaakpagina.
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

-- ---------------------------------------------------------------------------
-- 5. Fan-out bij een nieuwe post (AFTER INSERT; create_post blijft ongewijzigd)
-- ---------------------------------------------------------------------------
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

  -- Sobere zaken (of een Look zonder primeurs) tonen acties/primeurs niet: dan ook geen melding.
  IF NEW.type IN ('offer', 'primeur') AND NOT public.venue_shows_primeurs(NEW.venue_id) THEN
    RETURN NEW;
  END IF;

  -- Eén fan-out tegelijk per zaak, zodat de limieten ook bij gelijktijdige posts kloppen.
  PERFORM pg_advisory_xact_lock(hashtextextended('primo:post_fanout:' || NEW.venue_id::text, 0));

  INSERT INTO public.post_stats (post_id, venue_id) VALUES (NEW.id, NEW.venue_id)
  ON CONFLICT (post_id) DO NOTHING;

  v_slot := public.next_push_slot(now());
  v_adult := public.venue_is_adult_only(NEW.venue_id);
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
    IF r.has_sub AND r.global_push AND v_venue_cap_ok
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

DROP TRIGGER IF EXISTS trg_posts_fanout_notifications ON public.posts;
CREATE TRIGGER trg_posts_fanout_notifications
  AFTER INSERT ON public.posts
  FOR EACH ROW EXECUTE FUNCTION public.fanout_post_notifications();

-- ---------------------------------------------------------------------------
-- 6. Klant-RPC's: abonnement, schakelaars, inbox gelezen
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_endpoint text := btrim(coalesce(p_endpoint, ''));
  v_host text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_endpoint) > 1024 OR v_endpoint !~ '^https://' THEN
    RAISE EXCEPTION 'Invalid push endpoint' USING ERRCODE = '22023';
  END IF;

  -- Alleen echte push-diensten (voorkomt dat de Edge Function naar willekeurige adressen post).
  v_host := lower(substring(v_endpoint FROM '^https://([^/:?#]+)'));
  IF v_host IS NULL OR v_host !~ '^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)$' THEN
    RAISE EXCEPTION 'Unsupported push service' USING ERRCODE = '22023';
  END IF;

  IF coalesce(p_p256dh, '') !~ '^[A-Za-z0-9_-]{86,88}=*$' OR coalesce(p_auth, '') !~ '^[A-Za-z0-9_-]{21,24}=*$' THEN
    RAISE EXCEPTION 'Invalid push keys' USING ERRCODE = '22023';
  END IF;

  IF NOT public.hit('push_sub:' || v_uid::text, 20, 3600) THEN
    RAISE EXCEPTION 'Too many requests' USING ERRCODE = 'P0001';
  END IF;

  -- Zelfde toestel, ander account: het abonnement verhuist naar wie nu ingelogd is.
  DELETE FROM public.push_subscriptions WHERE endpoint = v_endpoint AND user_id <> v_uid;

  INSERT INTO public.push_subscriptions (user_id, endpoint, keys, user_agent)
  VALUES (
    v_uid,
    v_endpoint,
    jsonb_build_object('p256dh', p_p256dh, 'auth', p_auth),
    left(coalesce(p_user_agent, ''), 200)
  )
  ON CONFLICT (user_id, endpoint) DO UPDATE
    SET keys = EXCLUDED.keys, user_agent = EXCLUDED.user_agent;

  -- Max. 10 toestellen per account (oudste eerst weg).
  DELETE FROM public.push_subscriptions
  WHERE user_id = v_uid
    AND id NOT IN (
      SELECT id FROM public.push_subscriptions WHERE user_id = v_uid ORDER BY created_at DESC LIMIT 10
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_push_subscription(p_endpoint text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.push_subscriptions WHERE user_id = auth.uid() AND endpoint = btrim(coalesce(p_endpoint, ''));
END;
$$;

-- "Meldingen" per zaak (en "Stil voor deze zaak" = uit).
CREATE OR REPLACE FUNCTION public.set_venue_notifications(p_venue_id uuid, p_enabled boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_found boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  UPDATE public.follows
  SET push_enabled = coalesce(p_enabled, false)
  WHERE venue_id = p_venue_id AND customer_id = auth.uid();
  v_found := FOUND;
  RETURN v_found;
END;
$$;

-- Algemene schakelaar in Mijn profiel (push op alle toestellen aan/uit; de inbox blijft werken).
CREATE OR REPLACE FUNCTION public.set_push_enabled(p_enabled boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  UPDATE public.profiles SET push_enabled = coalesce(p_enabled, false) WHERE id = auth.uid();
END;
$$;

CREATE OR REPLACE FUNCTION public.unread_count()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT count(*)::integer
  FROM public.notifications
  WHERE recipient_user_id = auth.uid() AND channel = 'in_app' AND read_at IS NULL;
$$;

CREATE OR REPLACE FUNCTION public.mark_notifications_read(p_venue_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  UPDATE public.notifications
  SET read_at = now()
  WHERE recipient_user_id = auth.uid()
    AND channel = 'in_app'
    AND read_at IS NULL
    AND (p_venue_id IS NULL OR venue_id = p_venue_id);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Tellers zonder persoonsgegevens: geopend (via de push-link) en bekeken (zaakpagina)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_post_open(p_post_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue_id uuid;
BEGIN
  SELECT s.venue_id INTO v_venue_id FROM public.post_stats s WHERE s.post_id = p_post_id;
  IF v_venue_id IS NULL OR public.is_venue_member(v_venue_id) THEN
    RETURN;
  END IF;
  IF NOT public.hit('post_open:' || public.guest_request_ip_hash(), 60, 3600) THEN
    RETURN;
  END IF;
  -- Nooit meer "geopend" dan er pushes vertrokken (de client telt bovendien max. 1 keer per sessie).
  UPDATE public.post_stats
  SET opened = opened + 1, updated_at = now()
  WHERE post_id = p_post_id AND opened < push_sent;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_post_views(p_post_ids uuid[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ids uuid[];
BEGIN
  v_ids := (SELECT array_agg(DISTINCT x) FROM unnest(coalesce(p_post_ids, '{}'::uuid[])) AS x);
  IF v_ids IS NULL OR cardinality(v_ids) = 0 OR cardinality(v_ids) > 20 THEN
    RETURN;
  END IF;
  IF NOT public.hit('post_view:' || public.guest_request_ip_hash(), 120, 3600) THEN
    RETURN;
  END IF;
  UPDATE public.post_stats s
  SET viewed = s.viewed + 1, updated_at = now()
  FROM public.posts p
  JOIN public.venues v ON v.id = p.venue_id
  WHERE s.post_id = ANY (v_ids)
    AND p.id = s.post_id
    AND NOT p.is_sample
    AND v.status = 'published'
    AND NOT v.is_demo
    AND NOT public.is_venue_member(p.venue_id);
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. Uitbater-RPC's: 18+-schakelaar en weekoverzicht
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_venue_notification_settings(p_venue_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_override boolean;
  v_digest boolean;
  v_category boolean;
BEGIN
  IF NOT public.is_venue_member(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  SELECT vs.adult_only_override, vs.weekly_digest_enabled INTO v_override, v_digest
  FROM public.venue_settings vs WHERE vs.venue_id = p_venue_id;
  SELECT c.adult_only INTO v_category
  FROM public.venues v JOIN public.categories c ON c.id = v.category_id WHERE v.id = p_venue_id;
  RETURN jsonb_build_object(
    'adult_only', coalesce(v_override, v_category, false),
    'adult_only_override', v_override,
    'category_adult_only', coalesce(v_category, false),
    'weekly_digest_enabled', coalesce(v_digest, true)
  );
END;
$$;

-- p_value NULL = terug naar de standaard van de sector.
CREATE OR REPLACE FUNCTION public.set_venue_adult_only(p_venue_id uuid, p_value boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_venue_owner(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.venue_settings (venue_id, adult_only_override)
  VALUES (p_venue_id, p_value)
  ON CONFLICT (venue_id) DO UPDATE SET adult_only_override = EXCLUDED.adult_only_override;
  PERFORM public.write_audit_log(p_venue_id, 'set_adult_only', 'venue_settings', p_venue_id::text, jsonb_build_object('value', p_value));
  RETURN public.get_venue_notification_settings(p_venue_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.set_weekly_digest(p_venue_id uuid, p_enabled boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_venue_owner(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.venue_settings (venue_id, weekly_digest_enabled)
  VALUES (p_venue_id, coalesce(p_enabled, true))
  ON CONFLICT (venue_id) DO UPDATE SET weekly_digest_enabled = EXCLUDED.weekly_digest_enabled;
  PERFORM public.write_audit_log(p_venue_id, 'set_weekly_digest', 'venue_settings', p_venue_id::text, jsonb_build_object('enabled', coalesce(p_enabled, true)));
  RETURN public.get_venue_notification_settings(p_venue_id);
END;
$$;

-- ---------------------------------------------------------------------------
-- 9. Push-wachtrij voor notify-dispatch (alleen service_role)
-- ---------------------------------------------------------------------------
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

  -- Op het verzendmoment opnieuw nakijken: zaak stil gezet / niet meer gevolgd, push uit, post weg, geen toestel.
  UPDATE public.notifications n
  SET status = 'skipped', locked_at = NULL,
      error = CASE
        WHEN n.template = 'post.published'
             AND NOT EXISTS (SELECT 1 FROM public.posts p WHERE p.id = (n.payload ->> 'post_id')::uuid) THEN 'post_deleted'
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

CREATE OR REPLACE FUNCTION public.complete_push_notification(
  p_id uuid,
  p_ok_endpoints text[] DEFAULT '{}'::text[],
  p_gone_endpoints text[] DEFAULT '{}'::text[],
  p_retry boolean DEFAULT false,
  p_error text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.notifications;
  v_ok integer := coalesce(cardinality(p_ok_endpoints), 0);
BEGIN
  SELECT * INTO v_row FROM public.notifications WHERE id = p_id AND channel = 'push' AND status = 'sending';
  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- 404/410: het abonnement bestaat niet meer → weg.
  IF coalesce(cardinality(p_gone_endpoints), 0) > 0 THEN
    DELETE FROM public.push_subscriptions
    WHERE user_id = v_row.recipient_user_id AND endpoint = ANY (p_gone_endpoints);
  END IF;

  IF v_ok > 0 THEN
    UPDATE public.push_subscriptions
    SET last_ok_at = now()
    WHERE user_id = v_row.recipient_user_id AND endpoint = ANY (p_ok_endpoints);

    UPDATE public.notifications
    SET status = 'sent', sent_at = now(), locked_at = NULL, error = NULL
    WHERE id = p_id;

    IF v_row.template = 'post.published' AND (v_row.payload ->> 'post_id') IS NOT NULL THEN
      UPDATE public.post_stats
      SET push_sent = push_sent + 1, updated_at = now()
      WHERE post_id = (v_row.payload ->> 'post_id')::uuid;
    END IF;
  ELSIF p_retry AND v_row.attempts < 5 THEN
    UPDATE public.notifications
    SET status = 'queued', locked_at = NULL,
        send_after = now() + make_interval(mins => power(2, v_row.attempts)::integer),
        error = left(coalesce(nullif(btrim(p_error), ''), 'retry'), 200)
    WHERE id = p_id;
  ELSE
    UPDATE public.notifications
    SET status = CASE WHEN p_error = 'gone' THEN 'skipped' ELSE 'failed' END,
        locked_at = NULL,
        error = left(coalesce(nullif(btrim(p_error), ''), 'error'), 200)
    WHERE id = p_id;
  END IF;
END;
$$;

-- In-app: zelfde gedrag als voorheen, maar NIET meer voor push (die gaat nu echt via notify-dispatch).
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
  WHERE channel = 'in_app' AND status = 'queued' AND send_after <= now();
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- ---------------------------------------------------------------------------
-- 10. Weekoverzicht voor de uitbater (maandag ±08:30 Europe/Brussels)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enqueue_weekly_digests(p_force boolean DEFAULT false)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_local timestamp := now() AT TIME ZONE 'Europe/Brussels';
  v_week_end date := date_trunc('week', now() AT TIME ZONE 'Europe/Brussels')::date;  -- maandag van deze week
  v_week_start date := v_week_end - 7;
  v_from timestamptz := v_week_start::timestamp AT TIME ZONE 'Europe/Brussels';
  v_to timestamptz := v_week_end::timestamp AT TIME ZONE 'Europe/Brussels';
  v_total integer := 0;
  v_queued integer;
  v record;
  o record;
  v_bookings integer;
  v_orders integer;
  v_followers integer;
  v_stamps integer;
  v_posts integer;
  v_recipients integer;
  v_opened integer;
  v_viewed integer;
  v_en boolean;
  v_lines jsonb;
  v_tip text;
  v_period text;
BEGIN
  -- pg_cron draait in UTC (06:30 en 07:30 op maandag): alleen het uur dat in Brussel 08:xx is, gaat door.
  IF NOT coalesce(p_force, false) AND (extract(isodow FROM v_local) <> 1 OR extract(hour FROM v_local) <> 8) THEN
    RETURN 0;
  END IF;

  FOR v IN
    SELECT ve.id, ve.name, ve.slug
    FROM public.venues ve
    LEFT JOIN public.venue_settings vs ON vs.venue_id = ve.id
    WHERE ve.status = 'published'
      AND NOT ve.is_demo
      AND coalesce(vs.weekly_digest_enabled, true)
      AND NOT EXISTS (SELECT 1 FROM public.weekly_digest_runs r WHERE r.venue_id = ve.id AND r.week_start = v_week_start)
  LOOP
    SELECT count(*) INTO v_bookings FROM public.bookings b
    WHERE b.venue_id = v.id AND b.created_at >= v_from AND b.created_at < v_to AND b.status <> 'cancelled';

    SELECT count(*) INTO v_orders FROM public.orders od
    WHERE od.venue_id = v.id AND od.created_at >= v_from AND od.created_at < v_to
      AND od.status NOT IN ('draft', 'cancelled', 'rejected');

    SELECT count(*) INTO v_followers FROM public.follows f
    WHERE f.venue_id = v.id AND f.created_at >= v_from AND f.created_at < v_to;

    SELECT
      (SELECT count(*) FROM public.audit_log a
        WHERE a.venue_id = v.id AND a.action IN ('give_stamp', 'scan_member_stamp') AND a.at >= v_from AND a.at < v_to)
      + (SELECT count(*) FROM public.engagement_events e
        WHERE e.venue_id = v.id AND e.type = 'stamp.added' AND e.occurred_at >= v_from AND e.occurred_at < v_to)
    INTO v_stamps;

    SELECT count(*), coalesce(sum(s.recipients), 0), coalesce(sum(s.opened), 0), coalesce(sum(s.viewed), 0)
    INTO v_posts, v_recipients, v_opened, v_viewed
    FROM public.posts p
    LEFT JOIN public.post_stats s ON s.post_id = p.id
    WHERE p.venue_id = v.id AND NOT p.is_sample AND p.created_at >= v_from AND p.created_at < v_to;

    IF v_bookings + v_orders + v_followers + v_stamps + v_posts + v_viewed = 0 THEN
      INSERT INTO public.weekly_digest_runs (venue_id, week_start, emails_queued, skipped_reason)
      VALUES (v.id, v_week_start, 0, 'no_activity')
      ON CONFLICT (venue_id, week_start) DO NOTHING;
      CONTINUE;
    END IF;

    v_queued := 0;
    FOR o IN
      SELECT u.email, coalesce(pr.locale, 'nl-BE') AS locale
      FROM public.venue_staff vs
      JOIN auth.users u ON u.id = vs.user_id
      LEFT JOIN public.profiles pr ON pr.id = vs.user_id
      WHERE vs.venue_id = v.id AND vs.role = 'owner' AND vs.active
        AND u.email IS NOT NULL AND u.email <> ''
    LOOP
      v_en := o.locale = 'en';
      v_period := to_char(v_week_start, 'DD/MM') || ' – ' || to_char(v_week_end - 1, 'DD/MM');
      v_lines := jsonb_build_array(
        CASE WHEN v_en THEN 'Bookings: ' ELSE 'Reservaties: ' END || v_bookings,
        CASE WHEN v_en THEN 'Orders: ' ELSE 'Bestellingen: ' END || v_orders,
        CASE WHEN v_en THEN 'New followers: ' ELSE 'Nieuwe volgers: ' END || v_followers,
        CASE WHEN v_en THEN 'Stamps given: ' ELSE 'Stempels gegeven: ' END || v_stamps
      );
      IF v_posts > 0 THEN
        v_lines := v_lines || jsonb_build_array(
          CASE WHEN v_en
            THEN 'Posts: ' || v_posts || ' · sent to ' || v_recipients || ' followers · opened ' || v_opened || ' times · viewed ' || v_viewed || ' times'
            ELSE 'Posts: ' || v_posts || ' · verstuurd naar ' || v_recipients || ' volgers · ' || v_opened || ' keer geopend · ' || v_viewed || ' keer bekeken'
          END
        );
      END IF;
      v_tip := CASE
        WHEN v_posts = 0 THEN CASE WHEN v_en
          THEN 'Tip: you have not posted an offer this week. One offer or news item keeps your followers close.'
          ELSE 'Tip: je hebt deze week nog geen actie geplaatst. Eén actie of nieuwtje houdt je volgers warm.' END
        WHEN v_followers = 0 THEN CASE WHEN v_en
          THEN 'Tip: no new followers this week. Put your Primo code on the counter so guests can follow you in one scan.'
          ELSE 'Tip: geen nieuwe volgers deze week. Zet je Primo-code op de toog, dan volgen gasten je met één scan.' END
        ELSE CASE WHEN v_en
          THEN 'Tip: nicely done. Post another offer or first look this week.'
          ELSE 'Tip: goed bezig. Plaats deze week weer een actie of primeur.' END
      END;

      PERFORM public.enqueue_notification(
        NULL,
        o.email,
        v.id,
        'digest.weekly_for_venue',
        jsonb_build_object(
          'locale', CASE WHEN v_en THEN 'en' ELSE 'nl-BE' END,
          'venue_name', v.name,
          'venue_slug', v.slug,
          'subject', CASE WHEN v_en THEN 'Your week at ' ELSE 'Je week bij ' END || v.name,
          'body', CASE WHEN v_en THEN 'This is what happened from ' ELSE 'Dit gebeurde er van ' END || v_period || ':',
          'lines', v_lines,
          'note', v_tip,
          'footer', CASE WHEN v_en
            THEN 'You receive this because you own ' || v.name || ' on Primo. Turn it off in Studio → Weekly summary by e-mail.'
            ELSE 'Je krijgt dit omdat je eigenaar bent van ' || v.name || ' op Primo. Uitzetten: Studio → Weekoverzicht per e-mail.' END
        ),
        'email',
        now()
      );
      v_queued := v_queued + 1;
    END LOOP;

    INSERT INTO public.weekly_digest_runs (venue_id, week_start, emails_queued, skipped_reason)
    VALUES (v.id, v_week_start, v_queued, CASE WHEN v_queued = 0 THEN 'no_owner_email' END)
    ON CONFLICT (venue_id, week_start) DO NOTHING;
    v_total := v_total + v_queued;
  END LOOP;

  INSERT INTO public.job_heartbeats (job_name, last_run_at, status, details)
  VALUES ('weekly-digest', now(), 'ok', jsonb_build_object('week_start', v_week_start, 'emails', v_total))
  ON CONFLICT (job_name) DO UPDATE
    SET last_run_at = EXCLUDED.last_run_at, status = EXCLUDED.status, details = EXCLUDED.details;

  RETURN v_total;
END;
$$;

-- ---------------------------------------------------------------------------
-- 11. Rechten
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.next_push_slot(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.venue_shows_primeurs(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.venue_is_adult_only(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.profile_is_confirmed_adult(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.render_post_notification(uuid, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fanout_post_notifications() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.save_push_subscription(text, text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.delete_push_subscription(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_venue_notifications(uuid, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_push_enabled(boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.unread_count() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.mark_notifications_read(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.record_post_open(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.record_post_views(uuid[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_venue_notification_settings(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_venue_adult_only(uuid, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.set_weekly_digest(uuid, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.claim_push_notifications(integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.complete_push_notification(uuid, text[], text[], boolean, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.mark_non_email_notifications_sent() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enqueue_weekly_digests(boolean) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.save_push_subscription(text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_push_subscription(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_venue_notifications(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_push_enabled(boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unread_count() TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_notifications_read(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_post_open(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_post_views(uuid[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_venue_notification_settings(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_venue_adult_only(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_weekly_digest(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_push_notifications(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_push_notification(uuid, text[], text[], boolean, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_non_email_notifications_sent() TO service_role;

-- ---------------------------------------------------------------------------
-- 12. Geplande job (pg_cron, UTC): maandag 06:30 en 07:30 → de functie houdt alleen 08:xx Brussel over
-- ---------------------------------------------------------------------------
SELECT cron.schedule('primo-weekly-digest', '30 6,7 * * 1', 'SELECT public.enqueue_weekly_digests();');
