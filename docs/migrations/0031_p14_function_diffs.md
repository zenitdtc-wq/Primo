# Migratie 0031 (P14) — diff per herdefinieerde functie

Bron: `supabase/migrations/202612180031_p14_guest_flows.sql`. Elke functie hieronder is een volledige kopie van de
vorige versie met alleen de getoonde wijzigingen (automatisch gegenereerd: vorige versie ↔ nieuwe versie).

| Functie | Vorige versie | Wat verandert |
|---|---|---|
| `create_booking` | 0030 (202612180030_fix1_closures_tagline_slots.sql, l. 1176) | Extra parameter `p_guest jsonb` (oude signatuur gedropt). Gastmodus alleen als `auth.uid()` leeg is én `p_guest` gezet is; anon heeft geen EXECUTE, dus enkel bereikbaar via `create_guest_booking`. No-show- en vaste-klantregel ook op gast-e-mail/telefoon; gastkolommen bij INSERT; geen reeks/herhaling voor gasten. |
| `reschedule_booking` | 0030 (l. 1708) | Extra parameter `p_guest_token text`; token-hash + vervaldatum gecontroleerd. Fix: `customer_id <> v_uid` → `IS DISTINCT FROM` (een boeking zonder klant kon anders door elke ingelogde gebruiker verzet worden). |
| `create_order` | 0030 (l. 2296) | Extra parameter `p_guest jsonb`; gast = alleen afhalen met afhaaluur (geen levering/adres/gekoppelde afspraak); geen account-limiet voor gasten (limieten in `create_guest_order`); gastkolommen bij INSERT. |
| `create_order_code` | 0030 (l. 2739) | Extra parameter `p_guest jsonb`; aan de toog zonder gegevens, met aankomstuur naam + e-mail verplicht; `order_codes.customer_id` mag leeg. |
| `notify_booking_status_change` | 0010 (202612040010_horeca_afspraak_engine.sql, l. 1841) | Payload + `venue_slug`/`venue_address`; annulering door de gast (GUC `primo.guest_actor`) telt als klant-annulering; statusmails + herinnering naar het gast-e-mailadres. |
| `render_order_notification` | 0022 (202612120022_phase06b_bestelcode.sql, l. 1133) | Nieuwe tekst `order.no_show`. |
| `notify_order_status_change` | 0022 (l. 1202) | Statusmail naar het gast-e-mailadres (aanvaard, in de maak, klaar, geweigerd, niet afgehaald); niet bij eigen annulering. |
| `get_effective_ordering_settings` | 0022 (l. 208) | Standaarden `guest_preorder_enabled = true`, `guest_preorder_max_cents = 5000`. |
| `save_venue_ordering_settings` | 0022 (l. 248) | Begrenst `guest_preorder_max_cents` (500–50000) en zet `guest_preorder_enabled` om naar boolean; audit uitgebreid. |

Nieuwe functies (geen vorige versie): zie sectie 4 en 6–11 van de migratie (`guest_*`, `create_guest_*`,
`request_guest_email_code`, `verify_guest_email_code`, `claim_guest_records`, `guest_records_to_claim`,
`claim_email_notifications`, `complete_email_notification`, `mark_non_email_notifications_sent`,
`dispatch_notifications_tick`, `purge_guest_data`, `guest_block_on_order_no_show`).

## `create_booking`

```diff
--- vorige versie/create_booking.sql
+++ 0031/create_booking.sql
@@ -21,7 +21,8 @@ CREATE OR REPLACE FUNCTION public.create_booking(
   p_series_id uuid DEFAULT NULL,
   p_duo_booking boolean DEFAULT false,
   p_recurrence_rule text DEFAULT NULL,
-  p_postcode text DEFAULT NULL
+  p_postcode text DEFAULT NULL,
+  p_guest jsonb DEFAULT NULL
 )
 RETURNS public.bookings
 LANGUAGE plpgsql
@@ -72,16 +73,34 @@ DECLARE
   v_on_grid boolean := false;
   v_auto_confirm boolean;
   v_postcodes jsonb;
+  -- P14: gastreservatie (geen account). Alleen bereikbaar via create_guest_booking: anon heeft geen EXECUTE
+  -- op create_booking, en p_guest wordt genegeerd zodra er een ingelogde gebruiker is (v_uid IS NOT NULL).
+  v_guest_mode boolean := false;
+  v_guest_email text;
+  v_guest_phone text;
 BEGIN
-  IF v_uid IS NULL THEN
+  v_guest_mode := (v_uid IS NULL AND p_guest IS NOT NULL);
+  IF v_guest_mode THEN
+    v_guest_email := nullif(btrim(coalesce(p_guest ->> 'email', '')), '');
+    v_guest_phone := nullif(btrim(coalesce(p_guest ->> 'phone', '')), '');
+    IF v_guest_email IS NULL OR nullif(btrim(coalesce(p_guest ->> 'name', '')), '') IS NULL THEN
+      RAISE EXCEPTION 'GUEST_DETAILS_REQUIRED' USING ERRCODE = '22023';
+    END IF;
+    IF p_series_id IS NOT NULL OR nullif(btrim(coalesce(p_recurrence_rule, '')), '') IS NOT NULL THEN
+      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
+    END IF;
+  END IF;
+
+  IF v_uid IS NULL AND NOT v_guest_mode THEN
     RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
   END IF;
 
-  IF NOT public.hit('booking:' || v_uid::text, 20, 3600) THEN
+  -- Gasten: limieten per e-mail/telefoon/IP-hash/zaak in create_guest_booking.
+  IF NOT v_guest_mode AND NOT public.hit('booking:' || v_uid::text, 20, 3600) THEN
     RAISE EXCEPTION 'Rate limit exceeded' USING ERRCODE = 'P0001';
   END IF;
 
-  v_is_staff_actor := public.is_venue_member(p_venue_id);
+  v_is_staff_actor := NOT v_guest_mode AND public.is_venue_member(p_venue_id);
 
   SELECT * INTO v_venue
   FROM public.venues
@@ -143,7 +162,10 @@ BEGIN
       IF NOT EXISTS (
         SELECT 1 FROM public.bookings b
         WHERE b.venue_id = p_venue_id
-          AND b.customer_id = v_uid
+          AND (
+            b.customer_id = v_uid
+            OR (v_guest_mode AND lower(b.guest_email) = lower(v_guest_email))
+          )
           AND b.status IN ('done', 'checked_in', 'seated', 'confirmed', 'booked')
       ) THEN
         RAISE EXCEPTION 'RETURNING_ONLY' USING ERRCODE = '42501';
@@ -154,7 +176,15 @@ BEGIN
       SELECT count(*)::integer INTO v_no_show_count
       FROM public.bookings b
       WHERE b.venue_id = p_venue_id
-        AND b.customer_id = v_uid
+        AND (
+          b.customer_id = v_uid
+          -- P14: no-showregel geldt ook voor gasten, op e-mail of telefoon (en op een account met dat e-mailadres)
+          OR (v_guest_mode AND (
+            lower(b.guest_email) = lower(v_guest_email)
+            OR (v_guest_phone IS NOT NULL AND b.guest_phone = v_guest_phone)
+            OR b.customer_id IN (SELECT u.id FROM auth.users u WHERE lower(u.email) = lower(v_guest_email))
+          ))
+        )
         AND b.status = 'no_show';
 
       IF v_no_show_count >= v_no_show_threshold THEN
@@ -467,11 +497,16 @@ BEGIN
   FROM public.profiles p
   WHERE p.id = v_uid;
 
+  IF v_guest_mode THEN
+    v_customer_name := left(btrim(p_guest ->> 'name'), 80);
+  END IF;
+
   INSERT INTO public.bookings (
     venue_id, customer_id, customer_name, kind, service_id, staff_id, resource_id,
     address_id, recurrence_id, series_id, start_at, end_at, buffer_min, party_size,
     service_name, source, notes, extra_fields, price_cents, status,
-    place_preference, wishes, is_group_request, duo_booking, recurrence_rule
+    place_preference, wishes, is_group_request, duo_booking, recurrence_rule,
+    guest_email, guest_phone, guest_locale, guest_token_hash, guest_token_expires_at, guest_news_opt_in
   )
   VALUES (
     p_venue_id,
@@ -501,7 +536,13 @@ BEGIN
     coalesce(p_wishes, '{}'::text[]),
     coalesce(p_is_group_request, false),
     coalesce(p_duo_booking, false),
-    nullif(btrim(coalesce(p_recurrence_rule, '')), '')
+    nullif(btrim(coalesce(p_recurrence_rule, '')), ''),
+    CASE WHEN v_guest_mode THEN v_guest_email END,
+    CASE WHEN v_guest_mode THEN v_guest_phone END,
+    CASE WHEN v_guest_mode THEN CASE WHEN p_guest ->> 'locale' = 'en' THEN 'en' ELSE 'nl-BE' END END,
+    CASE WHEN v_guest_mode THEN nullif(p_guest ->> 'token_hash', '') END,
+    CASE WHEN v_guest_mode THEN nullif(p_guest ->> 'token_expires_at', '')::timestamptz END,
+    CASE WHEN v_guest_mode THEN coalesce((p_guest ->> 'news_opt_in')::boolean, false) ELSE false END
   )
   RETURNING * INTO v_row;
 
@@ -517,7 +558,8 @@ BEGIN
       'staff_id', v_row.staff_id,
       'resource_id', v_row.resource_id,
       'series_id', v_row.series_id,
-      'is_group_request', v_row.is_group_request
+      'is_group_request', v_row.is_group_request,
+      'guest', v_guest_mode
     )
   );
```

## `reschedule_booking`

```diff
--- vorige versie/reschedule_booking.sql
+++ 0031/reschedule_booking.sql
@@ -3,7 +3,8 @@ CREATE OR REPLACE FUNCTION public.reschedule_booking(
   p_new_start_at timestamptz,
   p_new_end_at timestamptz DEFAULT NULL,
   p_staff_id uuid DEFAULT NULL,
-  p_resource_id uuid DEFAULT NULL
+  p_resource_id uuid DEFAULT NULL,
+  p_guest_token text DEFAULT NULL
 )
 RETURNS public.bookings
 LANGUAGE plpgsql
@@ -34,8 +35,12 @@ DECLARE
   v_rendered jsonb;
   v_payload jsonb;
   v_owner record;
+  -- P14: een gast verzet met de geheime link (alleen via guest_reschedule_booking; anon heeft geen EXECUTE hierop).
+  v_guest_mode boolean := false;
 BEGIN
-  IF v_uid IS NULL THEN
+  v_guest_mode := (v_uid IS NULL AND nullif(btrim(coalesce(p_guest_token, '')), '') IS NOT NULL);
+
+  IF v_uid IS NULL AND NOT v_guest_mode THEN
     RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
   END IF;
 
@@ -44,9 +49,21 @@ BEGIN
     RAISE EXCEPTION 'Booking not found' USING ERRCODE = 'P0002';
   END IF;
 
-  v_is_staff := public.is_venue_member(v_old.venue_id);
-  IF NOT v_is_staff AND v_old.customer_id <> v_uid THEN
-    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
+  IF v_guest_mode THEN
+    IF v_old.guest_token_hash IS NULL
+       OR v_old.guest_token_hash <> encode(extensions.digest(btrim(p_guest_token), 'sha256'), 'hex')
+       OR v_old.guest_token_expires_at IS NULL
+       OR v_old.guest_token_expires_at <= now()
+    THEN
+      RAISE EXCEPTION 'TOKEN_INVALID' USING ERRCODE = '42501';
+    END IF;
+    v_is_staff := false;
+  ELSE
+    v_is_staff := public.is_venue_member(v_old.venue_id);
+    -- P14: IS DISTINCT FROM, zodat een boeking zonder customer_id (gast/walk-in) niet door eender wie verzet kan worden
+    IF NOT v_is_staff AND v_old.customer_id IS DISTINCT FROM v_uid THEN
+      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
+    END IF;
   END IF;
 
   IF v_old.status IN ('cancelled', 'no_show', 'done', 'skipped') THEN
@@ -231,7 +248,7 @@ BEGIN
     'reschedule_booking',
     'bookings',
     v_row.id::text,
-    jsonb_build_object('old_start', v_old.start_at, 'new_start', v_row.start_at)
+    jsonb_build_object('old_start', v_old.start_at, 'new_start', v_row.start_at, 'guest', v_guest_mode)
   );
 
   RETURN v_row;
```

## `create_order`

```diff
--- vorige versie/create_order.sql
+++ 0031/create_order.sql
@@ -9,7 +9,8 @@ CREATE OR REPLACE FUNCTION public.create_order(
   p_delivery_date date DEFAULT NULL,
   p_address_id uuid DEFAULT NULL,
   p_gift_message text DEFAULT NULL,
-  p_booking_payload jsonb DEFAULT NULL
+  p_booking_payload jsonb DEFAULT NULL,
+  p_guest jsonb DEFAULT NULL
 )
 RETURNS public.orders
 LANGUAGE plpgsql
@@ -53,12 +54,30 @@ DECLARE
   v_linked_booking public.bookings;
   v_linked_booking_id uuid := NULL;
   v_stock_changed boolean := false;
+  -- P14: gastbestelling vooraf (geen account). Alleen via create_guest_order (anon heeft geen EXECUTE hierop);
+  -- p_guest wordt genegeerd zodra er een ingelogde gebruiker is.
+  v_guest_mode boolean := false;
 BEGIN
-  IF v_uid IS NULL THEN
+  v_guest_mode := (v_uid IS NULL AND p_guest IS NOT NULL);
+
+  IF v_uid IS NULL AND NOT v_guest_mode THEN
     RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
   END IF;
 
-  IF NOT public.hit('order:' || v_uid::text, 20, 3600) THEN
+  IF v_guest_mode THEN
+    IF nullif(btrim(coalesce(p_guest ->> 'email', '')), '') IS NULL
+       OR nullif(btrim(coalesce(p_guest ->> 'name', '')), '') IS NULL
+    THEN
+      RAISE EXCEPTION 'GUEST_DETAILS_REQUIRED' USING ERRCODE = '22023';
+    END IF;
+    -- Gasten: alleen afhalen op een gekozen uur; geen levering, adres of gekoppelde afspraak.
+    IF v_fulfilment <> 'pickup' OR p_address_id IS NOT NULL OR p_booking_payload IS NOT NULL THEN
+      RAISE EXCEPTION 'GUEST_PICKUP_ONLY' USING ERRCODE = '42501';
+    END IF;
+    IF p_slot_start IS NULL THEN
+      RAISE EXCEPTION 'PICKUP_TIME_REQUIRED' USING ERRCODE = '22023';
+    END IF;
+  ELSIF NOT public.hit('order:' || v_uid::text, 20, 3600) THEN
     RAISE EXCEPTION 'Rate limit exceeded' USING ERRCODE = 'P0001';
   END IF;
 
@@ -324,12 +343,17 @@ BEGIN
   INTO v_cust_name
   FROM public.profiles p WHERE p.id = v_uid;
 
+  IF v_guest_mode THEN
+    v_cust_name := left(btrim(p_guest ->> 'name'), 80);
+  END IF;
+
   INSERT INTO public.orders (
     venue_id, customer_id, customer_name, order_code, fulfilment,
     slot_start, slot_end, delivery_date, address_id,
     delivery_postcode, delivery_address_snapshot,
     subtotal_cents, delivery_fee_cents, total_cents,
-    requires_age, age_confirmed, status, notes, gift_message, linked_booking_id
+    requires_age, age_confirmed, status, notes, gift_message, linked_booking_id,
+    guest_email, guest_phone, guest_locale, guest_token_hash, guest_token_expires_at, guest_news_opt_in
   )
   VALUES (
     p_venue_id, v_uid, coalesce(v_cust_name, ''), v_code, v_fulfilment,
@@ -343,7 +367,13 @@ BEGIN
     v_req_age, coalesce(p_age_confirmed, false), 'placed',
     nullif(btrim(coalesce(p_notes, '')), ''),
     nullif(btrim(coalesce(p_gift_message, '')), ''),
-    v_linked_booking_id
+    v_linked_booking_id,
+    CASE WHEN v_guest_mode THEN btrim(p_guest ->> 'email') END,
+    CASE WHEN v_guest_mode THEN nullif(btrim(coalesce(p_guest ->> 'phone', '')), '') END,
+    CASE WHEN v_guest_mode THEN CASE WHEN p_guest ->> 'locale' = 'en' THEN 'en' ELSE 'nl-BE' END END,
+    CASE WHEN v_guest_mode THEN nullif(p_guest ->> 'token_hash', '') END,
+    CASE WHEN v_guest_mode THEN nullif(p_guest ->> 'token_expires_at', '')::timestamptz END,
+    CASE WHEN v_guest_mode THEN coalesce((p_guest ->> 'news_opt_in')::boolean, false) ELSE false END
   )
   RETURNING * INTO v_order;
 
@@ -428,7 +458,8 @@ BEGIN
       'fulfilment', v_fulfilment,
       'total_cents', v_total_cents,
       'requires_age', v_req_age,
-      'linked_booking_id', v_linked_booking_id
+      'linked_booking_id', v_linked_booking_id,
+      'guest', v_guest_mode
     )
   );
```

## `create_order_code`

```diff
--- vorige versie/create_order_code.sql
+++ 0031/create_order_code.sql
@@ -4,7 +4,8 @@ CREATE OR REPLACE FUNCTION public.create_order_code(
   p_arrive_at timestamptz DEFAULT NULL,
   p_age_confirmed boolean DEFAULT false,
   p_customer_name text DEFAULT NULL,
-  p_notes text DEFAULT NULL
+  p_notes text DEFAULT NULL,
+  p_guest jsonb DEFAULT NULL
 )
 RETURNS jsonb
 LANGUAGE plpgsql
@@ -42,12 +43,24 @@ DECLARE
   v_code_row public.order_codes;
   v_items_out jsonb := '[]'::jsonb;
   v_label text;
+  -- P14: Bestelcode als gast (geen account). Alleen via create_guest_order_code (anon heeft geen EXECUTE hierop);
+  -- aan de toog zonder gegevens, met een aankomstuur (= vooraf bestellen) met naam + geverifieerd e-mailadres.
+  v_guest_mode boolean := false;
 BEGIN
-  IF v_uid IS NULL THEN
+  v_guest_mode := (v_uid IS NULL AND p_guest IS NOT NULL);
+
+  IF v_uid IS NULL AND NOT v_guest_mode THEN
     RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
   END IF;
 
-  IF NOT public.hit('order_code:' || v_uid::text, 30, 3600) THEN
+  IF v_guest_mode THEN
+    IF p_arrive_at IS NOT NULL AND (
+      nullif(btrim(coalesce(p_guest ->> 'email', '')), '') IS NULL
+      OR nullif(btrim(coalesce(p_guest ->> 'name', '')), '') IS NULL
+    ) THEN
+      RAISE EXCEPTION 'GUEST_DETAILS_REQUIRED' USING ERRCODE = '22023';
+    END IF;
+  ELSIF NOT public.hit('order_code:' || v_uid::text, 30, 3600) THEN
     RAISE EXCEPTION 'Rate limit exceeded' USING ERRCODE = 'P0001';
   END IF;
 
@@ -220,17 +233,28 @@ BEGIN
   INTO v_cust_name
   FROM public.profiles p WHERE p.id = v_uid;
 
+  IF v_guest_mode THEN
+    v_cust_name := left(coalesce(nullif(btrim(coalesce(p_guest ->> 'name', '')), ''), nullif(btrim(coalesce(p_customer_name, '')), ''), ''), 80);
+  END IF;
+
   INSERT INTO public.orders (
     venue_id, customer_id, customer_name, order_code, fulfilment, order_mode,
     slot_start, arrive_at, subtotal_cents, delivery_fee_cents, total_cents,
-    requires_age, age_confirmed, status, notes
+    requires_age, age_confirmed, status, notes,
+    guest_email, guest_phone, guest_locale, guest_token_hash, guest_token_expires_at, guest_news_opt_in
   )
   VALUES (
     p_venue_id, v_uid, coalesce(v_cust_name, ''), v_short, 'pickup',
     CASE WHEN p_arrive_at IS NOT NULL THEN 'pickup' ELSE 'counter' END,
     p_arrive_at, p_arrive_at, v_subtotal_cents, 0, v_subtotal_cents,
     v_req_age, coalesce(p_age_confirmed, false), 'draft',
-    nullif(btrim(coalesce(p_notes, '')), '')
+    nullif(btrim(coalesce(p_notes, '')), ''),
+    CASE WHEN v_guest_mode THEN nullif(btrim(coalesce(p_guest ->> 'email', '')), '') END,
+    CASE WHEN v_guest_mode THEN nullif(btrim(coalesce(p_guest ->> 'phone', '')), '') END,
+    CASE WHEN v_guest_mode THEN CASE WHEN p_guest ->> 'locale' = 'en' THEN 'en' ELSE 'nl-BE' END END,
+    CASE WHEN v_guest_mode THEN nullif(p_guest ->> 'token_hash', '') END,
+    CASE WHEN v_guest_mode THEN nullif(p_guest ->> 'token_expires_at', '')::timestamptz END,
+    CASE WHEN v_guest_mode THEN coalesce((p_guest ->> 'news_opt_in')::boolean, false) ELSE false END
   )
   RETURNING * INTO v_order;
 
@@ -282,7 +306,7 @@ BEGIN
 
   PERFORM public.write_audit_log(
     p_venue_id, 'create_order_code', 'order_codes', v_code_row.id::text,
-    jsonb_build_object('order_id', v_order.id, 'short_code', v_short, 'arrive_at', p_arrive_at)
+    jsonb_build_object('order_id', v_order.id, 'short_code', v_short, 'arrive_at', p_arrive_at, 'guest', v_guest_mode)
   );
 
   RETURN jsonb_build_object(
```

## `notify_booking_status_change`

```diff
--- vorige versie/notify_booking_status_change.sql
+++ 0031/notify_booking_status_change.sql
@@ -64,7 +64,9 @@ BEGIN
     'party_size', NEW.party_size,
     'service_name', NEW.service_name,
     'customer_name', v_cust_name,
-    'cancelled_reason', NEW.cancelled_reason
+    'cancelled_reason', NEW.cancelled_reason,
+    'venue_slug', v_venue.slug,
+    'venue_address', btrim(concat_ws(', ', nullif(btrim(coalesce(v_venue.address, '')), ''), nullif(btrim(concat_ws(' ', v_venue.postcode, v_venue.city)), '')))
   );
 
   IF TG_OP = 'INSERT' THEN
@@ -132,7 +134,11 @@ BEGIN
   END IF;
 
   IF NEW.status = 'cancelled' THEN
-    IF NOT v_actor_is_staff AND v_actor IS NOT NULL AND v_actor = NEW.customer_id THEN
+    -- P14: een gast die zelf annuleert (guest_cancel_booking zet primo.guest_actor) telt als klant-annulering.
+    IF (NOT v_actor_is_staff AND v_actor IS NOT NULL AND v_actor = NEW.customer_id)
+       OR (v_actor IS NULL AND NEW.customer_id IS NULL AND NEW.guest_email IS NOT NULL
+           AND coalesce(current_setting('primo.guest_actor', true), '') = 'on')
+    THEN
       FOR v_owner IN
         SELECT vs.user_id, coalesce(p.locale, 'nl-BE') AS owner_locale
         FROM public.venue_staff vs
@@ -164,6 +170,13 @@ BEGIN
           v_base_payload || v_rendered, 'email', now()
         );
       END IF;
+    ELSIF NEW.guest_email IS NOT NULL THEN
+      -- P14: de zaak annuleert een gastreservatie → mail naar het gast-e-mailadres
+      v_rendered := public.render_booking_notification('booking.cancelled', coalesce(NEW.guest_locale, 'nl-BE'), v_base_payload);
+      PERFORM public.enqueue_notification(
+        NULL, NEW.guest_email, NEW.venue_id, 'booking.cancelled',
+        v_base_payload || v_rendered || jsonb_build_object('guest', true), 'email', now()
+      );
     END IF;
     RETURN NEW;
   END IF;
@@ -197,6 +210,31 @@ BEGIN
         v_base_payload || v_rendered, 'in_app', NEW.start_at - interval '24 hours'
       );
     END IF;
+  ELSIF NEW.guest_email IS NOT NULL THEN
+    -- P14: statusmail voor gasten (bevestigd na goedkeuring, niet opgedaagd) + herinnering na goedkeuring
+    IF NEW.status IN ('confirmed', 'booked', 'reserved', 'no_show') THEN
+      v_template := CASE
+        WHEN NEW.status IN ('confirmed', 'booked', 'reserved') THEN 'booking.confirmed'
+        ELSE 'booking.' || NEW.status
+      END;
+      v_rendered := public.render_booking_notification(v_template, coalesce(NEW.guest_locale, 'nl-BE'), v_base_payload);
+      PERFORM public.enqueue_notification(
+        NULL, NEW.guest_email, NEW.venue_id, v_template,
+        v_base_payload || v_rendered || jsonb_build_object('guest', true), 'email', now()
+      );
+    END IF;
+
+    IF OLD.status = 'requested'
+       AND NEW.status IN ('confirmed', 'booked')
+       AND coalesce((v_settings ->> 'reminder_24h_enabled')::boolean, true)
+       AND NEW.start_at > now() + interval '24 hours'
+    THEN
+      v_rendered := public.render_booking_notification('booking.reminder_24h', coalesce(NEW.guest_locale, 'nl-BE'), v_base_payload);
+      PERFORM public.enqueue_notification(
+        NULL, NEW.guest_email, NEW.venue_id, 'booking.reminder_24h',
+        v_base_payload || v_rendered || jsonb_build_object('guest', true), 'email', NEW.start_at - interval '24 hours'
+      );
+    END IF;
   END IF;
 
   RETURN NEW;
```

## `render_order_notification`

```diff
--- vorige versie/render_order_notification.sql
+++ 0031/render_order_notification.sql
@@ -51,6 +51,13 @@ BEGIN
     WHEN 'order.completed' THEN
       v_subject := CASE WHEN v_en THEN format('Order #%s completed', v_code) ELSE format('Bestelling #%s afgerond', v_code) END;
       v_body := CASE WHEN v_en THEN format('Thank you for ordering at %s.', v_venue) ELSE format('Bedankt voor je bestelling bij %s.', v_venue) END;
+    WHEN 'order.no_show' THEN
+      -- P14: niet afgehaald → vooraf bestellen bij deze zaak staat 90 dagen uit voor dit e-mailadres
+      v_subject := CASE WHEN v_en THEN format('Order #%s was not picked up', v_code) ELSE format('Bestelling #%s niet afgehaald', v_code) END;
+      v_body := CASE
+        WHEN v_en THEN format('%s marked your order as not picked up. Ordering ahead at %s is paused for 90 days; ordering at the counter still works.', v_venue, v_venue)
+        ELSE format('%s heeft je bestelling als niet afgehaald aangeduid. Vooraf bestellen bij %s kan 90 dagen niet; aan de toog bestellen kan wel.', v_venue, v_venue)
+      END;
     WHEN 'order.rejected' THEN
       v_subject := CASE WHEN v_en THEN format('Order #%s was not accepted', v_code) ELSE format('Bestelling #%s niet aangenomen', v_code) END;
       v_body := CASE WHEN v_en THEN coalesce(p_payload ->> 'rejected_reason', 'Ask at the counter.') ELSE coalesce(p_payload ->> 'rejected_reason', 'Vraag het even aan de toog.') END;
```

## `notify_order_status_change`

```diff
--- vorige versie/notify_order_status_change.sql
+++ 0031/notify_order_status_change.sql
@@ -79,6 +79,16 @@ BEGIN
       NEW.customer_id, NULL, NEW.venue_id, 'order.' || NEW.status,
       v_payload || v_rendered, 'in_app', now()
     );
+  ELSIF NEW.guest_email IS NOT NULL
+        AND NEW.status IN ('accepted', 'making', 'ready', 'rejected', 'no_show')
+        AND coalesce(current_setting('primo.guest_actor', true), '') <> 'on'
+  THEN
+    -- P14: gastbestelling (geen account): statusmail naar het gast-e-mailadres
+    v_rendered := public.render_order_notification('order.' || NEW.status, coalesce(NEW.guest_locale, 'nl-BE'), v_payload);
+    PERFORM public.enqueue_notification(
+      NULL, NEW.guest_email, NEW.venue_id, 'order.' || NEW.status,
+      v_payload || v_rendered || jsonb_build_object('guest', true), 'email', now()
+    );
   END IF;
 
   RETURN NEW;
```

## `get_effective_ordering_settings`

```diff
--- vorige versie/get_effective_ordering_settings.sql
+++ 0031/get_effective_ordering_settings.sql
@@ -29,7 +29,10 @@ BEGIN
     'min_lead_min', 15,
     'max_per_slot', 8,
     'pause_until', NULL,
-    'code_expiry_min', 15
+    'code_expiry_min', 15,
+    -- P14: gasten mogen vooraf bestellen na een e-mailcode; de zaak kan dit uitzetten en een maximumbedrag kiezen
+    'guest_preorder_enabled', true,
+    'guest_preorder_max_cents', 5000
   );
 
   RETURN v_defaults || coalesce(v_saved, '{}'::jsonb);
```

## `save_venue_ordering_settings`

```diff
--- vorige versie/save_venue_ordering_settings.sql
+++ 0031/save_venue_ordering_settings.sql
@@ -13,6 +13,7 @@ DECLARE
   v_lead integer;
   v_cap integer;
   v_exp integer;
+  v_guest_max integer;
 BEGIN
   IF NOT public.is_venue_editor(p_venue_id) THEN
     RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
@@ -25,13 +26,20 @@ BEGIN
   v_lead := greatest(5, least(240, coalesce((p_ordering ->> 'min_lead_min')::integer, 15)));
   v_cap := greatest(1, least(100, coalesce((p_ordering ->> 'max_per_slot')::integer, 8)));
   v_exp := greatest(5, least(60, coalesce((p_ordering ->> 'code_expiry_min')::integer, 15)));
+  -- P14: maximumbedrag voor gastbestellingen vooraf tussen €5 en €500 (standaard €50)
+  v_guest_max := greatest(500, least(50000, coalesce((p_ordering ->> 'guest_preorder_max_cents')::integer, 5000)));
 
   v_merged := p_ordering || jsonb_build_object(
     'min_lead_min', v_lead,
     'max_per_slot', v_cap,
-    'code_expiry_min', v_exp
+    'code_expiry_min', v_exp,
+    'guest_preorder_max_cents', v_guest_max
   );
 
+  IF p_ordering ? 'guest_preorder_enabled' THEN
+    v_merged := v_merged || jsonb_build_object('guest_preorder_enabled', coalesce((p_ordering ->> 'guest_preorder_enabled')::boolean, true));
+  END IF;
+
   INSERT INTO public.venue_settings (venue_id, ordering)
   VALUES (p_venue_id, v_merged)
   ON CONFLICT (venue_id) DO UPDATE
@@ -45,7 +53,12 @@ BEGIN
     'save_venue_ordering_settings',
     'venue_settings',
     p_venue_id::text,
-    jsonb_build_object('preorder_enabled', v_merged -> 'preorder_enabled', 'max_per_slot', v_cap)
+    jsonb_build_object(
+      'preorder_enabled', v_merged -> 'preorder_enabled',
+      'max_per_slot', v_cap,
+      'guest_preorder_enabled', v_merged -> 'guest_preorder_enabled',
+      'guest_preorder_max_cents', v_guest_max
+    )
   );
   RETURN v_row;
 END;
```


## Mechanische audit (zelfde methode als FIX1)

Aantal voorkomens per functie, vorige versie → 0031 (afwijkingen vet).

| Functie | `is_venue_member` | `is_venue_owner` | `is_venue_owner_aal2` | `is_venue_editor` | `auth.uid()` | `booking_window_for` | `AGE_CONFIRMATION_REQUIRED` | `RAISE EXCEPTION` | `FOR UPDATE` | `SECURITY DEFINER` | `search_path` |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `create_booking` | 1 â†’ 1 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 1 â†’ 1 | 1 â†’ 1 | 0 â†’ 0 | **26 â†’ 28** | 1 â†’ 1 | 1 â†’ 1 | 1 â†’ 1 |
| `reschedule_booking` | 1 â†’ 1 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 1 â†’ 1 | 1 â†’ 1 | 0 â†’ 0 | **13 â†’ 14** | 1 â†’ 1 | 1 â†’ 1 | 1 â†’ 1 |
| `create_order` | 1 â†’ 1 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 1 â†’ 1 | 0 â†’ 0 | 1 â†’ 1 | **28 â†’ 31** | 5 â†’ 5 | 1 â†’ 1 | 1 â†’ 1 |
| `create_order_code` | 1 â†’ 1 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 1 â†’ 1 | 0 â†’ 0 | 1 â†’ 1 | **19 â†’ 20** | 0 â†’ 0 | 1 â†’ 1 | 1 â†’ 1 |
| `notify_booking_status_change` | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 1 â†’ 1 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 1 â†’ 1 | 1 â†’ 1 |
| `render_order_notification` | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 1 â†’ 1 |
| `notify_order_status_change` | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 1 â†’ 1 | 1 â†’ 1 |
| `get_effective_ordering_settings` | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 1 â†’ 1 | 1 â†’ 1 |
| `save_venue_ordering_settings` | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 1 â†’ 1 | 0 â†’ 0 | 0 â†’ 0 | 0 â†’ 0 | 2 â†’ 2 | 0 â†’ 0 | 1 â†’ 1 | 1 â†’ 1 |

**DROP-statements in 0031:**

- l. 48: `DROP CONSTRAINT IF EXISTS chk_bookings_guest_fields,`
- l. 57: `DROP CONSTRAINT IF EXISTS chk_orders_guest_fields,`
- l. 79: `ALTER TABLE public.order_codes ALTER COLUMN customer_id DROP NOT NULL;`
- l. 82: `ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS chk_orders_status;`
- l. 111: `EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', v_con.conname);`
- l. 184: `DROP POLICY IF EXISTS consents_select_own ON public.consents;`
- l. 189: `DROP POLICY IF EXISTS consents_select_venue_owner ON public.consents;`
- l. 513: `DROP FUNCTION IF EXISTS public.create_booking(`
- l. 1092: `DROP FUNCTION IF EXISTS public.reschedule_booking(uuid, timestamptz, timestamptz, uuid, uuid);`
- l. 1353: `DROP FUNCTION IF EXISTS public.create_order(uuid, jsonb, timestamptz, boolean, text, text, text, date, uuid, text, jsonb);`
- l. 1830: `DROP FUNCTION IF EXISTS public.create_order_code(uuid, jsonb, timestamptz, boolean, text, text);`
- l. 3707: `DROP TRIGGER IF EXISTS trg_orders_guest_no_show_block ON public.orders;`

Toelichting: alle autorisatie-hulpfuncties, `auth.uid()`, `booking_window_for`, `AGE_CONFIRMATION_REQUIRED`, `FOR UPDATE`, `SECURITY DEFINER` en `search_path` zijn ongewijzigd. Alleen `RAISE EXCEPTION` stijgt, telkens door nieuwe gastcontroles: `create_booking` +2 (GUEST_DETAILS_REQUIRED, Forbidden voor reeks/herhaling als gast), `reschedule_booking` +1 (TOKEN_INVALID), `create_order` +3 (GUEST_DETAILS_REQUIRED, GUEST_PICKUP_ONLY, PICKUP_TIME_REQUIRED), `create_order_code` +1 (GUEST_DETAILS_REQUIRED). De 4 `DROP FUNCTION`s verwijderen alleen de oude signatuur; dezelfde migratie maakt de functie opnieuw aan met 1 extra parameter (met standaardwaarde) en zet GRANT authenticated + REVOKE PUBLIC/anon. Geen data-DROPs.

