-- Phase 01 — Fundament: core multi-tenant schema, KBO check, audit, notify queue, push & redundancy tables.
-- Spec references: PRIMO_SPEC.md §3.1, §3.4 (MVP bookings), §3.6, §3.7, §3.8, §7.8; DEPLOY.md §9; SECURITY.md §3.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- KBO validation (§7.8): 10 digits starting with 0 or 1, mod-97 check.
-- Accepts either raw 10 digits or formatted 0xxx.xxx.xxx.
-- ---------------------------------------------------------------------------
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

  digits := regexp_replace(btrim(p_kbo), '[.\s-]', '', 'g');
  IF digits !~ '^[01][0-9]{9}$' THEN
    RETURN false;
  END IF;

  prefix_num := substring(digits FROM 1 FOR 8)::bigint;
  check_digits := substring(digits FROM 9 FOR 2)::int;
  expected := 97 - (prefix_num % 97)::int;

  RETURN check_digits = expected;
END;
$$;

-- ---------------------------------------------------------------------------
-- 1. profiles (§3.1, §3.8)
-- ---------------------------------------------------------------------------
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT '',
  phone text,
  birth_date date,
  birth_date_locked boolean NOT NULL DEFAULT false,
  locale text NOT NULL DEFAULT 'nl-BE' CHECK (locale IN ('nl-BE', 'en')),
  is_admin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name, locale)
  VALUES (
    NEW.id,
    coalesce(NEW.raw_user_meta_data ->> 'display_name', ''),
    CASE
      WHEN NEW.raw_user_meta_data ->> 'locale' IN ('nl-BE', 'en') THEN NEW.raw_user_meta_data ->> 'locale'
      ELSE 'nl-BE'
    END
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE OR REPLACE FUNCTION public.guard_profile_updates()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();

  -- Prevent self-elevation of platform admin flag from authenticated/anon roles.
  IF current_user IN ('authenticated', 'anon') AND NEW.is_admin IS DISTINCT FROM OLD.is_admin THEN
    RAISE EXCEPTION 'Cannot modify admin privilege' USING ERRCODE = '42501';
  END IF;

  -- Birth date can be set once, then locked (§3.8).
  IF OLD.birth_date_locked AND NEW.birth_date IS DISTINCT FROM OLD.birth_date THEN
    RAISE EXCEPTION 'Birth date can only be set once' USING ERRCODE = '42501';
  END IF;

  IF OLD.birth_date IS NULL AND NEW.birth_date IS NOT NULL THEN
    NEW.birth_date_locked := true;
  ELSIF current_user IN ('authenticated', 'anon') AND NEW.birth_date_locked IS DISTINCT FROM OLD.birth_date_locked THEN
    NEW.birth_date_locked := OLD.birth_date_locked;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_updates ON public.profiles;
CREATE TRIGGER trg_guard_profile_updates
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_updates();

-- ---------------------------------------------------------------------------
-- 2. venues (§3.1)
-- ---------------------------------------------------------------------------
CREATE TABLE public.venues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text NOT NULL,
  category_id text,
  business_type text NOT NULL DEFAULT 'horeca' CHECK (business_type IN ('horeca', 'appointment', 'capacity', 'shop', 'mobile', 'quote')),
  look_slug text NOT NULL DEFAULT 'bistro',
  accent_color text NOT NULL DEFAULT '#E07A5F',
  tagline text NOT NULL DEFAULT '',
  logo_url text,
  cover_url text,
  published_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  draft_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  address text,
  postcode text,
  city text,
  lat double precision,
  lng double precision,
  google_place_id text,
  show_address boolean NOT NULL DEFAULT true,
  phone text,
  whatsapp text,
  email text,
  timezone text NOT NULL DEFAULT 'Europe/Brussels',
  kbo_number text CHECK (kbo_number IS NULL OR public.is_valid_kbo(kbo_number)),
  kbo_status text NOT NULL DEFAULT 'unverified' CHECK (kbo_status IN ('unverified', 'verified', 'invalid')),
  tone text NOT NULL DEFAULT 'normal' CHECK (tone IN ('normal', 'sober')),
  plan text NOT NULL DEFAULT 'start' CHECK (plan IN ('start', 'basis', 'pro', 'founders')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'suspended')),
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_venues_status ON public.venues (status);

-- ---------------------------------------------------------------------------
-- 3. venue_staff (§3.1, §3.8)
-- ---------------------------------------------------------------------------
CREATE TABLE public.venue_staff (
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'staff', 'viewer')),
  display_name text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (venue_id, user_id)
);

CREATE INDEX idx_venue_staff_user_active ON public.venue_staff (user_id, active);

-- ---------------------------------------------------------------------------
-- 4. invites (§3.1)
-- ---------------------------------------------------------------------------
CREATE TABLE public.invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  label text NOT NULL DEFAULT '',
  join_count integer NOT NULL DEFAULT 0 CHECK (join_count >= 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_invites_venue_id ON public.invites (venue_id);

-- ---------------------------------------------------------------------------
-- 5. follows (§3.1 — evolves into memberships in §16.1)
-- ---------------------------------------------------------------------------
CREATE TABLE public.follows (
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  joined_via_invite_id uuid REFERENCES public.invites(id) ON DELETE SET NULL,
  push_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (venue_id, customer_id)
);

CREATE INDEX idx_follows_customer_id ON public.follows (customer_id);
CREATE INDEX idx_follows_venue_created ON public.follows (venue_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 6. posts (§3.1)
-- ---------------------------------------------------------------------------
CREATE TABLE public.posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('update', 'offer')),
  title text NOT NULL,
  body text NOT NULL,
  image_url text,
  valid_until timestamptz,
  is_sample boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_posts_venue_created ON public.posts (venue_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 7. bookings (§3.4 MVP reservations & appointments, all times timestamptz)
-- ---------------------------------------------------------------------------
CREATE TABLE public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('table', 'appointment', 'session', 'visit', 'ride', 'rental', 'model_slot')),
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  party_size integer NOT NULL DEFAULT 2 CHECK (party_size BETWEEN 1 AND 50),
  service_name text,
  source text NOT NULL DEFAULT 'hub' CHECK (source IN ('hub', 'invite', 'staff', 'waitlist')),
  notes text,
  extra_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  price_cents integer NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  status text NOT NULL DEFAULT 'requested' CHECK (
    status IN ('requested', 'confirmed', 'seated', 'booked', 'checked_in', 'done', 'no_show', 'cancelled')
  ),
  cancelled_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_booking_time_order CHECK (end_at > start_at)
);

CREATE INDEX idx_bookings_venue_start ON public.bookings (venue_id, start_at DESC);
CREATE INDEX idx_bookings_customer_start ON public.bookings (customer_id, start_at DESC);

-- ---------------------------------------------------------------------------
-- 8. loyalty_programs & loyalty_cards (§3.1)
-- ---------------------------------------------------------------------------
CREATE TABLE public.loyalty_programs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL UNIQUE REFERENCES public.venues(id) ON DELETE CASCADE,
  stamps_required integer NOT NULL DEFAULT 10 CHECK (stamps_required BETWEEN 1 AND 50),
  reward_text text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.loyalty_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  stamps integer NOT NULL DEFAULT 0 CHECK (stamps >= 0),
  redeemed_count integer NOT NULL DEFAULT 0 CHECK (redeemed_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (venue_id, customer_id)
);

CREATE INDEX idx_loyalty_cards_venue ON public.loyalty_cards (venue_id);
CREATE INDEX idx_loyalty_cards_customer ON public.loyalty_cards (customer_id);

-- ---------------------------------------------------------------------------
-- 9. notifications queue (§3.6)
-- ---------------------------------------------------------------------------
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  recipient_email text,
  venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL,
  template text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  channel text NOT NULL CHECK (channel IN ('email', 'push', 'in_app')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed')),
  send_after timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_notification_recipient CHECK (recipient_user_id IS NOT NULL OR recipient_email IS NOT NULL)
);

CREATE INDEX idx_notifications_queue ON public.notifications (status, send_after);
CREATE INDEX idx_notifications_recipient ON public.notifications (recipient_user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 10. audit_log (§3.7)
-- ---------------------------------------------------------------------------
CREATE TABLE public.audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_log_venue_at ON public.audit_log (venue_id, at DESC);
CREATE INDEX idx_audit_log_actor_at ON public.audit_log (actor, at DESC);

-- ---------------------------------------------------------------------------
-- 11. push_subscriptions (§3.8)
-- ---------------------------------------------------------------------------
CREATE TABLE public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL,
  keys jsonb NOT NULL,
  user_agent text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_ok_at timestamptz,
  UNIQUE (user_id, endpoint)
);

CREATE INDEX idx_push_subscriptions_user ON public.push_subscriptions (user_id);

-- ---------------------------------------------------------------------------
-- 12. Redundancy & Security foundation tables (DEPLOY.md §9, SECURITY.md §3)
-- ---------------------------------------------------------------------------
CREATE TABLE public.job_heartbeats (
  job_name text PRIMARY KEY,
  last_run_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'warn', 'error')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE public.rate_counters (
  key text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  count integer NOT NULL DEFAULT 0 CHECK (count >= 0)
);
