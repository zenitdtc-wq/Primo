-- Phase 01 — Fundament: strict deny-by-default RLS on every table + SECURITY DEFINER RPCs.
-- Spec references: PRIMO_SPEC.md §1, §3.1, §3.6, §3.7, §3.8; DEPLOY.md §9; SECURITY.md §3.

-- ---------------------------------------------------------------------------
-- Enable and force RLS on EVERY table (deny by default).
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.venues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venues FORCE ROW LEVEL SECURITY;

ALTER TABLE public.venue_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_staff FORCE ROW LEVEL SECURITY;

ALTER TABLE public.invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invites FORCE ROW LEVEL SECURITY;

ALTER TABLE public.follows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.follows FORCE ROW LEVEL SECURITY;

ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posts FORCE ROW LEVEL SECURITY;

ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings FORCE ROW LEVEL SECURITY;

ALTER TABLE public.loyalty_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_programs FORCE ROW LEVEL SECURITY;

ALTER TABLE public.loyalty_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_cards FORCE ROW LEVEL SECURITY;

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications FORCE ROW LEVEL SECURITY;

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log FORCE ROW LEVEL SECURITY;

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.job_heartbeats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_heartbeats FORCE ROW LEVEL SECURITY;

ALTER TABLE public.rate_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_counters FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Authorization helper functions (SECURITY DEFINER, explicit search_path).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_aal2()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(auth.jwt() ->> 'aal', '') = 'aal2';
$$;

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.is_admin = true
  ) AND public.is_aal2();
$$;

CREATE OR REPLACE FUNCTION public.is_venue_member(p_venue_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.venue_staff vs
    WHERE vs.venue_id = p_venue_id
      AND vs.user_id = auth.uid()
      AND vs.active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_venue_owner(p_venue_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.venue_staff vs
    WHERE vs.venue_id = p_venue_id
      AND vs.user_id = auth.uid()
      AND vs.role = 'owner'
      AND vs.active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_venue_owner_aal2(p_venue_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.is_venue_owner(p_venue_id) AND public.is_aal2();
$$;

-- ---------------------------------------------------------------------------
-- RLS Policies
-- ---------------------------------------------------------------------------

-- profiles: own row only (+ platform admin at aal2).
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_platform_admin());

CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- venues: published visible publicly; staff see their own venue even in draft.
CREATE POLICY venues_select_published ON public.venues
  FOR SELECT TO anon, authenticated
  USING (status = 'published');

CREATE POLICY venues_select_staff ON public.venues
  FOR SELECT TO authenticated
  USING (public.is_venue_member(id) OR public.is_platform_admin());

-- venue_staff: active members of venue V see staff of V only; mutations go through aal2 RPC.
CREATE POLICY venue_staff_select_same_venue ON public.venue_staff
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id) OR user_id = auth.uid() OR public.is_platform_admin());

-- invites: active staff of venue V see invites of V only; public lookup via lookup_invite RPC.
CREATE POLICY invites_select_staff ON public.invites
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- follows: customer sees/updates own follow rows; venue owners with aal2 may read via RPC/policy.
CREATE POLICY follows_select_own ON public.follows
  FOR SELECT TO authenticated
  USING (customer_id = auth.uid() OR public.is_venue_owner_aal2(venue_id));

CREATE POLICY follows_update_own ON public.follows
  FOR UPDATE TO authenticated
  USING (customer_id = auth.uid())
  WITH CHECK (customer_id = auth.uid());

-- posts: public for published venues; staff for their own venue.
CREATE POLICY posts_select_published_venue ON public.posts
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.venues v
      WHERE v.id = posts.venue_id AND v.status = 'published'
    )
  );

CREATE POLICY posts_select_staff ON public.posts
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- bookings: customer sees own; active staff of venue V see ONLY venue V.
CREATE POLICY bookings_select_customer ON public.bookings
  FOR SELECT TO authenticated
  USING (customer_id = auth.uid());

CREATE POLICY bookings_select_staff ON public.bookings
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- loyalty_programs: public for published venues; staff for own venue.
CREATE POLICY loyalty_programs_select_public ON public.loyalty_programs
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.venues v
      WHERE v.id = loyalty_programs.venue_id AND v.status = 'published'
    )
  );

CREATE POLICY loyalty_programs_select_staff ON public.loyalty_programs
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- loyalty_cards: customer sees own; active staff of venue V see ONLY venue V.
CREATE POLICY loyalty_cards_select_customer ON public.loyalty_cards
  FOR SELECT TO authenticated
  USING (customer_id = auth.uid());

CREATE POLICY loyalty_cards_select_staff ON public.loyalty_cards
  FOR SELECT TO authenticated
  USING (public.is_venue_member(venue_id));

-- notifications: user reads own in-app notifications only; writes via enqueue_notification RPC.
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT TO authenticated
  USING (recipient_user_id = auth.uid() AND channel = 'in_app');

-- audit_log: append-only via RPC; readable by owner with aal2 or platform admin.
CREATE POLICY audit_log_select_owner_aal2 ON public.audit_log
  FOR SELECT TO authenticated
  USING (
    (venue_id IS NOT NULL AND public.is_venue_owner_aal2(venue_id))
    OR public.is_platform_admin()
  );

-- push_subscriptions: user manages own subscriptions only.
CREATE POLICY push_subscriptions_select_own ON public.push_subscriptions
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY push_subscriptions_insert_own ON public.push_subscriptions
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY push_subscriptions_delete_own ON public.push_subscriptions
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- job_heartbeats and rate_counters: NO direct policies (deny all; accessed via RPCs only).

-- ---------------------------------------------------------------------------
-- Core Infrastructure RPCs (health, hit, audit_log, notify queue)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.health()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  stale jsonb;
BEGIN
  SELECT coalesce(jsonb_agg(job_name), '[]'::jsonb)
  INTO stale
  FROM public.job_heartbeats
  WHERE last_run_at < now() - interval '5 minutes'
     OR status = 'error';

  RETURN jsonb_build_object(
    'ok', (jsonb_array_length(stale) = 0),
    'db_time', now(),
    'stale_jobs', stale
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.health() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.hit(p_key text, p_max integer, p_window_seconds integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := now();
  v_count integer;
BEGIN
  IF p_key IS NULL OR p_max <= 0 OR p_window_seconds <= 0 THEN
    RAISE EXCEPTION 'Invalid rate limit arguments' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.rate_counters (key, window_start, count)
  VALUES (p_key, v_now, 1)
  ON CONFLICT (key) DO UPDATE
    SET
      window_start = CASE
        WHEN public.rate_counters.window_start + make_interval(secs => p_window_seconds) <= v_now
        THEN v_now
        ELSE public.rate_counters.window_start
      END,
      count = CASE
        WHEN public.rate_counters.window_start + make_interval(secs => p_window_seconds) <= v_now
        THEN 1
        ELSE public.rate_counters.count + 1
      END
  RETURNING count INTO v_count;

  RETURN v_count <= p_max;
END;
$$;

CREATE OR REPLACE FUNCTION public.write_audit_log(
  p_venue_id uuid,
  p_action text,
  p_entity text,
  p_entity_id text DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.audit_log (actor, venue_id, action, entity, entity_id, metadata)
  VALUES (auth.uid(), p_venue_id, p_action, p_entity, p_entity_id, coalesce(p_metadata, '{}'::jsonb))
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.enqueue_notification(
  p_recipient_user_id uuid,
  p_recipient_email text,
  p_venue_id uuid,
  p_template text,
  p_payload jsonb DEFAULT '{}'::jsonb,
  p_channel text DEFAULT 'email',
  p_send_after timestamptz DEFAULT now()
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.notifications (
    recipient_user_id, recipient_email, venue_id, template, payload, channel, status, send_after
  )
  VALUES (
    p_recipient_user_id,
    p_recipient_email,
    p_venue_id,
    p_template,
    coalesce(p_payload, '{}'::jsonb),
    p_channel,
    'queued',
    coalesce(p_send_after, now())
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- Restrict internal helpers from being spammed directly by anon.
REVOKE EXECUTE ON FUNCTION public.write_audit_log(uuid, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enqueue_notification(uuid, text, uuid, text, jsonb, text, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.hit(text, integer, integer) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- MVP Domain RPCs (strict auth + role + aal2 enforcement)
-- ---------------------------------------------------------------------------

-- Public invite lookup by exact token (never exposes other tokens).
CREATE OR REPLACE FUNCTION public.lookup_invite(p_token text)
RETURNS TABLE (
  invite_id uuid,
  venue_id uuid,
  venue_slug text,
  venue_name text,
  label text,
  active boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT i.id, v.id, v.slug, v.name, i.label, i.active
  FROM public.invites i
  JOIN public.venues v ON v.id = i.venue_id
  WHERE i.token = p_token
    AND v.status = 'published'
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.lookup_invite(text) TO anon, authenticated;

-- Follow a venue (requires verified auth.uid(); joining never switches accounts).
CREATE OR REPLACE FUNCTION public.follow_venue(
  p_venue_id uuid,
  p_invite_token text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_invite_id uuid;
  v_inserted boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.venues WHERE id = p_venue_id AND status = 'published') THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_invite_token IS NOT NULL THEN
    SELECT id INTO v_invite_id
    FROM public.invites
    WHERE token = p_invite_token AND venue_id = p_venue_id AND active = true;
  END IF;

  INSERT INTO public.follows (venue_id, customer_id, joined_via_invite_id)
  VALUES (p_venue_id, v_uid, v_invite_id)
  ON CONFLICT (venue_id, customer_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted AND v_invite_id IS NOT NULL THEN
    UPDATE public.invites SET join_count = join_count + 1 WHERE id = v_invite_id;
  END IF;

  -- Ensure a loyalty card exists if the venue has an active loyalty program.
  IF EXISTS (SELECT 1 FROM public.loyalty_programs WHERE venue_id = p_venue_id AND active = true) THEN
    INSERT INTO public.loyalty_cards (venue_id, customer_id, stamps)
    VALUES (p_venue_id, v_uid, 0)
    ON CONFLICT (venue_id, customer_id) DO NOTHING;
  END IF;

  IF v_inserted THEN
    PERFORM public.write_audit_log(p_venue_id, 'follow', 'follows', v_uid::text, jsonb_build_object('invite_id', v_invite_id));
  END IF;

  RETURN jsonb_build_object('following', true, 'created', v_inserted);
END;
$$;

GRANT EXECUTE ON FUNCTION public.follow_venue(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.unfollow_venue(p_venue_id uuid)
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

  DELETE FROM public.follows WHERE venue_id = p_venue_id AND customer_id = v_uid;
  PERFORM public.write_audit_log(p_venue_id, 'unfollow', 'follows', v_uid::text, '{}'::jsonb);

  RETURN jsonb_build_object('following', false);
END;
$$;

GRANT EXECUTE ON FUNCTION public.unfollow_venue(uuid) TO authenticated;

-- Create post (active staff of venue only).
CREATE OR REPLACE FUNCTION public.create_post(
  p_venue_id uuid,
  p_type text,
  p_title text,
  p_body text,
  p_valid_until timestamptz DEFAULT NULL
)
RETURNS public.posts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.posts;
BEGIN
  IF NOT public.is_venue_member(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.posts (venue_id, type, title, body, valid_until, is_sample)
  VALUES (p_venue_id, p_type, btrim(p_title), btrim(p_body), p_valid_until, false)
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(p_venue_id, 'create', 'posts', v_row.id::text, jsonb_build_object('type', p_type));
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_post(uuid, text, text, text, timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_post(p_post_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue_id uuid;
BEGIN
  SELECT venue_id INTO v_venue_id FROM public.posts WHERE id = p_post_id;
  IF v_venue_id IS NULL THEN
    RETURN false;
  END IF;

  IF NOT public.is_venue_member(v_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.posts WHERE id = p_post_id;
  PERFORM public.write_audit_log(v_venue_id, 'delete', 'posts', p_post_id::text, '{}'::jsonb);
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_post(uuid) TO authenticated;

-- Create booking (reservations & appointments, timestamptz, queued notification).
CREATE OR REPLACE FUNCTION public.create_booking(
  p_venue_id uuid,
  p_kind text,
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_party_size integer DEFAULT 2,
  p_service_name text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_venue_name text;
  v_row public.bookings;
  v_initial_status text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.hit('booking:' || v_uid::text, 20, 3600) THEN
    RAISE EXCEPTION 'Rate limit exceeded' USING ERRCODE = 'P0001';
  END IF;

  SELECT name INTO v_venue_name FROM public.venues WHERE id = p_venue_id AND status = 'published';
  IF v_venue_name IS NULL THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_start_at <= now() THEN
    RAISE EXCEPTION 'Booking time must be in the future' USING ERRCODE = '22023';
  END IF;

  IF p_end_at <= p_start_at THEN
    RAISE EXCEPTION 'End time must be after start time' USING ERRCODE = '22023';
  END IF;

  v_initial_status := CASE WHEN p_kind = 'appointment' THEN 'booked' ELSE 'requested' END;

  INSERT INTO public.bookings (
    venue_id, customer_id, kind, start_at, end_at, party_size, service_name, notes, status
  )
  VALUES (
    p_venue_id, v_uid, p_kind, p_start_at, p_end_at, p_party_size, p_service_name, p_notes, v_initial_status
  )
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(
    p_venue_id,
    'create_booking',
    'bookings',
    v_row.id::text,
    jsonb_build_object('kind', p_kind, 'status', v_initial_status)
  );

  PERFORM public.enqueue_notification(
    v_uid,
    NULL,
    p_venue_id,
    'booking.created',
    jsonb_build_object('booking_id', v_row.id, 'venue_name', v_venue_name, 'start_at', p_start_at),
    'in_app',
    now()
  );

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_booking(uuid, text, timestamptz, timestamptz, integer, text, text) TO authenticated;

-- Update booking status (active staff of venue, or customer cancelling own booking).
CREATE OR REPLACE FUNCTION public.update_booking_status(
  p_booking_id uuid,
  p_status text,
  p_reason text DEFAULT NULL
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.bookings;
  v_is_staff boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM public.bookings WHERE id = p_booking_id;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Booking not found' USING ERRCODE = 'P0002';
  END IF;

  v_is_staff := public.is_venue_member(v_row.venue_id);

  IF NOT v_is_staff THEN
    IF v_row.customer_id = v_uid AND p_status = 'cancelled' THEN
      NULL; -- Customer allowed to cancel own booking.
    ELSE
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.bookings
  SET status = p_status, cancelled_reason = coalesce(p_reason, cancelled_reason)
  WHERE id = p_booking_id
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(
    v_row.venue_id,
    'status_change',
    'bookings',
    v_row.id::text,
    jsonb_build_object('status', p_status, 'reason', p_reason)
  );

  IF v_row.customer_id IS NOT NULL THEN
    PERFORM public.enqueue_notification(
      v_row.customer_id,
      NULL,
      v_row.venue_id,
      'booking.status_' || p_status,
      jsonb_build_object('booking_id', v_row.id, 'start_at', v_row.start_at, 'status', p_status),
      'in_app',
      now()
    );
  END IF;

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_booking_status(uuid, text, text) TO authenticated;

-- Give stamp (active staff of venue only).
CREATE OR REPLACE FUNCTION public.give_stamp(p_venue_id uuid, p_customer_id uuid)
RETURNS public.loyalty_cards
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_card public.loyalty_cards;
BEGIN
  IF NOT public.is_venue_member(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.loyalty_cards (venue_id, customer_id, stamps, updated_at)
  VALUES (p_venue_id, p_customer_id, 1, now())
  ON CONFLICT (venue_id, customer_id) DO UPDATE
    SET stamps = public.loyalty_cards.stamps + 1,
        updated_at = now()
  RETURNING * INTO v_card;

  PERFORM public.write_audit_log(
    p_venue_id,
    'give_stamp',
    'loyalty_cards',
    v_card.id::text,
    jsonb_build_object('customer_id', p_customer_id, 'stamps', v_card.stamps)
  );

  PERFORM public.enqueue_notification(
    p_customer_id,
    NULL,
    p_venue_id,
    'loyalty.stamp_added',
    jsonb_build_object('stamps', v_card.stamps),
    'in_app',
    now()
  );

  RETURN v_card;
END;
$$;

GRANT EXECUTE ON FUNCTION public.give_stamp(uuid, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Sensitive Owner RPCs — STRICT aal2 (TOTP 2FA) enforcement (§3.8)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_venue_customers(
  p_venue_id uuid,
  p_limit integer DEFAULT 20,
  p_cursor timestamptz DEFAULT NULL
)
RETURNS TABLE (
  customer_id uuid,
  display_name text,
  followed_at timestamptz,
  stamps integer,
  bookings_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_venue_owner_aal2(p_venue_id) THEN
    RAISE EXCEPTION 'Owner with 2FA (aal2) required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    f.customer_id,
    coalesce(p.display_name, ''),
    f.created_at,
    coalesce(lc.stamps, 0),
    (SELECT count(*) FROM public.bookings b WHERE b.venue_id = p_venue_id AND b.customer_id = f.customer_id)
  FROM public.follows f
  LEFT JOIN public.profiles p ON p.id = f.customer_id
  LEFT JOIN public.loyalty_cards lc ON lc.venue_id = f.venue_id AND lc.customer_id = f.customer_id
  WHERE f.venue_id = p_venue_id
    AND (p_cursor IS NULL OR f.created_at < p_cursor)
  ORDER BY f.created_at DESC
  LIMIT least(greatest(p_limit, 1), 20);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_venue_customers(uuid, integer, timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_venue_customer_card(p_venue_id uuid, p_customer_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF NOT public.is_venue_owner_aal2(p_venue_id) THEN
    RAISE EXCEPTION 'Owner with 2FA (aal2) required' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'customer_id', f.customer_id,
    'display_name', coalesce(p.display_name, ''),
    'followed_at', f.created_at,
    'stamps', coalesce(lc.stamps, 0),
    'bookings', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', b.id,
        'kind', b.kind,
        'start_at', b.start_at,
        'status', b.status,
        'party_size', b.party_size
      ) ORDER BY b.start_at DESC)
      FROM public.bookings b
      WHERE b.venue_id = p_venue_id AND b.customer_id = p_customer_id
    ), '[]'::jsonb)
  )
  INTO v_result
  FROM public.follows f
  LEFT JOIN public.profiles p ON p.id = f.customer_id
  LEFT JOIN public.loyalty_cards lc ON lc.venue_id = f.venue_id AND lc.customer_id = f.customer_id
  WHERE f.venue_id = p_venue_id AND f.customer_id = p_customer_id;

  IF v_result IS NULL THEN
    RAISE EXCEPTION 'Customer not found for this venue' USING ERRCODE = 'P0002';
  END IF;

  PERFORM public.write_audit_log(p_venue_id, 'view_customer_card', 'follows', p_customer_id::text, '{}'::jsonb);
  RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_venue_customer_card(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.export_venue_customers_csv(p_venue_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_csv text;
BEGIN
  IF NOT public.is_venue_owner_aal2(p_venue_id) THEN
    RAISE EXCEPTION 'Owner with 2FA (aal2) required' USING ERRCODE = '42501';
  END IF;

  SELECT 'customer_id,display_name,followed_at,stamps' || E'\n' ||
    coalesce(string_agg(
      format(
        '%s,"%s",%s,%s',
        f.customer_id,
        replace(coalesce(p.display_name, ''), '"', '""'),
        to_char(f.created_at AT TIME ZONE 'Europe/Brussels', 'YYYY-MM-DD"T"HH24:MI:SS'),
        coalesce(lc.stamps, 0)
      ),
      E'\n' ORDER BY f.created_at DESC
    ), '')
  INTO v_csv
  FROM public.follows f
  LEFT JOIN public.profiles p ON p.id = f.customer_id
  LEFT JOIN public.loyalty_cards lc ON lc.venue_id = f.venue_id AND lc.customer_id = f.customer_id
  WHERE f.venue_id = p_venue_id;

  PERFORM public.write_audit_log(p_venue_id, 'export_customers_csv', 'follows', NULL, '{}'::jsonb);
  RETURN v_csv;
END;
$$;

GRANT EXECUTE ON FUNCTION public.export_venue_customers_csv(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.manage_venue_staff(
  p_venue_id uuid,
  p_user_id uuid,
  p_role text,
  p_active boolean,
  p_display_name text DEFAULT ''
)
RETURNS public.venue_staff
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.venue_staff;
BEGIN
  IF NOT public.is_venue_owner_aal2(p_venue_id) THEN
    RAISE EXCEPTION 'Owner with 2FA (aal2) required' USING ERRCODE = '42501';
  END IF;

  IF p_role NOT IN ('owner', 'staff', 'viewer') THEN
    RAISE EXCEPTION 'Invalid role' USING ERRCODE = '22023';
  END IF;

  -- Prevent removing the last active owner.
  IF p_user_id = auth.uid() AND (p_active = false OR p_role <> 'owner') THEN
    IF (
      SELECT count(*) FROM public.venue_staff
      WHERE venue_id = p_venue_id AND role = 'owner' AND active = true AND user_id <> auth.uid()
    ) = 0 THEN
      RAISE EXCEPTION 'Venue must keep at least one active owner' USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.venue_staff (venue_id, user_id, role, active, display_name)
  VALUES (p_venue_id, p_user_id, p_role, p_active, coalesce(p_display_name, ''))
  ON CONFLICT (venue_id, user_id) DO UPDATE
    SET role = EXCLUDED.role,
        active = EXCLUDED.active,
        display_name = CASE WHEN EXCLUDED.display_name <> '' THEN EXCLUDED.display_name ELSE public.venue_staff.display_name END
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(
    p_venue_id,
    'manage_staff',
    'venue_staff',
    p_user_id::text,
    jsonb_build_object('role', p_role, 'active', p_active)
  );

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.manage_venue_staff(uuid, uuid, text, boolean, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Customer Self-Service RPCs (/me: export & anonymize, §3.8 & §17.8)
-- ---------------------------------------------------------------------------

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
    'follows', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'venue_id', f.venue_id,
        'venue_name', v.name,
        'push_enabled', f.push_enabled,
        'created_at', f.created_at
      ))
      FROM public.follows f
      JOIN public.venues v ON v.id = f.venue_id
      WHERE f.customer_id = v_uid
    ), '[]'::jsonb),
    'bookings', coalesce((
      SELECT jsonb_agg(to_jsonb(b.*) ORDER BY b.start_at DESC)
      FROM public.bookings b
      WHERE b.customer_id = v_uid
    ), '[]'::jsonb),
    'loyalty_cards', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'venue_id', lc.venue_id,
        'venue_name', v.name,
        'stamps', lc.stamps,
        'redeemed_count', lc.redeemed_count
      ))
      FROM public.loyalty_cards lc
      JOIN public.venues v ON v.id = lc.venue_id
      WHERE lc.customer_id = v_uid
    ), '[]'::jsonb),
    'push_subscriptions', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', ps.id,
        'user_agent', ps.user_agent,
        'created_at', ps.created_at,
        'last_ok_at', ps.last_ok_at
      ))
      FROM public.push_subscriptions ps
      WHERE ps.user_id = v_uid
    ), '[]'::jsonb)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.export_my_data() TO authenticated;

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

  -- Keep venue booking records without customer identity (§17.8 / privacy.deleteConfirm).
  UPDATE public.bookings
  SET customer_id = NULL, notes = NULL
  WHERE customer_id = v_uid;

  DELETE FROM public.follows WHERE customer_id = v_uid;
  DELETE FROM public.loyalty_cards WHERE customer_id = v_uid;
  DELETE FROM public.push_subscriptions WHERE user_id = v_uid;

  PERFORM public.write_audit_log(NULL, 'delete_own_account', 'profiles', v_uid::text, '{}'::jsonb);

  DELETE FROM public.profiles WHERE id = v_uid;
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.anonymize_my_account() TO authenticated;
