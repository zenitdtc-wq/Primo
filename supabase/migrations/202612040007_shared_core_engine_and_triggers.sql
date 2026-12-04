-- Phase 03 — Gedeelde kern: available_slots() engine, transactional create_booking /
-- update_booking_status RPCs, localized (nl/en) status-change notification trigger,
-- and GDPR export/anonymize updates for customer_addresses.
-- Spec references: PRIMO_SPEC.md §1, §3.2, §3.3, §3.4, §3.6, §17.8.

-- ---------------------------------------------------------------------------
-- 1. Core availability engine: available_slots_at() + public available_slots()
-- Evaluates: past time, opening hours (split shifts, Europe/Brussels DST),
-- closures, staff availability windows, staff absences, service duration &
-- buffer_min (symmetric half-open overlap), and resource capacity.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.available_slots_at(
  p_venue_id uuid,
  p_service_id uuid DEFAULT NULL,
  p_date_from date DEFAULT (now() AT TIME ZONE 'Europe/Brussels')::date,
  p_date_to date DEFAULT (now() AT TIME ZONE 'Europe/Brussels')::date,
  p_party_size integer DEFAULT 1,
  p_staff_id uuid DEFAULT NULL,
  p_location text DEFAULT NULL,
  p_slot_step_min integer DEFAULT NULL,
  p_duration_min integer DEFAULT NULL,
  p_now timestamptz DEFAULT now()
)
RETURNS TABLE (
  slot_start timestamptz,
  slot_end timestamptz,
  available_staff_ids uuid[],
  recommended_staff_id uuid,
  available_resource_ids uuid[],
  recommended_resource_id uuid,
  remaining_capacity integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_service public.services;
  v_tz text;
  v_now timestamptz := coalesce(p_now, now());
  v_date_from date;
  v_date_to date;
  v_party integer := greatest(coalesce(p_party_size, 1), 1);
  v_duration_min integer;
  v_buffer_min integer := 0;
  v_step_min integer;
  v_resource_type text;
  v_service_staff_ids uuid[];
  v_use_staff boolean := false;
  v_use_resources boolean := false;
  v_day date;
  v_dow smallint;
  v_win record;
  v_win_start timestamptz;
  v_win_end timestamptz;
  v_cursor timestamptz;
  v_cand_end timestamptz;
  v_cand_eff_end timestamptz;
  v_free_staff uuid[];
  v_free_resources uuid[];
  v_cap integer;
BEGIN
  SELECT * INTO v_venue FROM public.venues WHERE id = p_venue_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Restrict unpublished venues to active venue staff or server-side calls.
  IF v_venue.status <> 'published'
     AND coalesce(auth.role(), '') IN ('anon', 'authenticated')
     AND NOT public.is_venue_member(p_venue_id)
  THEN
    RETURN;
  END IF;

  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_date_from := coalesce(p_date_from, (v_now AT TIME ZONE v_tz)::date);
  v_date_to := coalesce(p_date_to, v_date_from);

  IF v_date_to < v_date_from THEN
    RETURN;
  END IF;

  -- Clamp max range to 90 days to prevent runaway slot generation.
  IF v_date_to > v_date_from + 90 THEN
    v_date_to := v_date_from + 90;
  END IF;

  IF p_service_id IS NOT NULL THEN
    SELECT * INTO v_service
    FROM public.services
    WHERE id = p_service_id
      AND venue_id = p_venue_id
      AND active = true;

    IF NOT FOUND THEN
      RETURN;
    END IF;

    IF p_location IS NOT NULL
       AND v_service.location_mode <> 'both'
       AND v_service.location_mode <> p_location
    THEN
      RETURN;
    END IF;

    v_duration_min := coalesce(p_duration_min, v_service.duration_min);
    v_buffer_min := v_service.buffer_min;
    v_resource_type := v_service.resource_type;
    v_service_staff_ids := v_service.staff_ids;
    v_step_min := greatest(5, least(120, coalesce(p_slot_step_min, 15)));
  ELSE
    v_duration_min := greatest(5, least(1440, coalesce(p_duration_min, 60)));
    v_buffer_min := 0;
    v_resource_type := CASE WHEN v_venue.business_type = 'horeca' THEN 'table' ELSE NULL END;
    v_service_staff_ids := NULL;
    v_step_min := greatest(5, least(120, coalesce(p_slot_step_min, 30)));
  END IF;

  -- Determine whether staff availability/absences filter slots.
  v_use_staff := (p_staff_id IS NOT NULL)
    OR (
      (p_service_id IS NOT NULL OR v_venue.business_type = 'appointment')
      AND (
        (v_service_staff_ids IS NOT NULL AND cardinality(v_service_staff_ids) > 0)
        OR EXISTS (SELECT 1 FROM public.staff_availability sa WHERE sa.venue_id = p_venue_id)
        OR EXISTS (SELECT 1 FROM public.staff_absences ab WHERE ab.venue_id = p_venue_id)
      )
    );

  -- Determine whether resource capacity filters slots.
  IF p_service_id IS NOT NULL AND v_resource_type IS NOT NULL THEN
    v_use_resources := true;
  ELSIF p_service_id IS NULL AND v_resource_type IS NOT NULL THEN
    v_use_resources := EXISTS (
      SELECT 1 FROM public.resources r
      WHERE r.venue_id = p_venue_id AND r.kind = v_resource_type
    );
  END IF;

  -- Iterate each calendar day in [v_date_from, v_date_to].
  FOR v_day IN SELECT generate_series(v_date_from, v_date_to, interval '1 day')::date
  LOOP
    -- Skip entire day if covered by a venue closure.
    IF EXISTS (
      SELECT 1 FROM public.closures c
      WHERE c.venue_id = p_venue_id
        AND v_day BETWEEN c.date_from AND c.date_to
    ) THEN
      CONTINUE;
    END IF;

    v_dow := EXTRACT(DOW FROM v_day)::smallint;

    FOR v_win IN
      SELECT oh.opens, oh.closes
      FROM public.opening_hours oh
      WHERE oh.venue_id = p_venue_id
        AND oh.weekday = v_dow
      ORDER BY oh.opens ASC
    LOOP
      v_win_start := public.local_date_time_to_tz(v_day, v_win.opens, v_tz);
      v_win_end := public.local_date_time_to_tz(v_day, v_win.closes, v_tz);
      v_cursor := v_win_start;

      WHILE v_cursor + make_interval(mins => v_duration_min) <= v_win_end LOOP
        v_cand_end := v_cursor + make_interval(mins => v_duration_min);
        v_cand_eff_end := v_cand_end + make_interval(mins => v_buffer_min);

        -- Reject past times strictly.
        IF v_cursor > v_now THEN
          v_free_staff := '{}'::uuid[];
          v_free_resources := '{}'::uuid[];

          IF v_use_staff THEN
            SELECT coalesce(array_agg(vs.user_id ORDER BY vs.display_name ASC, vs.user_id ASC), '{}'::uuid[])
            INTO v_free_staff
            FROM public.venue_staff vs
            WHERE vs.venue_id = p_venue_id
              AND vs.active = true
              AND vs.role IN ('owner', 'staff')
              AND (p_staff_id IS NULL OR vs.user_id = p_staff_id)
              AND (
                v_service_staff_ids IS NULL
                OR cardinality(v_service_staff_ids) = 0
                OR vs.user_id = ANY(v_service_staff_ids)
              )
              -- If the staff member has explicit staff_availability rows, slot must fit in one on this weekday.
              AND (
                NOT EXISTS (
                  SELECT 1 FROM public.staff_availability sa_any
                  WHERE sa_any.venue_id = p_venue_id AND sa_any.staff_id = vs.user_id
                )
                OR EXISTS (
                  SELECT 1 FROM public.staff_availability sa
                  WHERE sa.venue_id = p_venue_id
                    AND sa.staff_id = vs.user_id
                    AND sa.weekday = v_dow
                    AND public.local_date_time_to_tz(v_day, sa.start_time, v_tz) <= v_cursor
                    AND public.local_date_time_to_tz(v_day, sa.end_time, v_tz) >= v_cand_end
                )
              )
              -- No overlapping staff absence.
              AND NOT EXISTS (
                SELECT 1 FROM public.staff_absences ab
                WHERE ab.venue_id = p_venue_id
                  AND ab.staff_id = vs.user_id
                  AND tstzrange(ab.start_at, ab.end_at, '[)')
                      && tstzrange(v_cursor, v_cand_end, '[)')
              )
              -- No overlapping active booking (respecting both existing & candidate buffers).
              AND NOT EXISTS (
                SELECT 1 FROM public.bookings b
                WHERE b.venue_id = p_venue_id
                  AND b.staff_id = vs.user_id
                  AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
                  AND tstzrange(b.start_at, b.effective_end_at, '[)')
                      && tstzrange(v_cursor, v_cand_eff_end, '[)')
              );

            IF cardinality(v_free_staff) = 0 THEN
              v_cursor := v_cursor + make_interval(mins => v_step_min);
              CONTINUE;
            END IF;
          END IF;

          IF v_use_resources THEN
            -- Best-fit ordering: smallest capacity fitting party_size first.
            SELECT coalesce(array_agg(r.id ORDER BY r.capacity ASC, r.sort_order ASC, r.name ASC), '{}'::uuid[])
            INTO v_free_resources
            FROM public.resources r
            WHERE r.venue_id = p_venue_id
              AND r.kind = v_resource_type
              AND r.active = true
              AND r.capacity >= v_party
              AND NOT EXISTS (
                SELECT 1 FROM public.bookings b
                WHERE b.venue_id = p_venue_id
                  AND b.resource_id = r.id
                  AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
                  AND tstzrange(b.start_at, b.effective_end_at, '[)')
                      && tstzrange(v_cursor, v_cand_eff_end, '[)')
              );

            IF cardinality(v_free_resources) = 0 THEN
              v_cursor := v_cursor + make_interval(mins => v_step_min);
              CONTINUE;
            END IF;
          END IF;

          IF v_use_staff AND v_use_resources THEN
            v_cap := least(cardinality(v_free_staff), cardinality(v_free_resources));
          ELSIF v_use_resources THEN
            v_cap := cardinality(v_free_resources);
          ELSIF v_use_staff THEN
            v_cap := cardinality(v_free_staff);
          ELSE
            v_cap := 1;
          END IF;

          slot_start := v_cursor;
          slot_end := v_cand_end;
          available_staff_ids := v_free_staff;
          recommended_staff_id := CASE WHEN cardinality(v_free_staff) > 0 THEN v_free_staff[1] ELSE NULL END;
          available_resource_ids := v_free_resources;
          recommended_resource_id := CASE WHEN cardinality(v_free_resources) > 0 THEN v_free_resources[1] ELSE NULL END;
          remaining_capacity := v_cap;
          RETURN NEXT;
        END IF;

        v_cursor := v_cursor + make_interval(mins => v_step_min);
      END LOOP;
    END LOOP;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.available_slots_at(uuid, uuid, date, date, integer, uuid, text, integer, integer, timestamptz)
  FROM PUBLIC, anon, authenticated;

-- Public RPC always uses real server now() so callers can never bypass past-time checks.
CREATE OR REPLACE FUNCTION public.available_slots(
  p_venue_id uuid,
  p_service_id uuid DEFAULT NULL,
  p_date_from date DEFAULT (now() AT TIME ZONE 'Europe/Brussels')::date,
  p_date_to date DEFAULT (now() AT TIME ZONE 'Europe/Brussels')::date,
  p_party_size integer DEFAULT 1,
  p_staff_id uuid DEFAULT NULL,
  p_location text DEFAULT NULL,
  p_slot_step_min integer DEFAULT NULL,
  p_duration_min integer DEFAULT NULL
)
RETURNS TABLE (
  slot_start timestamptz,
  slot_end timestamptz,
  available_staff_ids uuid[],
  recommended_staff_id uuid,
  available_resource_ids uuid[],
  recommended_resource_id uuid,
  remaining_capacity integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT *
  FROM public.available_slots_at(
    p_venue_id,
    p_service_id,
    p_date_from,
    p_date_to,
    p_party_size,
    p_staff_id,
    p_location,
    p_slot_step_min,
    p_duration_min,
    now()
  );
$$;

GRANT EXECUTE ON FUNCTION public.available_slots(uuid, uuid, date, date, integer, uuid, text, integer, integer)
  TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Localized (nl-BE / en) booking notification renderer (§3.6)
-- Matches i18n/nl.json & i18n/en.json notify.* copy.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.render_booking_notification(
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
  v_date text := coalesce(p_payload ->> 'date', '');
  v_time text := coalesce(p_payload ->> 'time', '');
  v_name text := coalesce(nullif(btrim(p_payload ->> 'customer_name'), ''), CASE WHEN v_en THEN 'a customer' ELSE 'een klant' END);
  v_reason text := nullif(btrim(coalesce(p_payload ->> 'cancelled_reason', '')), '');
  v_subject text;
  v_body text;
  v_footer text;
BEGIN
  v_footer := CASE
    WHEN v_en THEN format('You receive this email via Primo on behalf of %s.', v_venue)
    ELSE format('Je krijgt deze e-mail via Primo namens %s.', v_venue)
  END;

  CASE p_template
    WHEN 'booking.confirmed' THEN
      v_subject := CASE
        WHEN v_en THEN format('Confirmed: %s, %s at %s', v_venue, v_date, v_time)
        ELSE format('Bevestigd: %s, %s om %s', v_venue, v_date, v_time)
      END;
      v_body := CASE
        WHEN v_en THEN 'See you then! Need to change something? Use the link below.'
        ELSE 'Tot dan! Wil je iets wijzigen? Gebruik de link hieronder.'
      END;

    WHEN 'booking.requested' THEN
      v_subject := CASE
        WHEN v_en THEN format('Request received: %s, %s at %s', v_venue, v_date, v_time)
        ELSE format('Aanvraag ontvangen: %s, %s om %s', v_venue, v_date, v_time)
      END;
      v_body := CASE
        WHEN v_en THEN 'Your request has been sent. The business will confirm as soon as possible.'
        ELSE 'Je aanvraag is verstuurd. De zaak bevestigt zo snel mogelijk.'
      END;

    WHEN 'booking.cancelled' THEN
      v_subject := CASE
        WHEN v_en THEN format('Cancelled: %s, %s', v_venue, v_date)
        ELSE format('Geannuleerd: %s, %s', v_venue, v_date)
      END;
      v_body := CASE
        WHEN v_en THEN coalesce('Your booking was cancelled. Reason: ' || v_reason, 'Your booking was cancelled.')
        ELSE coalesce('Je reservatie is geannuleerd. Reden: ' || v_reason, 'Je reservatie is geannuleerd.')
      END;

    WHEN 'booking.cancelled_by_customer' THEN
      v_subject := CASE
        WHEN v_en THEN format('Booking cancelled by %s (%s at %s)', v_name, v_date, v_time)
        ELSE format('Reservatie geannuleerd door %s (%s om %s)', v_name, v_date, v_time)
      END;
      v_body := CASE
        WHEN v_en THEN coalesce('The customer cancelled their booking. Reason: ' || v_reason, 'The customer cancelled their booking. The slot is free again.')
        ELSE coalesce('De klant heeft de reservatie geannuleerd. Reden: ' || v_reason, 'De klant heeft de reservatie geannuleerd. Het moment is weer vrij.')
      END;

    WHEN 'booking.new_for_venue' THEN
      v_subject := CASE
        WHEN v_en THEN format('New request from %s', v_name)
        ELSE format('Nieuwe aanvraag van %s', v_name)
      END;
      v_body := CASE
        WHEN v_en THEN format('New booking for %s at %s.', v_date, v_time)
        ELSE format('Nieuwe reservatie voor %s om %s.', v_date, v_time)
      END;

    WHEN 'booking.no_show' THEN
      v_subject := CASE
        WHEN v_en THEN format('Missed booking: %s, %s', v_venue, v_date)
        ELSE format('Niet opgedaagd: %s, %s', v_venue, v_date)
      END;
      v_body := CASE
        WHEN v_en THEN format('Your booking on %s at %s was marked as no-show.', v_date, v_time)
        ELSE format('Je reservatie op %s om %s werd aangeduid als niet opgedaagd.', v_date, v_time)
      END;

    WHEN 'booking.done' THEN
      v_subject := CASE
        WHEN v_en THEN format('Thanks for visiting %s', v_venue)
        ELSE format('Bedankt voor je bezoek bij %s', v_venue)
      END;
      v_body := CASE
        WHEN v_en THEN format('Your booking on %s at %s is completed.', v_date, v_time)
        ELSE format('Je reservatie op %s om %s is afgerond.', v_date, v_time)
      END;

    ELSE
      v_subject := CASE
        WHEN v_en THEN format('Booking update: %s, %s at %s', v_venue, v_date, v_time)
        ELSE format('Update reservatie: %s, %s om %s', v_venue, v_date, v_time)
      END;
      v_body := CASE
        WHEN v_en THEN format('Status updated to %s.', coalesce(p_payload ->> 'new_status', ''))
        ELSE format('Status bijgewerkt naar %s.', coalesce(p_payload ->> 'new_status', ''))
      END;
  END CASE;

  RETURN jsonb_build_object(
    'locale', CASE WHEN v_en THEN 'en' ELSE 'nl-BE' END,
    'subject', v_subject,
    'body', v_body,
    'footer', v_footer
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Status-change trigger on public.bookings (§3.6)
-- Queues the right notification template (nl/en) for the counterparty on
-- every booking creation and meaningful status transition.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_booking_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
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
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_local_date := to_char(NEW.start_at AT TIME ZONE v_tz, 'DD/MM/YYYY');
  v_local_time := to_char(NEW.start_at AT TIME ZONE v_tz, 'HH24:MI');

  IF NEW.customer_id IS NOT NULL THEN
    SELECT coalesce(p.locale, 'nl-BE'), coalesce(p.display_name, '')
    INTO v_cust_locale, v_cust_name
    FROM public.profiles p
    WHERE p.id = NEW.customer_id;

    SELECT u.email INTO v_cust_email
    FROM auth.users u
    WHERE u.id = NEW.customer_id;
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
    'cancelled_reason', NEW.cancelled_reason
  );

  IF TG_OP = 'INSERT' THEN
    -- 1) Notify customer of created booking.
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
    END IF;

    -- 2) Notify active venue owners when a customer created the booking.
    IF NOT v_actor_is_staff AND NEW.source <> 'staff' THEN
      FOR v_owner IN
        SELECT vs.user_id, coalesce(p.locale, 'nl-BE') AS owner_locale
        FROM public.venue_staff vs
        LEFT JOIN public.profiles p ON p.id = vs.user_id
        WHERE vs.venue_id = NEW.venue_id
          AND vs.role = 'owner'
          AND vs.active = true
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

  -- TG_OP = 'UPDATE' and status changed: notify the counterparty that needs to know.
  IF NEW.status = 'cancelled' THEN
    IF NOT v_actor_is_staff AND v_actor IS NOT NULL AND v_actor = NEW.customer_id THEN
      -- Customer cancelled -> notify venue owners + venue email.
      FOR v_owner IN
        SELECT vs.user_id, coalesce(p.locale, 'nl-BE') AS owner_locale
        FROM public.venue_staff vs
        LEFT JOIN public.profiles p ON p.id = vs.user_id
        WHERE vs.venue_id = NEW.venue_id
          AND vs.role = 'owner'
          AND vs.active = true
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
      -- Venue/system cancelled -> notify customer (in_app + email).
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
    END IF;

    RETURN NEW;
  END IF;

  -- Other status changes -> notify customer.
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
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bookings_status_notify ON public.bookings;
CREATE TRIGGER trg_bookings_status_notify
  AFTER INSERT OR UPDATE OF status ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.notify_booking_status_change();

-- ---------------------------------------------------------------------------
-- 4. Generalized create_booking() RPC (backwards-compatible with Phase 01 MVP)
-- Enforces: future time, closures, opening hours, staff availability/absences,
-- service buffer, resource capacity & transactional auto-assignment/overlap.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.create_booking(uuid, text, timestamptz, timestamptz, integer, text, text);

CREATE OR REPLACE FUNCTION public.create_booking(
  p_venue_id uuid,
  p_kind text,
  p_start_at timestamptz,
  p_end_at timestamptz DEFAULT NULL,
  p_party_size integer DEFAULT 2,
  p_service_name text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_service_id uuid DEFAULT NULL,
  p_staff_id uuid DEFAULT NULL,
  p_resource_id uuid DEFAULT NULL,
  p_address_id uuid DEFAULT NULL,
  p_recurrence_id uuid DEFAULT NULL,
  p_source text DEFAULT 'hub',
  p_extra_fields jsonb DEFAULT '{}'::jsonb,
  p_price_cents integer DEFAULT NULL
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
  v_tz text;
  v_local_date date;
  v_dow smallint;
  v_end_at timestamptz;
  v_eff_end_at timestamptz;
  v_buffer_min integer := 0;
  v_service_name text := nullif(btrim(coalesce(p_service_name, '')), '');
  v_price_cents integer := coalesce(p_price_cents, 0);
  v_staff_id uuid := p_staff_id;
  v_resource_id uuid := p_resource_id;
  v_resource_type text;
  v_party integer := greatest(coalesce(p_party_size, 1), 1);
  v_initial_status text;
  v_row public.bookings;
  v_is_staff_actor boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.hit('booking:' || v_uid::text, 20, 3600) THEN
    RAISE EXCEPTION 'Rate limit exceeded' USING ERRCODE = 'P0001';
  END IF;

  v_is_staff_actor := public.is_venue_member(p_venue_id);

  SELECT * INTO v_venue
  FROM public.venues
  WHERE id = p_venue_id
    AND (status = 'published' OR v_is_staff_actor);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_start_at IS NULL OR p_start_at <= now() THEN
    RAISE EXCEPTION 'IN_PAST' USING ERRCODE = '22023';
  END IF;

  -- Serialize venue-level auto-assignment & availability checks inside this transaction.
  PERFORM pg_advisory_xact_lock(hashtextextended('booking:venue:' || p_venue_id::text, 0));

  -- Resolve optional service offering.
  IF p_service_id IS NOT NULL THEN
    SELECT * INTO v_service
    FROM public.services
    WHERE id = p_service_id
      AND venue_id = p_venue_id
      AND active = true;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'SERVICE_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    v_end_at := coalesce(p_end_at, p_start_at + make_interval(mins => v_service.duration_min));
    v_buffer_min := v_service.buffer_min;
    v_service_name := coalesce(v_service_name, v_service.name);
    v_price_cents := coalesce(p_price_cents, v_service.price_cents);
    v_resource_type := v_service.resource_type;
  ELSE
    v_end_at := coalesce(p_end_at, p_start_at + interval '60 minutes');
    v_resource_type := CASE WHEN p_kind = 'table' THEN 'table' ELSE NULL END;
  END IF;

  IF v_end_at <= p_start_at THEN
    RAISE EXCEPTION 'End time must be after start time' USING ERRCODE = '22023';
  END IF;

  v_eff_end_at := v_end_at + make_interval(mins => v_buffer_min);
  v_tz := coalesce(nullif(btrim(v_venue.timezone), ''), 'Europe/Brussels');
  v_local_date := (p_start_at AT TIME ZONE v_tz)::date;
  v_dow := EXTRACT(DOW FROM v_local_date)::smallint;

  -- 1) Venue closure check.
  IF EXISTS (
    SELECT 1 FROM public.closures c
    WHERE c.venue_id = p_venue_id
      AND v_local_date BETWEEN c.date_from AND c.date_to
  ) THEN
    RAISE EXCEPTION 'CLOSURE_DAY' USING ERRCODE = '22023';
  END IF;

  -- 2) Venue opening hours check (enforced whenever the venue has opening hours configured).
  IF EXISTS (SELECT 1 FROM public.opening_hours WHERE venue_id = p_venue_id) THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.opening_hours oh
      WHERE oh.venue_id = p_venue_id
        AND oh.weekday = v_dow
        AND public.local_date_time_to_tz(v_local_date, oh.opens, v_tz) <= p_start_at
        AND public.local_date_time_to_tz(v_local_date, oh.closes, v_tz) >= v_end_at
    ) THEN
      RAISE EXCEPTION 'OUTSIDE_HOURS' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- 3) Staff checks & optional auto-assignment when service specifies eligible staff.
  IF v_staff_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.venue_staff vs
      WHERE vs.venue_id = p_venue_id AND vs.user_id = v_staff_id AND vs.active = true
    ) THEN
      RAISE EXCEPTION 'STAFF_ABSENT' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.staff_availability sa_any
      WHERE sa_any.venue_id = p_venue_id AND sa_any.staff_id = v_staff_id
    ) AND NOT EXISTS (
      SELECT 1 FROM public.staff_availability sa
      WHERE sa.venue_id = p_venue_id
        AND sa.staff_id = v_staff_id
        AND sa.weekday = v_dow
        AND public.local_date_time_to_tz(v_local_date, sa.start_time, v_tz) <= p_start_at
        AND public.local_date_time_to_tz(v_local_date, sa.end_time, v_tz) >= v_end_at
    ) THEN
      RAISE EXCEPTION 'STAFF_ABSENT' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.staff_absences ab
      WHERE ab.venue_id = p_venue_id
        AND ab.staff_id = v_staff_id
        AND tstzrange(ab.start_at, ab.end_at, '[)') && tstzrange(p_start_at, v_end_at, '[)')
    ) THEN
      RAISE EXCEPTION 'STAFF_ABSENT' USING ERRCODE = '22023';
    END IF;
  ELSIF p_service_id IS NOT NULL AND (
    (v_service.staff_ids IS NOT NULL AND cardinality(v_service.staff_ids) > 0)
    OR EXISTS (SELECT 1 FROM public.staff_availability sa WHERE sa.venue_id = p_venue_id)
  ) THEN
    SELECT vs.user_id INTO v_staff_id
    FROM public.venue_staff vs
    WHERE vs.venue_id = p_venue_id
      AND vs.active = true
      AND vs.role IN ('owner', 'staff')
      AND (
        v_service.staff_ids IS NULL
        OR cardinality(v_service.staff_ids) = 0
        OR vs.user_id = ANY(v_service.staff_ids)
      )
      AND (
        NOT EXISTS (
          SELECT 1 FROM public.staff_availability sa_any
          WHERE sa_any.venue_id = p_venue_id AND sa_any.staff_id = vs.user_id
        )
        OR EXISTS (
          SELECT 1 FROM public.staff_availability sa
          WHERE sa.venue_id = p_venue_id
            AND sa.staff_id = vs.user_id
            AND sa.weekday = v_dow
            AND public.local_date_time_to_tz(v_local_date, sa.start_time, v_tz) <= p_start_at
            AND public.local_date_time_to_tz(v_local_date, sa.end_time, v_tz) >= v_end_at
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.staff_absences ab
        WHERE ab.venue_id = p_venue_id
          AND ab.staff_id = vs.user_id
          AND tstzrange(ab.start_at, ab.end_at, '[)') && tstzrange(p_start_at, v_end_at, '[)')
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

  -- 4) Resource validation or best-fit auto-assignment when venue has matching resources.
  IF v_resource_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.resources r
      WHERE r.id = v_resource_id AND r.venue_id = p_venue_id AND r.active = true
    ) THEN
      RAISE EXCEPTION 'RESOURCE_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
  ELSIF v_resource_type IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.resources r
    WHERE r.venue_id = p_venue_id AND r.kind = v_resource_type AND r.active = true
  ) THEN
    SELECT r.id INTO v_resource_id
    FROM public.resources r
    WHERE r.venue_id = p_venue_id
      AND r.kind = v_resource_type
      AND r.active = true
      AND r.capacity >= v_party
      AND NOT EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.venue_id = p_venue_id
          AND b.resource_id = r.id
          AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
          AND tstzrange(b.start_at, b.effective_end_at, '[)') && tstzrange(p_start_at, v_eff_end_at, '[)')
      )
    ORDER BY r.capacity ASC, r.sort_order ASC, r.name ASC
    LIMIT 1;

    IF v_resource_id IS NULL THEN
      RAISE EXCEPTION 'CAPACITY_FULL' USING ERRCODE = '23P01';
    END IF;
  END IF;

  v_initial_status := CASE p_kind
    WHEN 'appointment' THEN 'booked'
    WHEN 'model_slot' THEN 'booked'
    WHEN 'session' THEN 'reserved'
    WHEN 'rental' THEN 'reserved'
    WHEN 'visit' THEN 'proposed'
    ELSE 'requested'
  END;

  INSERT INTO public.bookings (
    venue_id, customer_id, kind, service_id, staff_id, resource_id, address_id, recurrence_id,
    start_at, end_at, buffer_min, party_size, service_name, source, notes, extra_fields,
    price_cents, status
  )
  VALUES (
    p_venue_id, v_uid, p_kind, p_service_id, v_staff_id, v_resource_id, p_address_id, p_recurrence_id,
    p_start_at, v_end_at, v_buffer_min, v_party, v_service_name,
    coalesce(nullif(btrim(p_source), ''), 'hub'),
    nullif(btrim(coalesce(p_notes, '')), ''),
    coalesce(p_extra_fields, '{}'::jsonb),
    greatest(v_price_cents, 0),
    v_initial_status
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
      'resource_id', v_row.resource_id
    )
  );

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_booking(
  uuid, text, timestamptz, timestamptz, integer, text, text,
  uuid, uuid, uuid, uuid, uuid, text, jsonb, integer
) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Updated update_booking_status() — notifications now queued by trigger
-- ---------------------------------------------------------------------------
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
  SET
    status = p_status,
    cancelled_reason = coalesce(nullif(btrim(coalesce(p_reason, '')), ''), cancelled_reason)
  WHERE id = p_booking_id
  RETURNING * INTO v_row;

  PERFORM public.write_audit_log(
    v_row.venue_id,
    'status_change',
    'bookings',
    v_row.id::text,
    jsonb_build_object('status', p_status, 'reason', p_reason)
  );

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_booking_status(uuid, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Update GDPR self-service RPCs to include customer_addresses (§3.8, §17.8)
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
    'addresses', coalesce((
      SELECT jsonb_agg(to_jsonb(a.*) ORDER BY a.created_at DESC)
      FROM public.customer_addresses a
      WHERE a.customer_id = v_uid
    ), '[]'::jsonb),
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

  -- Keep venue booking records without customer identity or address PII (§17.8).
  UPDATE public.bookings
  SET customer_id = NULL, address_id = NULL, notes = NULL
  WHERE customer_id = v_uid;

  DELETE FROM public.customer_addresses WHERE customer_id = v_uid;
  DELETE FROM public.follows WHERE customer_id = v_uid;
  DELETE FROM public.loyalty_cards WHERE customer_id = v_uid;
  DELETE FROM public.push_subscriptions WHERE user_id = v_uid;

  PERFORM public.write_audit_log(NULL, 'delete_own_account', 'profiles', v_uid::text, '{}'::jsonb);

  DELETE FROM public.profiles WHERE id = v_uid;
  RETURN true;
END;
$$;
