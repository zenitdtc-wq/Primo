-- Cloudflare Turnstile server-side enforcement on P14 guest forms, Tip een zaak,
-- and new-account chat display-name / first-message onboarding.
-- Reuses Edge Function `auth-verify-turnstile` as the verified server-side gateway.
-- Redefined functions (verbatim copy + minimal diff in docs/migrations/0039_turnstile_guest_forms_diffs.md):
--   guard_profile_updates (0001), submit_venue_suggestion (0005),
--   set_chat_display_name (0038), send_chat_message (0038).
-- Migrations are NEVER pushed by CI or agent; Matei runs:
--   1) npx supabase functions deploy auth-verify-turnstile --no-verify-jwt
--   2) npx supabase db push --remote
--   3) git push (immediately after)

-- ---------------------------------------------------------------------------
-- 1. Additive anti-bot verification timestamp on public.profiles
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS chat_turnstile_verified_at timestamptz;

-- ---------------------------------------------------------------------------
-- 2. Redefined trigger guard: prevent client tampering with chat_turnstile_verified_at
-- ---------------------------------------------------------------------------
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

  -- Prevent clients from forging Turnstile verification state.
  IF current_user IN ('authenticated', 'anon')
     AND NEW.chat_turnstile_verified_at IS DISTINCT FROM OLD.chat_turnstile_verified_at
  THEN
    RAISE EXCEPTION 'Cannot modify turnstile verification state' USING ERRCODE = '42501';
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

REVOKE EXECUTE ON FUNCTION public.guard_profile_updates() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. New-account chat Turnstile helpers (internal / service_role only)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_chat_turnstile_required(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_created_at timestamptz;
  v_verified_at timestamptz;
  v_is_admin boolean;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT pr.created_at, pr.chat_turnstile_verified_at, pr.is_admin
  INTO v_created_at, v_verified_at, v_is_admin
  FROM public.profiles pr
  WHERE pr.id = p_user_id;

  IF NOT FOUND THEN
    RETURN true;
  END IF;

  IF v_verified_at IS NOT NULL OR coalesce(v_is_admin, false) THEN
    RETURN false;
  END IF;

  -- Accounts older than 24h are not treated as new accounts (docs/SECURITY.md §2).
  IF v_created_at <= now() - interval '24 hours' THEN
    RETURN false;
  END IF;

  -- Active venue team members are never gated on chat.
  IF EXISTS (
    SELECT 1 FROM public.venue_staff vs
    WHERE vs.user_id = p_user_id AND vs.active = true
  ) THEN
    RETURN false;
  END IF;

  -- Existing accounts that have already sent a customer chat message are not gated again.
  IF EXISTS (
    SELECT 1 FROM public.messages m
    WHERE m.sender = 'customer' AND m.sender_user_id = p_user_id
  ) THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_chat_turnstile_verified(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'User id required' USING ERRCODE = '22023';
  END IF;

  UPDATE public.profiles
  SET chat_turnstile_verified_at = coalesce(chat_turnstile_verified_at, now())
  WHERE id = p_user_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.is_chat_turnstile_required(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.mark_chat_turnstile_verified(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_chat_turnstile_verified(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 4. Redefined RPC: submit_venue_suggestion ("Zaak voorstellen") -> service_role only
--    Drop old 5-arg overload so no anon/authenticated bypass remains.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.submit_venue_suggestion(text, uuid, text, text, text);

CREATE OR REPLACE FUNCTION public.submit_venue_suggestion(
  p_business_name text,
  p_category_id uuid DEFAULT NULL,
  p_city text DEFAULT '',
  p_contact text DEFAULT NULL,
  p_suggested_by_email text DEFAULT NULL,
  p_actor_user_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cat_status text;
  v_business text := btrim(coalesce(p_business_name, ''));
  v_city text := btrim(coalesce(p_city, ''));
  v_contact text := nullif(btrim(coalesce(p_contact, '')), '');
  v_email text := nullif(lower(btrim(coalesce(p_suggested_by_email, ''))), '');
  v_uid uuid := coalesce(auth.uid(), p_actor_user_id);
  v_ip text := public.guest_request_ip_hash();
  v_rate_key text;
  v_row public.venue_suggestions;
BEGIN
  IF char_length(v_business) < 2 OR char_length(v_city) < 2 THEN
    RAISE EXCEPTION 'Business name and city are required' USING ERRCODE = '22023';
  END IF;

  IF v_email IS NOT NULL AND v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Invalid email address' USING ERRCODE = '22023';
  END IF;

  IF p_category_id IS NOT NULL THEN
    SELECT status INTO v_cat_status FROM public.categories WHERE id = p_category_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Category not found' USING ERRCODE = 'P0002';
    END IF;
    IF v_cat_status = 'excluded' THEN
      RAISE EXCEPTION 'Excluded category cannot be suggested' USING ERRCODE = '42501';
    END IF;
  END IF;

  v_rate_key := 'tip:' || coalesce(v_uid::text, v_email, lower(v_city) || ':' || lower(v_business));
  IF NOT public.hit_rate_limit(v_rate_key, 3, interval '24 hours') THEN
    RAISE EXCEPTION 'Daily suggestion limit reached' USING ERRCODE = '42501';
  END IF;

  IF NOT public.hit('tip:ip:' || v_ip, 10, 86400) THEN
    RAISE EXCEPTION 'Daily suggestion limit reached' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.venue_suggestions (
    business_name,
    category_id,
    city,
    contact,
    suggested_by_email,
    suggested_by_user
  )
  VALUES (
    v_business,
    p_category_id,
    v_city,
    v_contact,
    v_email,
    v_uid
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'created_at', v_row.created_at
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.submit_venue_suggestion(text, uuid, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_venue_suggestion(text, uuid, text, text, text, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 5. Redefined Chat RPCs: enforce Turnstile for new accounts (< 24h, unverified)
-- ---------------------------------------------------------------------------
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

  IF public.is_chat_turnstile_required(v_uid) THEN
    RAISE EXCEPTION 'TURNSTILE_REQUIRED' USING ERRCODE = '42501';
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

REVOKE EXECUTE ON FUNCTION public.set_chat_display_name(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_chat_display_name(text) TO authenticated;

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
    IF public.is_chat_turnstile_required(v_uid) THEN
      RAISE EXCEPTION 'TURNSTILE_REQUIRED' USING ERRCODE = '42501';
    END IF;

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

REVOKE EXECUTE ON FUNCTION public.send_chat_message(uuid, text, uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_chat_message(uuid, text, uuid, uuid, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Tighten P14 guest write RPCs: revoke anon/authenticated, grant service_role only
--    (invoked exclusively via Edge Function auth-verify-turnstile after Turnstile verification)
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.create_guest_booking(uuid, text, timestamptz, text, text, text, timestamptz, integer, text, text, uuid, uuid, uuid, jsonb, text, text[], boolean, boolean, text, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_guest_booking(uuid, text, timestamptz, text, text, text, timestamptz, integer, text, text, uuid, uuid, uuid, jsonb, text, text[], boolean, boolean, text, boolean, text) TO service_role;

REVOKE EXECUTE ON FUNCTION public.request_guest_email_code(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_guest_email_code(uuid, text, text) TO service_role;

REVOKE EXECUTE ON FUNCTION public.create_guest_order(uuid, jsonb, timestamptz, text, text, text, text, boolean, text, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_guest_order(uuid, jsonb, timestamptz, text, text, text, text, boolean, text, boolean, text) TO service_role;

REVOKE EXECUTE ON FUNCTION public.create_guest_order_code(uuid, jsonb, timestamptz, boolean, text, text, text, text, text, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_guest_order_code(uuid, jsonb, timestamptz, boolean, text, text, text, text, text, boolean, text) TO service_role;
