# PRIMO — Master specification

Version 1.0 · 2026-12-01 · Owner: Matei

This file is the single source of truth for building Primo. Every build prompt says which sections to read. When a prompt and this file disagree, this file wins; when this file is silent, ask instead of inventing.

---

## 0. How to use this file (for the coding agent)

- Build ONLY the phase the current prompt names. Never refactor or "improve" code outside that phase.
- Before writing code for a phase: re-read §1 (principles) and the sections the prompt lists.
- After each phase: run the tests, list what you changed, and list anything from this spec you could not do.
- UI copy is Dutch (nl-BE) first, English second, always through the translation files. Code, table and column names are English.
- All UI text lives in `i18n/nl.json` (source language, nl-BE) and `i18n/en.json` (§15). Never hard-code a string; reuse an existing key before adding one.
- Visual design lives in `design/looks/` (§14): `looks.json` holds the tokens of the 9 Looks, `reference/*.html` shows each Look as a finished 390×844 hub. Match them; do not invent a new visual style.

---


**Bedrading:** every interaction between owner, staff and customer is listed with its expected effect, maximum delay and test in docs/WIRING.md (machine-readable: seed/wiring.json). Build it from phase 03d on; a feature is not done until its wires pass.

## 1. Principles (apply to every phase)

1. **Multi-tenant, strict isolation.** Every tenant-owned row has `venue_id`. Supabase RLS on every table. A venue's staff only see their venue; a customer only sees their own data plus public pages.
2. **Config over code.** Sector differences (labels, default services, extra fields, status names) live in the category registry (§4). No `if (category === 'kapper')` in code. Behaviour is decided by the **business type** (§5), never by the category.
3. **One engine per concept.** One booking engine, one availability engine, one notification queue, one catalog. Types combine these building blocks; they do not duplicate them.
4. **Mobile first.** Customers arrive from a link or QR on their phone. Every customer flow must be usable one-handed on a 390px screen.
5. **No custom code from tenants.** Venue pages are JSON config rendered by one shared renderer. Sanitize all tenant text on the server.
6. **Money in cents.** Integers, EUR. Customer-facing prices include VAT; business-facing prices show "excl. btw" where relevant.
7. **Times in Europe/Brussels.** Store `timestamptz`; display in Europe/Brussels. Never fake-UTC.
8. **Every list paginated** (cursor, max 20). Every venue-scoped foreign key indexed.
9. **Notifications go through a queue** (`notify()`), never inside the request. Channels: email, web push (§16.4) and in-app chat (§16.2); WhatsApp deep links for the venue to send manually.
10. **Honest UI.** Concept images are labelled, unavailable features show "Binnenkort", nothing pretends to exist.
11. **Verified claims only.** `docs/OPEN_CHECKS.md` lists what is verified and what is still an assumption. UI copy, legal texts and marketing pages may only state section A items as facts; section B items stay behind a feature flag or a "Binnenkort" until checked.

---

## 2. Stack

Fixed decisions and their reasons: `docs/STACK_DECISIONS.md` (Antigravity, Supabase from scratch with RLS, TypeScript, Cloudflare, FormatJS, ECharts, server-rendered PDF).

- Frontend: React + Vite + TypeScript, explicit absolute path aliases.
- Backend: Supabase (Postgres, Auth with magic links, Storage, RLS, Edge Functions for server logic and the notify queue).
- Hosting: Cloudflare Pages. Public SEO pages prerendered (§12).
- Images: Supabase Storage, resized on upload to max 1600px WebP.
- Tests: Vitest for logic; one integration test per RLS-sensitive endpoint.

---

## 3. Shared core model

### 3.1 Accounts and roles
- `profiles` (id = auth.users.id, display_name, phone, birth_date, locale, created_at). Must be 18+ to own or staff a venue or an active starter profile; 16–17 may have a Primo Start Junior profile (§7.1b, showcase only).
- `venues` (id, slug, name, category_id, business_type, look_slug, accent_color, tagline, logo_url, cover_url, published_config, draft_config, address, postcode, city, lat, lng, google_place_id nullable, show_address bool default true, phone, whatsapp, email, timezone default 'Europe/Brussels', kbo_number, kbo_status, tone default 'normal', plan, status: draft|published|suspended, created_at)
- `venue_staff` (venue_id, user_id, role: owner|manager|staff|viewer, positions text[], display_name, on_duty bool, active)
- `follows` (venue_id, customer_id, joined_via_invite_id, created_at) — becomes `memberships` in §16.1
- `invites` (id, venue_id, token, label, join_count)
- `posts` (id, venue_id, type: update|offer, title, body, image_url, valid_until)
- `loyalty_programs`, `loyalty_cards` (unchanged from MVP)

### 3.2 Offerings (what a venue sells)
- `services` (id, venue_id, name, description, duration_min, buffer_min, price_cents, price_from bool, staff_ids[] nullable, resource_type nullable, location_mode: at_venue|at_customer|both, active, sort_order, extra_fields_schema jsonb)
- `products` (id, venue_id, name, description, image_url, category, base_price_cents, unit: piece|kg|l|pack, stock_mode: none|tracked, stock_qty, allergens[], age_restricted: none|16|18, allow_prerequest bool, active, sort_order)
- `product_variants` (id, product_id, name, price_delta_cents, stock_qty, active)
- `bundles` (id, venue_id, name, description, image_url, price_cents, active) + `bundle_items` (bundle_id, product_id, variant_id, service_id, quantity)
- `rental_items` (§5.7)

### 3.3 Resources and availability
- `opening_hours` (venue_id, weekday 0-6, opens, closes) + `closures` (venue_id, date_from, date_to, reason)
- `staff_availability` (venue_id, staff_id, weekday, start_time, end_time) + `staff_absences`
- `resources` (id, venue_id, kind: table|chair|cabin|lane|room|vehicle|equipment, name, capacity, active, rentable_to_starters bool default false)
- Availability engine: one function `available_slots(venue, offering, date_range, party_size, location?)` used by every type.

### 3.4 Bookings (one table, many kinds)
- `bookings` (id, venue_id, customer_id, kind: table|appointment|session|visit|ride|rental|model_slot, service_id, staff_id, resource_id, start_at, end_at, party_size, address_id nullable, recurrence_id nullable, source: hub|invite|staff|waitlist, notes, extra_fields jsonb, price_cents, status, cancelled_reason, created_at)
- Status flows per kind in §5. Overlap checks inside a transaction.
- `customer_addresses` (id, customer_id, label, street, number, postcode, city, lat, lng, access_notes)

### 3.5 Orders (shop)
- `orders` (id, venue_id, customer_id, fulfilment: pickup|delivery, slot_start, slot_end, address_id, total_cents, age_confirmed bool, status, notes)
- `order_items` (order_id, product_id, variant_id, bundle_id, quantity, unit_price_cents)

### 3.6 Notifications
- `notifications` (id, recipient_user_id or email, venue_id, template, payload jsonb, channel, status: queued|sent|failed, send_after)
- Templates in nl/en. Every status change that matters to the other side queues one.

### 3.7 Platform
- `categories`, `business_types`, `category_waitlist`, `venue_suggestions` (§4)
- `audit_log` (actor, venue_id, action, entity, entity_id, at) for status changes and mentor access.

### 3.8 Identity, login and account security
- **Customers:** passwordless only. Email magic link AND a 6-digit email code in the same mail (the code is needed when the app is installed as a PWA: on iPhone a link opens in Safari, not in the installed app). No passwords, no 2FA for customers.
- **Guests without login (P14, 16/18 Dec 2026):** customers never need an account to use a venue page, the menu/offer, hours, route, actions, reel, the demo, a scanned Primo-code (opens the page, never checks in by itself), a table/appointment booking (name + e-mail required, phone optional, no code, strict limits per e-mail, venue and IP hash) or the counter Bestelcode (no details). A pre-order needs a 6-digit e-mail code (no account, §16.7.18). Each guest booking/order gets a personal link `primoapp.org/reservatie/{token}` or `primoapp.org/bestelling/{token}` (128-bit random, only the hash is stored, valid until the booking/pickup time + 1 day, never beyond the 90-day retention) to view, change or cancel. An account (e-mail + code) is offered as a reward, never as a gate: stamps, tegoed (§5.11.1), chat, push, Mijn zaken, check-in, trust level, age-restricted offers. After login with a confirmed e-mail address the customer may link earlier guest bookings/orders with that same address (explicit tap; never by phone). Turnstile on guest forms after the pilots.
- **Where login lives:** inside the app itself, no separate website or host page. Routes in the same Vite app on Cloudflare Pages: `/login` (one screen: email → "Stuur mijn code" → 6-digit code field; same button for new and existing users, `signInWithOtp` with `shouldCreateUser: true`, so there is no separate confirmation email) and `/auth/callback` (handles the link, then returns the user to where they were via a `next` param limited to same-origin paths). Supabase settings: Site URL `https://primoapp.org`; Redirect URLs `https://primoapp.org/auth/callback` plus the Pages preview domain for testing only. Email template (Supabase → Auth → Email templates), Dutch, contains both the link and the code.
- **Venue owners:** same login + **TOTP 2FA (authenticator app) required** before: the customer card, exports, broadcasts, staff management, plan/billing. Enforce in RLS/RPCs with `auth.jwt()->>'aal' = 'aal2'`, not only in the UI. Ask to enrol at the first visit to any of these screens.
- **Staff:** login without 2FA allowed for the order queue, Bestelcode scan, bookings of today. No access to the customer card, exports or broadcasts unless role = owner and aal2.
- **One app, roles decide what you see (6 Dec 2026):** there is no separate staff app. Everyone uses the same Primo-knop / Studio; the menu only shows what the role allows. Roles in `venue_staff.role`: `owner` (everything; 2FA screens), `manager` (planning, dispatch, offer, posts, team schedule; no billing, plan, exports, staff management), `staff` (own work: today's bookings/orders/rides assigned to them or open to their position, Afrekenen, Bestelcode, own availability), `viewer` (read only). Per staff member optional `positions[]` (e.g. chauffeur, kapper, keuken) so open requests only go to the right people. The owner invites staff by e-mail or by a QR code shown on the owner's phone (single use, expires in 24 h). Every action records `staff_id` in `audit_log`.
- **Notifications for staff and owners:** web push on the installed PWA (Android; iPhone only when Primo is added to the home screen, iOS 16.4+), with a sound and vibration for new requests; the open app also plays a sound in real time. If a push is not acknowledged within the venue's response time, the owner gets an alert. No SMS in v1 (cost); e-mail only as a digest. Push is therefore needed before taxi/urgent mode goes live (§13 lists push as later: it moves forward with phase 22/23).
- **Platform admin (Matei):** aal2 on every admin route and RPC, no exceptions. 2FA on the Supabase, Cloudflare, domain registrar and email-provider accounts too.
- **Recovery:** Supabase has no recovery codes → prompt owners to enrol two factors (e.g. phone + backup device). Lost both: admin reset only after identity check (call to the venue's KBO-listed phone number), logged in `audit_log`.
- **Removing staff:** `venue_staff.active = false` takes effect immediately because every policy checks `active`; no waiting for the session to expire.
- **Bot protection:** Cloudflare Turnstile CAPTCHA on signup/login email requests; rate limit per email and IP (Supabase auth rate limits, tightened and tested).
- **Abuse protection beyond login (docs/SECURITY.md):** Supabase only rate-limits Auth, so every write RPC also calls `hit(key, max, window)` on `rate_counters` with the limits in SECURITY.md §3 (tips, waiting lists, table joins, code words, open order codes, uploads). Turnstile (Edge Function verification) on every public form: waiting list, Tip een zaak / klanttip, contest entry, contact, dream page go-live. New accounts are limited until their first check-in in a venue (no links, no tips, one contest entry). Links are not clickable in any customer-written text (chat, Leugendetector, own date questions, tips). Reported content is hidden at once until reviewed. Uploads re-encoded server-side (JPG/PNG/WebP only, no SVG/HTML). Admin emergency switches: close signups, freeze account or venue, disable links in messages. Cloudflare: Bot Fight Mode, security headers (HSTS, CSP), a rate-limiting rule on form paths, AI-crawler policy per SECURITY.md §7.
- **Email:** custom SMTP from day one, own sending domain (e.g. mail.primoapp.org) with SPF, DKIM and DMARC. Primo sends only transactional mail (login, order/booking confirmation, quote, account notices). Venue marketing goes via push/in-app (§16); email marketing only later and only with the consent register (§17.3).
- **Push:** `push_subscriptions` (id, user_id, endpoint, keys, user_agent, created_at, last_ok_at); delete a subscription on HTTP 404/410 from the push service; a user can switch off push per venue.
- **Profile self-service (/me):** edit name, language, birth date (once), notification settings per venue, active devices list with "Overal uitloggen", export my data, delete my account (§17.8).
- **Acceptance:** owner with aal1 is refused by the customer-card RPC when called directly; deactivated staff loses access on the next request; login code works inside an installed PWA on iPhone; 10 login requests for one email within a minute are throttled.

---

## 4. Category registry

Seed data: `seed/categories.csv` (exported from the "Primo categorieregister" sheet: Groep, Categorie, Type, Status, Hoofdfunctie, Levensmoment, Aandachtspunt, Primo Start, Slug, Look, Accent, Speltype, Skin, Spel 18+, Jouw zaak (nl), Pop-upstijl, Pop-up motief, Pop-up skin, Vooraf bestellen). "Vooraf bestellen" seeds the default pre-order mode (`categories.preorder_default`: on_timed | option_off | off | n/a; §16.7.18). Speltype/Skin/Spel 18+ are only used by §13.1 (Later); "Jouw zaak (nl)" fills `labels.your_venue` (§11.2.1).

- `business_types` (slug: horeca|appointment|capacity|shop|mobile|quote, name_nl, status: live|coming_soon)
- `categories` (id, slug, name_nl, name_en, group_nl, business_type, extra_capabilities[] (e.g. 'recurring','rental','delivery','prerequest'), status: live|coming_soon|later|excluded, pitch_nl, attention_nl, starter_allowed bool, regulated bool, tone: normal|sober, look_slug, accent_color, labels jsonb, default_services jsonb, default_products jsonb, extra_fields_schema jsonb, keywords[])
- Mapping of the sheet's "Type" text: first word = business_type; "+ terugkerend" → extra_capabilities 'recurring'; "+ verhuur" → 'rental'; "+ levering" → 'delivery'; a second type after "+" (e.g. "Winkel + Afspraak") → secondary type in extra_capabilities.
- `attention_nl` (the sheet's "Aandachtspunt") are short working notes, not verified legal facts. Add `attention_verified bool default false`; a category can only be set to `live` by admin after its attention note is checked (OPEN_CHECKS.md).
- `excluded` categories are never selectable; they exist so signup can refuse them with a clear message.
- `regulated` categories (zorg, boekhouder, rijschool, taxi, ceremonieel vervoer, ongediertebestrijding) require an extra licence/registration field before any booking or sale. Zorg stays not `starter_allowed`; the others may have a Droompagina (§7.10) but cannot reach phase active without the licence number.
- `tone = sober` (funeral director, stone mason): hides primeurs, offers, stamp cards and playful copy for that venue.
- Customer-facing category filters show only categories with ≥1 published venue. Business signup shows all non-excluded categories; coming_soon/later → waitlist form.
- `category_waitlist` (id, category_id, business_name, contact_name, email, phone, city, is_starter bool, created_at)
- `venue_suggestions` ("Tip een zaak"): (id, business_name, category_id, city, contact, suggested_by_email, created_at)

---

## 5. The six business types

Each type section lists: who, building blocks used, data additions, venue screens, customer screens, statuses, options, rules, acceptance tests.

### 5.0 Reserveren in de app: één ervaring voor alle soorten (4 Dec 2026)
The booking kinds of §3.4 and §5.1–5.7 share one customer experience. Reference: café demo, Primo-knop › Doen › Reserveren and "Zo reserveren andere zaken op Primo" (e2e R1–R5, tests/games/demo-booking.spec.ts).

- **Kinds a venue can offer** (owner toggles in *Reserveren instellen*): tafel; groep of feest (request, owner approves); plaatsen voor een evenement of quizploeg; huren (items × quantity, pickup and return date); afspraak (service → staff or "eerste vrije" → day → time, optional duo appointment and recurrence every 2/4/6 weeks); les of sessie (sessions of the day with free places, beurtenkaart or pay on site); aan huis (postcode first, only route days of that area are selectable, part of day, recurrence); meerdere dagen (start date + number of nights, pets or persons, wishes); plaatsbezoek en offerte (description, photos, visit moment; request, owner approves).
- **Kind bar** at the top of Reserveren with only the kinds the venue offers.
- **Day picker:** a strip of the next 14 days, closed days disabled, a dot per day for availability (veel plaats / druk / bijna vol) with a legend.
- **Booking window, for every category and every booking kind (owner setting):** 14 / 30 / 90 / 180 / 365 days ahead, plus a minimum lead time (e.g. "ten vroegste morgen", "minstens 2 uur vooraf"). One venue-wide window in *Reserveren instellen*, with an optional override per kind (tafel, groep of feest, evenement, huren, afspraak, sessie, aan huis, meerdaags, offerte-bezoek, modelplek). No category is limited to a short window. Defaults (the owner can always change them): tafel 30, groep of feest 365, evenement 180, afspraak 60, sessie 90, aan huis 90, huren 180, meerdaags 365, offerte-bezoek 60, modelplek 60. Stored as `venue_booking_windows` (venue_id, kind nullable = venue default, max_days_ahead, min_lead_minutes); `available_slots()` and `day_availability()` respect it server-side, so a slot outside the window can never be booked, also not via the API.
- **"Kies een datum" (month view):** shown after the strip whenever the window is longer than 14 days. Opens a month calendar (Monday first, nl-BE), with month arrows limited to the window, the same availability dots, closed days and closures greyed out, and quick chips for the next weekends ("Za 27 dec", "Za 3 jan"). Picking a day returns to the slot list for that day. Availability for the visible month is fetched in one call (`day_availability(venue_id, kind, from, to)`), never per day. The same month view is used by every kind (for huren and meerdaags it picks a start and end date).
- **Time picker:** slots grouped by part of day (lunch/avond, voormiddag/namiddag/avond), each slot shows *laatste plek* or *vol*; past slots today show *voorbij* and are disabled (lead time from the owner setting); a full slot or session offers the waitlist instead of failing; "Geef me de eerste vrije plek" picks the first free slot for the chosen service and staff.
- **Details:** party size or number of places within the kind's min–max, place preference (binnen, terras, aan de toog), wishes as chips, an optional note (allergie, rolstoel, verrassing).
- **After booking:** a confirmation with *Zet in mijn agenda* (.ics) and **Mijn reservaties**: every booking with its status (bevestigd, aanvraag, wachtlijst), *Verzetten* (reopens the flow with the same choices, the old slot is freed when the new one is saved) and *Annuleren* (free until the owner's window, the venue gets a notification).
- **Guest booking (P14):** without login the same flow ends with "Jouw gegevens" (name, e-mail, optional phone, separate news consent default off); the confirmation mail has the .ics and the personal link; the reminder the day before goes to the same address. Rescheduling and cancelling use the personal link, with the same rules as for members.
- **Owner:** agenda shows each booking with its summary, *Goedkeuren* for requests, *Wachtlijst* pill; *Reserveren instellen*: kinds, how far ahead, latest moment, free cancellation window (2/24/48 h), automatic or manual confirmation, max per time slot, waitlist on/off, reminder the day before, after 2 no-shows only via the counter.
- **Acceptance:** a full or past slot can never be booked; a request kind is never shown as confirmed before the owner approves; verzetten never leaves two bookings; postcode outside the area offers the waitlist, not a booking.

### 5.1 Horeca (café, bar, restaurant, pizzeria, ijssalon…)
- **Building blocks:** resources(kind=table), bookings(kind=table), products (menu), orders (pickup), posts, loyalty, launches (§6).
- **Options (venue toggles):** table reservations on/off; max party size; booking window (§5.0: 14–365 days, override per kind); slot length per party size; deposit later; "order & collect" on/off with pickup slots and lead time; menu as live catalog (replaces static menu block); allergens shown per dish; age confirmation for alcohol orders; "veilig naar huis" partner link (taxi, §9).
- **Venue screens:** today's reservations by time, table plan (simple list of tables with capacity), order queue (new → preparing → ready), menu editor, primeurs.
- **Customer screens:** reserve (date → party size → time → confirm), order (menu → cart → pickup slot → confirm), my reservations/orders.
- **Statuses:** table: requested → confirmed → seated → done | no_show | cancelled. Order: placed → accepted → preparing → ready → picked_up | rejected | cancelled.
- **Rules:** reject times outside opening hours, in the past, or not on the slot grid; capacity = sum of free tables fitting party size.
- **Acceptance:** booking at 03:00 rejected; two overlapping bookings for the only 4-seat table → second rejected; alcohol order without age confirmation rejected.

### 5.2 Afspraak / Appointment (kapper, schoonheid, pedicure, massage, tattoo, garage, fotograaf…)
- **Building blocks:** services (duration, buffer), staff_availability, resources(chair|cabin), bookings(kind=appointment), loyalty.
- **Options:** choose staff or "eerste beschikbare"; buffer time per service; series/packages (e.g. 6 ontharingsbeurten) as bundles of services; extra fields per category (e.g. haarlengte, nummerplaat); reminder 24h before; cancellation window (e.g. no free cancel <24h, shown as text — no fees yet); no-show counter per customer visible to venue; before/after photo portfolio; online booking only for returning customers (toggle); location_mode at_customer for services done at home (uses §5.5 rules).
- **Venue screens:** day/week agenda per staff, quick add booking, check-in, mark no-show, service editor, staff hours/absences.
- **Customer screens:** service → staff (optional) → slot → extra fields → confirm; reschedule/cancel within window.
- **Statuses:** booked → checked_in → done | no_show | cancelled (by customer|venue).
- **Acceptance:** no double booking per staff and per resource; buffer respected; booking for non-existent service rejected; series decrements remaining sessions.

### 5.3 Capaciteit / Capacity (sauna, wellness, car wash, yoga, workshops, feestzaal, dierenpension…)
- **Building blocks:** `sessions` (id, venue_id, service_id, resource_id nullable, start_at, end_at, capacity, booked_count, price_cents, status: open|full|cancelled) or recurring session templates; bookings(kind=session) with party_size.
- **Options:** fixed time slots (car wash every 20 min per lane) or scheduled sessions (yoga Tue 19:00); capacity per slot or per resource; group size min/max per booking; prepaid punch cards (beurtenkaart) via `credit_packs` (id, venue_id, name, credits, price_cents, valid_days) + `customer_credits`; subscription marker (unlimited per month) — payment later, tracked manually now; waitlist per full session (auto-offer freed place); per-night capacity for pensions (start/end dates); date-based availability for venues/halls (one booking per date + quote, uses §5.6).
- **Venue screens:** sessions calendar with fill rate, attendee list, check-in, create session series.
- **Customer screens:** pick date → see sessions with free places → book N places → confirm; my credits.
- **Statuses:** booking: reserved → checked_in → done | no_show | cancelled; session: open → full → done | cancelled (cancelling notifies all attendees).
- **Booking & overlap decision:**
  - Instructor (`staff_id`) and room (`resource_id`) live on the `sessions` row.
  - Attendee bookings use `kind = 'session'` with `staff_id = NULL` (summed `party_size` enforced transactionally up to capacity).
  - Every shared-seat kind (events, quiz seats) uses `kind = 'session'`, so `excl_bookings_resource_overlap` and `excl_bookings_staff_overlap` stay unchanged.
- **Acceptance:** booking above remaining capacity rejected in a transaction; freed place offered to first waitlisted customer; credit decremented exactly once on check-in.

### 5.4 Winkel / Shop (algemene winkel, bakker, slager, bloemist, exotische winkel, wijn, drankhandel, bandenzaak, mazout…)
- **First target of the go-to-market campaign: the algemene winkel** (status Live; §9 for its product kinds and supplement rules). Build and test phase 06 with an algemene winkel first: featured products (*in de kijker*, max. 5 per week suggested, shown in the reel, portal and Ontdek je buurt), promotions (§6.1), "hou er een voor mij opzij" = a prerequest without deadline on an existing product with the stock count, and the message "Je {product} ligt klaar". Quick demo (§10.1) uses `seed/demo_templates.json` → `categories.algemene-winkel`.
- **Building blocks:** products, variants, bundles, orders, launches + prerequests (§6), stock.
- **Options:** pickup with time slots and lead time (e.g. order before 16:00 for next day); delivery with postcode list, minimum order, delivery fee, delivery days (e.g. mazout: Tuesday Turnhout-Noord); quantity units (kg, liters — mazout orders in liters with min 500 l); stock tracking on/off per product; "op bestelling" products (no stock, longer lead time); allergens and age restriction per product; gift message field; bundle builder (gift baskets); bulk/feestpakket bundles; secondary type appointment (bandenzaak: tyres + fitting appointment in one flow) when category has it.
- **Venue screens:** orders by pickup/delivery day, packing list totals per product for a day, delivery round grouped by postcode (§5.5 route view), catalog editor with drag-sort, stock alerts.
- **Customer screens:** catalog with categories and search → product (variants) → cart → pickup or delivery → slot/day → age confirmation if needed → confirm; reorder previous order in one tap.
- **Statuses:** placed → accepted → ready (pickup) / out_for_delivery → completed | rejected | cancelled.
- **Acceptance:** order below delivery minimum rejected; out-of-stock variant not orderable when stock tracked; 18+ product requires explicit age checkbox (not pre-checked); packing list sums equal order lines.

### 5.4.1 Bestelcode (scan-to-order at the counter) — shop and horeca
- **What:** the customer fills a basket in Primo, taps "Toon bestelcode" and shows a QR + 4-digit code at the counter. Staff scan it in the venue app (shared scanner §16.7.19) and see the full order as a ticket. Optional: "Ik kom om {time}" turns it into a pickup pre-order. Who may pre-order, the per-category defaults, "Ik ben er" and all anti-abuse limits: §16.7.18.
- **Data:** `order_codes` (id, venue_id, basket_id → orders row with status `draft`, token_hash, short_code char(4), expires_at, claimed_at, claimed_by staff_id). Unique (venue_id, short_code) among non-expired rows.
- **Token:** the QR holds only `https://primoapp.org/c/{token}` — a random 128-bit token, stored hashed. Never the order content. Expires after 15 min (setting), single use. Short code is the fallback, valid only within the same venue.
- **Prices:** frozen when the code is created; if a price or stock changed before the scan, the ticket shows the difference and staff confirm.
- **Venue flow:** "Scan" button (camera, JS QR library — do not rely on the browser BarcodeDetector, missing on iOS Safari) or "Code intikken" → ticket (items, notes, stamgast badge, 18+ flag) → Accepteren / Aanpassen (remove item → customer notified) / Weigeren. Accepted → normal order queue (§5.4 statuses). Stamp added via engine command `order.completed`.
- **Pre-order with arrival time:** default from the category (§16.7.18; café/bar off). Venue settings `preorder_enabled`, `min_lead_min` (default 15), `max_per_slot` (per 15 min, default 8), `pause_until` ("Pauze" button: 30/60 min / rest of day). Full or paused → customer sees "Vooraf bestellen even niet mogelijk", scan at the counter still works.
- **Payment:** at the counter (online payment is §13 Later).
- **i18n:** namespace `orderCode`.
- **Toog zonder internet:** when the counter phone is offline, the scan screen says so and switches to offline mode: the customer's screen keeps showing the code and the full order (cached when it was made), staff type the 4 digits, check the items with the customer and tap "Accepteren (offline)". The acceptance is queued on the counter phone and sent when the network is back; stamps and visits are added then. A code that turns out to be invalid or already used on sync is shown to the owner as "Te controleren", never silently dropped.
- **Acceptance:** expired or reused token refused with a clear message; a code from venue A cannot be claimed in venue B (RLS + check); a scan creates exactly one order even if scanned twice in a row (idempotent on token); slot cap and pause enforced server-side in the RPC, not only in the UI; works on an older Android and on iPhone Safari; with the counter phone offline an order can still be accepted on the 4 digits and syncs within 1 minute after the network is back.

### 5.5 Aan huis / Mobile (ambulante kapper, pedicure aan huis, raamwasser, tuinonderhoud, mobiele detailing, schoorsteenveger, hondenuitlaat…)
- **Building blocks:** services(location_mode=at_customer), customer_addresses, bookings(kind=visit), `service_areas`, recurrence.
- **Data:** `service_areas` (venue_id, postcode, travel_min_from_base, surcharge_cents, active); `recurrences` (id, venue_id, customer_id, service_id, address_id, interval_weeks, preferred_weekdays[], preferred_part: morning|afternoon|evening|any, next_due_date, active); `route_days` (venue_id, date, postcodes[]).
- **Options:** service area by postcode list (and optional max km); travel time buffer between visits (from area table); travel surcharge per area; recurring visits every N weeks (raamwasser 6, tuin 2, hondenuitlaat 1/day); "ronde per buurt": venue assigns postcodes to weekdays, recurring visits are auto-proposed on the matching route day; customer not home option ("sleutel/toegang" notes, presence not required for window cleaning); weather reschedule (bulk move a route day + notify); first visit via quote (§5.6) when category requires it.
- **Venue screens:** route view per day (ordered list by postcode, map link per address, total travel estimate), recurring customers list with next due date, area editor.
- **Customer screens:** enter postcode first → if outside area show "Buiten werkgebied" + waitlist; choose service → slot (only route days if venue uses them) → address + access notes → confirm; manage subscription (pause, change interval).
- **Statuses:** visit: proposed (from recurrence) → confirmed → on_the_way → done | skipped | cancelled.
- **Acceptance:** postcode outside area cannot book; two visits respect travel buffer; recurrence generates exactly one next visit after completion; bulk reschedule notifies each affected customer once.

### 5.6 Aanvraag + offerte / Quote (schoonmaak, elektricien, schilder, klusjesman, dakwerker, verhuis, DJ, traiteur, feestzaal, begrafenisondernemer…)
- **Data:** `job_requests` (id, venue_id, customer_id, title, description, photos[], address_id, preferred_from, preferred_to, budget_hint, extra_fields jsonb, status); `quotes` (id, request_id, venue_id, lines jsonb [{label, qty, unit, unit_price_cents, vat_rate}], subtotal_cents, vat_cents, total_cents, valid_until, notes, status); `jobs` (id, quote_id, venue_id, scheduled_start, scheduled_end, status).
- **Options:** request form with category extra fields (e.g. m² ramen, aantal kamers, type werk); up to 8 photos; site visit booking before quote (uses appointment engine); quote builder with line items, VAT rate per line (6/21%) and validity; quote templates per venue; accept/decline by customer with one tap (no account needed: signed magic link); deposit marker (manual for now); convert accepted quote into job with date(s); after job: optional recurring contract (schoonmaak every 2 weeks → §5.5 recurrence); sober tone for funeral category (§4).
- **Venue screens:** request inbox (new / quoted / accepted / scheduled / done), quote editor, job calendar.
- **Customer screens:** describe job → photos → address → preferred period → send; view quote → accept/decline; job status.
- **Statuses:** request: new → viewed → quoted → accepted | declined | expired; job: scheduled → in_progress → done | cancelled.
- **Rules:** quotes are informative documents, not legal invoices; invoices stay in the venue's accounting tool (Peppol). Show "Offerte, geen factuur".
- **Acceptance:** expired quote cannot be accepted; accept link works once; VAT totals add up per line.

### 5.7 Cross-type capability: Verhuur / Rental (drankhandel, feestmateriaal, aanhangwagens)
- **Data:** `rental_items` (id, venue_id, name, description, image_url, quantity_total, price_per_day_cents, deposit_cents, requires_return_check bool, active); bookings(kind=rental) with `rental_lines` (booking_id, rental_item_id, quantity, pickup_at, return_at); `return_checks` (booking_id, items_ok bool, damage_notes, empties_returned jsonb, unopened_returned jsonb, settlement_cents).
- **Options:** availability by quantity over a date range; pickup or delivery; deposit shown (paid on site for now); empties (leeggoed) and unopened goods returned and settled after the event; bundle rental with products (feestpakket: tap + glazen + vaten).
- **Acceptance:** renting more units than free over overlapping dates rejected; return check closes booking and computes settlement.

---

### 5.8 Aanbod uit sjablonen (6 Dec 2026)
Three layers, so every venue has a finished offer from minute one, and the offer is still the owner's own.
1. **Category template** (Primo): `seed/category_templates.json` → `categories.default_services`, `categories.extra_fields_schema`. Per business type a base flow and base questions (`bases`), per category 2–5 starter services with `price_mode` (fixed | from | per_unit | per_hour | quote | free), `unit_nl`, `duration_min`, `questions`, `photos_max` and a default `pay_moment`. Templates never contain prices.
2. **Venue offer** (owner, in onboarding "Wat bied je aan?"): tick the starter services, set own price and duration, rename, add own services, reorder, hide. Stored as `services` (§3.2) with `template_key` nullable (null = own service). Editing a template later never overwrites a venue's services.
3. **Customer request**: the customer only sees the venue's own offer, answers that service's questions (base + category + service, merged in that order, duplicates by `key` removed), adds photos when asked, and always has **"Iets anders"** (free description + photos, flow of the business type).
- Template learning: an admin report lists services that many venues of one category add themselves, as candidates for the template. Nothing changes automatically.
- **Urgent mode** (`urgent_mode: true`, e.g. taxi "Nu een rit"; owner can switch it on for any category): a **"Nu nodig"** button on the hub. Flow: situation → location → the price or price estimate shown **before** confirming (set by the venue; surcharges only if the venue has them) → customer confirms → owner gets a loud notification with accept + ETA → statuses: aangevraagd → aanvaard (ETA) → onderweg → ter plaatse → betaald. Not accepted within the venue's response time (default 10 min) → the customer is told so and can try another venue; no silent waiting. Only shown while the venue marks itself "Nu beschikbaar".

### 5.9 Betalen (6 Dec 2026) — as close to the moment as possible
**Model: platform, never marketplace.** Every venue is the seller and is paid straight into its own payment account; Primo never holds customer money. Provider: Mollie Connect for Platforms (Bancontact, Wero / Bancontact Pay, cards, Apple Pay, Google Pay); Stripe Connect as alternative. Optional Primo application fee per payment (default 0; owner decision, OPEN_CHECKS 15). Every payment method is optional per venue; "betalen ter plaatse" and cash always remain possible. Primo never stores card data.

**Pay moments** (`pay_moment`, default from the template, venue can change per service):
| Moment | Use | How |
|---|---|---|
| `prepay_online` | products, series, workshops | checkout at order/booking |
| `deposit` / `deposit_on_accept` | no-show protection, custom work, quotes | % or fixed amount at booking or when accepting the quote; the rest at the end |
| `at_counter`, `at_pickup`, `on_site` | horeca, shops, salons | the venue's own terminal, or **Afrekenen** below |
| `on_the_spot` | taxi, window washer, craftsmen at the door | **Afrekenen** below, right after the job |
| `after_job_link` | regular rounds, bookkeeper | payment request with due date and one reminder |

**Afrekenen (the core: paid on the spot, no app for the customer):** in the owner's job or booking, one button "Afrekenen". The amount is prefilled from the service (+ surcharges, + extra lines the owner adds, − deposit already paid). Three ways, shown together:
1. **QR on the owner's phone**: the customer scans with their phone camera or bank app → Mollie payment page with Bancontact, Wero, Apple Pay, Google Pay, card. Works in the PWA, no extra app.
2. **Link by SMS/WhatsApp/e-mail** to the customer's number from the request.
3. **Tap to Pay** (card or phone against the owner's phone): via the Mollie app on the owner's phone (iPhone or Android with NFC) — Primo shows the amount and a "Geopend in Mollie" handoff; the payment is matched back by reference. Native in-app Tap to Pay only when Primo has native apps (§13).
The screen updates live to **Betaald ✓** (webhook), the booking/job moves to `paid`, the customer gets a receipt by e-mail/in Primo, the owner sees it in the day overview. Fallbacks: "Contant betaald" and "Overschrijving" (EPC QR with the amount and reference) mark the job paid by hand.

**Rules:** amounts in cents; payment status only from the provider webhook, never from the browser; idempotent webhooks; refunds only by the venue from its own Primo screen (goes to the provider); every payment and refund in `audit_log`; Primo invoices only its own subscription and fee, never the venue's work (the venue's own invoicing stays the venue's; export CSV per month).
**Data:** `payment_accounts` (venue_id, provider, provider_account_id, status, methods[]), `payments` (id, venue_id, booking_id/order_id/quote_id nullable, kind: prepay|deposit|final|request, amount_cents, currency, provider_payment_id, method, status: open|pending|paid|failed|expired|refunded|partially_refunded, application_fee_cents, created_at, paid_at), `payment_requests` (payment_id, channel, sent_to_masked, expires_at, reminded_at).
**Acceptance:** taxi flow from "Nu een rit" to "Betaald ✓" on a test account in under 2 minutes of user time; a QR payment shows Betaald on the owner's phone within 5 s of the webhook; a deposit is subtracted in Afrekenen; a webhook delivered twice creates one payment; a non-member cannot read a venue's payments; the customer never needs a Primo account to pay.

### 5.10 Ritten / Taxi en vervoer (6 Dec 2026)
Categories: taxi, ceremonieel vervoer (template base `Rit` in seed/category_templates.json). Status stays coming_soon until OPEN_CHECKS "tussenpersoon" is cleared: under the Flemish taxi decree (29 March 2019) a *tussenpersoon* is anyone who, for payment, mediates in offering these rides, promotes them, or offers a service through which operators and customers find each other — Primo may fall under it. Only venues with an IBP licence number (`regulated`) can take rides; drivers need a valid bestuurderspas (stored as expiry date only, no copy of the card).
- **Most rides are booked ahead** (airport, hospital, weekly rides, going out): kind=ride with pickup, destination, datetime, passengers, luggage, needs (kinderzitje, rolstoel, hond, busje), phone. Booking window from §5.0 (default ride 90 days). Airport rides: flight number, so the driver sees delays.
- **"Nu een rit"** (urgent mode §5.8): only while at least one driver of the venue is *op dienst*. Price estimate (instaptarief + per km × route distance, or the venue's fixed price list) shown before confirming; the final price is set by the driver at Afrekenen.
- **Dispatch (venue setting):** (a) *eigenaar wijst toe* — requests go to the owner/dispatcher, who assigns a driver; (b) *eerste die aanvaardt* — every on-duty driver gets the request, the first to accept gets it, the others see "al aanvaard"; (c) *beurtrol* — the next on-duty driver in turn gets it for 60 s, then the next. Not accepted within the venue's response time → customer is told, owner gets an alert.
- **Statuses:** aangevraagd → aanvaard (driver, car, ETA) → onderweg → aangekomen → rit bezig → afgerond → betaald | geannuleerd | niet komen opdagen. The customer sees driver first name, car colour/brand and plate, live ETA text (no live map in v1).
- **Driver screen** (staff role, phone-first): Op dienst aan/uit, Open aanvragen, Mijn ritten vandaag, one big button per status step, navigation link (opens the phone's maps app), Afrekenen (§5.9) into the **venue's** payment account, call/SMS the customer via a link.
- **Owner/dispatcher screen:** live board of all rides of today by status and driver, drivers on duty, reassign, fixed price list (luchthavens), tariffs, response time.
- **Acceptance:** with mode (b), two drivers on duty, both see the request, the first accept wins and the second gets "al aanvaard" within 2 s; a driver never sees another venue's rides; a driver cannot open the customer card, exports or settings; "Nu een rit" is hidden when nobody is on duty.

### 5.11 Tegoed (prepaid balance per venue) (6 Dec 2026)
A customer loads money on **one venue** and spends it there (café first; any venue can switch it on). Part of phase 22, needs §5.9 payments.
- **Closed loop only:** a tegoed is valid at the venue that issued it, never at another venue, never transferable between customers or venues, never paid out as cash except a refund by that venue. Primo never holds the money: a top-up is a normal payment (§5.9) into **the venue's** payment account; Primo only keeps the ledger. (Reason: a balance usable across venues would be e-money and needs a licence.)
- **Top up:** on the venue hub "Tegoed opladen" → amounts set by the venue (default €20 / €50 / €100) → pay (Bancontact, Wero, card, Apple/Google Pay) → balance visible in the customer's Primo for that venue. Optional **bonus** per amount set by the venue ("Laad €50, krijg €55"); bonus is stored as a separate line (`kind=bonus`) and is spent last.
- **Spend at the bar:** the customer opens "Betaal met tegoed" → a short-lived QR (60 s, single use, signed). Staff scans with the Primo scanner (§3b), enters or takes over the amount (from a Bestelcode order §5.4.1 when there is one), the customer sees the amount on their phone and the balance goes down; both see "Afgeboekt ✓". Not enough balance → the rest via Afrekenen (§5.9) or at the counter. Works for the whole order or a part of it.
- **Cash register:** Primo does not replace the venue's own (registered) cash system. Every spend shows a line "Betaald met tegoed — €x" that the staff records in their own register as payment method; the day overview lists all top-ups and spends for the venue's bookkeeping (CSV export).
- **Owner settings:** on/off; amounts; bonus per amount; minimum and maximum balance per customer (default max €250); validity (OPEN_CHECKS, default 2 years after the last top-up); who may spend (owner, manager, staff).
- **Customer rights:** balance and full history in /me per venue; the venue can refund the remaining balance (as a refund of the original payments, newest first); when a venue stops or closes, customers are notified and the venue must offer a refund before the venue page can be deleted.
- **Rules:** the balance is the sum of an append-only ledger, never a stored number that can be overwritten; every spend is an RPC with a row lock on the customer's venue balance (no double spend from two scans); spends and refunds in `audit_log` with staff_id; amounts in cents.
- **Data:** `wallet_entries` (id, venue_id, customer_id, kind: topup|bonus|spend|refund|expiry|correction, amount_cents (+/-), payment_id nullable, staff_id nullable, order_id nullable, created_at). View `wallet_balances` (venue_id, customer_id, balance_cents, bonus_cents, last_topup_at). `wallet_settings` (venue_id, enabled, amounts_cents[], bonus jsonb, min_cents, max_cents, validity_months, spend_roles[]).
- **Acceptance:** two staff scanning the same QR at the same time → one spend; a QR older than 60 s is refused; a customer of venue A cannot spend at venue B; balance = sum of entries after 1 000 random top-ups and spends; a refund never exceeds the paid (non-bonus) balance; staff without the spend role cannot spend.

#### 5.11.1 Fraude en witwassen bij tegoed (15 Dec 2026)
Goal: money comes in traceably, goes out only the way it came in, and nobody can turn a tegoed into a payment channel.
- **Hard limits (platform, not changeable by a venue):** top-ups per customer per venue **max €500 per calendar month** (Europe/Brussels); max balance per customer per venue default €250, a venue may raise it up to €500, never higher; max 3 top-ups per customer per venue per day. Values in `platform_settings`; the RPC enforces them, never only the UI. Platform alert when one customer tops up more than €1 000 in a month across all venues.
- **Money in:** only via §5.9 online payment (Bancontact, card, Wero, Apple/Google Pay). **No cash top-ups** (decision 15 Dec 2026). Only verified accounts (confirmed e-mail) can top up.
- **Money out:** a refund only to the original payment(s), newest first, never in cash, never to another account or IBAN; bonus is never refunded; never paid out as change; never transferable between customers or venues.
- **Roles:** refunds and corrections only by the owner with 2FA (aal2) and a mandatory reason; staff cannot top up or spend on their own customer account at their own venue (`venue_staff.user_id` = customer → refused); every spend/refund/correction in `audit_log` with staff_id.
- **Signals (admin screen "Tegoed-signalen", no automatic blame, no automatic contact with the customer):** top-up followed by a refund within 7 days; ≥ 3 customer accounts topping up the same venue with the same payment fingerprint (card/IBAN hash from the provider) or the same device within 30 days; top-ups by accounts that are staff of that venue; repeated top-ups at the maximum amount; total open balance of a venue above a platform threshold (default €5 000). A chargeback freezes that customer's balance at that venue until the admin releases it.
- **Data:** `wallet_signals` (id, venue_id, customer_id nullable, kind, details jsonb, created_at, status open|reviewed|dismissed, reviewed_by). Payment fingerprints stored only as hashes from the provider, never card numbers (§17).
- **Acceptance:** a 4th top-up on the same day is refused; a top-up that would bring the month above €500 is refused with the remaining amount shown; a venue cannot set a max balance above €500; a staff member cannot top up their own account at their own venue; a refund to any destination other than the original payment is impossible via the API; a top-up followed by a refund within 7 days creates exactly one signal; a chargeback freezes the balance.

### 5.12 Van de boer (hoevewinkel, fruitteler, pluktuin, hoeve-ijs, zuivel, groentepakket, hoeveslagerij, imker) (7 Dec 2026)
Group "Van de boer" in seed/categories.csv (8 categories, status Binnenkort), template base `Van de boer` in seed/category_templates.json. Business type mostly Winkel (§5.4), pluktuin is Capaciteit (§5.3). Farmers sell straight to the customer; customers want to buy from the farmer and see what is new. Everything below is built on existing blocks (products, pre-orders §6, launches, posts, capacity sessions, recurring orders, payments §5.9).
- **Oogstkalender (what is ripe):** the farmer ticks per product *nu*, *binnenkort (± week)*, *gedaan voor dit seizoen*. The hub shows "Nu vers" on top and "Binnenkort" below; a customer can tap **"Laat me weten"** on a binnenkort product → one push/in-app notice when the farmer switches it to *nu* (uses launches §6; never more than one notice per product per season).
- **"Vers geoogst" post:** one tap with a photo ("Aardbeien vers geplukt, 40 kistjes") goes to followers; it is a launch (§6) with the stock attached.
- **Stock per lot:** a product can have a limited quantity for a day ("nog 12 kistjes"); reservations count down live; at 0 the button becomes "Uitverkocht vandaag" with "Laat me weten bij de volgende pluk".
- **Afhaalmomenten:** time windows at the farm (e.g. vr 16–19 u, za 9–12 u) with a max number of pickups per window; optional afhaalpunten elsewhere (a café or shop that is also on Primo, by agreement).
- **Automaat (24/7 vending):** optional block with location, opening hours, what is in it now and "laatst aangevuld" (farmer taps *aangevuld* and ticks products; empty products shown as *op*). Payment stays at the machine; Primo only informs.
- **Plukmomenten (pluktuin):** capacity sessions (§5.3) with places, price per person and/or per kg weighed on site, weather note; a session can be cancelled by the farmer with one tap ("te nat") and everyone booked gets a notice.
- **Abonnement (groentepakket, eieren, melk):** a recurring order every week or 2 weeks with size, afhaalpunt and "liever niet"; the customer can **pauzeren** (holiday) or skip a week until the farmer's cutoff (default 48 h before pickup); payment per period via §5.9 or at pickup.
- **Route naar de boerderij:** address, a map link, parking and "erf op eigen risico, honden aan de leiband" text set by the farmer; opening hours of the hofverkoop separate from the automaat.
- **Food safety:** each farm category requires the FAVV number (registratie or toelating, field like the licence number of `regulated` categories) before selling; raw milk always shows the legal warning "Rauwe melk: koken vóór gebruik"; meat and dairy pickups show "koel bewaren". Primo does not check the number with FAVV in v1; the admin sees farms without a number.
- **Acceptance:** a binnenkort product switched to nu sends exactly one notice to everyone who tapped "Laat me weten"; a lot of 12 cannot be reserved 13 times (two customers at once); pausing an abonnement after the cutoff is refused with the cutoff time shown; a farm without FAVV number cannot publish products for sale; the automaat block never offers online payment.

## 6. Primeurs (launches) and pre-requests — used by horeca, shop, appointment, capacity

- `launches` (id, venue_id, title, description, image_url, is_concept_image, indicative_price_cents, product_id nullable, service_id nullable, mode: interest|prerequest|both, interest_threshold, deadline_at, pickup_from, max_quantity, status: draft|open|confirmed|cancelled|live|archived)
- `launch_interests` (launch_id, customer_id, created_at) — one per customer ("Dit wil ik proeven")
- `prerequests` (id, launch_id, customer_id, variant_id, quantity, note, status: requested|confirmed|ready|picked_up|cancelled)
- **Options:** concept-image badge "Conceptbeeld"; threshold progress bar ("34/40"); deadline countdown; confirm → notify all; cancel → notify all; "promote to product/service" after confirmation; repeatable launch (seasonal: kerstbrood every year).
- **Venue dashboard:** totals per variant, list per customer, bulk "klaar".
- **Rules:** no prerequest after deadline or above max (transaction); hidden for `tone = sober`.

---

### 6.1 Aanbiedingen (promotions: 2+1, korting, bundels)
Every venue with products or services (shop, horeca, appointment, capacity) can run promotions. They show on the product, in the shop/order flow, in the reel (§16.7.11), in portals and pop-ups (§16.7.3, §16.7.12), and the discount is applied automatically at checkout or by the staff scan.

**Types:**
| Type | Example | How it is shown |
|---|---|---|
| Percentage korting | "-20% op alle taarten" | old price struck through + new price + "-20%" sticker |
| Actieprijs | "Croque nu €6,50" | old price struck through + new price |
| Meer kopen | "2+1 gratis", "3 voor €5", "2de aan halve prijs" | sticker "2+1" + line "Je betaalt 2, je krijgt 3 (€x per stuk)" |
| Bundel / combi | "Koffie + koek €4" | bundle card with the items and the bundle price |
| Gratis bij aankoop | "Gratis tasje bij elke bestelling vanaf €20" | sticker "Gratis" + condition |
| Tijdsvenster | "Lunchdeal 12–14u", "Vroegevogel" | the deal only shows and applies inside its hours |

**Promo stickers (protruding, like a game "70% OFF"):** every promotion gets a sticker that sticks out over the corner of the product card, reel slide, portal or pop-up (§16.7.3 protruding rules, wobble, flat cartoon outline + hard shadow).
- **Standard templates** (one tap, filled in from the promotion itself): "2+1 GRATIS", "2+2", "3 VOOR €5", "-20%", "-50%", "2DE HALVE PRIJS", "ACTIE", "COMBI", "GRATIS", "LUNCHDEAL", "NIEUW", "INTRODUCTIEPRIJS", "OP = OP" (only with tracked stock), "LAATSTE DAG" (only on the real last day).
- **Own text:** the owner can type a custom sticker (≤ 14 characters, e.g. "KERSTKNALLER", "STUNT!", "VOOR STAMGASTEN"), fitted with the text rules of §16.7.4. A custom text containing a number with %, € or a "x+y" pattern must match the actual promotion values, otherwise the editor refuses it ("Je sticker zegt -30%, je actie is -20%").
- **Shapes:** starburst (default for reductions), round badge, ribbon, price tag, ticket; colours from the skin (red/gold default for reductions), contrast checked (§16.7.8).
- Up to 2 stickers per card (e.g. "-20%" + "NIEUW"); the second one sits on the opposite corner.

**Managing actions (Studio → Promotie → Acties):**
- One screen with two parts: **Lopende acties** (every running or scheduled action: product, type, sticker, end date, with **Aanpassen** and **Stoppen**) and the form **Nieuwe actie** (the same form is used for Aanpassen, with a "Annuleren" link back to a new action).
- **Stoppen** asks once ("De sticker verdwijnt meteen bij je klanten") and ends the action now; it stays in a "Afgelopen" list for 90 days with a "Opnieuw starten" button. Expired actions (end date passed) move there automatically at midnight.
- **Product field = type or pick:** a type-ahead over the venue's catalogue. A name that is not in the catalogue (e.g. "Winterbier") opens one extra field "Gewone prijs"; saving creates the product in the catalogue (price history starts today) and the action in one go. Duplicate names are matched case-insensitively.
- **Kaart en prijzen** (Studio → Promotie): the catalogue itself — add a product (name + price), change a price inline (recorded in `product_price_history`), remove a product (also stops its actions).
- Types: **2+1 gratis** (multi-buy), **Korting %**, **Actieprijs** (fixed lower price). For a product younger than 30 days, Korting % is refused and Actieprijs is shown as **Introductieprijs** without a struck-through price (see the reference-price rule below).
- Changes reach customers within a minute; a stopped action never stays visible in the reel, the order screen or a pop-up.

**Rules built into the editor (Belgian price rules, not legal advice — OPEN_CHECKS 26):**
- **Reference price for price reductions:** a "-x%" or struck-through price can only be saved when the product has a price history; the old price shown is automatically the **lowest price of the previous 30 days** (Primo keeps `product_price_history`). For new products without 30 days of history the editor offers "Nieuw" or "Introductieprijs" wording instead of a reduction.
- Start and end date/time required; no "laatste kans" or countdown without a real end (§16.7.3); "zolang de voorraad strekt" only when stock is tracked, with the real stock limit.
- Conditions in plain words on the card (minimum, which products, max per customer, not combinable with …).
- **Excluded from promotions and from all Primo promotion surfaces:** tobacco, e-cigarettes and related products (Belgian advertising ban and, since 1 April 2025, display ban at points of sale), lottery and other games of chance (§6.2), medicines. Alcohol promotions are never shown to members under 18 (beer and wine under 16), never as "free alcohol" to anonymous visitors, and never in pop-ups for logged-out users (§9).
- The shop and Bestelcode totals always show the price before and after the promotion on the receipt line.

**Data:** `promotions` (id, venue_id, type: percent|fixed_price|multi_buy|bundle|gift|time_window, title, product_ids[], params jsonb (e.g. {buy:2, get:1} or {qty:3, price_cents:500}), conditions_text, starts_at, ends_at, max_per_customer, stock_limit, active), `product_price_history` (product_id, price_cents, valid_from, valid_to); RPC `reference_price(product_id, at)`.

**Acceptance:** an owner can stop a running action and edit another from the same screen; typing a new product name in the action form creates the product with its regular price; a "-20%" cannot be saved for a product less than 30 days old (editor offers "Introductieprijs"); the struck-through price equals the lowest price of the last 30 days; "2+1 gratis" adds the free item at checkout and shows "€x per stuk"; tobacco and lottery items cannot be selected; an alcohol promotion is hidden for a 15-year-old member.

### 6.2 Kansspelen en loterij (lottery) — what Primo does not do
Newsagents (dagbladhandel) are often points of sale of the Nationale Loterij. Primo stays out of games of chance:
- **No** promotion of jackpots, draws, scratch cards or other games of chance in pop-ups, portals, reel, broadcasts or share images; **no** lottery logos or brand material; **no** organising of player groups ("spelersgroepen") or collecting money for group play through Primo (who owns a winning ticket and how winnings are shared is a legal matter between players; the Nationale Loterij pays the holder of the ticket).
- **Allowed:** a neutral, factual line in the venue's info/services ("Verkooppunt Nationale Loterij", opening hours), no amounts, no calls to play, 18+ note.
- Reason: gambling advertising is heavily restricted in Belgium and the Nationale Loterij's own management contract (in force since 16 September 2026) puts player protection and age checks at points of sale first; retailers are bound by the Nationale Loterij's conditions. Until the exact rules for retailer promotion are confirmed (OPEN_CHECKS 27), Primo blocks these features rather than risk the venue's licence.

## 7. Primo Start — dromers (starters)

UI name for the people: **dromers** ("Ik heb een droom"). Plan name stays **Primo Start**. Internal code keeps `starter_*`. Every text, example and screen must work for ANY category (nail artist, florist, photographer, patissier, bike repairer, tutor, gardener…): never assume a salon, chair or model; take nouns from the category's `labels`.

### 7.1 Who
People 18+ (and, as Primo Start Junior, 16–17, §7.1b) who do not yet have (or just got) a business: students, graduates, job seekers in a VDAB track, employees starting a side activity, career switchers. All categories except excluded and health have `starter_allowed = true` (seed column "Primo Start"); regulated ones need their licence before phase active.

### 7.1b Primo Start Junior (16 and 17)
Teenagers cannot start a business in Belgium before 18 (VLAIO), and payment accounts for minors need a parent as owner (Stripe), so Junior is a showcase without commerce. Full reasoning: docs/GROWTH.md part 2.
- Age from `profiles.birth_date`: 16–17 → `starter_profiles.junior = true`; under 16 cannot create a starter profile.
- Allowed (free): dream page (§7.10) in phase idea, waiting list per service, share kit, start checklist, mentor account (parent, teacher, Vlajo coach).
- Not allowed: bookings, payments, charged prices, broadcasts to all followers, chair rental. Buttons for these show "Vanaf 18".
- Protection: first name or brand name + municipality only; never address, phone or e-mail on the page; no chat with strangers (only "Zet me op je wachtlijst"); a parent or guardian confirms the page by e-mail (`guardian_confirmed_at`) before it is public; report and hide in one tap.
- School mini-companies (Vlajo Mini-onderneming): a team page under a verified school org; orders arrive as requests; payment is handled by the mini-company outside Primo.
- On the 18th birthday: notification "Je kan nu actief worden" → normal Primo Start (§7.2), page and followers stay.
- Primo ads (§16.7.26): 16–17 see the Junior version without prices or payment; under 16 none.

### 7.2 Phases
`starter_profiles` (id, user_id, venue_id (the starter's own venue row, business_type from category), phase: idea|practice|active|growth, school_org_id nullable, kbo_number nullable, kbo_verified_at nullable, statute: student|bijberoep|hoofdberoep|springplank|unknown, bio, portfolio_photos[], service_area, created_at)

| Phase | Unlocks |
|---|---|
| idea | Droompagina (§7.10): dream line, story, photo/video showcase, what I will offer with indicative prices, per-offer waitlist, "follow my dream", share kit, start checklist |
| practice | Joined via a school/training org: can appear in that org's practice calls (§7.4; label per category: "Modellen gezocht", "Proefshoot", "Proefles", "Oefenopdracht") |
| active | Valid KBO number entered: bookings/requests unlocked for its business type; "Ik ben gestart" broadcast |
| growth | Stamp card, partners, chair rental, upgrade prompt to Pro |

### 7.3 Phase idea — profile and demand test
- `service_waitlist` (id, venue_id, service_id nullable, customer_name, email, phone, postcode, created_at, notified_at). One row per person per service.
- Profile shows each service with "Laat me weten als je start" button and a public counter (toggle).
- Starter dashboard: waitlist per service (counts, postcodes), shares/visits counter.
- Start checklist (static content, links): KBO via ondernemingsloket, sociaal verzekeringsfonds, statuut student-zelfstandige, VDAB Springplank, bank account, bookkeeping. Content editable by platform admin.
- **Rule:** no prices charged, no bookings, no payments in this phase. Banner: "Nog niet gestart: je kunt je inschrijven op de wachtlijst."

### 7.4 Option A — Oefenkansen via je opleiding ("Modellen gezocht" for beauty/hair; other labels per category)
- `organizations` (id, kind: school|vdab|partner, name, city, verified bool) + `organization_members` (org_id, user_id, role: admin|teacher|student)
- `model_calls` (id, org_id, created_by, title, description, service_category_id, location (school address), contribution_cents (0 or small, paid to school), requirements_text, status: open|closed)
- `model_slots` (id, call_id, start_at, end_at, student_user_id nullable, capacity default 1)
- `model_signups` (slot_id, customer_user_id or name/email/phone, consent_photos bool, status: booked|attended|no_show|cancelled)
- Public page `/modellen` lists open calls by city/category; customers book a slot like an appointment.
- **Rules:** only verified school orgs can publish calls; the school is the organiser (liability and insurance of practice sessions to be confirmed per school, OPEN_CHECKS.md); texts state "Oefensessie door studenten onder begeleiding"; no starter can publish a model call outside a school org; photo consent is opt-in per signup.

### 7.5 Option B — Werkplek huren: stoel, kabine, keukenuren, atelierbank, standplaats (chair rental generalised; resource kinds chair|cabin|room|equipment. Food workplaces: starter must show own FAVV registration before active, OPEN_CHECKS)
- Venues set `resources.rentable_to_starters = true` with `chair_offers` (id, venue_id, resource_id, price_per_day_cents or per_month_cents, available_weekdays[], conditions_text, active).
- `chair_requests` (id, offer_id, starter_profile_id, requested_days jsonb, message, status: requested|accepted|declined|ended)
- On accept: starter can take bookings on that resource for agreed days; bookings appear in both the starter's and the venue's agenda (resource conflict checks apply).
- **Rules:** only starters in phase active (KBO verified); the agreement itself is between the parties — Primo shows "Maak een schriftelijke overeenkomst" with a downloadable simple template text; no money flows through Primo yet.

### 7.6 Option C — Meekijkaccount (mentor / school / VDAB read-only)
- `mentor_links` (id, starter_profile_id, mentor_user_id or invite email, org_id nullable, scope: progress_only|progress_and_bookings_count, created_at, revoked_at)
- Mentor sees: phase, waitlist totals per service, profile views, number of bookings per week, revenue counter total (if scope allows). Never customer names, contacts, notes or messages.
- Starter invites the mentor; starter can revoke anytime; every mentor view written to `audit_log`.

### 7.7 Revenue counter (omzetteller)
- Sum of `price_cents` of done bookings/jobs/orders per calendar year + manual entries (`manual_revenue` rows) for work outside Primo.
- Shows progress against a configurable reference amount per statute (platform setting per year, e.g. student-zelfstandige threshold), labelled "Indicatief, geen fiscaal advies. Bespreek dit met je boekhouder of sociaal verzekeringsfonds."

### 7.8 KBO validation
- Format: 10 digits, starting with 0 or 1, written as 0xxx.xxx.xxx. Check: last two digits = 97 − (first 8 digits mod 97). Reject invalid numbers.
- `kbo_status`: unverified (format ok) → verified (manually by platform admin now; later via the public KBO data).
- Regulated categories additionally need their licence number (taxi: IBP-vergunning).

### 7.10 Droompagina ("Mijn droom") — the dreamer's showcase and pitch
Goal: any dreamer, in any of the 110 allowed categories, can show off their work with pictures and tell a convincing story, long before they can sell.

**Page sections (in this order, each optional except the dream line):**
1. **Droomzin** (≤ 90 chars): "Ik wil de eerste zero-waste bloemist van Turnhout worden."
2. **Showcase:** photos and video within the media limits of §7.11 (free dreamer: 12 photos + 1 video link + automatic slideshow), as grid + full-screen viewer; photo types: single, before/after pair (slider), series; caption ≤ 140 chars; cover photo with focal point (§11.3).
3. **Over mij** (≤ 600 chars): who, training, experience.
4. **Waarom** (≤ 600 chars): the story behind the dream.
5. **Wat ik ga aanbieden:** offers with indicative prices and "Nog niet te koop", each with "Laat me weten als je start" (waitlist, §7.3).
6. **Wanneer:** target start (season or month, optional) + phase badge (Idee / Oefenen / Bijna / Gestart).
7. **Help mijn droom:** buttons the dreamer switches on: "Volg mijn droom", "Ik wil je eerste klant zijn" (= waitlist on first offer), "Ik ken een plek" (location tip), "Ik wil oefenen met jou" (only shown when the dreamer belongs to a verified school org and the category has practice calls, §7.4).
8. **Droomupdates:** short posts with a photo ("Diploma gehaald!", "Eerste bruidsboeket gemaakt"), sent to followers (counts toward §16.3 broadcast caps).

**Pitch helper (no AI needed):** a 5-step guided flow (Droomzin → Over mij → Waarom → Aanbod → Wanneer) with, per step, 3 example sentences and 2 prompts taken from `dream_prompts` (per business_type, overridable per category in the registry); live preview; soft character hints. Later (§13): optional AI rewrite suggestions.

**Gentle mode — for dreamers full of self-doubt (default for every dreamer):**
- **Only the droomzin is required.** A page can go live with one sentence and one photo in under 3 minutes. Every other section is optional, and **an empty section is never shown** on the public page: no blank headings, no "nog niet ingevuld", no zero counters.
- **One question per screen, always with "Sla over" and "Later".** Drafts save automatically; nothing is lost when they stop halfway.
- **Show, don't tell:** the flow starts with photos ("Wat heb je al gemaakt?"), then asks about the work in the photo ("Waar ben je trots op in deze foto?") instead of "Wat zijn je sterktes?".
- **Fill-in sentences** instead of empty boxes: "Ik maak ___ voor mensen die ___.", "Ik word blij als een klant ___.", "Ik leerde dit van ___." The dreamer completes the blanks; the sentence is built for them.
- **Pick words, not paragraphs:** tap up to 3 words from a list per category (geduldig, precies, creatief, eerlijk, snel, rustig, met oog voor detail…) → "Mensen zeggen dat ik geduldig en precies ben." Shown only if they pick any.
- **Let others say it ("Waarom ik in je geloof"):** the dreamer sends a link to up to 5 people (teacher, former client, friend). Each writes one sentence (≤ 280 chars) with first name and relation ("Lies, haar leerkracht"). The dreamer only approves or hides it, never edits it (it stays genuinely theirs). Shown only after approval. Teacher/mentor from §7.6 can also leave one.
- **No grading:** no score, percentage, red marks or "zwak". Instead one friendly "Volgende kleine stap" suggestion at a time ("Voeg nog een foto toe van je mooiste werk"), dismissible.
- **Privacy for the shy:** face not required (work photos are enough); show first name only or a work name ("Atelier Lotte"); show the area instead of the street; visibility `link_only` by default (only people with the link or QR see it; not in /dromen, `noindex`) until the dreamer taps "Zet me in Dromen in {stad}".
- **Follower and waitlist counts** are shown publicly only from 5 and up; the dreamer always sees their own numbers privately.
- **Tone rule for all `dream.*` copy:** encouraging, second person, short; never shaming or urgent. Example: "Mooi begin. Je kunt later altijd meer toevoegen."

**Share kit:** see Promotion kit below.

**Promotion kit ("Laat je droom zien") — everything to spread the page, made on the device, zero storage:**
- **Short link + QR:** `primoapp.org/d/{slug}` (slug chosen by the dreamer, e.g. `lotte-bloemen`), QR in the Look colours; "Kopieer voor je bio" button.
- **Ready-made visuals:** Instagram/TikTok story (1080×1920), feed post (1080×1350), WhatsApp status (1080×1920), square (1080×1080); each built from the cover photo, droomzin, first name or work name and the QR. Templates follow the dreamer's Look. Any visual showing a price also shows "Nog niet gestart".
- **Print at home or at a print shop:** A6 card (2 per A5, 4 per A4), A4 poster for a school or shop notice board ("Volg mijn droom" + QR + tear-off strips with the short link), business-card PDF (85×55 mm, 3 mm bleed).
- **Message templates** (editable, one tap to share via the phone's share sheet): WhatsApp to friends, Instagram caption with 3 suggested hashtags (#dromeninturnhout #{vak} #{stad}), short email. Tone per §7.10 gentle mode: proud, not pushy.
- **Badge for their own channels:** a "Volg mijn droom op Primo" image + link for Linktree, email signature or a school portfolio site (plain image link, no script or iframe).
- **Share moments (gentle, max 1 per week, dismissible):** after publishing, after the 5th photo, after a droomupdate, after an endorsement is approved: "Mooi! Wil je dit delen?"
- **Others spread it too:** "Deel deze droom" button for visitors and followers; each endorser (§7.10) gets a thank-you screen with "Deel de droom van {name}"; teachers with a mentor link can share all their students' pages as one class page (`/dromen/klas/{code}`, only pages the students listed).
- **Where did visitors come from (private, cookieless):** share links carry `?via=qr|ig|wa|tt|print|badge`; the dreamer sees simple counts per source ("Je poster bracht 12 bezoekers"), no personal data, no tracking cookies.
- **Primo helps too:** "Dromen in {stad}" page (§7.10 Discovery), and with explicit opt-in a "Droom van de maand" feature on Primo's own channels and newsletter.
- **Rules:** no paid boosts, no buying followers, no automatic messages to the dreamer's contacts (Primo never reads their address book); the dreamer always presses send.

**Discovery:** `/dromen` lists published dream pages by town and category ("Dromen in Turnhout"), sorted by recent updates; SEO-indexed (§12) only pages with `visibility = listed`; `noindex` until the page has a droomzin, a cover and 3 photos.

**When the dreamer starts (phase active):** the Droompagina becomes the venue page; the story stays as a section "Mijn verhaal"; the showcase becomes the portfolio; followers and waitlist get the one "Ik ben gestart" message with an invitation to become stamgast (no automatic membership: they confirm).

**Rules and safety:**
- Nothing is sold, booked or paid in phases idea/practice (§7.3). Badge "Nog niet gestart" on every price.
- Photos: dreamer confirms (checkbox per upload) that every recognisable person agreed; no minors recognisable; no other brands' logos as main subject. Report button on every page → hidden pending admin review after 3 reports or 1 admin flag.
- Food categories: no tastings or sales before FAVV registration; dream page may show photos and take waitlist only.
- Body-contact practice only through verified schools (§7.4).
- Regulated categories show "Vergunning nodig om te starten" and cannot reach active without it.

**Data:** `dream_pages` (venue_id PK, headline, about, why, target_start, cta_flags jsonb, display_name_mode: first_name|work_name, area_only bool default true, visibility: link_only|listed default link_only, strength_words text[], published bool, published_at); `dream_endorsements` (id, venue_id, invite_token_hash, author_first_name, relation, body ≤ 280, status: pending|approved|hidden, created_at); `dream_media` (id, venue_id, kind: photo|before_after|video_link|video_hosted, provider (youtube|tiktok|instagram|stream) nullable, external_url nullable, url, url_after, caption, focal_x, focal_y, consent_confirmed bool, sort, created_at); `dream_updates` (id, venue_id, body, media_id, created_at); `dream_follows` (venue_id, user_id, created_at); `dream_tips` (id, venue_id, kind: location|other, message, contact, created_at, handled bool); `dream_prompts` (business_type, category_id nullable, step, examples[], prompts[]).

**Acceptance:** a dreamer can publish a minimal page (droomzin + 1 photo) in ≤ 3 minutes; empty sections never render; endorsements appear only after approval and cannot be edited by the dreamer; new pages are `link_only` until switched; a florist, a nail artist and a photographer can each publish a complete page on a phone in ≤ 15 minutes using only the helper; no price on a dream page can be ordered; share images render with the QR scannable; a page with fewer than 3 photos is `noindex`; reported page hides after the 3rd report.

### 7.11 Media limits and storage (all venues and dreamers)
Goal: near-zero cost per free dreamer, predictable cost per paying venue, nothing that breaks at scale.

**Photo pipeline (every upload, everywhere in Primo):** resized ON THE DEVICE before upload to three WebP versions (480, 960, 1600 px long edge, quality ~0.8), EXIF and GPS location stripped, original never stored. Target ≈ 0.3 MB per photo for all three versions (assumption, measure after launch). Max 15 MB input file; HEIC: decode via the browser if it can, else ask to pick "Meest compatibel". Stored in **Cloudflare R2** (no egress fees), served with long cache headers.

**Video:** never raw MP4 files in our storage.
- **Video link (all plans, free):** a link to the dreamer's own YouTube, TikTok or Instagram video (a compilation is welcome). Shown as a still image with a play button; the platform's player loads only after a tap (§17.2, no third-party request before the click). Costs Primo nothing and helps the dreamer's own channels.
- **Automatic slideshow (all plans, free):** "Speel af als diashow" turns the photos into a full-screen reel with slow zoom, made in the browser from photos already stored. Zero extra storage.
- **Hosted video (paying plans only):** via **Cloudflare Stream** (it encodes for every device; billed per minute stored and per minute watched, not per file size). Max duration per clip enforced on upload.

| Plan | Photos (showcase/portfolio) | Product/menu photos | Video links | Hosted video | Storage per account (≈) |
|---|---|---|---|---|---|
| Dreamer (idea/practice, free) | 12 | — | 1 | — | 4 MB |
| Primo Start active (€9) | 24 | 30 | 2 | 1 clip ≤ 30 s | 17 MB |
| Basis (€25) | 40 | 100 | 3 | 1 clip ≤ 30 s | 42 MB |
| Pro (€49) | 80 | 300 | 5 | 3 clips ≤ 60 s | 115 MB |

**Photo quality and enhancement (every product, reel, portal and showcase photo):** Primo's screens are bright and colourful, so dark, flat phone photos look bad next to them. Three layers:
1. **Coaching before the shot:** the upload screen shows a short tip card (with a small illustration): daylight near a window, no flash, clean background (plate, wooden board, plain wall), phone at 1× lens, tap to focus on the product, fill the frame; for menus: shoot from above. Owners may also first use their phone's own "verbeter"/auto-enhance; Primo accepts that result like any photo.
2. **Automatic check on upload (on the device, no cost):** too dark (average brightness below a threshold), too blurry (low sharpness score), too small (< 1000 px long edge) or tilted horizon → a friendly note "Deze foto is wat donker. Zullen we hem verbeteren?" with the before/after preview. Never blocks the upload.
3. **"Verbeter" (enhance) in the browser, free:** one tap applies auto exposure and contrast, white balance (removes yellow indoor light), gentle vibrance (+15 %, skin tones protected), a light clarity/sharpening pass and a subtle **Glans** (shine) option that lifts highlights for food, drinks, jewellery, cars and nails. Presets: Auto · Helder · Warm · Glans · Toon-hybride · Toon · Primo-sticker · Origineel; slider for strength; before/after by holding the photo. Runs with Canvas/WebGL on the device before the three WebP versions are made, so it costs nothing on the server.
4. **Cartoon styles (still no AI, all on the device with Canvas/WebGL):**
   - **Toon-hybride** (50 % mix): edge-preserving smoothing, colour reduction to ~9 tones, clean ink outlines on the main contours only, small white shine dabs on highlights, blended half with the enhanced photo — still clearly the real product, but matching the cartoon app.
   - **Toon** (100 %): the same at full strength, like a comic illustration of the product.
   - **Primo-sticker:** the object (product + its plate/box) is cut out by colour contrast against the background, slightly tilted, with a white sticker border, marine outline and hard shadow on the venue colour with its motif dots. Works when the background clearly differs from the product (dark table, plain wall); when the cut-out is not clean, it falls back automatically to a framed sticker (the whole photo with white border, outline and tilt) and says so.
   - **People (DJ, band, staff):** Toon-hybride and Toon work well on faces; the Primo-sticker cut-out of a person only works on a plain contrasting wall, otherwise the framed sticker is used. A photo of a person may only be published (enhanced or cartoonised) with that person's consent — the spotlight consent checkbox (§16.7.2) also covers the cartoon styles; no cartoon style on photos of children under 16 without a parent's consent; never on customers' photos.
   - Where they may be used: reel slides, portals, pop-ups, share images and the dream page. **Product and menu pages always keep the real (enhanced) photo** as the main image so customers see what they get; a toon version may only be an extra.
   - Measured on a real test photo (bakery pastry in a kraft tray on dark carpet, 1216×2576): Auto, Glans, Toon-hybride, Toon and Primo-sticker all run in well under a second per photo on a mid-range phone with WebGL (assumption, measure in phase 08j); results in `design/photo_tests/`.
   - **What is not possible without AI** (and is not promised): clean cut-outs on busy backgrounds or when product and background have similar colours, removing or moving objects, real relighting (changing where the light comes from), recovering detail from blurry or tiny photos, and a true hand-drawn illustration. A free on-device segmentation model (e.g. a small browser model of a few MB, no server cost) could be evaluated later for better cut-outs; that would count as AI and needs the label rule below.
- **Honest photos:** enhancement may change light, colour and sharpness, never the product itself (no adding, removing or reshaping items, no fake portion sizes). Product and menu photos must show what the customer gets (consumer protection: no misleading presentation). Generative AI background replacement or "AI-generated product photos" are not offered in this phase; if added later they need a visible "Bewerkt met AI" label on that photo and a check that the product itself is unchanged (OPEN_CHECKS 25).
- These styles are offered to every venue owner in all plans (they run on the device and cost nothing). Owner setting: "Verbeter nieuwe foto's automatisch" (default on, Auto preset; always reversible to Origineel until the photo is saved).

Limits live in `platform_settings`, never hard-coded. When a limit is reached: friendly message + "Kies welke foto's blijven" (never silent deletion); upgrading raises the limit instantly.

**Cost check (provider prices Dec 2026, usage = assumption):** R2 includes 10 GB-month free, then $0.015/GB-month, egress free. 2,500 free dreamers ≈ 10 GB → €0. 300 Pro venues ≈ 35 GB → ≈ $0.40/month. Stream: $5 per 1,000 minutes stored, $1 per 1,000 minutes watched: 300 venues × 3 clips × 1 min = 900 min stored ≈ $5/month; 10,000 views of a 30 s clip ≈ $5.

**Housekeeping:** dream pages without login for 12 months → reminder email; after 18 months → keep only the 960 px version and unpublish until the dreamer returns; deleted account → all media deleted within 30 days. Reported media follows §7.10 moderation.

**Acceptance:** an uploaded photo has no EXIF/GPS in any stored version; the three versions exist and total < 0.5 MB for a 12 MP phone photo; a video link loads no third-party request before the tap; limits block the next upload with the friendly message; R2 objects served with `Cache-Control: public, max-age=31536000, immutable` (file names contain a content hash).

### 7.9 Plans and pricing (all prices excl. VAT; amounts live in `platform_settings`, never hard-coded)
- `primo_start`: €0 in idea/practice; €9/month once active (can be free for members of a verified school/VDAB org). Growth phase: prompt to upgrade.
- `basis`: €25/month. Hub page, one business type, Look, QR, primeurs listing.
- `pro`: €49/month. Everything: Stamgast (chat, push, broadcasts, last-minute), customer card, insights, several business types.
- Yearly billing: 10 × the monthly price for 12 months.
- **Free trial for every venue (decision 4 Dec 2026): 30 days, everything of `pro`, no card needed to start.** The owner can pick a plan at any moment during the trial; the first payment is due on day 31 either way, so choosing early costs nothing. Store `trial_ends_at` on the venue.
- `founders` (first 10 venues): the same 30-day trial; if they pick `pro` before `trial_ends_at`, they pay €29/month locked for 24 months, then the normal `pro` price. Store `price_locked_until` on the subscription. (Replaces the earlier "2 months free".)
- **In the owner app (shorter road to paid):** a trial card on the owner home under the greeting: "Gratis proef: nog N van 30 dagen", a progress bar and one value line from real counts ("Al 47 klanten in je cirkel"). Tap opens **Je plan**: *Wat Primo je al opbracht* (customers in the circle, orders via Primo, new faces via invitation links, stamps given: real counts, never estimates), the trial days left, the founders line when it applies, the plans with prices from `platform_settings` (labelled *voorlopig* until OPEN_CHECKS 15 is settled), and *Wat als ik niets kies?*. Owner notifications on day 21, 27 and 30 ("Nog N dagen gratis proef. Kies je plan voor dag 30 en hou de founders-prijs."); no countdown timers, no pop-ups, no pressure wording.
- **After the trial without a plan:** the venue page stays visible; orders, stamps, broadcasts, chat and live moments pause until a plan is picked; customers, the circle and all data are kept. Customers see nothing about plans or prices.
- SMS is never included: paid add-on per message. Web push is included.
- Benchmarks used (Dec 2026, excl. VAT): Joyn €59,95; Salonized Pro €35; Planobook €39,95; resos €0–125; Zenchef from €109. Willingness to pay in Turnhout is NOT validated yet (OPEN_CHECKS B).


### 7.10 Plekken (licenties) — the owner pays for a place, not for one fixed venue (15 Dec 2026)
**Idea:** an owner buys a **plek** (licence) on Primo for a period. Inside that plek he builds one venue: any sector, any name, any Look. Not happy? He removes the venue and builds a new one in the same plek, as often as he likes. The plek, the plan and the Primo-code stay. One plek = one venue at a time; two venues = two plekken.

**Plek and code**
- `venue_slots` (id, owner_user_id, plan (basis|pro|primo_start|founders), billing_period (semester|year), status (trial|active|paused|ended), trial_ends_at, period_end, price_locked_until nullable, primo_code char(6) unique not null, code_created_at, current_venue_id nullable, created_at).
- **The Primo-code belongs to the plek, not to the venue** (amends §16.7.22). A new venue in the same plek gets the same code, so every printed sticker, toogkaart, tafelkaart and welcome pack keeps working. `venues.slot_id` references the plek; `venues.primo_code` stays as a read-only mirror for existing queries until all code reads use the plek.
- **New code only on request** (Primo-code screen → "Nieuwe code aanvragen", owner + 2FA): warning *"Je oude stickers en kaartjes werken dan niet meer. Klanten die de oude code scannen, zien dat de code niet meer actief is."* Max once per 30 days. The old code stays reserved forever, is never reused, and shows "Deze Primo-code is niet meer actief." `primo_code_history` (slot_id, code, active_from, active_to, reason: requested|abuse|admin).
- Migration: every existing venue gets a plek with its current code (no code changes).

**Removing a venue (by the owner)**
- Studio → Instellingen → "Zaak verwijderen" (owner + 2FA). First a check screen; removal is **blocked** while any of these is open, each shown with a link to fix it: tegoed balances > 0 (§5.11: refund first), open orders, future bookings (cancel them; customers get a notice), unpaid payouts.
- Warning before confirm: *"Je klanten verliezen hun stempels en hun zaak in Mijn zaken. Je plek en je Primo-code blijven. Je kunt meteen een nieuwe zaak maken."*
- **Soft delete, 30 days:** status `removed`, page offline, restorable by the owner with one tap. After 30 days: personal data of customers at that venue is erased or anonymised (§17), counts kept for the plek's history.
- Customers who had the venue in Mijn zaken see once *"{naam} is niet meer actief op Primo."* Followers, chat, stamps and broadcast consent are **never** moved to the new venue (consent was given to the old venue). Scanning the code shows the new venue as a fresh page.

**New venue in the plek:** "Nieuwe zaak maken" → choose sector → name → Look → done; the code is attached at once. During the soft-delete window the owner must first restore or finally delete the old venue (one venue per plek).

**Removal by the platform admin (§10):** suspend (page offline, data kept) or remove, always with a reason sent to the owner by mail and in-app; `audit_log`. What happens with the paid period follows the terms (OPEN_CHECKS).

**Transfer of a plek** (e.g. the business is sold): only via the platform admin, new owner logs in and verifies KBO, tegoed balances 0; the plan and period move with the plek.

**Billing per plek (extends §7.9; amounts in `platform_settings`)**
- **Billing in semesters (decision 15 Dec 2026).** A plek runs in blocks of 6 months counted from its start date (semester 1 = month 1–6, semester 2 = month 7–12, …). Periods offered: **semester** (6 months, paid up front) and **jaar** (2 semesters, paid up front, with discount). Monthly billing only during/just after the trial if ever needed (OPEN_CHECKS 15).
- **Rule: a started semester is due in full.** One day into a new semester = that whole semester is due; there is no pro rata per month or per day.
- **Stopping a yearly plek:** stop before semester 2 starts → semester 2 is refunded. The refund is *amount paid for the year − the semester price* (not simply half), so a year paid and stopped after 6 months never costs less than a semester bought on its own. Stopping after semester 2 has started → no refund; the plek runs until `period_end`.
- Prices (proposal, *voorlopig* until OPEN_CHECKS 15, amounts in `platform_settings`): semester = 6 × monthly price; jaar = 10 × monthly price. Founders lock (§7.9) applies per plek.
- Reminders: 30 and 7 days before a new semester or year starts ("Op {datum} start je volgende semester. Stoppen kan tot en met {datum − 1}."). The stop button shows exactly what is refunded and from when.
- Data: `venue_slots.billing_period` (semester|year), `period_start`, `period_end`, `next_semester_at`; refunds as rows in `slot_payments` (kind: charge|refund, amount_cents, semester_no, provider_id).
- **Payment vs invoice:** the owner pays via a Mollie subscription for the plek (Primo's own revenue, not Mollie Connect of §5.9); payment status only from the webhook. **The invoice is not made in the app:** OnePigeon is btw-plichtig (21% VAT on Belgian B2B) and Belgian B2B invoices must be structured e-invoices via **Peppol** since 1 Jan 2026, so invoices are created in the bookkeeping package (Accountable or another Peppol-capable tool). Primo stores only payment status, the plek period and an invoice reference. Collect the venue's VAT/KBO number at onboarding.
- After the last paid period the plek becomes `ended`; the venue page stays visible as in §7.9 "After the trial without a plan", data kept 12 months, then erased.

**Acceptance:** stopping a yearly plek one day before semester 2 refunds (year price − semester price); stopping one day after semester 2 started refunds nothing; a venue with a tegoed balance > 0 cannot be removed; after removing and creating a new venue in the same plek the old QR opens the new venue; old followers do not receive broadcasts of the new venue; "Nieuwe code aanvragen" twice within 30 days is refused; a scanned retired code shows "niet meer actief" and never another venue; restore within 30 days brings back the venue with its stamps; one plek can never hold two live venues.

---

## 8. Partners and life moments

- `partnerships` (id, venue_a, venue_b, status: requested|active|ended, note) — mutual; shown on both hubs as "Onze partners".
- `moments` (slug: trouw|communie-lentefeest|geboorte|afscheid|feest, name_nl, tone)
- `moment_participations` (moment_slug, venue_id, pitch_text, bundle_id nullable)
- Public pages `/momenten/{slug}` listing participating venues by category; afscheid page uses sober tone.
- Joint bundles: a bundle may reference items from a partner venue as a link-out (no shared checkout, no commission).

---

## 9. Special sector rules

- **Algemene winkel (general store: soap, shampoo, tea, special honey, vitamins…):** a shop category for everyday and specialty products, built on the shop features: *Producten in de kijker* (featured products in the reel and the portal), promotions with the normal price rules (§6.1), pre-requests, stamp card. Seed row `algemene-winkel` in `seed/categories.csv`, pop-up skin `winkel-schappen`. Product kinds the owner picks per product: `verzorging` (soap, shampoo, body care: cosmetics label rules are the producer's job), `voeding` (tea, honey, delicacies: allergens shown per product), `supplement` (vitamins and food supplements). For `supplement`: the product card shows the claim text only from a list the owner picks from (the EU-authorised health claims, Regulation 1924/2006, seeded later), never free text about health; words like *geneest, voorkomt, behandelt, ziekte, kanker, griep* are refused in the title, description and promotions of supplements; a fixed line "Een voedingssupplement vervangt geen gevarieerde voeding." is shown; promotions are allowed (unlike medicines, §16.7.x pharmacy rules). Medicines are never sold or promoted in this category.

- **Alcohol:** in Belgium every drink above 0,5 % vol is forbidden under 18, with an exception from 16 for beer and wine to which no distilled spirit or spirit aroma was added (source: Stad Gent ondernemersinfo, see OPEN_CHECKS.md). So the default for any alcoholic product is 18; the venue may set 16 only for plain beer or wine, with that rule shown as help text. Products with age_restricted 16/18 need an unticked confirmation checkbox at checkout; venue confirms age at pickup/delivery (status note). Promotional messages for alcohol (broadcasts, primeurs of cocktails) may fall under new alcohol-advertising rules approved in 2026: see OPEN_CHECKS.md before enabling them. For Dutch customers (future Eindhoven): age check before purchase and at delivery.
- **Taxi / ceremonieel vervoer:** coming_soon until legal check of the "tussenpersoon" role; when live: see §5.10 (rides ahead and "Nu een rit", dispatch to the venue's own drivers, licence number required).
- **Excluded:** erotic services/escort, large chains. Terms of use state this; signup refuses them.
- **Massage:** category text "wellness en therapeutische massage"; terms forbid erotic services.
- **Health (zorg):** status later; no health data fields anywhere until legal review.

---

## 10. Platform admin

- Category registry editor, waitlist counts per category (sorted), venue suggestions list, organization verification, KBO manual verification queue, starter checklist content, reference amounts per year, suspension of venues.

### 10.1 Field sales kit: quick demo, demo mode, claim link, prospect list
Built for one person (Matei) walking a route through town and preparing a demo on the pavement in front of the venue, on a phone, in under 2 minutes.

**Quick demo ("Snelle demo") — admin, mobile-first**
1. Type the venue name → pick a category (search the 121) → Look and accent are prefilled from the registry.
2. Optional: take a photo of the shop sign or logo with the camera → auto-crop square, and suggest the accent colour from the photo (dominant colour, must pass the §14 contrast rule, else keep the registry accent).
3. Optional: address (pre-fills the §11.1 location block; skip if unknown).
4. "Maak demo" → venue created with `is_demo = true`, sample content from `seed/demo_templates.json` for its business type, and its own demo QR + claim QR ready to show.
- Works on a weak connection: the form keeps state locally and retries; the photo is resized on the phone before upload (≤ 300 KB).

**Demo mode**
- `venues.is_demo` bool, `demo_created_by`, `demo_expires_at` (default +30 days, extendable).
- A visible "Demo" label on every page of a demo venue; sample items carry "Voorbeeld" and are never shown in search, sitemap or discovery; `noindex`.
- Anyone scanning the demo QR becomes a demo stamgast WITHOUT email login (Supabase anonymous sign-in), so the owner's phone joins in 5 seconds. Demo stamgasten, orders, chats and stamps are wiped every night at 04:00; the venue itself (name, logo, Look, items) stays until it is claimed or expires.
- Push works in demo (on iPhone only after "Zet op beginscherm"; the demo screen shows that step).
- Unclaimed demos are deleted at `demo_expires_at`, including the photo.

**Claim link ("Deze zaak is van mij")**
- `venue_claims` (id, venue_id, token_hash, expires_at default +14 days, claimed_by, claimed_at). Single use.
- Owner scans the claim QR → logs in with his own email (§3.8) → confirms name + KBO number (§7.8) → becomes `owner`. In one transaction: `is_demo = false`, all demo activity and every "Voorbeeld" item deleted (owner can choose to keep items he wants as real items), status `draft`, plan `founders` if a founders spot is left.
- Matei keeps no access after the claim unless the owner adds him as staff (logged in `audit_log`).

**Prospect list ("Mijn route") — admin only**
- `prospects` (id, name, category_id, address, lat, lng, demo_venue_id nullable, status: te_bezoeken|demo_getoond|terugkomen|klant|geen_interesse, next_visit_at, notes, created_at).
- List sorted by status and next visit; each row has "Route" (Google Maps link, §11.1), "Snelle demo" (prefilled), "Bel" if a phone is known.
- "Plan mijn route": opens Google Maps directions with up to 10 selected prospects as waypoints (Maps URLs `dir` action, no API key).
- These are business contacts of venues, not consumer data; still delete `geen_interesse` rows after 12 months.

**Acceptance:** demo made on a phone in ≤ 2 minutes from name to QR; a demo venue never appears in search or sitemap; nightly wipe keeps the venue but removes all activity; a claim link works once and only before expiry; after claim the demo label and sample items are gone and Matei has no access.

---

## 11. Customer-facing discovery

- Landing search filters only show categories with ≥1 published venue.
- "Tip een zaak" form on landing and empty search results.
- `/sectoren` and `/sectoren/{slug}`: pitch text from registry, status, CTA (start / waitlist).

### 11.1 Location block ("Hier vind je ons") on every hub page
- Its own card, not a line in the footer: pin icon in the Look accent, venue name, street + number, postcode + city, and one big button "Route" / "Open in Google Maps".
- The button is a plain link, no API key, no script: `https://www.google.com/maps/search/?api=1&query={encoded "Name, street number, postcode city"}` plus `&query_place_id={google_place_id}` when known. Build it with `URL`/`encodeURIComponent`, never string concatenation. On phones this opens the Google Maps app.
- Tapping the address text copies it ("Adres gekopieerd").
- No embedded map by default (an iframe calls Google and sets cookies → would need consent, see §17.2). Optional "Kaart tonen" button loads the embed only after the click.
- The pin graphic is a local SVG in Look colours, not a Google map image.
- `google_place_id`: owner pastes their Google Maps / Business Profile link in Studio; extract the place ID if present, else leave null (query fallback works). Same place ID feeds the "Laat een review achter" link.
- Aan huis venues (§5.5) with `show_address=false`: hide the street, show "Werkt in: {gemeenten}" from `service_areas` instead, and no Route button.
- Acceptance: link opens the right place on Android and iOS; works with place ID null; no request to google.com before a click (check network tab).

---

### 11.2 Front page primoapp.org (`/`, prerendered, same app)
- **Hero:** headline "Jouw zaak, jouw eigen app.", one sub-line, two buttons: "Voor zaken" (scrolls to the business section) and "Zoek een zaak" (search). Animation: a pin drops onto a small street, one shop window lights up, a phone shows a stamgast message. SVG/CSS only, ≤ 30 KB, starts after first paint, never blocks LCP; `prefers-reduced-motion` → still frame. Background behind the hero: a translucent "miniature town" in tilt-shift style — an illustrated SVG street panorama (≤ 30 KB gzipped) that pans slowly (90 s, back and forth) with tiny moving cars, blurred at the top and bottom bands (CSS `backdrop-filter` + gradient mask) and covered with a cream wash so text keeps 4.5:1 contrast. Can later be swapped for an own tilt-shift photo of Turnhout (WebP ≤ 150 KB, with focal point, §11.3). Performance: below `md` or when `prefers-reduced-motion` is set → no pan, no live blur (use a pre-blurred still); pause the animation when the tab is hidden.
- **Company details in the footer:** "Primo is een handelsnaam van OnePigeon" · Harmoniestraat 42, 2300 Turnhout · contact Matei 0483 46 56 70 · Ondernemings- en btw-nummer BE 1038.239.894.
- **Ontdek Primo (right after the hero):** "Negen vragen, negen kaarten." A 3×3 grid of cards (1 column on phones); each front shows a question an owner asks, a tap flips it to the answer with one example. Two decks behind a toggle "Ik heb een zaak" / "Ik heb een droom" (9 cards each; starter deck covers profile without KBO, waitlist, Modellen gezocht, portfolio, student-zelfstandige + omzetteller, chair rental or aan huis, meekijkaccount, price, growing into Basis/Pro). Counter "x van 9 ontdekt" per deck and an "Alles omdraaien" button. Real `<button>` per card with `aria-pressed`; flip via CSS 3D transform, instant swap under `prefers-reduced-motion`; all text present in the prerendered HTML (Google reads both sides). Questions and answers in i18n namespace `landing.deck`. Reference: `design/landing/ontdek.html`.
- **Primo Start band (`#starters`):** headline "Heb je een droom? Laat hem nu al zien.", who it is for (dreamers in every trade, examples across categories), a "dream page" preview, the 4 phases (Idee, Oefenen, Actief, Groei) as steps, CTA "Start gratis" + "Gratis tot je actief bent, daarna €9 per maand excl. btw." Starter claims must follow §7.3 rule: no paid bookings before a verified KBO number.
- **Voor zaken:** 3 benefits (stamgasten, primeurs, Bestelcode), the plans from §7.9 (excl. VAT), 3 idea-bank stories (fictional examples labelled as such), "Vraag een demo" (form: name, venue, phone or email; stored in `prospects` with status te_bezoeken).
- **Voor klanten — "Ontdek je buurt":** search the businesses and dreamers that are on Primo, by town + category (§11), with one explanatory line under the heading ("Zaken en dromers bij jou in de buurt die op Primo staan…"); results show only published Primo venues and listed dream pages, never a general business directory; "Tip een zaak" for missing ones.
- **Footer:** company name, address, KBO number, VAT number, contact email; links to privacy policy, terms, cookie settings; language switch nl/en.
- **Install:** no install button on the front page; one small link "Hoe zet ik Primo op mijn gsm?" (help page with Android and iPhone steps). The real install prompt lives on venue pages (§16.4).
- Reference design: `design/landing/reference.html`.
- **Acceptance:** Lighthouse mobile Performance ≥ 90 and LCP < 2.5 s on 4G; no third-party request before consent; company details visible without scrolling the footer open.

### 11.1.1 Motto and wording
- **Motto: "Een stap dichterbij"** (en: "One step closer"): Primo brings a business one step closer to its customers, and a dreamer one step closer to the dream. Shown as the hero kicker, under "primo." in the intro caption (lowercase, fades with the caption) and under the footer wordmark. Full brand line: "Primo, een stap dichterbij."
- **Use "zaak" sparingly** on public pages: at most once per screen above the fold. Navigation and buttons say "Voor ondernemers" and "Ontdekken" / "Ontdek je buurt"; the hero headline "Jouw zaak, jouw eigen app." keeps the one "zaak".

### 11.2.0 OnePigeon intro, login background and painting (brand media)
Files in `design/media/` (already cropped to remove the generator watermark, muted, web-optimised).
- **Intro "OnePigeon presenteert":** `intro.mp4` (take-off at real speed for crisp blacks, then the last frame held with a slow 1.1 s push-in and a 1.8 s fade to the page colour; ≈ 4.2 s, 1280×720, ≈ 535 KB, original contrast kept, no frame interpolation; poster `intro_poster.jpg`) plays full-screen over the front page on the first visit of a browser session, with the caption "OnePigeon presenteert / primo." and an "Overslaan" button; at the end the video layer dissolves (1 s, fade + slight zoom + blur) while the big "primo." wordmark from the caption flies and shrinks into the exact spot of the header logo (FLIP: translate by the box offset and scale by the ratio of the two computed font sizes so it lands at exactly the logo size; both use line-height 1 and the same letter-spacing; transform 1.1 s), the header logo appears underneath and the flying wordmark fades out on top of it (0.4 s); the caption appears after ~1 s. The page HTML is rendered underneath from the start (the intro never delays content or LCP); hero animations start after the fade. Skipped when `prefers-reduced-motion` or `Save-Data` is set, or when `sessionStorage.primoIntroSeen` exists (wrapped in try/catch); an 8 s timeout always removes it even if autoplay is blocked. Never shown on venue pages, dream pages or inside the installed app.
- **Login background (`/login`, §3.8):** `login_slow.mp4` (same take, slowed to 0.2× with motion-interpolated frames, magnified ≈ 1.7× (+1.2× CSS), softly blurred, ≈ 15 s loop that fades in and out of the sky colour, ≈ 690 KB, poster `login_poster.jpg`; load with `preload="metadata"` so the card is usable first) as a full-screen muted background behind the login card; paused under reduced motion. The login card stays fully usable before the video loads.
- **Dream page preview tiles:** six coloured tiles with simple original line symbols drawn as inline SVG (bouquet, tulip, daisy, sprig, vase, watering can) for the florist example; other categories get their own symbol set from the same style (2.2 px rounded strokes, cream on colour, dark on light tiles).
- **Painting:** `painting.webp` (≈ 130 KB) as a large, translucent (≈ 30 %, multiply) background behind the lower part of the front page (search section and footer), faded in from the top, `loading="lazy"`, decorative (`alt=""`).
- **Rights before going live (OPEN_CHECKS B):** the video was generated with an AI video tool: confirm your plan allows commercial use. The painting is signed by its painter: use it only with the painter's or owner's written permission.
- **"Een product van OnePigeon" tag:** small navy pill (#041934) with the white OnePigeon bird (`design/media/onepigeon-bird-white.png`, navy version for light backgrounds), small caps "Een product van" + "OnePigeon", linking to https://onepigeon.app. Placed in the bottom-right corner of the front-page footer and the bottom-left corner of the login screen. **Floating badge** on the front page: the same navy (#041934) pill, fixed bottom-left (16 px; 12 px on phones), appears with a soft fade only after the visitor has scrolled past the hero (> 560 px), hides during the intro and whenever the footer tag is in view (IntersectionObserver), so the two never show together; on phones < 768 px it collapses to a 44 px round bird-only button; never on venue or dream pages (those belong to the venue/dreamer). Min height 40 px, text contrast ≥ 4.5:1.
- Reference designs: `design/landing/reference.html` (intro + painting) and `design/landing/login.html`.

### 11.2.1 Friendly names instead of placeholders (whole app)
Users never see technical placeholders such as `[NAAM]`, `{venue}` or empty brackets.
- **Resolution order for any "venue name" slot** (hero preview, demo screens, share visuals, message previews, Look reference pages, onboarding examples): 1) the real venue or demo venue name → 2) "Jouw {zaaknoun}" from the category, e.g. "Jouw bakkerij", "Jouw kapsalon", "Jouw bloemenzaak" → 3) "Jouw zaak".
- Each category carries `labels.your_venue` (nl/en), e.g. `{"nl":"Jouw bakkerij","en":"Your bakery"}`; fallback key `common.yourVenue` = "Jouw zaak" / "Your business".
- **Front page hero:** default "Jouw bakkerij · nu". With `?demo={slug}` (a demo venue, §10.1) the hero card shows that venue's real name and a message from its category's demo template (seed/demo_templates.json), so a demo link opened on the owner's phone greets him with his own name. Unknown or claimed slug → default text, no error.
- **Same rule for people:** a missing customer or dreamer name becomes "je" phrasing ("Welkom terug!" not "Welkom, [naam]!").
- **Test:** a build check scans rendered pages and all i18n values for `\[[A-Z_]+\]` and unreplaced `{…}` placeholders; any hit fails the build.

### 11.3 Responsive layout (whole app and front page)
Mobile-first; every screen is designed for 360 px wide first, then grows.
- **Breakpoints (min-width):** `sm` 480, `md` 768 (tablet portrait), `lg` 1024 (tablet landscape / small laptop), `xl` 1280. Prefer CSS container queries for components (cards, tickets, forms) so they adapt to the space they get, not to the screen.
- **Layouts:**
  - Customer screens: one column; max content width 560 px centred on larger screens, with the venue cover full-width behind it.
  - Venue dashboard: phone = bottom tab bar; tablet `md` = two panes (list + detail, e.g. order queue + ticket, bookings + customer); `lg`+ = left sidebar + two panes. The counter tablet (landscape) is a first-class target: order queue, Bestelcode scan and today's bookings must be usable with one hand, no scrolling for the main action.
  - Admin and front page: 12-column grid at `lg`+, max width 1200 px.
- **Typography:** fluid sizes with `clamp()` (e.g. body `clamp(16px, 1rem + 0.2vw, 18px)`, h1 `clamp(32px, 6vw, 64px)`); line length 45–75 characters.
- **Images that crop properly:** every cover/hero/product image stores a focal point (`focal_x`, `focal_y`, 0–1, set by tapping the photo in Studio; default centre). Render with `object-fit: cover` + `object-position: {focal_x*100}% {focal_y*100}%`, fixed `aspect-ratio` per slot (cover 16:9 on phone, 21:9 at `lg`; product 1:1; story 4:5), `srcset` in 3 widths (480/960/1600, WebP), `sizes` set per slot. Logos: `object-fit: contain`, never cropped.
- **Touch and pointer:** tap targets ≥ 44×44 px; hover effects only under `@media (hover: hover) and (pointer: fine)`; no information only on hover.
- **Device details:** `viewport-fit=cover` + `env(safe-area-inset-*)` for notches and the iPhone home bar; use `100dvh`, not `100vh`; landscape phone must not hide the main button behind the keyboard.
- **Acceptance:** screenshot test of key screens at 360×740, 768×1024, 1024×768, 1280×800 and 1920×1080 with no horizontal scroll, no cut-off buttons and focal point visible in every cover crop.

## 12. SEO

- Prerender `/v/{slug}`, `/v/{slug}/primeur/{id}`, `/sectoren/*`, `/momenten/*`, `/modellen`.
- Titles like "{Product} bestellen in {Stad} | {Zaak}"; meta description from content.
- JSON-LD: LocalBusiness subtype per category, Product/Offer for products and launches, Event for capacity sessions where public.
- Auto `sitemap.xml`; robots.txt; canonical URLs.

---

## 13. Later (not to build until a prompt says so)

Native iOS/Android apps (PWA first; native also enables Tap to Pay inside Primo); automatic WhatsApp sending via the WhatsApp Business Platform (§16.7.23); Stripe Billing for venue subscriptions; cadeaubonnen (customer payments: see §5.9, tegoed: §5.11); B2B ordering between venues (café ↔ drankhandel); push notifications for customers (staff/owner push comes with phase 23); Antwerp/Eindhoven multi-city; health category.

### 13.1 Speelhoek (mini-games per category) — LATER, build only after the first paying venues
**Purpose:** a light, fun reason to open a venue's page (while waiting for an order, between visits). Never the reason to buy Primo; venue switches it on or off (default off).

**One engine, four game types** (`game_type` in the registry; `skin` picks the drawings):
| game_type | Play | Example skins |
|---|---|---|
| `gooien` (throw) | aim + release | darts (café, bar), vaten — knock barrels over with a ball (drinks shops), blikken (toys, kids' parties), balletje (dogs) |
| `vangen` (catch) | move a basket, catch falling items, avoid the odd one | croissants (bakery), pralines (chocolatier), fruit, bloemblaadjes, druppels, brokjes, letters |
| `timing` | tap at the exact moment | vissen — strike when the float dips (fish shop), 200gram — stop the scale at 200 g (butcher, cheese), knippen, parkeren, ritme |
| `stapelen` (stack) | drop pieces, build the highest stable tower | burgertoren (snack bar), taartlagen, ijsbolletjes, banden (tyres), dozen, boeken |

**Technical**
- One canvas module, lazy-loaded only when the game is opened; total ≤ 100 KB per game type incl. skin; works offline once loaded; 60 fps target on a mid-range phone; respects `prefers-reduced-motion` (static version).
- Skins are original simple vector shapes drawn in the venue's Look tokens (§14): no brands, logos, labels of real products or existing characters.
- Rounds of 30–60 seconds. Sound off by default.

**Scores and prizes (legal: OPEN_CHECKS A prize-game rules + B contest template)**
- Skill only, free to play, no purchase needed to play or to win. No chance-based prizes, no prize wheels, no loot boxes, nothing paid in the game.
- Optional weekly leaderboard per venue (display name or "Stamgast #123"); optional prize set by the venue (e.g. "free portion for the best fisher of the week"), with the venue's simple contest rules shown before play.
- Max 1 stamp per day for playing, if the venue wants it (no purchase linked).

**Age and wellbeing**
- Categories with `Spel 18+ = ja` (wine, special beer, drinks shops): game only after an 18+ confirmation, no drinking shown, never an alcohol prize, never sent as push to anyone without a confirmed 18+ profile. Check against the 2026 alcohol-advertising rules first (OPEN_CHECKS B).
- No streaks, no "your lives are refilled" pushes, no push about the game at all except the venue's own weekly winner announcement to opted-in players.
- Not offered for funeral services, pest control, health and excluded categories (empty `game_type`).

**Data:** `game_settings` (venue_id, enabled, weekly_prize_text, contest_rules_md, stamp_enabled); `game_scores` (venue_id, user_id, week, best_score, plays) — aggregate per week only, pruned after 8 weeks.

**Acceptance:** 18+ game unreachable without the age confirmation; a score cannot be submitted faster than the game round allows (server checks round duration and a signed round token); game assets load only on the game screen; turning the game off hides every entry point.

---

## 14. Looks (visual themes)

Name in the UI: **"Look"** (nl/en/fr). Studio menu: "Kies je Look". Never "skin", "template" or "thema" in customer-facing copy.

### 14.1 The nine Looks
Source of truth: `design/looks/looks.json` (tokens) and `design/looks/reference/<Look>.html` (a finished hub per Look, 390×844, with sample content). The reference files are visual references written for a design canvas: copy their look (fonts, colors, spacing, radius, cover motif, order of sections), not their markup.

| Look | Default for |
|---|---|
| Bistro | Café, bar, restaurant, pizzeria, wine/beer/drinks shops |
| Markt | Bakker, slager, groente, viswinkel, dieren, kookles |
| Salon | Hair, beauty, nails, massage, wellness, mobile beauty |
| Werkplaats | Trades, cleaning, garden, mazout, IT at home, print shop |
| Garage | Car detailing, car wash, tyres, taxi, personal trainer, DJ |
| Atelier | Tea/coffee/chocolate, fashion, specialty retail, lessons, business services |
| Ceremonie | Bridal, jewellers, venues, caterers, photographers, ceremonial transport |
| Sereen | Funeral director, stone mason (sober tone) |
| Start | Starter profiles in phase idea/practice (§7), kids' entertainment |

Each category's default Look and accent are in `seed/categories.csv` (columns Look, Accent).

The sample businesses in looks.json and the reference files (Café De Linde, Bakkerij Korenaar, Peeters Elektro, …) are fictional. Before using them in public demos, check they don't match a real local business; in sales demos use the prospect's own name.

### 14.1b Premium Looks: stoer en elegant (4 Dec 2026)
Six more Looks for owners who want no cartoon at all. Tokens in `design/looks/looks.json` (`premium: true`, `no_cartoon: true`, `effects_nl`, `suggested_for_nl`); visual reference: the Design canvas "Primo Glas – premium look" (https://claude.ai/artifact/QWSpM7GiE7xhinvkCThT8y) and the café demo (e2e/demo/cafe.html: PRIMO menu › Look chips at the top, or Uitbater › Uitstraling › Kies je Look).

| Look | Group | Feel | Fonts (heading / body) |
|---|---|---|---|
| Strak | Stoer | black, white, one blue; square corners | Archivo Narrow / Inter |
| Rosso | Stoer | racing red on black; slanted condensed caps | Barlow Condensed italic / Barlow Semi Condensed |
| Werf | Stoer | site yellow and black; heavy, honest | Big Shoulders Display / IBM Plex Sans Condensed |
| Couture | Elegant | ivory and black, like a fashion magazine | Bodoni Moda / Jost |
| Rose Noir | Elegant | black, rose glow, gold, like perfume | Cormorant Garamond italic / Jost |
| Champagne | Elegant | satin and champagne, soft luxury | Gilda Display / Manrope |

- **Owner shortcut:** the owner's PRIMO menu starts with a row of Look chips (*Look van je zaak*) for a quick switch; the full settings stay in Kies je Look. Customers never get this row in the real app (the demo shows it to customers only so a prospect can flip through the Looks).
- **Every venue may choose any Look.** The category only suggests one (`suggested_for_nl`); never tie a Look to the owner's gender. Sober categories keep the §14.3 limit (Sereen or Atelier).
- **Stoer Looks put work photos first:** cover photo full width, a "Werk in beeld / Afgeleverd" strip of the owner's own project photos (photo, title, place), the story as one short paragraph. Elegant Looks put the person and the treatment first, with generous white space.
- **No cartoon anywhere in a premium Look**, except games (§16.7.24 keeps its cartoon style): no text outlines, no hard offset shadows, no starburst stickers (they become small flat tags), no drawn props (cup, beer, shelf), no comic speech bubbles, no rotated labels, no shard backgrounds (flat surfaces instead), the owner's portrait as a monogram until a photo is uploaded.
- **Everything follows the Look:** header, Primo button, tabs, cards, buttons, pop-ups (blurred backdrop, soft rise-in), toasts, menu, detail drawer, inputs, reel, portal, the owner screens. Motion stays subtle and stops with `prefers-reduced-motion`.
- **Over ons is an introduction page in every Look (decision 4 Dec 2026), cartoon included:** cover (photo or motif) with name and "Sinds …" tag → tagline → **Welkom bij {naam}.** with the owner's welcome line as a quote → three key facts (since, address, open today until) → *Reserveer* and *Bekijk de kaart* (or the business type's CTAs, §14.3) → **Over ons** (the story; block title editable, default "Over ons") → **Over mij · {voornaam}** (portrait or monogram, role and since, *waarom ik dit doe* in the owner's words (max 200, new field in "Jij achter de toog"), *Mijn tip*, three things to know, the handwritten note) → photos → Kenmerken → En nog veel meer → Praktisch. Every Look styles these blocks with its own fonts, colours and surfaces; no block is hidden by a Look (Sereen keeps its own rule for primeurs). e2e TH7.
- **Reels and promotions stay in every Look (decision 4 Dec 2026):** the same reel slides as in the cartoon Look, each slide in a deep tone of its own colour with a dark fade and white title; the promo sticker ("2+1 GRATIS") stays visible as a flat tag in the accent; promo prices and labels in the order list, the portal and the owner's Acties screen work unchanged.
- **Glans en reflecties (owner setting, Kies je Look):** *Willekeurig* (default: every button and featured card gets its own random delay and duration for the light sweep, so nothing flashes in sync), *Rustig* (one after the other, fixed rhythm) or *Uit*. Only in premium and Rust Looks; never with `prefers-reduced-motion`.
- **Background layers (premium and Rust Looks, owner setting *Achtergrond*: *Mijn foto, wazig* (default) or *Uit*), decision 4 Dec 2026:** two layers under the content, on the customer pages and the owner dashboard. (1) The venue's own cover photo (else the first gallery photo, else the Look's cover gradient), blurred about 16px, slightly saturated. (2) A translucent veil in the Look's background colour (about 55%) so every text keeps its contrast; cards and tiles become translucent (about 78% surface) with a 10px backdrop blur. No drawn or animated scenes, and **no third-party photos**: only photos the venue owns or has a licence for. (The animated tilt-shift miniatures tried on 4 Dec were removed.)
- **Dynamic edges (owner setting *Randen*):** never more than **one** element has a moving edge at a time. On a page, the edge moves every ~5 s to the next visible candidate (Ik ben er, the house tip, the trial card, the recommended plan, the intro's main button), so two neighbours never pulse together; in an open drawer only its first main button, in a pop-up only the pop-up. *Draaiend licht* (a light that runs around that one element, in the Look's edge colour: blue Strak, red Rosso, black Werf, gold Couture/Rose Noir/Champagne, seal red Zen, clay Wabi, sage Matcha), *Puls* (a soft inner glow that breathes) or *Uit*. Stops with `prefers-reduced-motion`.
- **Readable and narrower type:** body text never under 14px, condensed or narrow body fonts for stoer Looks, a display serif for headings only in elegant Looks.
- **Effects per Look:** `effects_nl` in looks.json (Ken Burns cover zoom, light sweep over the main button, moving hazard stripe, gold sheen, satin background).

**Acceptance**
- With a premium Look active, no element outside the games has a text stroke, an offset shadow or a cartoon font (e2e TH2).
- Games keep their cartoon look under every Look (e2e TH3).
- The photo layer and veil render under every premium and Rust Look (customer and owner), no canvas scenes exist, *Uit* works, edges switch between spin, pulse and off, and exactly one element carries the edge at a time and it moves on (e2e TH6).
- Reels keep every slide and their promo sticker, and promotions show in the order list, under every premium Look (e2e TH5).
- Every premium Look renders cover, page, pop-up and owner screens without errors (e2e TH4); contrast test of §14.6 passes for all six.

### 14.1c Rust Looks: interieur, Japans en Aziatisch (4 Dec 2026)
For massage, wellness, yoga, tea houses and every venue that wants neither playful, bold nor glamorous. Same rules as §14.1b (no cartoon outside games, reels and promotions stay, every venue chooses freely). Visual reference: row "Rust" on the Design canvas (https://claude.ai/artifact/QWSpM7GiE7xhinvkCThT8y) and the café demo.

| Look | Feel | Fonts (heading / body) | Depth and texture |
|---|---|---|---|
| Zen | rice paper, stone, sumi ink; quiet and light | Shippori Mincho / Zen Kaku Gothic New | fine paper grain on the background; cards lift with soft layered shadows; cover floats slowly; a red seal-style badge with the venue's initial |
| Wabi | clay, linen, warm earth; slow and soft | Zen Old Mincho / Zen Kaku Gothic New | linen weave texture; arch-shaped cover; floating clay pebbles; round buttons |
| Matcha | sage, bamboo, soft light; fresh and round | Zen Maru Gothic / Zen Kaku Gothic New | cover tilts gently in 3D perspective; rounded cards with deep soft shadows; steam over a cup on the cover placeholder |

- **3D means depth, not gadgets:** soft layered shadows, a slow float or tilt of the cover, textures on the background. All motion stops with `prefers-reduced-motion`.
- **No decorative Asian script** (no kanji or characters as ornament); Japanese influence comes from materials, colour, space and type. Fonts are Japanese type families with full Latin support.
- Suggested for: massage and shiatsu, wellness and spa, yoga and pilates, tea houses, concept stores, interior and home styling (`suggested_for_nl` in looks.json).

### 14.2 Data
- `looks` (slug, name, tokens jsonb, active, sort_order) seeded from looks.json.
- `categories.look_slug`, `categories.accent_color` (defaults).
- `venues.look_slug`, `venues.accent_color`, `venues.cover_url` (the venue's own photo; when empty, the Look's cover motif is drawn).

### 14.3 Renderer rules
- One shared hub renderer. Each Look is a set of CSS custom properties (`--p-bg`, `--p-text`, `--p-muted`, `--p-surface`, `--p-line`, `--p-accent`, `--p-on-accent`, `--p-radius`, `--p-font-heading`, `--p-font-body`, `--p-align`) set on the hub root. Components use only these variables; no hard-coded colors or fonts in components.
- Section order on every hub: cover (photo or motif) → category label → name → tagline → primary + secondary CTA → primeur card → main list (services / products / sessions / work) → one info line (hours, area, stamp card) → "via Primo".
- Primary CTA label comes from the business type: horeca "Reserveer een tafel" / "Bestel & haal af", appointment "Boek een afspraak", capacity "Boek je plaats", shop "Bestel" / "Vraag vooraf aan", mobile "Boek aan huis", quote "Vraag een offerte", starter idea "Laat me weten als je start". Venues may rename within 30 characters.
- The accent is used as a text color (labels, links) only where it reaches 4.5:1 against the surface it sits on; otherwise that text uses `--p-text` and the accent stays on fills, borders and bars (e.g. Werkplaats yellow on white).
- `--p-on-accent` is computed from the chosen accent: black or white, whichever gives the higher WCAG contrast; reject a custom accent that cannot reach 4.5:1 with either.
- Load only the two Google font families of the active Look, `font-display: swap`; fallback to system fonts.
- Looks with `show_primeurs = false` (Sereen) never render primeurs, offers, stamp cards or countdowns, whatever the venue settings say. Venues with category tone `sober` can only choose Sereen or Atelier.
- Starter profiles in phase idea/practice default to Start and show the badge "Nog niet gestart · wachtlijst open"; from phase active they may switch Look.
- Mobile first (390px). On wider screens the hub is centred with max-width 480px on the Look's background; the cover becomes 160px high.

### 14.4 Studio: "Kies je Look"
- Gallery of all active Looks rendered with the venue's own name, logo, services and photo (live preview, not screenshots).
- Accent picker: the Look's 4 accent options plus a custom color with the contrast check above.
- Cover: upload own photo (cropped to the cover ratio) or keep the motif.
- Switching Look never changes content; draft vs published as for the rest of the design.

### 14.5 Category previews
- `/sectoren/{slug}` (§11) shows a phone-frame preview of that category in its default Look with sample content generated from the category (name pattern like "[Naam van je zaak]", its pitch_nl as tagline, its default services/products, its business type CTA).
- Onboarding shows the same preview before the venue enters its own data, so every one of the 121 categories looks finished from the first minute.

### 14.6 Acceptance
- Every non-excluded category renders a preview in its default Look without missing fonts, broken contrast or empty sections.
- Automated contrast test over all Looks × accent options × on-accent text passes 4.5:1 (normal text) and 3:1 (≥24px).
- Switching Look on a venue keeps all content; Sereen hides primeurs even when they exist.
- Lighthouse on a published hub (mobile): performance ≥ 85, accessibility ≥ 95.

---

## 15. Translations (i18n)

- Files: `i18n/nl.json` (nl-BE, source of truth for copy), `i18n/en.json`. French (`fr.json`, for Luik) comes later; keep every key translatable.
- Library: FormatJS / react-intl with ICU MessageFormat. Placeholders `{name}`, plurals `{count, plural, one {…} other {…}}`. Format dates, times and money with `Intl` in `nl-BE` (`€ 13,50`, `di 17 dec`, `14:30`), never by string concatenation.
- Keys are English, dot-separated, by namespace: `common`, `days`, `units`, `auth`, `nav`, `landing`, `hub`, `cta`, `booking`, `status.<kind>`, `shop`, `primeur`, `capacity`, `mobile`, `quote`, `rental`, `starter`, `dream`, `models`, `location`, `orderCode`, `salesKit`, `games` (phase 20), `chair`, `mentor`, `looks`, `studio`, `onboarding`, `moments`, `notify`, `errors`, `legal`, `admin`, `sober`, `stamgast`, `chat`, `broadcast`, `pwa`, `engage`, `lastMinute`, `privacy`, `customerCard`, `insights`, `report`, `crowd`.
- Every status enum value in §5–§7 has a label under `status.<kind>.<value>`; render statuses only through these keys.
- Category names come from the registry (`categories.name_nl` / `name_en`), not from the translation files.
- Tone: customer copy uses informal "je"; the Sereen Look and `tone = sober` venues use the formal "u" keys under `sober` where they exist.
- Flemish word choice: gsm-nummer, reservatie, afhalen, voormiddag/namiddag, btw, ondernemingsnummer (KBO).
- A test fails the build when a key exists in `nl.json` but not in `en.json` (or the reverse), or when a component renders a literal string.
- New keys added in a phase go into both files in the same commit; Matei reviews Dutch copy in the "Vertalingen" tab of the Primo categorieregister sheet.

---

## 16. Stamgast and engagement

Product name: **Stamgast** (nl/en/fr all use "Stamgast"). All interactions in this section run on the engine described in `docs/ENGAGEMENT_ENGINE.md` (commands → events → reactor → deliveries → senders). Pitch: "Your website is your shop window. Primo is your circle of regulars."

### 16.1 Membership (QR → stamgast)
- `memberships` replaces `follows` (migrate existing rows): (venue_id, customer_id, level_id, joined_via: counter_qr|window_qr|scan_in_app|print|invite|hub|referral, consent_marketing bool default false, consent_notes bool default false, birthday_md text 'MM-DD' nullable (never the year), visit_count, last_visit_at, muted bool, joined_at).
- Counter QR per venue (printable A6 from Studio): scan → one-screen join (name, email, two unticked consent boxes) → member. Existing customers join in one tap.
- Every customer has a personal member QR in /me ("Mijn stamgastkaart"); staff scan it to register a visit, a stamp or redeem a perk. One visit per member per venue per 3 hours counts.
- `membership_levels` per venue (name, min_visits, perks_text, sort): defaults "Stamgast" (0), "Vaste stamgast" (10), "Ereklant" (30). Level-up queues a notification.
- Perks: `posts.audience` all|members|min_level; `launches.member_early_hours` (members see and request a launch earlier); birthday treat text per venue, notified once in the birthday week to members with consent_marketing.
- "Je vaste bestelling": a member can save one order or booking as their usual and repeat it in one tap (shop, horeca orders, appointments).
- Staff notes: `member_notes` (venue_id, customer_id, text ≤200 chars, created_by, updated_at), only when consent_notes = true. Visible to venue staff and to the customer ("Wat {venue} over jou bewaart"), who can delete them. UI warns staff not to store health or other sensitive data.
- Customers must be 16+ to give marketing consent or join contests.

### 16.2 Private chat
- `conversations` (venue_id, customer_id, last_message_at, venue_unread, customer_unread) + `messages` (conversation_id, sender: venue|customer, sender_user_id, body ≤1000, image_url nullable, created_at, read_at). Supabase Realtime.
- Only members can start a chat; the venue can start one only with members who have consent_marketing or an open booking/order/request.
- No phone numbers or emails shown to the other side. Auto-reply outside opening hours (venue text). Customer can mute or block; venue can block. Report button for both → admin queue.
- Retention: messages deleted after 12 months; members can delete their side.
- Rate limit: 20 messages per conversation per hour per side.
- Quick replies for staff (saved snippets). Chat also opens from a booking, order or quote ("Vraag over je reservatie").
- **Workload control (so an enthusiastic crowd never buries the owner):**
  - Chat mode per venue: **Uit** (no chat; customers see "Bel ons" / "Stel je vraag in de winkel") · **Alleen over reservaties en bestellingen** (default for horeca and shops: chat only opens from an own booking/order/quote) · **Open voor leden**.
  - **Chat hours** (e.g. 10–17u); outside them the composer shows the auto-reply and the expected answer time; messages still arrive.
  - **Answer-time badge** shown to customers ("Antwoordt meestal binnen 2 uur"), computed from the last 30 days; never shown when fewer than 10 chats.
  - **FAQ first:** before a new chat starts, Primo shows matching answers (opening hours, assortment search §16.7.14, parking, prices) — "Staat je antwoord hier niet? Stuur je vraag".
  - Max 3 open conversations per customer per venue; one message per minute from a customer when the venue hasn't answered yet.
  - Staff with the right role can answer; conversations can be assigned; "Gesloten" moves a chat out of the queue.

### 16.3 Broadcasts (messages to many)
- `broadcasts` (venue_id, title ≤60, body ≤300, link (internal: post, launch, poll, service), audience jsonb, channels: push|email|both, scheduled_at, status: draft|scheduled|sent|cancelled, recipients_count, opened_count).
- Audience filters: all members with consent | level ≥ X | interested in launch X | pre-requested product X | no visit for N days | postcode list | birthday this month.
- Cap: max 2 broadcasts per rolling 7 days per venue (platform setting), live moments (16.5) excluded but limited separately. Quiet hours 21:00–08:00 (scheduled sends move to 08:00).
- Every message has a one-tap mute for that venue. Sober-tone venues cannot send promotional broadcasts, only service messages.
- Studio shows reach (recipients), opens and the resulting bookings/orders within 48h.

### 16.4 Push and app install (PWA)
- Primo is an installable PWA (manifest, service worker, icons per venue hub shortcut).
- Web Push with VAPID keys; `push_subscriptions` (user_id, endpoint, keys, user_agent, created_at). Android/desktop: ask after the first meaningful action (join, booking), never on first page load. iPhone: push only after "Zet op je beginscherm"; show a short illustrated how-to.
- Per-customer notification settings: per venue on/off, categories (bookings, offers, live moments, chat).
- Fallback channel: email for anyone without push.

### 16.4.1 Meldingen-inbox en teller op het app-icoon (notification inbox and app badge)
**Inbox:** every customer and owner has one **Meldingen** inbox (bell icon in the header, left of PRIMO•, with a red counter bubble showing unread items, "9+" above 9). Items: new evenement (event) at a followed venue, spotlight tonight, new primeur/offer, reward ready, level-up, booking confirmations and changes, chat messages, last-minute spots, job/call replies (owners: new bookings, orders, applications, staff swap requests). Each item: venue badge, title, one line, time, unread dot; tap → the item's detail window (§16.7.4); swipe or "Alles gelezen".

**Evenementen (events) as notifications:** when a venue publishes a new event (gig, spotlight, quiz, workshop, market…), members of that venue who switched on "Evenementen" get an inbox item and, if push is allowed, one push. Limits so it never becomes spam: max 1 event push per venue per day; when several followed venues publish events on the same day, Primo sends **one bundled push** ("3 nieuwe evenementen in je buurt") at the customer's chosen time (default 18:00); quiet hours 22:00–08:00 (§16.3); events count toward the venue's weekly broadcast cap (§16.3). Per-venue and per-type switches in the customer's settings; one tap "Stil voor deze zaak".

**Counter on the phone's app icon:** the installed Primo app shows the number of unread inbox items on its icon with the Badging API (`navigator.setAppBadge(unread)`, cleared with `clearAppBadge()`), set from the page and from the service worker when a push arrives:
- iPhone/iPad: number badge works for the Home-Screen app (iOS/iPadOS 16.4+), after the customer has allowed notifications.
- Android: the browser's Badging API is not supported; Android shows a **dot** on the installed app's icon when there is an unread notification, not a number. The number is always visible inside the app (bell counter).
- Windows/macOS: number badge when installed from Chrome or Edge.
- Feature-detect before calling; never let a missing API break anything; the counter equals the inbox's unread count (one source of truth, `notifications.read_at`).
- A future native wrapper (store app) could show numbers on more Android launchers; not in this phase.

**Vibration and actions:** pushes that ask for a quick answer ("Ben je er nog?", §16.7.18; a last-minute spot, §16.5) are sent with a vibration pattern (`vibrate: [200, 100, 200]`) and action buttons ("Ik ben er nog" / "Ik ben weg"); other pushes use the default short vibration. Platform reality: Android Chrome honours the pattern and shows the action buttons; iOS Web Push uses the system's own sound/vibration and shows no action buttons, so tapping the push opens the app on the same question. In the open app, `navigator.vibrate` gives a short buzz on Android; iOS Safari does not support it (silently skipped). Customers can switch vibration off ("Trillen bij meldingen").

**Data:** `notifications` (id, user_id, venue_id, kind, title, body, link_kind, link_target, created_at, read_at, pushed_at, bundle_id), `notification_prefs` (user_id, venue_id null, kind, enabled, bundle_time), `event_publications` (id, venue_id, source: spotlight|gig|workshop|market|other, source_id, published_at). RPC `unread_count()`.

**Acceptance:** publishing an event creates inbox items for opted-in members within 1 minute; two venues publishing on the same day give one bundled push at 18:00; no push between 22:00 and 08:00; the bell counter and the iOS icon number match the unread count and clear when read; on Android the icon dot appears with an unread push and the in-app counter shows the number; a venue muted by the customer sends nothing.

### 16.5 Last-minute and live moments
- Last-minute: when a table, appointment or session place frees up within 24h, the venue can (setting: off | ask me | automatic) offer it to members who opted in to "last-minute plekjes". First to confirm gets it; others see "Al vergeven".
- Live moments: one-tap venue buttons with editable text, e.g. "Vers uit de oven", "Terras is open", "Nog plaats vanavond". Max 1 per day, only to members who opted in to live updates, max 15 minutes delivery delay or dropped.
  - **Own text:** "Wat gebeurt er nu?" (≤ 50 chars, the presets only fill this field), extra line (≤ 120), button (Reserveer / Bestel / Agenda / Geen knop), optional link (§16.7.13).
  - **How long visible:** 1 uur · 3 uur (default) · Tot sluiting (from the opening hours, §16.7.14). After that it disappears from the portal by itself.
  - **Manage:** the Live moment screen starts with "Lopend" (text, "Verdwijnt om 18:40", **Aanpassen**, **Stoppen**). Aanpassen changes the text, button, link or duration without a new notification. Stoppen removes it from the portal at once (one confirmation; a notification already delivered cannot be recalled, and the confirmation says so). Editing does not reset the 1-per-day count; stopping does not give a new one.

### 16.6 Interaction
- Polls: question + 2–4 options (text or image), ends_at, members vote once, results after voting. "Make it a primeur" turns the winning option into a draft launch (§6).
- Challenges (stamp quests): a set of N distinct services/products to try within a period; progress per member via staff scan; reward text on completion.
- Bring a friend: member shares a personal invite link; when the friend joins and registers a first visit, both get a stamp. One reward per friend; the friend must be new to that venue; max 10 rewards per member per year.
- Contests — Belgian law: participation always free, never tied to a purchase, and the winner is chosen by knowledge, skill or creativity, never by chance (no draws, wheels, scratch cards). Contest types allowed: quiz with tie-breaker question, best photo/creation judged by the venue. Each contest has its own rules page (organiser, period, prize, how the winner is chosen) and a max prize value set by platform admin. Members 16+.
- Reviews: after a completed visit, invite every customer the same way to leave a Google review (venue sets its Google review link) and, separately, offer private feedback to the venue. Never filter who gets the Google link based on a rating (no review gating).

### 16.7 Discovery network
- Hub block "Ook in de buurt": active partners (§8) first, then up to 3 nearby venues of other categories (never the same category). Venues can switch it off.
- /me suggestions based on categories the customer follows and the moments pages; no sharing of one venue's customer data with another.

### 16.7.1 Drukte-meter (crowd meter)
Customers see at a glance how busy a venue is now, and when it is usually quiet. No cameras, wifi or phone tracking: only signals Primo already has, always labelled with where the estimate comes from.

**Levels (text + colour + icon, never colour alone):** Rustig · Gezellig druk · Erg druk · Vol / Volzet (capacity and reservation types). Shown as a small pill on the venue page and in "Ontdek je buurt" results.
**Gauge display:** on the venue page and in the owner app the meter is a **half-circle gauge** (speedometer style) in flat cartoon style: 2.5 px marine outline, four coloured zones from left to right — green `#3FAE49` (Rustig), yellow `#FFC61A` (Gezellig druk), orange `#FF8A1A` (Erg druk), red `#E0302A` (Vol) — a marine needle with a round cap, and the level name + icon in text under the needle (so it never relies on colour alone; zone colours are not used for text). The needle swings to a new level in 600 ms with a slight overshoot (reduced motion → jumps). Sizes: 120 px wide on the venue page and in the owner dashboard tile, 56 px mini-gauge in "Ontdek je buurt" results (with the level as text beside it). The comic speech bubble (below) points at the gauge. In the owner app the **slider and the gauge are the same control**: dragging the needle or tapping a zone sets the level. Agenda meter for professionals (below) uses the same gauge with its own labels (Ruimte · Goed bezig · Druk · Volgeboekt). **Two colour modes:** *Kleur* (green → red, default for horeca, capacity and Speels/Vrolijk skins) and *Neutraal* (four steps from light steel `#D3D8E0` to marine `#10203F`, default for Vakwerk skins and the only mode for sober-tone venues); the owner can switch between them. Labels, icons and needle behave the same in both modes. **On the customer side** the gauge appears as a 96 px tile on the venue home screen (replacing the "Drukte nu" pill, level as text under it) and full size (160 px) in "Drukte nu" (§16.7.9) with source label, best moment today and "Laat me weten als het rustiger is".

**Sources, in priority order:**
1. **Reported by the venue** (one tap in the venue app or counter tablet: Rustig / Druk / Erg druk / Vol). Valid 90 minutes, then it falls back. Label: "Gemeld door de zaak · 12 min geleden".
2. **Live estimate from Primo data**, only when enough signals exist: reservations or bookings in the current hour vs capacity (horeca tables, capacity places, appointment slots), Bestelcode scans and stamps in the last 30 minutes vs that venue's own normal level. Label: "Geschat op basis van reservaties en bestellingen".
3. **Typical pattern** (no live data): from the venue's own busy-hours history (§17.6 heatmap, ≥ 6 weeks of data): "Meestal druk rond 12u–13u". Label: "Op basis van vorige weken".
- No reliable source → no meter (never a guess shown as fact).

**Extras for customers:**
- **"Beste moment om te komen"**: the quietest open hour today, from the typical pattern.
- **"Laat me weten als het rustiger is"**: one push when the level drops to Rustig within the next 3 hours; then the subscription ends (counts toward §16.3 caps; requires push permission).

**Venue controls:** switch the meter on/off; choose which sources may be shown; "Vol" can link to the waitlist or last-minute (§16.5). Default: on for horeca and capacity types, off for appointment and shop types (owner can turn it on).

**Owner control (interactive):** the owner (or staff on the counter tablet) drags a 4-stop slider (Rustig → Vol) with a live preview of what customers see; the setting overrides the estimate for 90 min (or "tot sluiting"). One-tap "Terug naar automatisch".

**Comic speech bubble ("Wat is er te doen?"):** above the meter a comic-style speech bubble (Lilita One text, §16.7.3; rounded box with a tail pointing at the meter, 2 px ink outline in the Look accent, slight tilt, short "pop" animation; static under reduced motion). It holds:
- **A funny line per level.** Default lines are picked at random from the list below; the owner can choose one or write their own (≤ 60 chars, basic word filter).
- **An optional reason** with an end time: chips + short free text (≤ 60 chars). Horeca/eating: Live muziek · Verjaardagsfeest · Trouwfeest · Voetbal op tv · Quiz · Proeverij · Nieuwe primeur · Optreden · Privéfeest (deels gesloten). The bubble shows e.g. "Zo vol als een ei! · Vanavond live muziek vanaf 21u". The reason disappears at its end time.
- Bubble text is real text (screen readers read it), never inside an image.

| Level | Default lines (nl) | |
|---|---|---|
| Rustig | "Drie man en een paardenkop" · "Hier kan je een kanon afschieten" · "Er is hier geen kat" · "Kom gerust, je hebt de beste plek" | |
| Gezellig druk | "Het borrelt hier" · "Gezellig vol, er is nog plaats voor jou" · "Het loopt hier lekker" | |
| Erg druk | "Het is hier een bijenkorf" · "Over de koppen lopen" · "Het is hier een gekkenhuis" | |
| Vol / Volzet | "Zo vol als een ei" · "Geen speld tussen te krijgen" · "Stampvol! Probeer last-minute" | |

**For professionals without a venue (aan huis, offerte, dreamers once active):** the same meter becomes an **agenda meter** (how busy the agenda is this week, from bookings/jobs, or set by the owner), with its own bubbles:
| Level | Default lines (nl) |
|---|---|
| Ruimte | "Nog plaats in mijn agenda, bel gerust" · "Ik heb tijd voor je klus" |
| Goed bezig | "De zaken draaien goed" · "Het loopt als een trein" |
| Druk | "Mijn agenda puilt uit" · "Ik draai overuren, maar vraag gerust" |
| Volgeboekt | "Volgeboekt tot {date}" · "Zet je op de wachtlijst, ik bel je terug" |

Reasons for professionals: Grote klus bezig · Seizoensdrukte · Op vakantie tot {date} · Nieuwe dienst.

**Privacy:** only aggregates per venue per hour; no individual check-ins shown; nothing stored about who was there for the meter (the inputs are the existing bookings, scans and stamps, already covered by §17).

**Data:** `crowd_reports` (id, venue_id, level, reported_by, created_at, expires_at, bubble_line, reason_kind, reason_text, reason_until); `crowd_lines` (business_mode: venue|agenda, level, text_nl, text_en, active) seeded from the tables above; `crowd_typical` (venue_id, weekday, hour, level, sample_weeks) refreshed nightly; `crowd_alerts` (venue_id, user_id, created_at, expires_at, sent_at); computed RPC `venue_crowd_now(venue_id)` → {level, source, updated_at, best_time_today}.

**Acceptance:** a venue report shows within 5 s and expires after 90 min; with too few signals no live estimate is shown; the pill always shows its source label; "Laat me weten" sends exactly one push and stops; a screen reader reads the level and the bubble as text; a reason disappears at its end time; professionals see the agenda meter and its own lines.

### 16.7.2 In de spotlight (artist / DJ highlight)
Cafés, bars and other venues put tonight's DJ, band or artist in the spotlight: a short pop-up with a photo and a small burst of stars when a customer opens the venue page. The owner (or staff with the "marketing" role, §3.8) sets it up in under a minute.

**What the owner fills in (one spotlight = one act):**
- Name of the act (required, ≤ 40 chars), e.g. "DJ Ruben" or "The Kempen Blues Band".
- Type (chip): DJ · Band · Zanger(es) · Singer-songwriter · Artiest · Comedian · Spreker · Andere.
- Badge: **Lokaal talent** (local artist) or **Te gast** (invited artist), optional.
- One photo (through the media pipeline of §7.11: EXIF/GPS stripped, three sizes, focal point). Spotlight photos do not count toward the gallery limit; they are deleted 30 days after the event unless the owner pins them to the gallery.
- Date, start time and end time (or "tot sluiting"); up to 3 acts per day form a **line-up** (shown in time order).
- Short text ≤ 140 chars (e.g. "Vinyl-only, soul en funk").
- Optional links: Instagram, Spotify, SoundCloud, YouTube, website, or the artist's own Primo page (venue or dream page, §7.10) — shown as buttons, nothing third-party loads before a tap.
- Entry: Gratis · Inkom €{price} · Reserveer (links to the venue's booking flow when it has one).
- Required checkbox: "De artiest is akkoord dat we naam en foto tonen." (portrait rights). Without it the spotlight can be saved only without a photo.

**What the customer sees:**
- **Pop-up card** when they open the venue page while a spotlight is "on" (from 18 hours before the start until the end time): photo (4:5 crop with focal point), name, type and badge, time ("Vanavond vanaf 22u"), text, entry, link buttons, and "Sluiten". Shown **once per spotlight per device** (remembered in localStorage, wrapped in try/catch; if storage fails it simply shows again next visit). Never shown during Bestelcode, checkout or booking flows, and never on top of another dialog.
- **Star burst:** when the card opens, 8–12 small stars and dots in the venue's Look accent and a soft gold pop outward from behind the photo and fade (CSS/SVG only, ≤ 1.2 s, once, no sound, ≤ 4 KB). Same shape language as the crowd bubble (§16.7.1): 2 px ink outline, slight tilt on the badge. `prefers-reduced-motion` → no burst, the card just fades in.
- **After closing:** a slim "In de spotlight" strip at the top of the venue page (star icon, name, time) that reopens the card; the line-up shows as a small list.
- **Ontdek je buurt:** a star pill "Vanavond live: DJ Ruben" on the venue card; filter chip "Live vanavond".
- **Crowd meter link:** while a spotlight is on, the crowd bubble reason (§16.7.1) is pre-filled with "Optreden · {name} vanaf {time}"; the owner can change it.
- The card is a real dialog: focus moves into it, Esc and the close button close it, focus returns; name and time are real text.

**Optional, one tap each:** send a broadcast to members (counts toward the §16.3 caps), post as a live moment (§16.5), or share a ready-made 1080×1350 image (photo + name + time + venue + QR to the venue page) for Instagram/WhatsApp status, generated in the browser.

**Defaults:** on for cafés, bars, clubs, feestzalen and restaurants (horeca and capacity types); any other venue can switch it on. Dreamers and venues that are DJs/bands themselves can link to the spotlights where they play ("Waar speel ik?" list on their own page, only when the venue tagged them by their Primo page and they accepted).

**Safety:** basic word filter on name and text; a "Meld dit" link on the card (goes to platform admin); the artist can ask for removal via that link and the venue is notified; spotlights are archived (not deleted) after the event for the venue's own stats (views and taps per spotlight, §17).

**Data:** `spotlights` (id, venue_id, act_name, act_type, badge: local|guest|null, photo_id, starts_at, ends_at, until_closing, text, links jsonb, entry_kind, entry_price_cents, consent_photo, consent_by, linked_page_id, linked_page_accepted, status: draft|on|archived, created_by, created_at); `spotlight_stats` (spotlight_id, day, card_views, link_taps, shares). RLS on venue_id; public read only for status = on and the 18 h window.

**Acceptance:** a spotlight saved for tonight pops up on the venue page with the star burst once per device and not again after closing; reduced motion shows no burst; the pop-up never appears during checkout or booking; without the consent box no photo is shown; the strip reopens the card; "Vanavond live" appears in Ontdek je buurt and disappears after the end time; the photo is deleted 30 days after the event unless pinned; a screen reader reads the name, type and time.
- **Uit de spotlight halen:** one tap in the spotlight screen ends it now: the pop-up, the reel slide and the portal item disappear for customers within a minute; the act stays in the agenda. Saving a (new) act puts the spotlight back on.

### 16.7.3 Pop-ups in spelstijl (game-style pop-ups)
One shared `GamePopup` component gives Primo's important moments the feel of a mobile game: a chunky, slightly tilted card, a sticker badge, item tiles and one big "juicy" button. Used by: In de spotlight (§16.7.2), Beloning claimen (stamp card full, §16.1/§9), Primeur launch (§6), Last-minute plekje (§16.5), Welkom stamgast (first join) and Challenge voltooid (§16.6).

**Look (per venue Look, §11):**
- **Cartoon fonts (free, self-hosted):** titles and stickers in **Luckiest Guy** (Apache 2.0), buttons, tile counts and the comic crowd bubble (§16.7.1) in **Lilita One** (SIL OFL). Both are lookalikes of the chunky mobile-game style, not copies of any game's font. Titles: uppercase, 3 px dark outline (`-webkit-text-stroke` + `paint-order: stroke fill`), a 3 px hard drop shadow, two-colour words (white + gold). Buttons: white or dark text with a 2 px outline. Body text (descriptions, prices, legal lines) stays in the normal Look font for readability. Font files are WOFF2 subsets (Latin + Latin-1 incl. é, ë, ï, ç), served from Primo's own domain with `font-display: swap`, ≤ 40 KB together, loaded only when a pop-up or bubble is shown — never from Google's servers (GDPR: no visitor IP sent to Google).
- Card: solid Look accent panel, 3 px dark outline, 4 px offset "hard" shadow (no blur), tilted −2°; title in a heavy display font with outline ("Vanavond live!", "Beloning!"), the second word in a contrasting colour.
- Panel background (no blank flat areas): two layers inside the card, clipped to its rounded corners. (1) **Shards**: 4–6 large angular "lightning" wedges radiating from one corner, in a lighter (+12 % white) and a darker (−15 % navy) shade of the panel colour. (2) **Motifs**: a small repeating pattern at 10–14 % opacity that fits the moment: music notes and vinyl for spotlight, stars and coffee beans for rewards, sparkles for primeurs, clocks for last-minute, hearts for welcome, trophies for challenges. Both are inline SVG (≤ 3 KB), drawn from the Look colour so they work on every venue's palette; text keeps its outline so contrast stays readable. Under reduced motion they stay still; otherwise the motif layer drifts slowly (20 s loop).
- **Protruding titles and stickers (all game-style surfaces: pop-ups, portals, reel cards, spotlight card, level medal):** the title sits on the card's top edge — about half inside, half outside, directly over the background — and the sticker overlaps a card corner with 30–40 % of it outside the card, slightly tilted. This makes the card feel like it pops out of the screen. Rules: the container leaves room for the overhang (extra top margin = half the title height; the reel viewport gets top padding so titles are not clipped); overhangs never cover another card's text or the header; stickers keep a 44 px tap-free zone (they are decoration, not buttons). **Motion:** stickers idle with a gentle wobble (rotate ±3°, scale 1 → 1.06, 2.8 s loop, staggered per sticker) and a quick "pop" (scale 1.15 → 1) when the card appears; titles drop in from 12 px above with a short bounce. `prefers-reduced-motion` → static, no wobble.
- Sticker badge: star or burst shape in red/gold, tilted ~8°, short text ("Nieuw", "Gratis", "-20%", "Lokaal talent").
- Item tiles: rounded squares with an icon or photo and a count ("1×", "10/10").
- Big button: solid gold (or Look accent), 3 px outline, a 5 px darker "bottom lip"; on press it moves down 4 px (lip shrinks), so it feels like a physical button. Text 1–2 words: Claim · Ik kom! · Bekijk · Pak 'm · Reserveer · Bestel.
- Close "×" in its own outlined square, always visible from the first frame, ≥ 44×44 px.
- Motion: card pops in (scale 0.6 → 1.05 → 1, 350 ms), star/coin burst (§16.7.2) behind it; on Claim a short coin/confetti burst and a counter that ticks up. `prefers-reduced-motion` → fade only.

**Four pop-up styles per category** (seed columns `Pop-upstijl` and `Pop-up motief` in categories.csv; DB `categories.popup_style`, `categories.popup_motif`). Same component, same button mechanics, different volume:

| | **Speels** (playful) | **Vrolijk** (cheerful) | **Vakwerk** (professional cartoon) | **Sereen** |
|---|---|---|---|---|
| For | horeca, bakery, ice cream, chocolate, toys, pets, parties, DJ, music, flowers, dance, barber (skin barbershop) | beauty, hair, fashion, retail shops, food specialists, lessons, photographer, wedding | trades (plumber, electrician, roofer…), auto and bike repair, cleaning, moving, business services, coach, care (later) | funeral director, stone mason |
| Tilt | −2° | −1° | 0° (straight) | — |
| Title font | Luckiest Guy, uppercase, 3 px outline + hard shadow | Lilita One, mixed case, 2 px outline | Lilita One, sentence case, 2 px outline, no shadow | Look font |
| Sticker | red starburst | round badge | rectangular label (like a work tag) | none |
| Background | shards + motifs 14 % | soft shards + motifs 10 % | blueprint lines + light grid + line-icon motifs 8 % | plain |
| Burst | 10–14 stars/coins | 6 small sparkles | none: a check-mark stamp on the button after tapping | none |
| Sounds (when on) | pop, tap, sparkle, whoosh | pop, tap, soft sparkle | one soft click | none |
| Colours | saturated Look accent + gold | Look accent + soft gold | Look navy/steel + one signal colour (safety yellow or Look accent) | — |
| Copy tone | "Vanavond live!", "Claim" | "Nieuw bij ons", "Bekijk" | "Plaats vrij in de planning", "Plan in", "Vraag offerte" | formal "u", no pop-up |

- Sereen and `tone = sober` venues never get game pop-ups; they only see plain service dialogs (Look Sereen, §14). Excluded categories have no style.
- A venue may move **one step** quieter or livelier (Speels ↔ Vrolijk ↔ Vakwerk), never into or out of Sereen.
- Care categories (Zorg, later) use Vakwerk with reward, discount and primeur pop-ups switched off by default (healthcare advertising rules, OPEN_CHECKS 22).
- Motifs come from a shared library of ~120 simple SVG symbols (one colour, ≤ 300 bytes each); each category lists three, e.g. bakker: croissants, korenaren, broodjes; loodgieter: buisbochten, druppels, moersleutels; garage: moersleutels, tandwielen, bouten. Vakwerk motifs are drawn as thin line icons, Speels/Vrolijk as filled cartoon shapes.

**Skins: one per category** (seed `seed/popup_skins.json`, 117 presets; column `Pop-up skin` in categories.csv; DB table `popup_skins`: key, category_slug, style, palette {panel, accent}, texture, motifs[3], sticker, burst, sound_set, title_example_nl). A skin swaps palette, background texture, motifs, sticker shape, burst and sounds; the style (Speels / Vrolijk / Vakwerk) keeps deciding tilt, fonts, burst size and fair-play rules. Examples:
- **garage-olie** (Garage, Vakwerk): dark steel panel, subtle oil stains on a checker-plate texture, wrenches/gears in line art, work-tag sticker, ratchet click.
- **nagel-lak** (Nagelstudio, Vrolijk): hot pink, nail-polish splashes and press-on nail tips, nail-polish-bottle sticker, sparkles.
- **bakker-bloem** (Bakker, Speels): warm crust brown, flour dust, croissants and wheat ears, paper-bag sticker, shop-bell "ting".
- **barbershop** (Barbier, Speels): charcoal + brass, barber-pole stripes, razors/moustaches/combs, crest sticker, razor "shing" + clipper buzz.
- **manege-western** (Manege / ruitersport, Speels): saddle-brown panel with a wooden-fence and hay texture, horse heads, horseshoes, cowboy hats and saddles as motifs, horseshoe sticker, horseshoe burst, clip-clop sound; 3D motifs: a cowboy hat and a saddle.
- **tattoo-inkt** (Tattoo, Vrolijk): black with red, ink splatter and flash-sheet swallows, banner sticker, needle buzz.
- **frituur-neon** (Snackbar / frituur, Speels): night blue with neon yellow tubes, fries and sauce pots, fries-cone sticker, a short sizzle.
- Vakwerk skins stay calm: textures are technical (blueprint, pipe plans, tile grids, brick bond, wood grain, circuit tracks, chart paper), motifs are line icons, the sticker is always the work tag, the burst is a check mark and the sound one soft click.
- A kapper may pick the barbershop skin, a barbier may pick standaard (built from the Look); any venue may switch between its own skin and standaard.
- **Libraries** (shared, inline SVG, one colour, recoloured from the palette): textures (~107, ≤ 2 KB each), motifs (~200 symbols, ≤ 300 bytes each), stickers (42 shapes). Sound sets (Web Audio, synthesised, no files): pop, pop-soft, chime, bel (shop bell), fizz (bubbles), sizzle (frying), ratchet, spray, click, shutter (camera), page (page turn), scratch (record), drum, bubble, needle-buzz, shing-buzz, hoefgetrappel (clip-clop: four short filtered noise taps).
- **Build order:** the component and the libraries grow in batches. Batch 1 = the categories of the first 10 venues signed in Turnhout plus standaard; the other skins fall back to standaard (Look colours + the style's generic shards) until their textures and motifs exist. A skin is only switched on when its texture, motifs and sticker are drawn and reviewed on a phone.

**Sound effects (zero cost, no files):** generated with the Web Audio API (short oscillator blips, ≤ 0.4 s, quiet, a few bytes of code):
- pop (card appears), tap (button press), sparkle (claim / reward), whoosh (close).
- **Off by default.** A speaker toggle sits in the card and in customer settings; the choice is remembered per device (localStorage in try/catch). Sound only ever plays after the customer's own tap (browser autoplay rules) — never on page load, never with the phone in silent mode where the browser honours it.
- Vibration: a 20 ms tick on Claim where the browser supports `navigator.vibrate` (Android); nothing on iPhone.

**Fair-play rules (Belgian/EU consumer law, DSA art. 25 dark patterns):**
- The button never pays directly: "Bestel"/"Reserveer" opens the normal checkout or booking flow with a clear price; "Claim" only gives what the venue already promised (free reward, stamp, code).
- A discount sticker ("-20%") only when a real reference price exists: the lowest price for that product in the previous 30 days (Belgian price-reduction rule, WER art. VI.18). Otherwise the form only allows "Nieuw", "Gratis" or a custom non-price word.
- A countdown only for a real end time stored on the item; no fake timers, no "nog 2 over" unless stock is tracked.
- No confirmshaming ("Nee, ik hou niet van gratis koffie"); the close button is a plain "×" / "Sluiten".
- At most **one** pop-up per venue page visit; priority: Beloning claimen → Last-minute → Spotlight → Primeur → Welkom. Each pop-up once per device per item; never during checkout, booking or Bestelcode; never on top of another dialog.
- Rewards for minors: alcohol items never appear in a pop-up for members under 18 (§9).

**Venue controls:** turn each pop-up kind on/off; choose sticker text and button word from the allowed list; preview "Zo ziet je klant het" with sound toggle.

**Data:** no new tables; `popup_seen` is local to the device; `popup_stats` (venue_id, kind, item_id, day, shown, cta_taps, closes) for the venue's own stats.

**Acceptance:** only one pop-up per visit, in priority order; the × is visible and works from the first frame; with sound off (default) nothing makes a sound; with sound on, sounds play only after a tap; a "-20%" sticker cannot be saved without a valid 30-day reference price; no countdown without a stored end time; "Bestel" opens checkout, never pays; reduced motion shows fades only; screen readers read title, items and button as text.

### 16.7.4 Primo-knop (owner waterfall menu)
In the venue app the owner keeps the daily actions on screen (bookings, orders, chat, crowd slider). Everything to **personalise, promote and organise** sits behind one button in a **static top header** (owner app only):
- **Header bar:** slim, 44 px high plus the phone's safe area, full width, always visible (does not hide on scroll), the venue's colour scheme (§16.7.8; vibrant by default for Speels and Vrolijk skins, Rustig crème for Vakwerk and Sereen) with a 1 px hairline at the bottom; flat, no shadow. Left: the **header badge**. Default: the OnePigeon badge — the white OnePigeon bird on a marine-blue rounded square (28 px, `design/media/onepigeon-bird-white.png`; tap → "Over Primo · een product van OnePigeon"). **Own badge:** the owner can replace it with the venue's own logo or symbol (Primo-knop → Uitstraling → Skin en thema → Badge):
  - **Upload:** JPEG, PNG, WebP or HEIC (no SVG uploads, to avoid script risks), max 10 MB; goes through the media pipeline (§7.11: EXIF/GPS stripped, resized, WebP versions at 56/112/256 px). A square crop tool with zoom and drag shows the badge at real size in the header, in light and dark mode. Transparent PNGs sit on white or on the venue colour (owner's choice); photos fill the square.
  - **Or pick:** initials in the venue colour (auto-contrast, §16.7.8), or one symbol from the skin's motif library (§16.7.3) on a colour of choice.
  - The badge is a rounded square of 28 px with a 1.5 px white ring so it stays visible on every header colour; the same badge is used in the customer header (§16.7.9), the share images and the PWA icon (with a padded 512 px version).
  - Required checkbox on upload: "Dit logo is van mijn zaak of ik mag het gebruiken." A "Meld dit" path exists via platform admin; admin can reset a badge to initials.
  - The OnePigeon attribution then stays in the menu footer ("Primo · een product van OnePigeon") and in Instellingen → Over Primo, so the badge spot belongs fully to the venue. Next to it: the venue name and a one-line status in fitted text (max 1 line).
- **Primo button** flush in the top-right corner: exactly the header's height, no outline, no shadow, no overhang, one solid colour (marine blue `#10203f`) with "PRIMO" in white in the display font, followed by the **orange brand dot** ("PRIMO.", dot `#FF7A1A`, same dot as the "primo." wordmark on primoapp.org). The dot sits on the text baseline at the bottom right, like a full stop: a circle of 0.22 em, 0.06 em after the last letter, its bottom aligned with the baseline. When the button flips to white (§16.7.8) the dot becomes deep orange `#C2410C` so it keeps ≥ 3:1 contrast. The dot stays visible when the button shows ×. On tap it switches to an × in the same colour block.
- **Waterfall menu, vertical:** tapping PRIMO• drops an **opaque** white panel straight down from under the button (right-aligned, 264 px wide, max 90 % of the screen width). The panel unrolls top to bottom (clip reveal, 240 ms), then its rows fall in one after another from above (translateY −14 px → 0, 35 ms apart, 200 ms each). The panel is only as tall as its content (max 75 % of the screen height, scrolls inside beyond that) — no empty space below the last row. The tabs are **stacked vertically** as full-width section headers (icon + label, 44 px, one under the other, never side by side): tapping a header opens it like an accordion and its rows fall in below it (vertical cascade); the other headers move down; only one section is open at a time (first time: Mijn pagina, afterwards the last used). Rows: 48 px high, icon + label (15 px, marine `#10142a`) + hint (12 px, dark grey `#4a4a46`, 8.9:1 on white), thin dividers, flat. No light-grey text anywhere in the menu: every label meets 4.5:1 against its background (§16.7.8); the open header is marine on a soft tint of the venue colour with a 4 px left bar in the venue colour (or marine if that colour is below 3:1 on white). A light dim layer covers the rest of the screen; tap it to close.
- **Detail window from the right:** tapping a row opens that item's window, which slides in **from right to left** over the menu (260 ms), right-aligned under the header, 92 % of the screen width. Its height follows its content (min 40 %, max 85 % of the screen height, scrolls inside beyond that), so short settings never leave a big blank area. Top bar of the window: "‹ Terug" (back to the menu, same tab), the item title, ×. Swipe right or Android back = Terug.
- Default visual theme is **Vlak cartoon** (flat: outline + hard offset shadow); no floating button at the bottom.
**Pinned on top of the owner's waterfall, above the tabs: "Jouw Primo-code"** — a 52 px QR thumbnail, the short code (`PR 7K4Q 2M`) and the line "Gemaakt bij je eerste aanmelding · {date}" on a soft tint of the venue colour; tap → the Primo-code screen (§16.7.22), which repeats "Gemaakt bij je eerste aanmelding op Primo, {date}. Dit is je code voor altijd." Always visible for owners and managers, also for Sereen venues; staff see it too (they need it at the counter).

**Items, in five tabs (only those the role may use, §3.8).** The menu opens on the last tab used (first time: Mijn pagina); long tabs scroll inside the panel.
- **Mijn pagina (the venue's own landing page, §16.7.14):** Voorkant (hero photo with Verbeter, name, slogan, sticker) · Ons verhaal · Foto's (gallery) · Kenmerken · Openingsuren en contact · Aanbod (bulk lists) · Uitgelicht · Bekijk als klant (switches to the customer view of the page, with a "Terug naar bewerken" bar).
- **Uitstraling (look):** 1. Pop-ups en stickers (§16.7.3) · 2. Skin en thema (§16.7.5) · 3. Lettertypes (§16.7.5) · 4. Geluiden.
- **Promotie:** Uitnodigen (§16.7.23) · 5. In de spotlight (§16.7.2) · Reel (§16.7.11) · Portalen (§16.7.12) · 6. Live moment sturen (§16.5) · 7. Drukte-meter en tekstballon (§16.7.1) · Drukwerk (§16.7.21) · Kaart en prijzen and Acties (§6.1) · 8. Deelbeelden en QR (§5.4.1).
- **Organisatie:** Scannen (§16.7.19) and Primo-code (§16.7.22) · 9. Agenda (§16.7.6) · 10. Personeel (§16.7.7).
- **Overzicht:** 11. Statistieken (§17) · 12. Instellingen en hulp.
- **Rule for every owner screen: whatever you make, you can change, stop and remove.** Actions (§6.1), live moments (§16.5), spotlight ("Uit de spotlight halen", §16.7.2), portals (§16.7.12), gigs (§16.7.6), page blocks and photos (§16.7.14), products (§6.1), check-ins ("Ik vertrek", §16.7.18). The venue's Primo-code (§16.7.22) is the one thing that never changes. Each list shows what is running now first, with Aanpassen and Stoppen/Verwijderen per item; removing something customers already saw asks once and says what customers will notice.
- Sereen / `tone = sober` venues see Lettertypes (Elegant and Strak only), Agenda, Personeel, Statistieken and Instellingen; no pop-ups, stickers, 3D themes, sounds or promotion items.
- Closing: tap the Primo tab again (it turns into ×), tap outside, Esc, or Android back. The menu is a real `menu` with focus on the first item and arrow-key support; every row ≥ 48 px high.
- The menu remembers the last item used and marks it with a small dot; new features get a "Nieuw" sticker for 14 days.

**Text fitting in pop-ups, stickers and buttons (no overlap, no overflow, never cut off):**
- Each field has a hard character limit shown as a live counter: title ≤ 24, sticker ≤ 14, button ≤ 16, tile label ≤ 18, crowd bubble line ≤ 60, reason ≤ 60.
- **Fit order** (runs in the editor preview and in the live pop-up, measured with a ResizeObserver): 1) shrink the font step by step down to a minimum (title 36 → 22 px, button 26 → 18 px, sticker 17 → 12 px, tile 16 → 13 px); 2) then wrap to the next line on word boundaries with `text-wrap: balance` (title max 2 lines, sticker max 3, button max 2, tile max 2); 3) long Dutch compound words may break with `hyphens: auto` and `lang="nl"` (or `lang="en"`), never mid-word without a hyphen.
- Never an ellipsis (…) and never text outside its shape: the box grows in height (button, tile) or the sticker shape scales up to 115 %; the outline and shadow grow with it.
- If the text still doesn't fit at minimum size and max lines, the editor shows "Te lang voor deze knop — maak het korter" next to the field and does not save. The check runs for both nl and en.
- Placeholders such as {name} and {time} are measured with a realistic long example (e.g. "DJ Maximiliaan", "22:30") so live data cannot break the layout.

**Data:** `venue_popup_texts` (venue_id, kind, field: title|sticker|button|tile1|tile2, text_nl, text_en, updated_at); defaults come from the `popup` i18n keys and the skin's `title_example_nl`.

**Acceptance:** the header and Primo tab stay in place while scrolling and never overlap the phone notch; the menu panel is opaque, unrolls vertically and is never taller than its content; rows cascade top to bottom; a detail window slides in from the right with a content-based height (40–85 %); everything opens/closes within 300 ms, reduced motion shows a fade; a sober venue sees no pop-up items; a 16-character button word fits on one or two lines without overflow at 320 px screen width; a too-long title is refused with the message; no field ever shows an ellipsis or text outside its box in nl or en.

### 16.7.5 Lettertypes en thema's (fonts and surface themes)
**Font pairs** (display font for titles/buttons + body font for text). All free (SIL OFL), self-hosted WOFF2 subsets (Latin + Latin-1), only the chosen pair is loaded, `font-display: swap`, ≤ 60 KB per pair:
| Key | Name in app | Display + body | Fits |
|---|---|---|---|
| `toon` | Toon (cartoon) | Luckiest Guy + Lilita One | Speels skins, kids, snacks, parties |
| `rond` | Rond en vriendelijk | Fredoka + Nunito | Vrolijk, beauty, pets, tearooms |
| `strak` | Strak | Inter Tight + Inter | Vakwerk, business services, care |
| `elegant` | Elegant | Playfair Display + Lora | wine, jewellery, bridal, fine dining, Sereen |
| `retro` | Retro | Bungee + Barlow | bars, barbers, record shops, foodtrucks |
| `hand` | Handgeschreven | Caveat + Nunito | bakery, florist, coffee, chalkboard looks |
| `ambacht` | Ambacht | Zilla Slab + Source Sans 3 | trades, carpentry, butchers, garages |
| `industrieel` | Industrieel | Oswald + Barlow | garages, gyms, tyre shops, movers |
- The skin suggests a pair; the owner may pick any pair except: Sereen/sober venues only `elegant` or `strak`; body text never uses a display-only font. Every pair is checked for é, ë, ï, ç and €, and for 4.5:1 contrast with the skin colours.
- Text fitting (§16.7.4) uses each font's own metrics, so switching fonts can never break a button.

**Surface themes** (how surfaces are drawn; combined with any skin; CSS only, no WebGL, no images):
| Key | Name | Look |
|---|---|---|
| `vlak` | Vlak cartoon | the current flat style: outline + hard offset shadow |
| `klei` | Klei | soft "clay" look: rounded, inner light and soft outer shadow, puffy buttons |
| `glas` | Glas | frosted translucent panel (`backdrop-filter`, fallback solid), thin light border, glossy button |
| `papier` | Papier | paper-cut layers: 2–3 offset layers in skin shades, slightly rough edges (SVG mask) |
| `metaal` | Metaal | brushed-metal panel, riveted corners, embossed title (fits Vakwerk) |
- Default for every venue is `vlak` (flat cartoon). Vakwerk venues may pick `vlak`, `papier` or `metaal`; Speels/Vrolijk all five; Sereen none (plain service dialog).
- Low-end phones (`navigator.hardwareConcurrency ≤ 4` or `prefers-reduced-transparency`) fall back from `glas` to `vlak`; reduced motion keeps the look but drops animations.
- Preview in the editor: the same pop-up rendered in the chosen skin + font pair + 3D theme, with the sound toggle.

**Data:** `venues.font_pair` (default from skin), `venues.theme_3d` (default `vlak`); seed `seed/font_pairs.json`, `seed/themes_3d.json`.

**Acceptance:** only the chosen font pair is downloaded (network tab shows one pair); a sober venue cannot select `toon`; `glas` falls back to `vlak` on a low-end device; every font pair × skin passes contrast and the text-fitting test at 320 px.

### 16.7.6 Agenda (owner calendar)
One calendar for everything that happens at the venue: bookings and appointments (§4–§5), capacity sessions, quotes turned into jobs, spotlights (§16.7.2), primeurs (§6), live moments, staff shifts (§16.7.7) and closing days.
- Views: Dag · Week · Maand; colour + icon + text per kind (never colour alone); filter chips per kind.
- Tap an empty slot → quick add: blokkeer tijd, spotlight, primeur, dienst (shift), sluitingsdag.
- Busy indicator per day from bookings vs capacity (same source as §16.7.1); days with too few staff for the expected load are marked "Weinig personeel" (§16.7.7).
- Export: personal iCal feed (read-only, secret URL, can be reset) for the owner's own phone calendar; no two-way sync in this phase.
- **Gigs and events (optredens) — edit, cancel, delete:** each gig row has **Aanpassen** (name, date, time and the act's info and links, §16.7.2; the same form as "Optreden toevoegen"), **Info en links**, and **Afgelasten** or **Verwijderen**:
  - Changing the date or time sends one message to members who answered "Ik kom" ("Gewijzigd: … is nu op …"); changing only the text or links sends nothing.
  - **Afgelasten** (when anyone said Ik kom): one confirmation showing how many people get a message, optional reason (≤ 80 chars). Customers see the gig struck through with "Afgelast" and the reason for 24 hours, without the Ik kom button; then it disappears. **Toch doorgaan** undoes it within those 24 hours and sends "Gaat toch door".
  - **Verwijderen** is offered directly when nobody said Ik kom, otherwise only after Afgelasten. RSVPs (§16.7.18) of a deleted gig are removed.
  - Cancelling the gig that is in the spotlight also takes it out of the spotlight.
- **Data:** no new booking tables (reads existing ones); `venue_closures` (venue_id, date_from, date_to, reason); `ical_tokens` (venue_id, user_id, token_hash, created_at, revoked_at).
- **Acceptance:** a booking, a spotlight and a shift on the same day show in Dag, Week and Maand; the iCal feed updates within 15 minutes and stops working after reset.

### 16.7.7 Personeel (staff overview)
An overview of who works when and whether there are enough people — not payroll and not a legal time registration.
- **Staff list:** name, role in Primo (§3.8), job position (toog, keuken, zaal, stoel, technieker…), contract kind as a label only (vast, deeltijds, flexi, student, freelance), colour. No national register number, no bank details, no wages.
- **Availability:** staff (with their own login, §3.8) or the owner mark availability per day/part of day and leave; recurring patterns (e.g. "elke maandag niet").
- **Shifts:** drag shifts onto the week grid per position; staff confirm; swap requests between staff with owner approval; notifications by push/email (counts toward nothing customer-facing).
- **Needs and coverage:** per weekday and time block the owner sets how many people per position are needed; the board shows **Gedekt / Krap / Tekort** per block (text + colour + icon), and today's live board: "Nu aan het werk: 4 van 5 · keuken 1 te weinig".
- **Hours overview:** planned hours per person per week and month, and confirmed worked shifts, exportable as CSV for the social secretariat or accountant.
- **Link with the venue:** when a block is in Tekort, the owner can (one tap, optional) lower online capacity for that block (§5.2 / §5.3) so customers cannot book more than the team can handle.
- **Legal boundary (shown in the screen):** Primo does not replace Dimona declarations, the legally required work-time registration (e.g. the registered cash system in horeca where it applies), part-time work schedules that must be kept available, or payroll by a social secretariat (OPEN_CHECKS 23).
- **Privacy:** staff see only their own shifts and the team schedule, never others' hours totals; data kept while employed + 12 months, then deleted; staff can download their own data.
- **Data:** `staff_members` (id, venue_id, user_id null, display_name, position, contract_label, colour, active), `staff_availability` (staff_id, date, part: morning|afternoon|evening|full, status: available|unavailable|leave, recurring_rule), `shifts` (id, venue_id, staff_id, position, starts_at, ends_at, status: planned|confirmed|swap_requested|done), `shift_needs` (venue_id, weekday, from_time, to_time, position, needed). RLS by venue_id; staff role reads own rows + team schedule.
- **Acceptance:** setting needs of 2 for "keuken 18–22" and planning 1 shows Krap/Tekort for that block on the board and in the Agenda; a staff member cannot see another's hours total; the CSV export contains planned and confirmed hours per person; the legal notice is visible on the Personeel screen.

### 16.7.8 Kleurenschema's (vibrant colour schemes) and readable text
The owner app and the venue page can use a **vibrant colour scheme** for backgrounds and the header (Primo-knop → Uitstraling → Skin en thema → Kleuren). Seed `seed/color_schemes.json`:
| Key | Name | Background | Text on it (auto) |
|---|---|---|---|
| `mango` | Mango | #FFB627 | marine #10142a |
| `lagune` | Lagune | #00A6A6 | marine |
| `framboos` | Framboos | #E8336D | marine for large titles (4.4:1); body text on white cards |
| `elektrisch` | Elektrisch | #3A4DFF | white (Primo button flips to white with marine text) |
| `limoen` | Limoen | #A6E22E | marine |
| `zonsondergang` | Zonsondergang | #FF6B35 | marine |
| `pruim` | Pruim | #7B2CBF | white (Primo button flips to white with marine text) |
| `rustig` | Rustig (crème) | #F6F1E7 | marine |
- Each scheme also has a soft tint for tiles and panels; cards stay white with the marine outline and hard shadow (flat cartoon), so lists stay calm on a loud background.
- **Readable text rule (automatic, WCAG 2.2):** text never takes the background's colour or a near shade of it. For every text on a coloured surface Primo computes the contrast and picks marine or white, whichever is higher. Body text (< 18 px) needs ≥ 4.5:1; large and bold titles ≥ 3:1; icons, outlines and the Primo button ≥ 3:1 against what is behind them. If no choice reaches 4.5:1 for body text (e.g. Framboos), body text moves onto white cards and only large titles sit on the colour.
- Owners who type their own colour (hex or picker) get the same check: a colour that fails is adjusted (darker/lighter in steps of 5 % lightness) with the note "Aangepast zodat het leesbaar blijft", and the original is shown next to it.
- The **Primo button** stays marine with white text; if marine is below 3:1 against the header colour, it switches to white with marine text. The OnePigeon badge always keeps its marine square with the white bird.
- Defaults: Speels skins start on a vibrant scheme matching the skin accent; Vrolijk on a vibrant or soft one; Vakwerk on Rustig with the skin colour as accent (can switch to vibrant); Sereen/sober only Rustig.
- Text fitting (§16.7.4) and the contrast check run together in the editor preview, in nl and en, light and dark mode.
- **Acceptance:** an automated test renders every scheme × skin × font pair and fails on any text below its contrast threshold; choosing Elektrisch turns header text white automatically; a typed colour with too little contrast is adjusted and labelled.

### 16.7.9 Klantmenu (customer menu on the venue page)

**Spelen** is the first tab of the customer waterfall: one row that opens the full-screen Spelen view (§16.7.24).
Customers get the same calm header and menu pattern on every venue page and in the installed app (the screen itself has two swipeable pages, Over ons and Nu, §16.7.14):
- **Header:** 44 px in the venue's colour scheme (§16.7.8, contrast rules apply). Left: the venue's logo or initials badge + venue name and a live line ("Open tot 23u · Gezellig druk"). Right: the same flush **PRIMO•** button (marine, orange dot) — the customer's way into everything at this venue.
- **Vertical waterfall menu** (same motion, sizing and stacked section headers as §16.7.4) with four sections:
  - **Doen:** Reserveren / Afspraak / Bestellen / Offerte vragen (whatever the venue's business type offers, §4–§5) · Bestelcode (§5.4.1).
  - **Voor jou:** Mijn stempelkaart (§16.1) · Primeurs en aanbod (§6) · Beloningen · Last-minute plekjes (§16.5).
  - **Nu:** Wat is er te doen (spotlight and agenda for customers, §16.7.2) · Drukte nu (§16.7.1) · Chat met de zaak (§16.2).
  - **Info:** Openingsuren en route (§11.1) · Over de zaak · Delen · Meldingen voor deze zaak · Mijn gegevens en privacy (§17).
- Items the venue has not enabled are hidden, not greyed out. A tab with no items is hidden.
- Each item opens its **detail window from the right** with content-based height (§16.7.4); booking and checkout flows open full height because they are longer.
- Not logged in: items that need an account show "Even inloggen" with the magic-link/code login inside the same window (§3.8) and return to the item afterwards.
- **Acceptance:** a café shows Doen/Voor jou/Nu/Info with only its enabled items; a plumber (offerte type) shows "Offerte vragen" and no stamp card if switched off; the detail window height matches its content; the menu works with keyboard and screen reader.

### 16.7.10 App-motieven (motifs and 3D motifs in the app views)
Both the owner app and the customer venue page carry the venue's skin (§16.7.3) into the screens themselves, not only into pop-ups:
- **Motif layer:** the skin's three motifs as a repeating pattern in the background of the main screens (owner dashboard, customer venue page), at 6–10 % strength in a shade of the colour scheme, drifting very slowly (60 s loop; static under reduced motion). Never behind body text without a card or the soft tint under it; never inside the menu or detail windows (those stay calm and opaque).
- **3D motifs:** 1–3 larger decorative objects per skin with soft 3D shading (light from the top-left, a highlight, a shade side and a soft contact shadow) — e.g. café: a coffee cup and a beer glass with foam; bakery: a croissant and a loaf; garage: a wrench and a tyre; nail studio: a polish bottle; barber: a straight razor and pole. Placed at screen edges (bottom corners, beside the greeting), 64–120 px, partly cut off by the screen edge, gently floating (4 px, 6 s) unless reduced motion. Inline SVG with gradients (≤ 4 KB each) or WebP (≤ 20 KB at 2×), loaded lazily after the first paint.
- Vakwerk skins: 3D motifs in a sober, matte style (no gloss), max 1 per screen; Sereen: none.
- Owner setting (Primo-knop → Uitstraling → Skin en thema): motifs Aan / Rustig (50 %) / Uit; 3D-motieven Aan / Uit. Customers' devices with `prefers-reduced-motion` or `Save-Data` get the static version without 3D motifs.
- Contrast (§16.7.8) is checked with the motif layer in place; text always sits on a card or tint where the pattern is strongest.
- **Toonbank zone (counter zone):** the 3D motifs stand on a 110–130 px zone at the end of the scrolling content (after the portal), like objects on a counter, always reachable by scrolling and never overlapping cards. When the content is shorter than the screen, the zone sits at the bottom of the screen. Small screens (< 600 px high) show 1 object, larger screens 2–3. The flat motif pattern continues behind everything.
- Build order follows the skin batches (§16.7.3): batch 1 skins get 3D motifs first; others show only the flat motif layer until drawn.
- **Acceptance:** owner dashboard and customer page show the motif layer and the skin's 3D motifs at the edges; nothing moves under reduced motion; Save-Data hides 3D motifs; no text fails contrast with motifs on; menu and detail windows stay plain.

### 16.7.11 Primo-reel (highlight reel on the home screens)
A horizontal, automatically changing reel fills the space under the quick tiles on the owner dashboard and on the customer's venue page. Every slide can be tapped to open a full-page view.

**Look and motion:** cards of 16:10 (photos pass the quality check and "Verbeter" of §7.11 on upload), full width minus 28 px, rounded 14 px, flat cartoon outline + hard shadow (§16.7.3), photo or illustration with a title band in fitted text (§16.7.4). The next card peeks 12 px at the right edge. Small progress dots below. Slides advance from right to left every **4 seconds** (owner setting 3–6 s); faster than 3 s is not offered, because a slide of under a second cannot be read and WCAG 2.2.2 requires that moving content can be paused. Touching or hovering pauses; a pause/play button sits on the reel; swipe left/right moves manually; **the progress dots are buttons** — tapping a dot jumps straight to that slide (tap the last dot → last slide), each dot has a 24 × 24 px tap area (WCAG 2.5.8) around the visible 7 px dot; the whole dot row is a **44 px high touch strip**: touching anywhere in it jumps to the nearest dot, and **dragging a finger along the strip scrubs** through the slides (each dot passed = one slide, with a light 10 ms vibration tick on Android where supported); the strip also responds to keyboard ←/→ when focused; the active dot is a wider pill and shows a thin fill line for the time left; small ‹ › arrow buttons sit at the reel's edges on devices with a mouse and appear for 3 s after a touch on phones; after any manual move the auto-advance pauses for 8 s and then continues; `prefers-reduced-motion` → no auto-advance (swipe only). The reel loads images lazily (WebP, ≤ 80 KB per slide at 2×) and stops when the screen is hidden.

These controls (swipe, tappable dots, arrows, pause) apply to **every carousel in Primo**: the reel, the portal's messages (§16.7.12), the full-page view, featured items and photo galleries.

**Full-page view:** tapping a slide zooms it open (FLIP from the card to full screen, 300 ms; reduced motion → fade). In full view: swipe left/right to the neighbouring slides, × or back to return to the same spot in the reel. Each kind has its own full page with real actions (below).

**Owner reel (only the owner and staff with the right role see it):**
| Slide | Source | Full page |
|---|---|---|
| Topper van de week | most sold product/service in the last 7 days from orders, Bestelcode and stamps (§5.4, §5.4.1, §16.1); shown only with ≥ 10 sales | top 5 with counts, trend vs previous week, "Maak er een primeur van" |
| Vanavond in de spotlight | today's spotlight (§16.7.2) | edit spotlight, send to members |
| Komende optredens | spotlights of the next 90 days | gig calendar (month list), add/edit |
| Personeel vandaag | coverage board (§16.7.7), only when Krap/Tekort | open Personeel |
| Eigen foto's | owner's own slides: image + title + optional link (agenda, menu item, URL) | the image large with its link |
| Drukte | typical pattern (§16.7.1) | best and busiest hours |

**Customer reel (on the venue page and in the installed app):**
| Slide | Source | Full page |
|---|---|---|
| Komende optredens | public spotlights of the next 90 days | gig calendar with per gig: "Ik kom" (counts interest, no account needed for counting via device token; reminder needs login), "Zet in mijn agenda" (.ics), "Reserveer een tafel" |
| Populair hier | venue's top 3 products of the last 30 days (anonymous totals only) | the products with "Bestel" / "Reserveer" |
| Primeurs en aanbod | active primeurs (§6) | the primeur with its normal flow |
| Eigen foto's van de zaak | owner slides marked "voor klanten" | the image with its link |
| **Voor jou** (personal, only when logged in) | the customer's own data at this venue: "Jouw favoriet: cappuccino (12×)", stamp progress "Nog 3 tot gratis koffie", next booking, last visit | own stats, "Bestel je favoriet" one tap, stamp card, booking details |
- Personal slides are computed per user from their own orders, stamps and bookings at this venue only; never shown to anyone else, never used for other venues (§17). A customer can switch personal slides off ("Toon mijn eigen statistieken"); they are off by default for members under 16.
- The venue decides which slide kinds appear (owner setting per kind and per audience); empty kinds are skipped; with fewer than 2 slides the reel collapses into a single card.

**Owner editing** (Primo-knop → Promotie → Reel): reorder slides, switch kinds on/off, add own slides (image through the media pipeline §7.11, crop to 16:10 with focal point, title ≤ 32, subtitle ≤ 60, link, audience owner/customers/both, start/end date), speed 3–6 s. Own reel images count toward the media limits (§7.11): free/Start 6, paid plans 20.

**Data:** `reel_slides` (id, venue_id, kind: custom|top_product|spotlight|gigs|staff|crowd|primeur|popular|personal, audience: owner|customer|both, media_id, title, subtitle, link_kind, link_target, starts_at, ends_at, sort, active), `reel_settings` (venue_id, speed_ms, kinds_enabled jsonb), `gig_interest` (spotlight_id, user_id null, device_token_hash null, created_at; unique per spotlight + user/device). Computed RPCs `owner_reel(venue_id)` and `customer_reel(venue_id)` (the latter adds personal slides only for `auth.uid()`).

**Acceptance:** the reel advances every 4 s and pauses on touch and with the pause button; reduced motion shows no auto-advance; tapping opens the zoomed full page and × returns to the same slide; a top-seller slide appears only with ≥ 10 sales; "Ik kom" counts once per user/device; personal slides show only to the logged-in customer and disappear when switched off; owner-only slides (staff, top seller details) never appear on the customer page.

### 16.7.12 Portalen (venue messages docked on the customer screen) and klantniveau (level badge)
Under the reel on the customer's venue page sits the **portaal**: a docked card in the same game style as the pop-ups (§16.7.3: skin, sticker, flat-cartoon button, fitted text), carrying the venue's current message to its customers. It never covers the screen; it is part of the page.

**What a portal shows:**
- One message at a time, the highest priority first (same order as pop-ups: Beloning klaar → Last-minute → Spotlight → Primeur → Bericht van de zaak → Welkom). With more than one active message: "1/3" and small arrows; no auto-advance (the reel above already moves).
- A pop-up (§16.7.3) is shown once per device; after it is closed, the same item lives on in the portal until it ends, so customers can still act on it later.
- Kinds: everything the pop-ups support, plus **Vacature**, **Oproep** (below) and **Bericht van de zaak** (free message: title ≤ 24, text ≤ 140, optional image, optional button to booking, ordering, a menu item, the gig calendar or a link) — e.g. "Zondag gesloten wegens familiefeest", "Nieuwe kaart vanaf maandag".
- Audience per message: everyone · members · members from level N (below). Fair-play rules of §16.7.3 apply (no fake timers, discount stickers only with a 30-day reference price, buttons never pay directly). Sober-tone venues: portal in plain Sereen style, only Bericht van de zaak.
- Owner: Primo-knop → Promotie → Portalen; max 3 active messages; start/end time; live preview "Zo zien je klanten het". Portal messages never send a push by themselves (broadcasts stay in §16.3).

**Interactive proposals in portals and pop-ups (managed by the owner):**
- **Vacature (job opening):** job title (≤ 32), contract label (flexi-job · studentenjob · deeltijds · voltijds · freelance · stage), days/hours, start date, place (toog, keuken, zaal, stoel, atelier…), text ≤ 280, optional pay range. Button "Solliciteer" opens a short form in the detail window: name, phone or email, availability (day parts), short message ≤ 500, optional CV (PDF ≤ 5 MB via the media pipeline), consent checkbox. Applications arrive in the owner app under Personeel → Sollicitaties (§16.7.7) with status new/contacted/invited/hired/declined and a one-tap reply by email.
- **Oproep (call):** for other proposals — "Artiesten gezocht voor open podium", "Proevers gezocht", "Hulp gezocht voor de kerstmarkt", "Wie wil er mee in de quizploeg?". Title, text, optional image, end date, and a reply form (name, contact, message, optional link/file for artists) landing in the owner's Oproepen inbox; or a link to a poll (§16.6).
- **Fair and legal:** job texts get a check for discriminating wording (Belgian anti-discrimination rules: no age limits like "max 25 jaar", no gender or origin requirements); the editor flags words such as "jong", "max … jaar", "man", "vrouw", "Belg" and asks to rephrase before publishing. The contract label is information only: the venue is responsible for the legal conditions (e.g. who may do a flexi-job, student-work quota) and for Dimona (§16.7.7, OPEN_CHECKS 24). Applications are personal data: visible only to owner/manager roles, deleted automatically 6 months after the vacancy closes (or earlier on request), never shared with other venues.
- Vacatures can also be shown as a pop-up once (priority after Last-minute) and in the reel (§16.7.11) as "We zoeken je!". A later phase may list open vacancies in "Ontdek je buurt" (§11.2) with a filter "Werken in de buurt".

**Klantniveau (customer level badge):** inside the portal's top-left corner a cartoon **medal badge** shows the customer's level at this venue, with a progress ring to the next level. Tap → full page with the level ladder, progress ("Nog 3 bezoeken tot Stamgast") and the perks the venue attached.
| Level | Default name | Default threshold (registered visits at this venue) | Medal |
|---|---|---|---|
| 1 | Nieuwkomer | 1 | bronze-brown |
| 2 | Vaste klant | 5 | silver |
| 3 | Stamgast | 15 | gold |
| 4 | Huisvriend | 40 | ruby |
| 5 | Legende | 100 | diamond blue, with a small crown |
- A registered visit = a stamp, a completed booking/appointment, a Bestelcode pickup or an "Ik ben er" check-in (§16.7.18), max 1 per day. Levels are per venue only, never shared between venues.
- The venue may rename levels, change thresholds and add a perk text per level ("Stamgast: elke maand een gratis koffie"). Perks are given by the venue in person or via the normal reward flow; alcohol perks never for members under 18 (§9).
- Defaults: on for Speels and Vrolijk skins; off for Vakwerk (can be switched on, e.g. "Klant sinds 2026" style); never for Sereen.
- Levels are visible only to the customer and the venue (member list); there is no public leaderboard.
- Medals are inline SVG in the flat cartoon style (outline + hard shadow) with the skin's colours; level-up shows a one-time small pop-up "Je bent nu Stamgast!" with the star burst and, if sound is on, the sparkle sound.

**Data:** `job_postings` (id, venue_id, title, contract_label, place, schedule_text, starts_on, pay_text, body, status open|closed, closed_at), `job_applications` (id, posting_id, name, contact, availability jsonb, message, cv_media_id, consent_at, status, delete_after), `call_responses` (id, portal_message_id, name, contact, message, link, media_id, created_at, delete_after); `portal_messages` (id, venue_id, kind, title, body, media_id, sticker, button_text, link_kind, link_target, audience: all|members|level, min_level, starts_at, ends_at, sort, active), `member_levels` (venue_id, level 1–5, name_nl, name_en, threshold_visits, perk_text_nl, perk_text_en, enabled), computed `member_level(venue_id, user_id)` from visits; `level_ups` (venue_id, user_id, level, reached_at, shown_at).

**Acceptance:** a closed pop-up reappears in the portal until its end time; three messages show "1/3" with arrows and no auto-advance; a level-gated message is hidden below that level; the badge shows the right level and progress after a new stamp; level-up pop-up appears once; no alcohol perk is shown to a member under 18; a sober venue shows only plain messages and no levels.

### 16.7.13 Knoppen en links (interactive reel, pop-ups and portals; links to websites, YouTube, Spotify, Instagram)

*Naming: "Acties" in the owner menu means promotions (§6.1). This section is about the buttons and links on reel slides, pop-ups and portals; call it "Knoppen en links" in the UI.*
Every reel slide, pop-up, portal message, spotlight and event carries one main **action** (the big button) and up to 4 extra **links**. The owner picks them from one shared list; the customer always sees where a button leads before leaving Primo.

**Actions inside Primo (no leaving the app):**
| Action | Example | What the customer gets |
|---|---|---|
| Reserveer een plaats | "Ponyles zaterdag 14:00 voor kinderen" | the session's live spots ("Nog 3 plaatsen"), choose number of places; for kids' lessons the parent fills in the child's first name and age; safety line (e.g. "Helm verplicht"); then the normal capacity booking flow (§5.3) with confirmation and reminder. Full → "Zet me op de wachtlijst" (§16.5) |
| Afspraak maken | "Nieuwe balayage" | appointment flow with that service pre-selected (§5.2) |
| Bestel | "Herfstbier" | shop/order flow with that product in the basket (§5.4) |
| Ik kom / Zet in mijn agenda | "Optreden 20 dec" | interest count + .ics download (§16.7.11) |
| Route | "Show in Lier" | the event's own address opened in the phone's maps app (§11.1) |
| Bellen / WhatsApp | "Bel voor groepen" | tel: or wa.me link to the venue's own number |
| Solliciteer / Reageer | vacature, oproep | forms of §16.7.12 |

**Links to the outside world:**
- **Website / tickets:** any https URL (e.g. the organiser's site of a horse show in another town). Shown as "Naar de website · organisator.be"; opens in the phone's browser.
- **YouTube:** the link is shown as the video's still image with a play button; the player (privacy-enhanced youtube-nocookie domain) loads **only after the tap** — no request to YouTube before that (§17.2). Owners can paste a video, a Short or a channel.
- **Spotify, SoundCloud, Apple Music, Deezer:** shown as a branded-neutral music card "Beluister op Spotify"; Spotify's small player loads only after a tap, others open in their app.
- **Instagram, TikTok, Facebook:** open in their own app (no embeds; their embeds load trackers).
- **Before leaving Primo** the customer sees a small sheet: "Je gaat naar youtube.com" with Open / Annuleer (can be switched off per customer for known platforms).
- **Safety:** https only; the domain is shown, never only the link text; known URL shorteners are expanded or refused; a "Meld deze link" path to platform admin; links are checked again daily and a dead link (404) is flagged to the owner. Primo stores no data about what customers do on the other site.

**Events away from the venue:** an event (§16.7.2 spotlight or a standalone evenement) can have its own place: "Elders: Paardenshow, Markt, Lier — 1 februari 14:00", with its own address (maps link), an optional ticket/info URL and the organiser's name. The reel, portal, pop-up and notification (§16.4.1) show the town and "Elders" sticker so nobody drives to the wrong place. Members can still say "Ik kom" (counted for the venue) and add it to their calendar.

**Owner editor (one place for all):** when creating a reel slide, pop-up, portal message, spotlight or event the owner chooses: main action (dropdown with the list above, only actions the venue offers), then "Link toevoegen" (paste a URL; Primo recognises YouTube/Spotify/Instagram/TikTok/SoundCloud/website and shows the preview). Max 1 main action + 4 links per item.

**Data:** `actions` (id, owner_kind: reel|popup|portal|spotlight|event, owner_id, kind: book_session|appointment|order|going|calendar|route|call|whatsapp|apply|reply|url, target jsonb), `links` (id, owner_kind, owner_id, url, platform: youtube|spotify|soundcloud|applemusic|deezer|instagram|tiktok|facebook|website, title, thumb_media_id, last_checked_at, status ok|dead|blocked), `events` (id, venue_id, title, starts_at, ends_at, location_kind: venue|elsewhere, address, lat, lng, organiser, ticket_url, capacity_session_id null).

**Acceptance:** tapping "Ponyles zaterdag" in the reel opens a booking window with the live number of places and completes a booking; when full it offers the waitlist; a pop-up for an off-site show shows "Elders · Lier", opens the maps route and the organiser's site after the "Je gaat naar …" sheet; a YouTube link makes no network request to YouTube until tapped; a shortened link is expanded or refused; a dead link is flagged to the owner within 24 h.

### 16.7.14 Pagina's op het zaakscherm: "Over ons" en "Nu" (swipeable venue pages, introduction and bulk assortment)
The customer's venue screen gets **two pages side by side**, swiped left/right: **Over ons** (introduction) and **Nu** (tiles, reel, portal — §16.7.11–12). Later pages can be added the same way.
- **Hint that there is another page:** a two-segment page switch under the header ("Over ons · Nu", tappable, active one underlined), dots, the next page peeking 14 px at the edge, and on the first two visits a gentle hint animation (page nudges 24 px and back, plus "Veeg voor meer →"). Reduced motion: no nudge, the switch and dots stay. Keyboard: ←/→ and the switch.
- **Which page opens:** first visit → Over ons; returning members → the last page they used (remembered per device, try/catch). The owner can force "Altijd Nu" (e.g. a busy café).

**Over ons page (built by the owner in Primo-knop → Mijn pagina):**
- **Editing:** every block has its own screen in the Mijn pagina tab; each screen ends with "Bekijk als klant". Changes are live for customers within a minute after "Opslaan" (photos after processing). A draft is kept per screen until saved (local, try/catch), so a phone call does not lose a long story.
- **Photos** (hero and gallery) are processed on the owner's phone before upload: max 1600 px long side, WebP, EXIF/GPS removed, then "Verbeter" presets (§7.11). Gallery limits follow the plan (§7.11 table: e.g. Basis 40); the owner can reorder, caption (≤ 60 chars), delete and "Maak voorkant". Photos with recognisable people need the consent tick of §7.11.
1. **Hero photo** (e.g. the shop window), through the photo pipeline and "Verbeter" (§7.11), 4:3, with the venue name as protruding title and an optional tagline sticker ("Ambachtelijk sinds 1962") (§16.7.3).
2. **Story:** own block title (default "Ons verhaal", ≤ 30 chars) and ≤ 600 characters, shown with "Lees meer" after 3 lines (fitted text, nl + en). Owners can start from a template per category with friendly placeholders (§11.2.1), never published unchanged.
2b. **Foto's (gallery):** horizontal swipe row of 4:3 photos with captions, in a skin-ribbon card; hidden when empty.
3. **Kenmerken (feature chips):** up to 12, picked from a category list or typed (≤ 24 chars each), e.g. Ambachtelijk · Lokaal graan · Vegan opties · Halal · Glutenvrij op bestelling · Rolstoeltoegankelijk · Betalen met Payconiq · We spreken Engels/Frans/Twi.
4. **Uitgelicht:** 3–6 featured products or services as cards (photo, name, price, "Bestel"/"Reserveer" action §16.7.13).
5. **En nog veel meer (bulk assortment):** for venues with too many items to list one by one (exotic shop, delicatessen, bakery, hardware, wool shop…): **groups with item names as chips**, no photos or prices needed, e.g. *Bananen:* plantain, rode banaan, babybanaan, groene kookbanaan · *Okra:* 3 soorten · *Fruit:* wilde papaja, maracuja, cherimoya · *Patisserie:* éclairs, misérables, rijsttaart, frangipane… Each group can have a note ("wisselend per seizoen", "op bestelling"). The owner fills it by pasting a list (one per line or comma-separated) or a CSV; duplicates removed; max 30 groups × 80 items. A small search field "Hebben jullie …?" filters the chips; no match → "Vraag het aan de zaak" opens the chat (§16.2) with the question pre-filled. Footer line: "Aanbod kan wisselen. Vraag gerust in de winkel." Items here are information only (no price, stock or order); items that are real products in the shop link to them.
6. **Praktisch:** opening hours per weekday (open/closed, from–to, after-midnight closing allowed), address and map block (§11.1), parking, accessibility, payment methods, languages spoken.
- **Never plain on plain:** the Over ons page gets the full skin treatment, like the pop-ups:
  - page background = skin colour + lightning shards (2–3 large wedges in lighter/darker shades) + the skin's motif pattern (6–10 %, slow drift) (§16.7.3, §16.7.10);
  - every section card has a **coloured header ribbon** in the skin accent with its own small shards and a protruding title label, white body below, outline + hard shadow;
  - the hero photo gets a **glass reflection**: a diagonal soft highlight band that sweeps across once when the page opens (900 ms) and on tap, plus a subtle top gloss; reduced motion → static gloss only;
  - chips use 2–3 alternating tints of the skin colours, featured items sit on small coloured tiles with a corner shard;
  - the toonbank zone with the skin's 3D motifs closes the page (§16.7.10);
  - contrast rules (§16.7.8) apply to all of it.
- Sober venues: Over ons page in Sereen style without stickers.

**Data:** `venue_intro` (venue_id, hero_media_id, hero_fx, title, tagline, sticker, story_title, story_nl, story_en, features text[], default_page: intro|now|last, updated_at), `featured_items` (venue_id, product_id|service_id, sort), `venue_gallery` (venue_id, media_id, caption, sort), `opening_hours` (venue_id, weekday, open bool, from, to), `assortment_groups` (id, venue_id, name_nl, name_en, items text[], note, sort). Full-text search over assortment items (simple ilike/trigram).

**Acceptance:** an owner changes the hero photo, story, a gallery photo order and Tuesday's hours from the Primo-knop, taps Bekijk als klant and sees all four changes; first visit opens Over ons with the hint nudge; the switch, dots, swipe and arrow keys move between pages; a returning member lands on the last page used; pasting 40 lines creates 40 chips without duplicates; searching "okra" filters to the okra group; a search with no match opens the chat with the question filled in; reduced motion shows no nudge.

### 16.7.15 Apotheek: wachtdienst en parafarmacie (pharmacy: night duty and promotions)
- **Wachtdienst (night/weekend duty):** the pharmacy enters its duty shifts (date, from–to) or imports its rota (CSV). While on duty: the header line reads "Vandaag apotheek van wacht tot 9u", the Nu page shows a calm duty card (Vakwerk style, green cross, address + route + phone), and members who switched on "Wachtdienst" get one inbox item (and optional push) on the morning of the duty day. When the pharmacy is **not** on duty, the card shows where to find the pharmacy on duty: **apotheek.be** (or geowacht.be) and **0903 99 000** (paid line, €1,50/min), plus the reminder that the duty service is meant for urgent needs and a duty fee applies at night (OPEN_CHECKS 28). Primo does not invent or fetch other pharmacies' duty data.
- **Promotions only on parafarmacie:** body care, sun care, baby care, hygiene, food supplements and small devices (thermometers, plasters) may get offers (§6.1) with the normal price rules. **No** promotions, stickers, pop-ups, loyalty stamps or levels on medicines: prescription medicines may not be advertised to the public, and Primo blocks medicines without prescription too, to stay on the safe side of the medicine-advertising rules and the pharmacists' deontology (information must stay objective and dignified; soliciting customers is against the code). Product cards for medicines are information only.
- Style **Vakwerk** with skin `apotheek-kruis` (green crosses, pills, thermometers, plasters as line motifs, no wobble, no burst, one soft click); no game pop-ups for medicines; levels and stamp cards off by default and never on medicines.
- **Acceptance:** an entered duty shift shows "van wacht" in the header and the duty card only during the shift; off-duty the card links to apotheek.be and 0903 99 000; a medicine cannot be selected in the promotion editor; a sunscreen offer works normally.

### 16.7.16 Sport: wedstrijden, competities en toernooien
- **Wedstrijd (match) as an event type** (§16.7.13): home team, away team, competition, home/away, kick-off, location (own venue or "Elders" with address), ticket/info link; after the match the club may enter the score. Shows in reel, portal, agenda and notifications (§16.4.1) like any event.
- **Sportcafé:** "Op tv vanavond" (which match is shown, which screen), darts/pool/biljart **competitions and tournaments** that run themselves (§16.7.17); crowd reason "Voetbal op tv" pre-filled (§16.7.1).
- **Sporthal, padel/tennis, fitness:** self-service tournaments (§16.7.17) for leagues and one-day events; courts, halls and classes are capacity resources (§5.3) bookable per hour/session from reel and pop-ups (§16.7.13); recurring memberships (§5.5).
- **Clubs:** match calendar, canteen offers, club tournaments that run themselves (§16.7.17), volunteer calls (§16.7.12 Oproep), youth: parents' accounts only, no names or photos of youth players without parental consent.
- **Excluded:** sports betting and any game of chance (§6.2) — no odds, betting tips or betting-shop promotions anywhere.
- **Acceptance:** a home match appears in the reel with "Thuiswedstrijd" and both teams; a darts tournament accepts 16 teams and then shows "Volzet"; a padel court booking works from a reel slide; no betting content can be published.

### 16.7.17 Toernooien die zichzelf runnen (self-service tournaments)
Players are on the field, not in a chat with the organiser. So a tournament in Primo runs itself; the organiser only steps in when something is wrong. Available to every sport category — **sport halls and sport centres, sport clubs and football clubs**, sport cafés, padel/tennis, climbing halls and fitness — and switched on by default for sport halls, sport clubs and sport cafés.
1. **Self sign-up:** teams or players register themselves from the reel, pop-up or a QR poster at the venue (team name, captain, players' first names, contact of the captain only). Full → waitlist. The organiser approves automatically or with one tap.
2. **Automatic schedule:** at the start (or when sign-up closes) Primo makes the schedule: round robin, groups → knock-out, or straight knock-out; with courts/tables/boards and time slots. Each team sees "Je volgende wedstrijd: terrein 3 om 14:20" and gets a notification 10 minutes before (§16.4.1).
3. **Scores by the players:** after a match, either captain enters the score on their phone — from the match card, or by scanning the **QR sticker on the court/table/board**. The other captain gets "Klopt 6–4, 6–3?" → **Bevestig** or **Klopt niet**. Confirmed → standings update live. No answer within 15 minutes → the score counts as confirmed. "Klopt niet" → the match is flagged to the organiser, who sees both versions and decides (one tap).
4. **No signal in the hall?** Score entry works offline (stored on the phone, sent as soon as there is network) with a "Wordt verstuurd" label.
5. **Live standings and bracket** for everyone, plus a **hall screen mode** (big-screen view for a TV in the canteen: current matches, next round, standings; auto-refresh, no login).
6. **End of the day:** final standings, winners card (share image §16.7.2 style), results archived in the club's agenda; optional "Uitslag" push to participants.
- Sports supported out of the box: football/futsal (goals), padel/tennis (sets/games), darts (legs/sets), pool/biljart (frames), volleyball/badminton (sets/points), climbing (points/tops per route). Tie-breakers per sport (head-to-head, difference, points).
- **Organiser view:** one screen with "Alles loopt" or a list of only what needs attention (disputes, no-shows after 10 minutes, late matches); manual overrides with audit trail.
- **Data:** `tournaments` (venue_id, sport, format, starts_at, max_entries, signup_closes_at, auto_approve, confirm_timeout_min), `tournament_entries` (tournament_id, name, captain_user_id, players jsonb, status), `tournament_matches` (tournament_id, round, court, starts_at, entry_a, entry_b, score jsonb, reported_by, reported_at, confirmed_by, status: scheduled|reported|confirmed|disputed|resolved), `court_qr` (venue_id, court, token); standings computed by view.
- **Acceptance:** 16 teams sign up and receive a generated schedule; a captain enters a score via the court QR, the other confirms and the standings change within 5 s; no confirmation in 15 min → auto-confirmed; a disputed score appears only on the organiser's attention list; a score entered offline is sent when the connection returns; the hall screen updates without login.

### 16.7.18 Uitnodiging, "Ik ben er" en bestellen ter plaatse (invitation, check-in and order anti-abuse)

**Why:** an invitation needs an honest "no", a "yes" needs a way to become "I'm actually here", and ordering must not let someone at home order 20 beers. In a café or bar drinks are poured on eye contact, not on an app notification, so pre-ordering is a food and shop feature, not a bar feature.

**Customer flow**
1. **Invitation** (spotlight pop-up §16.7.2, event in the reel or portal, primeur). Two answers only:
   - **X** (top-right, 44 px) = *Nee, bedankt*. Closes like a window **and** records a decline for that item. No "are you sure", no guilt text. Short toast: "Oké, geen probleem. We vragen het niet opnieuw voor {name}." The same item is never shown again as a pop-up to this member on any device. A new act or event is a new item and may invite again.
   - **Ik kom** = RSVP yes. Counts in "x komen". One reminder push ~2 h before (only if the member allows event notifications; quiet hours §16.4 apply). The member can change the answer in the agenda at any time.
2. **Ik ben er** (check-in): a large button at the top of the Nu page, always available while the venue is open, with or without an RSVP. After an RSVP it shows the hint "Je zei Ik kom voor {name}. Tik bij aankomst."
   - **Check-in = the customer scans the venue's permanent Primo-code** (§16.7.22: `primoapp.org/q/{code}`, short code under it, e.g. PR 7K4Q 2M). **One code per venue, the same on every sticker, card and flyer, and on the Primo welcome pack; no table codes.** Scanning it opens one sheet: **"Ik ben binnen · inchecken"** and **"Alleen toevoegen aan Mijn zaken"** (or "Gewoon de pagina openen" when already added). Checking in is always the customer's own, optional choice. No GPS in v1.
   - **What presence is for:** it tells the owner how many people were there and for how long (§17 counts), and it unlocks a few low-value things for the customer. It is not a proof the app relies on: the code is public by nature (it hangs on the window), so a check-in only unlocks one visit per day, ordering in the venue (staff still hand the order to a person, see "Niet gevonden") and releasing an order already linked to a verified member. The code never changes, so it can never be "revoked"; if a venue's code is misused, admin can pause check-ins via the code for that venue (customers then check in by having their member card scanned).
   - **Alternative without scanning:** "Laat je code scannen aan de toog" — staff scan the member card (§16.7.19) and tap "Inchecken".
   - After check-in: header shows "Je bent er · nog 2u59"; the button turns green "Je bent er ✓".
3. **What a check-in does:** registers a visit (max 1 per day, feeds levels §16.7.12); turns an RSVP into "aanwezig"; adds the member's first name to the owner's "Nu binnen" list; opens **ordering in the venue** if the venue allows it; releases this member's waiting pre-orders (see prep trigger). Scanning the code also adds the venue to Mijn zaken if it was not there yet (§16.7.20).
4. **Session window and "Ik ben er nog":** a check-in lasts **3 hours** (owner setting 2, 3 or 4 hours). The customer can extend at any time with one tap on **"Ik ben er nog"** (on the Nu page and in the Ik ben er screen); **no rescan is needed**. When the window ends, the customer gets a **vibrating push "Ben je er nog bij {venue}?"** with the action **"Ik ben er nog"** (and the same question as an in-app prompt when the app is open): one tap extends by the session length; "Nee, ik ben weg" ends it; no answer within 15 minutes → the session ends quietly at the original end time (end_reason `expired`). Extending never counts as a new visit. Also ends with "Ik vertrek", venue closing time, or checking in at another venue. Not between 22:00 and 08:00 unless the venue is open then; customers can switch vibration off in their notification settings.
5. **Table numbers are optional and venue-side:** setting "Tafelnummers gebruiken" (default off). Off → when ordering in the venue the customer may type where they sit ("Waar zit je?", optional, ≤ 30 chars, e.g. "aan het raam, rode jas") and staff bring it or call the first name. On → the customer picks a number from a list ("Weet ik niet" allowed). Owners can always use their own table numbers internally (bookings, floor plan) without customers ever seeing a code on a table.
6. **Niet gevonden:** if staff cannot find the customer for an in-venue order within 10 minutes, they tap "Niet gevonden": the order is cancelled, the customer is notified, and it counts as a strike (§ anti-abuse).

**Ordering modes (venue setting; defaults from the category registry column "Vooraf bestellen")**
| Mode | What | Default |
|---|---|---|
| Aan de toog | Bestelcode §5.4.1 shown at the counter; staff hand over in person | on for every Horeca and Winkel category |
| In de zaak | order in the app while checked in (§ above); staff bring it or call the first name | **off** everywhere; option for horeca (busy terrace, sportcafé, restaurant) |
| Vooraf (pickup with time) | order ahead, pick up at a chosen time | per category: **Aan (op tijd)** for food-to-go and food shops; **Optie (standaard uit)** for café, bar, sportcafé, brasserie, tearoom, ijssalon, drinks and non-food shops; **Uit** for apotheek; n.v.t. for booking types |

- **Prep trigger** for pre-orders, per venue: *op tijd* (ticket goes to "maken" X minutes before the pickup time; default for food: frituur, pizzeria, broodjeszaak, bakker, slager …) or *bij aankomst* (ticket stays "Wacht op aankomst" until the member taps Ik ben er; default when a café or bar switches pre-ordering on). In a bar, staff still pour on eye contact: "bij aankomst" only puts the ticket on the screen, it does not ask anyone to watch the app.
- **Payment:** v1 has no online payment (§13), so every pre-order is unpaid and the trust limits below apply. When Stripe Connect lands, a *vooraf betaald* option lifts the level and strike limits for prepaid orders only.

**Anti-abuse limits (enforced in the RPC, never only in the UI)**
- Prices, promotions (§6.1) and totals are recalculated on the server; client totals are ignored.
- Max items per order: default 8, owner may set 1–30. Over the limit: "Max. {n} stuks per bestelling. Voor een groep: vraag het aan de toog."
- Max 1 open unpaid pre-order per member per venue; max 3 orders per member per 10 minutes.
- Unpaid pre-orders for members with a verified phone or e-mail login. **Guests without an account (P14, 18 Dec 2026)** may place an unpaid pre-order only after confirming their e-mail address with a 6-digit code (no account is created); max 1 open guest pre-order per e-mail address per venue; the server-calculated total may not exceed the venue's guest maximum (owner setting, default €50, €5–€500); the owner can switch guest pre-ordering off (then only accounts pre-order; counter ordering always works). A guest pre-order that the venue marks "Niet afgehaald" blocks that e-mail address for pre-orders at that venue for 90 days (shown plainly, mailed to the guest). The level rule (level ≥ Vaste klant, owner may widen to "iedereen met een geverifieerd account" or narrow to Stamgast+) returns with the trust system (`order_trust`) and then applies to accounts.
- **No-show:** a pre-order not picked up 30 min after its pickup time (or, for *bij aankomst*, by closing time) = 1 strike. 2 strikes in 90 days → pre-ordering at that venue is off for that member for 90 days, with a plain explanation in the app. Strikes are per venue, never shared. The owner can block or unblock a member by hand (audit trail).
- Slot cap and Pauze (§5.4.1) still apply. Staff accept or refuse every ticket. Order codes stay random, single-use and expiring.
- **Alcohol:** Primo shows a 16+ or 18+ flag on any ticket with alcohol; the age check happens at handover by staff. Primo does not verify age (open check 29).

**Owner side**
- Agenda per event: "{x} komen · {y} aanwezig · {z} nee" (declines only as a count, never names).
- "Nu binnen": first name, since when, time left, level; live; empties at session end; not kept as a history list (only the visit count and per-event attendance count are kept).
- Order queue status pills: Wacht op aankomst / Maken / Klaar. "Klaar" is only possible once the order is released.
- Settings screen "Bestellen": modes, prep trigger, lead time, max items, who may pre-order, no-show rule (fixed), session window (2/3/4 h), Tafelnummers gebruiken (off/on, number range), Primo-code (show, print, §16.7.22).

**Data:** venue code in `venues.primo_code` (§16.7.22), venue settings `session_hours`, `table_numbers` (off | 1..n) and `checkin_via_code_paused`, `invite_answers` (member_id, venue_id, item_type, item_id, answer yes|no, answered_at; unique per member+item), `checkins` (venue_id, member_id, started_at, expires_at, extended_count, ended_at, end_reason: left|expired|closing|elsewhere|staff), `order_trust` (member_id, venue_id, strikes jsonb of dates, blocked_until, blocked_by_owner bool), venue setting `ordering` jsonb (counter, table, preorder: off|verified|level, min_level, prep_trigger, lead_min, max_items). RLS on venue_id; a member reads only their own rows. RPCs (SECURITY DEFINER): `answer_invite(item, answer)`, `check_in(spot_token)`, `check_out()`, `create_order(...)` extended with mode, session and trust checks. Check-in rows older than 13 months are reduced to counts.

**Acceptance**
- Tapping X on a spotlight pop-up records "nee", and the pop-up for that spotlight does not return after a reload or on a second device of the same member.
- Without an active check-in, ordering in the venue shows only "Ik ben er"; a direct RPC call to order in the venue without a session is refused.
- At the end of the window the customer gets a vibrating push with "Ik ben er nog" (Android) or a normal push that opens the prompt (iOS); one tap extends without scanning and does not add a second visit that day; no answer → the session ends 15 minutes later with its original end time.
- Scanning the Primo-code never checks anyone in by itself: the sheet always asks.
- (With the trust system) a member at level Nieuwkomer cannot place an unpaid pre-order; a 9th item in one order is refused by the RPC.
- (P14) A guest without a confirmed e-mail code cannot pre-order; a second open guest pre-order with the same e-mail at the same venue, or one above the venue's guest maximum, is refused by the RPC; a guest pre-order marked "Niet afgehaald" blocks that e-mail at that venue for 90 days.
- A *bij aankomst* pre-order appears as "Wacht op aankomst" and moves to "Maken" within 5 s of the member's check-in.
- Two no-shows in 90 days block pre-ordering at that venue only, and the member sees why.
- With check-ins paused for a venue, scanning its code still adds the venue and says "Inchecken gaat hier aan de toog".

### 16.7.19 QR-motor en scanner (one QR engine and one scanner for both sides)

**Why:** QR codes go both ways in Primo. One shared module generates every code and one shared scanner reads them, so the app stays light and every flow behaves the same.

**Who shows, who scans**
| Code | Shown by | Scanned by | Purpose |
|---|---|---|---|
| Bestelcode `primoapp.org/c/{token}` | customer | staff (venue app) | confirm an order at the counter; for a pre-order also = arrival (§5.4.1, §16.7.18) |
| Klantkaart "Mijn code" `primoapp.org/m/{code}` | customer | staff | stamp, check-in at the counter, find the member; shows only first name, level, stamps |
| **Primo-code van de zaak** `primoapp.org/q/{code}?via=…` (one permanent code per venue, §16.7.22; short code `PR 7K4Q 2M` under it) | printed by the owner (§16.7.21) or in the Primo welcome pack: window sticker, counter card, table cards, flyers | customer's phone camera **or** the in-app scanner | add the venue to Mijn zaken (§16.7.20) / join (§16.1) and, if the customer chooses, check in (§16.7.18); works for people without the app too |
| Veld-QR (court) | printed per court | captain | enter tournament scores (§16.7.17) |
| Deel-QR | owner (share card, A6 print) | anyone's phone camera | open the venue page |

**When does a customer scan at all?** The venue's Primo-code — to add the venue they walk past and, if they want, to check in (once per visit; extending is a tap, §16.7.18) — and a tournament score. Everything else runs the other way: the customer shows a code and staff scan it. There are no codes on tables; "Laat je code scannen aan de toog" is always offered as the alternative to scanning.

**QR engine (generate)**
- One module `qr/generate` (library `qrcode-generator`, ~20 KB, MIT) renders an inline SVG: error correction M, quiet zone 4 modules, dark `#10142A` on white regardless of skin (contrast > 15:1), min 170 px on screen, short code printed under it in large type (4 digits for orders, 4 characters for the member card, `PR 7K4Q 2M` for the venue's Primo-code).
- A QR holds only a URL with a random token (§5.4.1). Never names, items, prices or personal data.
- Print sheets: A6 PDF of the venue's Primo-code or per poster from the owner settings, with the venue skin around the code (frame, sticker, motifs per docs/DESIGN_STANDARD.md) but the code itself always plain black on white.
- Brightness hint on the customer's screen: "Zet je scherm wat feller" (no automatic brightness change; the web cannot do it reliably).

**Scanner (read)**
- One component `qr/Scanner` for both apps: back camera (`facingMode: environment`), framed viewfinder, torch toggle where the browser supports it, haptic tick + optional "tik" sound on success.
- Decoding: the browser's `BarcodeDetector` when it supports `qr_code` (Chrome on Android), otherwise `jsQR` (~45 KB, Apache 2.0) on a downscaled canvas frame every ~200 ms. **Both are lazy-loaded only when the scanner opens**, so the app bundle does not grow; the camera stops as soon as a code is read, the screen closes or the tab is hidden.
- Always a "Code intikken" field under the viewfinder. If the camera is refused or missing, the field is the screen, with one sentence how to allow the camera later.
- The scanner only accepts Primo URLs (`primoapp.org/c|m|t|v/…`) and short codes; anything else → "Dit is geen Primo-code." It never opens a scanned URL by itself.
- Routing after a scan: staff side → order ticket (§5.4.1) or member card; customer side → `/q/{code}` → choice sheet (check in / add only, §16.7.18). A code of another venue → "Deze code hoort bij een andere zaak."

**Staff flow after scanning a Bestelcode:** ticket with items, total, customer first name + level, 16+/18+ flag → **Accepteren** (order goes to Maken, visit and stamp registered) or **Weigeren** (customer notified, can ask at the counter). Scanning a member card: **Stempel geven**, **Inchecken aan de toog**.

**Performance and privacy:** camera frames never leave the phone and are never stored; no camera permission is asked until the person taps Scan. Scan → ticket in under 2 s on a mid-range Android.

**Acceptance**
- A Bestelcode shown on an iPhone is read by the venue app on an older Android in under 2 s, and by typing the 4 digits.
- With the camera refused, every scan flow still works with the typed code.
- The JS bundle of the first page does not include the scanner or jsQR (checked in the build report).
- An unknown or inactive Primo-code is refused with a clear message.
- All generated codes decode with a standard phone camera app.

### 16.7.20 Mijn zaken en herinneringen (the customer's own venue list and private photo mementos)

**Why:** a customer walks past a venue with a Primo sticker on the window, scans it and the venue is in their app. No searching. Later they can drop it again, or keep a few photos of a good evening there.

**Adding a venue**
- Scan the venue's Primo-code (§16.7.22) with the in-app scanner (Hub → "Scan een zaak", §16.7.19) or with the phone camera (opens the venue page; button "Voeg toe aan Mijn zaken").
- One confirmation sheet: venue logo, name, category, street, crowd gauge if on → **"{venue} toevoegen aan Mijn zaken?"** [Toevoegen] [Niet nu]. No account → the sheet first asks for name + e-mail (magic link, §3.8); the two consent boxes of §16.1 are shown unticked and are optional. Adding = a membership row (§16.1) with `joined_via` from the QR (`window_qr`, `print`, …); the venue sees "1 nieuwe stamgast" and the first name, nothing more unless consents are ticked.
- Already added → "Je hebt {venue} al. Openen?" Category excluded or venue not published → "Deze zaak is (nog) niet actief op Primo."

**Mijn zaken (hub home for logged-in customers)**
- Grid of venue cards in each venue's own skin colour and badge, with one live line each (open/closed, crowd level, "Vanavond: DJ Ruben", "2 stempels tot gratis koffie"), unread dot from the notifications inbox (§16.4.1). Sort: recent visit (default), name, nearby (only if the person taps "Dichtbij" and allows location once).
- Long-press or "…" per card: **Vastpinnen**, **Meldingen uit** (mute, §16.1), **Verwijderen**.
- **Verwijderen:** sheet "{venue} verwijderen? Je stempels ({n}), niveau en notities bij deze zaak worden gewist. Je herinneringen kan je bewaren of mee wissen." [Bewaar mijn foto's ✓ default] [Verwijder]. Removes the membership, stamps, level, member notes and consents at that venue (the venue keeps only anonymous counts); the venue is not told who left. Undo for 10 s via toast.

**Herinneringen (private photo mementos per venue)**
- In each venue in Mijn zaken: "Herinneringen" → add photos from the camera or the gallery (multi-select), optional caption (≤ 80 chars) and date (default today).
- **Private by default:** visible only to the customer. Not visible to the venue, not on the venue page, not in Primo's discovery.
- Processing on the device before upload: resize to max 1600 px long side, WebP ~80 %, **EXIF and GPS removed**; the original never leaves the phone. Storage R2, path per user, signed URLs only.
- Limits: 30 photos per venue, 300 per customer, ≤ 600 KB each after compression (≈ 180 MB worst case per heavy user; typical far less; see docs/SCALING.md). Over the limit → "Je album bij {venue} is vol. Verwijder er eerst een paar."
- Optional **"Deel met {venue}"** per photo: the customer ticks "Iedereen op de foto is akkoord" (required); the venue gets it in a "Foto's van klanten" inbox and may only show it on its page after its own tap "Gebruik op onze pagina", with the customer's first name or "Een klant" (customer chooses). The customer can withdraw it at any time; it then disappears from the venue page within 1 minute.
- Never shown: in pop-ups, reels or ads; never used for AI training or enhancement without a tap by the customer; no cartoon styles on photos of other people unless the customer applies it to their own private copy.
- Export "Download mijn herinneringen" (zip) and delete all, in /me (§17).

**Data:** `memberships` (§16.1) + `pinned bool`; `mementos` (id, user_id, venue_id, r2_key, width, height, bytes, caption, taken_on, shared_with_venue bool, shared_consent_at, venue_use_approved_at, created_at); RLS: owner = user_id; venue reads only rows with shared_with_venue = true for its venue_id.

**Acceptance**
- Scanning a window sticker with the in-app scanner shows the confirmation sheet in under 2 s; "Toevoegen" puts the venue on top of Mijn zaken.
- Scanning the same sticker again says it is already added.
- Removing a venue wipes stamps and notes at that venue; the venue's member list no longer shows the person; private photos stay unless "Verwijder" was chosen.
- An uploaded memento has no EXIF/GPS (checked with exiftool) and is ≤ 600 KB.
- A venue user cannot read a private memento via the API (RLS test).

### 16.7.21 Drukwerk (print kit: Primo QR materials for venues)

**Why:** next to flyers and invitations, every Primo venue needs printed QR codes: on the window and at the counter. No codes on tables are needed. Primo generates them ready to print, in the venue's own skin.

**Items (Studio → Promotie → Drukwerk)**
| Item | Size | QR goes to | Use |
|---|---|---|---|
| Raamsticker "Scan & voeg ons toe" | round Ø 12 cm or square 12×12 cm; mirrored version for inside-glass mounting | Primo-code `?via=raam` | window or door, seen from the street |
| Toonbankkaart "Ben je er? Scan mij" (counter stand) | A6 portrait, fold-stand version | Primo-code `?via=toog` + short code | next to the till or at the entrance |
| Tafelkaartjes | A7 table tent, 8 per A4 sheet | Primo-code `?via=tafel` (the same code, not one per table) | optional, on tables or the terrace |
| Tafelnummers (optional) | A7 table tent with only a big number, no QR | — | only for venues that switch on Tafelnummers and have no numbers yet |
| Affiche | A4 / A3 | event or spotlight page `?via=affiche` | window, notice boards |
| Flyer | A6 / A5, front + back | event, primeur or offer `?via=flyer` | hand out, leave at the counter |
| Uitnodiging | A6 card or postcard 148×105 mm, with a name line to write on | event page `?via=uitnodiging` | invite regulars personally |
| Stempelkaart (paper backup) | 85×55 mm | Primo-code `?via=kaart` | for customers without a smartphone; staff stamp by hand and can add the stamps later in the app |

**Rules for every item**
- Built from the venue's skin (§16.7.3, docs/DESIGN_STANDARD.md): colour, shards, motifs, protruding title, sticker. The QR itself is always plain black on white with a white quiet zone and at least **2.5 cm** wide (window sticker: 4 cm, readable from ~1 m), with the short link printed under it (`primoapp.org/q/7K4Q2M`, the venue's Primo-code) and the line "Scan met je camera of met de Primo-app".
- Every text is editable within the fit rules of §16.7.4; prices and offers on flyers follow §6.1 (reference price, sticker must match).
- Output: print-ready **PDF, 3 mm bleed, crop marks, CMYK-safe colours** (warning when a skin colour falls outside the printable range), 300 dpi images, fonts embedded; plus a PNG for social media. Made in the browser (no server cost).
- "Print zelf" (A4 sheets to cut) or "Naar de drukker": the PDF plus a short spec line to paste into any print shop's order form (size, paper 350 g silk for cards, vinyl for the window sticker). No partner print shop integration in v1.
- Every QR carries `?via=…` so the owner sees cookieless counts per item ("Je raamsticker bracht 23 nieuwe klanten deze maand", §7 source counts); no personal tracking.
- Every item carries the venue's permanent Primo-code (§16.7.22), so prints and welcome-pack stickers never go out of date, also when the venue renames itself or changes its slug; or shows "Deze code is vervangen" with a link to the venue.

**Acceptance**
- Each item downloads as a PDF that opens in Acrobat with 3 mm bleed and crop marks, and its QR decodes from 1 m (window sticker) or 30 cm (others) with a stock phone camera.
- A flyer with "-30%" on a -20 % offer cannot be exported.
- Scans via the window sticker appear in the owner's source counts within 5 minutes.

### 16.7.22 Primo-code van de zaak en welkomstpakket (one permanent QR code per venue)

**Why:** every venue gets one QR code of its own that stays the same for its whole life on Primo. The owner can print it himself any time, and OnePigeon prints exactly the same code on the stickers of the welcome pack.

**The code**
- **Made at the moment the venue account is created** (the signup RPC creates the `venues` row and its code in one transaction, before the owner's first login finishes), so it exists before any print or welcome pack.
- Format: 6 characters from Crockford base32 without look-alikes (no 0, O, 1, I, L, U), random (not sequential, not derived from the name), unique across all venues ever, **never reused**; it belongs to the plek (§7.10) and only changes when the owner explicitly asks for a new one — not when the venue changes its name, slug, category, owner or plan, and not when the venue is removed and rebuilt in the same plek. Shown as **`PR 7K4Q 2M`** under every QR. ≈ 1 billion combinations; a collision is retried inside the transaction.
- URL `https://primoapp.org/q/{code}` (+ `?via=raam|toog|tafel|flyer|kaart|pakket` for cookieless source counts). The URL only identifies the venue; it carries no secret and no personal data.
- Stored as `venues.primo_code char(6) unique not null`; a migration gives every existing venue a code. A deleted venue keeps its code reserved (the URL shows "Deze zaak is niet meer actief op Primo").
- **QR engine for the owner:** pinned at the top of the Primo-knop ("Jouw Primo-code", §16.7.4) and in Organisatie → **Primo-code**: the QR (inline SVG, §16.7.19), the short code, "Gemaakt bij je eerste aanmelding op Primo, {date}. Deze code blijft bij je plek, ook als je je zaak opnieuw maakt (§7.10)." (the date is `venues.created_at`), and print buttons (raamsticker, toonbankkaart A6, 8 tafelkaartjes on A4, all drukwerk §16.7.21) in the venue's skin; plus the check-in settings of §16.7.18 and the "Nu binnen" list with today's count and average stay.

**Welkomstpakket (welcome pack)**
- Contents (first version): 2 window stickers (outside + mirrored inside-glass), 1 A6 counter stand, 10 table cards, 50 paper stamp cards, a one-page "Zo werkt Primo" for staff — every item with the venue's own Primo-code and name, in its skin colours.
- Production: admin page **Welkomstpakketten** lists new venues with status *te maken → besteld bij drukker → klaar → geleverd* (date, by hand at the start visit or by post). "Exporteer drukbestand" gives one print-ready PDF per venue plus a CSV (venue, code, address, skin colours) for the print shop. The pack is printed from the same `qr/generate` output as the owner's own prints, so the codes are identical.
- The owner sees the pack status in the Primo-code screen and can order extra stickers ("Bijbestellen"; pricing in OPEN_CHECKS 34).

**Acceptance**
- Creating a venue gives it a 6-character code in the same transaction; renaming the venue or changing its slug does not change the code; two venues never share a code (unique index + collision retry test).
- A sticker from the welcome pack and the owner's own A6 print of the same venue decode to the same URL.
- Scanning the code opens the choice sheet (§16.7.18) in the app, and the venue page with "Voeg toe aan Mijn zaken" in a plain browser.

### 16.7.23 Uitnodigingslinks (invitation links from the venue's Primo-code, shared via WhatsApp)

**Why:** an owner knows many future customers personally. From his Primo-code he makes invitation links, sends them via WhatsApp to his contacts, and they become customers of his venue in a few taps.

**What an invitation link is**
- A child of the venue's permanent Primo-code (§16.7.22): `https://primoapp.org/q/{code}?i={invite}&via=wa`. `{invite}` is a random 5-character id per invitation (Crockford base32), unique per venue. The link is also a QR code (same QR engine, §16.7.19), so the same invitation works on a phone screen, a WhatsApp status image or a printed card.
- Opening it without the app: the venue page with an invitation banner. Scanning or tapping it with the app: the same, inside the app. Unknown or stopped invite → "Deze uitnodiging is afgelopen" and the normal venue page; the Primo-code part always keeps working.

**Owner side (Primo-knop → Promotie → Uitnodigen)**
- List of the owner's invitations first (§16.7.4 rule): name (private, e.g. "Voetbalploeg"), QR thumbnail, link, counts **geopend · klant geworden · al langs geweest**, welcome gift, end date, and per invitation: **Deel via WhatsApp**, **Deel…**, **Kopieer**, **Beeld voor je status**, **Aanpassen**, **Stoppen** (later **Opnieuw aanzetten** / **Verwijderen**).
- New invitation: name, message (≤ 300 chars, prefilled per category), optional welcome gift from a fixed list (gratis koffie / wafel / dubbele stempel bij je eerste bezoek; never alcohol, never a cash discount without the price rules of §6.1), optional end date, optional max number of joins.
- **Sending in bulk, honestly:** Primo prepares the message with the link and hands it to WhatsApp; Primo does not send messages itself and never reads or uploads the owner's contacts.
  - "Deel via WhatsApp" opens `https://wa.me/?text={message + link}`: WhatsApp lets the owner pick chats (forwarding is limited by WhatsApp, currently up to 5 chats at a time).
  - "Deel…" uses the phone's share sheet (Web Share API) for WhatsApp, Messenger, SMS or mail.
  - For larger groups the owner pastes the message in a WhatsApp **broadcast list** (reaches contacts who saved his number), a group or his **status** ("Beeld voor je status": 1080×1920 image with the QR, the message and the venue skin).
  - Line under the form: "Stuur alleen naar mensen die je kent en die dit graag krijgen." (OPEN_CHECKS 36).
  - Automatic sending through the WhatsApp Business Platform (Meta account, paid templates, opt-in rules) is **Later** (§13), not in this phase.
- Editing changes the message and gift for future opens; the link and its QR stay the same.

**Invitee side**
- Invitation card in the venue skin: "Je bent uitgenodigd!", venue badge and address, the owner's message, the gift as a protruding sticker (§16.7.3).
- Join form: first name + e-mail (magic link, §3.8), consent boxes of §16.1 unticked; "Word klant van {venue}" → membership with `joined_via = invite` and `invite_id`, the venue in Mijn zaken (§16.7.20), the gift as a personal portal item "Welkomstcadeau" (§16.7.12) redeemed once at the counter via "Mijn code" (§16.7.19).
- Already a member → "Je bent al klant van {venue}", no second gift.

**Data:** `venue_invites` (id, venue_id, code char(5), name, message, gift_kind, ends_at, max_joins, stopped_at, created_by, created_at), counts from `invite_events` (invite_id, kind: opened|joined|first_visit, at; no personal data for "opened"); `memberships.invite_id`. RLS on venue_id.

**Acceptance**
- An owner creates an invitation; "Deel via WhatsApp" opens WhatsApp with the message and link prefilled on Android and iPhone.
- The invitation QR and the link decode/open to the same URL; it is a child of the venue's Primo-code.
- A new person joins via the link in under 60 seconds and sees the welcome gift once; the owner's counts go up within a minute.
- A stopped invitation shows "Deze uitnodiging is afgelopen" and still lets the person see the venue page.
- No request ever reads the owner's phone contacts.

### 16.7.24 Spelen (games at the table and for a date)

**Why:** friends and couples in a venue get something to do together that keeps them at the table, and brings them back. Full design, game list, art pipeline and order: docs/GAMES.md. Date questions: seed/date_cards.json.

- **Where:** customer Primo-knop → first tab **Spelen** → a full-screen view (own header with back and close), two tabs: **Met vrienden** and **Voor een date**. Not in the small detail window: games need the whole screen.
- **Only in the venue:** games open while the customer is checked in (§16.7.18). Not checked in → one line "Spelen werkt als je in de zaak bent" with the Ik ben er button. Date cards may also be read without check-in (they are useful anywhere), but count nothing.
- **Three ways to play:** *tafelmodus* (one phone flat between two players, the screen split, the far half upside down, multi-touch), *doorgeven* (pass the phone), *tafelsessie* (each player on their own phone in a session joined via the venue's Primo-code, Realtime channel `table:{id}`).
- **First release:** Viltjes-Pong, Wie trekt eerst?, Willem Tell (tafelmodus, offline after loading), Date-kaarten (4 rounds × 12 original questions, 6 challenges, "Volgende" enabled after 4 s so people talk), Strafrad.
- **Also in the demo:** *Trakteer de Gremlin* (pass-and-play 2–6; 3 invented drinks + 1 water per player; nausea 0–10; 2 random stomach rules +3; craved drink −1; three the same = burp −3; water −2 and removes the last drink, once per player; 10 = that player loses → Strafrad; all drinks used = everyone wins). Mascot **Gremmie** is Primo's own (docs/GAMES.md), animated (idle bob, blink, ear twitch, hiccup per drink, sway when sick, puke), still under prefers-reduced-motion. Drinks are invented names, never real alcohol (OPEN_CHECKS 38). *Zoek het voorwerp* (see owner side). *Een avond uit* (when × mood × budget → 3 stops at Primo venues open that day, Reserveer/Route/share, stamp per check-in). *Primo Casanova* (choose interest; 9 situations × 3 answers scored 3/1/0 with a tip; end screen: title, 5 golden rules on consent and respect, 8 openers; no manipulation tactics, no alcohol for courage, no matching).
- **Crowd games (demo):** *IJsblokjes in de menigte* (solo; 20 cubes, 3 hearts, 45 s; hit a "Warm!" dancer +3, anyone else −1 and they turn, get angry and walk at you; reaching you = punch, −1 heart; "Sorry!" every 5 s sends the nearest angry one back) and *De lastige klant* (solo, also on the owner side under Overzicht → "Pauze: De lastige klant"; ammo ice cube 30×1, egg 15×2, pickled egg 8×3; sick lingerers 3 hp, puke on the counter if they stay; normal customers leave happy, hitting one = bad review; lose at 3 puddles or 3 bad reviews; win by lasting 60 s). Characters are Primo's own flat cut-out people (docs/GAMES.md), never figures from an existing cartoon. No real alcohol shown.
- **Look and pop-ups:** flat-3D figures (light from top-left, rim light, eye glints, ground shadow), Primo's own characters only (knipselpoppetjes, Gremmie, Fons for Willem Tell). Big moments (win, lose, prize, Strafrad result, found) use the game pop-up: blurred dark backdrop, spring-in card with stamped title, rotating rays, confetti on wins, short vibration on Android, one clear button; small in-game messages stay in the canvas. Reduced motion: no animation.
- **Venue as backdrop:** every game draws the venue's hero photo (or first gallery photo) behind it, tinted with the game colours; without a photo a drawn café with the venue name. Owner picks the photo in Promotie → Spelen. Game cards in the hub show a thumbnail per game.
- **Gremlin drinks:** 12 invented drinks, each with its own colour and glass shape; each player draws a new drink after every turn.
- **More games (demo):** *Toogdarts* (vs computer: Fons easy, Gremmie normal, De kampioen hard, or 2 players pass-and-play; real dart scoring; 3 rounds × 3 darts), *Viltjestoren* (solo stacking, record per session), *Leugendetector* (table game, 3–6, see below). Opponents controlled by the computer are Primo's own characters.
- **Date games on two phones (table session, exactly 2 players):** *Date-kaarten samen* (shared card, the asker alternates and alone can go to the next card, either player can send an own question ≤ 140 characters that replaces the card on both phones, round tabs), *Zelfde golflengte* (8 this-or-that questions, secret choice, reveal when both chose, % match at the end), *Hoe goed ken je mij?* (6 questions, alternating subject answers about themselves and the other guesses; point per right guess). Names of both players on top of every screen. Answers and own questions live only in the table session. Entry: "Voor een date" tab → Samen op twee gsm's, or the lobby's date section; the start button stays disabled unless there are exactly 2 players.
- **Names:** joining or starting a table needs a name (max 14 characters); it is shown to everyone at the table and nowhere else.
- **Rules with a wink:** every playable game has *Spelregels* under its card and a round **?** in the game header; both open a rules pop-up (numbered rules + one funny line in a tilted note). Texts per game in the demo (`GRULES`), i18n namespace `rules`.
- **Leugendetector at the table:** phases write → vote (per teller, secret) → reveal → next → end; scores: +1 per correct guess, +1 to the teller per fooled player; texts max 90 characters, kept only in the table session, never stored; at least 3 players.
- **Speel samen aan tafel (built in the demo):** first card under Met vrienden. *Start een tafel* → 4-letter code (no I/O, e.g. QKTE) + QR `primoapp.org/t/{code}`; *Doe mee* → type the code or scan the QR with the Primo scanner (a scanned table QR opens Spelen and joins). Only checked-in customers of the same venue; 2–6 players; name per table (default: a Gremlin drink name, max 14 characters, no real name needed). Lobby shows the players as cut-out avatars; the host picks the game (now: Trakteer de Gremlin; Toogquiz, Mepmol, Leugendetector later) and starts. **Host-authoritative:** the host phone holds the game state and applies every move; other phones send only `act` (give i, water, skip) and are refused if it is not their turn. **Hidden hands:** each phone shows only its own drinks. Turn alert: bell + vibration, a toast when the player is outside the games screen. End: every phone gets its own pop-up (the loser "BLEEEH! Jij verliest" with a button to the Strafrad, the others "Jij bent veilig"); the host can start again. Leaving: a player leaving stops a running game and returns to the lobby; the host closing ends the table for all. Joining a running game or a full table is refused with a reason; a wrong code says no table was found. Demo only: tabs of the same browser are phones (BroadcastChannel) and the host can add demo players.
  - **Real app:** Supabase Realtime channel `tafel:{venue_id}:{code}` (Broadcast for moves and state, Presence for who is there); a player's hand is sent on that player's own channel `tafel:{code}:{member_id}`, never in the shared state; RLS-checked join through an RPC that verifies the check-in; codes expire with the table (max the check-in window). Message use: a game of about 20 turns with 4 players stays at a few hundred messages, well inside the free plan's 2 million a month. No game history stored, only `game_plays` counts.
- **Connecting players:** proposal in docs/GAMES.md §3b–3d: tafelsessie first; turn-based games over Supabase Realtime; fast games phone-to-phone over WebRTC (signalling via Realtime, Cloudflare TURN as fallback when the venue Wi-Fi isolates clients); venue Wi-Fi only as a check-in hint; the venue TV as game board; guest play without an account. Not built yet.
- **Gremlin drinks:** all 12 drinks in a shuffled pile every game; a hand never holds the same drink twice.
- **Strafrad:** after a game the loser spins; default forfeits are harmless and alcohol-free. Players may add their own (≤ 40 chars); text mentioning alcohol is refused with a friendly line. Primo never puts alcohol in a forfeit, prize or challenge.
- **Prizes from the venue (optional):** weekly best score of a game wins a free non-alcoholic item. Taking part is always free (no stake), so it stays outside the Belgian definition of a game of chance (game + stake + chance of winning or losing + chance); OPEN_CHECKS 37.
- **No dating between strangers:** no profiles, matching or chat between customers. A singles night is an ordinary venue event.
- **No third-party games embedded** (ads, in-app purchases, data collection, wrong look). The venue's real board games may be listed in Aanbod.
- **Tech:** Canvas 2D per game, each a lazy-loaded module ≤ 100 KB incl. art; art made in Blender and rendered to sprite sheets (toon-shaded, a few poses per figure); real 3D (three.js + glTF ≤ 300 KB per model) only for bowling and darts later. 60 fps on a mid-range Android; reduced motion → no shaking or flashes; sound off by default.
- **Data:** `game_plays` (venue_id, game, mode, players int, started_at, ended_at) only as counts, no names; `game_scores` (venue_id, game, member_id, score, week) only when the venue runs a weekly prize and the member opts in to the leaderboard. Forfeits typed by players stay on the phone.
- **Owner side:** Primo-knop → Promotie → Spelen: which games are on, weekly prize (pick a non-alcoholic product), own quiz questions (later), counts per game.
- **Zoek het voorwerp (owner):** Promotie → Zoek het voorwerp: photo of a clearly visible object (same upload pipeline as §16.7.20), private name, tip after 30 s and after 60 s, code word (≥ 3 characters, stored uppercase without spaces, printed on a small label next to the object; the Drukwerk screen can print it), optional non-alcoholic prize, on/off. Customer view: photo zoomed ×4 and blurred, ×2.6 after 30 s with tip 1, ×1.6 and sharp after 60 s with tip 2, timer; code word check is case- and space-insensitive and happens on the server (`hunt_attempts`, max 10 per member per hour); found → time, prize as a portal item, owner notification. Table `venue_hunts` (venue_id, photo_key, name, hints text[2], code_hash, prize_product_id null, active, created_at); only the hash of the code word is stored.

**Acceptance**
- Two people can play Viltjes-Pong on one phone flat on the table with two thumbs at once, on an older Android and on an iPhone.
- Tapping before "TREK!" in Wie trekt eerst? gives the point to the other player.
- In Willem Tell a tomato on the apple scores for the thrower, on the head for the holder; roles swap after 3 throws.
- The Strafrad lands on the forfeit the pointer shows; a forfeit with "bier" or "shot" is refused.
- Without check-in the game buttons are disabled and the message offers Ik ben er.
- Gremlin: a broken stomach rule adds 3, water lowers by 2 and can be used once per player, reaching 10 ends the game with that player as loser.
- Zoek het voorwerp: a wrong code word is refused; the owner's new code word works for the customer at once and the old one is refused.
- Casanova: every answer shows a tip; all best answers give 27/27 and the end screen shows the golden rules.
- Een avond uit: always 3 stops; budget € never shows a €€€ venue.
- IJsblokjes: the game ends with a score when cubes, hearts or time run out. De lastige klant opens from the owner's Overzicht and "back" closes it.
- Date games: a choice in Zelfde golflengte is not visible on the other phone until both chose; an own question sent from one phone appears on the other; the asker alternates (e2e T5, T6). A table cannot be started or joined without a name (T4).
- Speel samen: two phones and a demo player join one table; each phone shows only its own 3 drinks; a phone can only give when it is its turn; the end pop-up appears on both phones; the host closing the table returns the other phone to the start screen; a wrong code is refused (e2e T1, T2).

### 16.7.24b De mens achter de zaak (soul)
**Why:** a loyalty card (Joyn) shows points. Primo shows the person behind the counter. People come back for Rita, not for a stamp.

- **Owner screen "Jij achter de toog"** (Mijn pagina): first name (required), what you are for your customers (*de bazin, de baas, de chef, de bakker*), since when, a welcome line (max 90), a house tip (max 40) and why (max 90), a handwritten note (max 140), three things customers should know (max 80 each). Live preview of the greeting. A photo of the owner is optional; until then Primo draws a flat cartoon portrait in the venue's colours (no photo of a real person is ever generated).
- **Customer, Nu page:** the greeting card replaces "Welkom terug": portrait + speech bubble from the owner, built from time of day, check-in state and visit count ("Goeiemorgen Sam! Al 13 keer langs geweest."), never from anything else the customer did. Under the tiles: *{naam} raadt aan* with the house tip, the reason in handwriting style and *Bestel het* (opens the order with that item when it is on the menu).
- **Customer, Over ons:** *Maak kennis met {naam}*: portrait, since, the three facts, the note on a yellow paper slip in a handwriting font.
- **Small moments:** check-in toast "… · {naam} weet dat je er bent"; the owner home greets the owner by name; the owner is the hardest opponent in games (§16.7.24, Tegen een gast).
- **Rules:** the owner writes every word; Primo never writes in the owner's name. Moderation as all venue text (§3.8). Hidden when the name is empty.

**Acceptance**
- Changing the name in "Jij achter de toog" changes the greeting, the tip card, the Over ons card and the game opponent at once.
- The greeting never shows a customer's data other than first name and visit count.

### 16.7.25 Weekend: "Wat doen we vandaag?"

**Why:** people who wake up on a Saturday without a plan open Primo and get one: for couples, people on their own, families with kids and groups of friends. It sends them to venues on Primo, which is the point for the venues.

- **Where:** customer Primo-knop → first section → **Wat doen we vandaag?** (full screen, same frame as Spelen). Later also on the city page and the /me home on Friday evening to Sunday.
- **Choices:** *Met wie* (met z'n twee, alleen, met de kinderen, met vrienden), *Wanneer* (ochtend, middag, avond, hele dag), *Binnen of buiten* (maakt niet uit, buiten, binnen), *Budget* (gratis, €, €€, €€€). Buttons **Maak ons plan** and **Verras me**.
- **Plan:** one stop per part of the day (ochtend 10:00, middag 14:00, avond 18:30; ochtend = ochtend + middag, middag = middag + avond, hele dag = all three). Each stop: time, binnen/buiten, price level, name, place, one line why, buttons: the venue's own action (Reserveer, Speel, Spelen, Plan, Bekijk), Route, **Iets anders** (next candidate for that slot). Under the plan: Stuur het plan door, Zet in mijn agenda (.ics per stop).
- **Never empty:** if nothing matches binnen/buiten, drop that filter for that slot; budget and Met wie are never dropped. Every combination of choices must give at least one stop per slot (tested in e2e S14).
- **Where the activities come from:** (1) venues on Primo that are open at that time, with their kind and price level; (2) the venues' agenda items and activities (gigs, quiz, brunch, workshop, kinderdisco), which the owner tags with *voor wie* (koppels, alleen, gezinnen, vrienden) when making them; (3) a list of free things in the city kept by the Primo team (parks, playgrounds, walks, bike routes, markets) with opening times and a source per item; (4) Primo games that need a venue (Zoek het voorwerp, Spelen). Only items that are on that day; closed venues and cancelled gigs never appear.
- **For people on their own:** prefer activities where you meet people (running group, workshop, quiz where the venue puts you in a team, board games) and say so in the line. No matching or chat between strangers.
- **For families:** only items tagged for children; nothing in the evening after 19:00 unless tagged; no venue whose main kind is a bar after 18:00.
- **Weather (later):** with *Maakt niet uit*, prefer binnen when rain is forecast (OPEN_CHECKS 39).
- **Data:** `activities` (id, venue_id null for city items, title, kind, who text[], slots text[], indoor bool, price_level 0–3, starts_at null, ends_at null, recurrence, source_url null, active); plans are not stored; counts only (`weekend_plans`: city, who, when, created_at).
- **Owner side:** when making an agenda item, gig or promotion: an optional "Voor wie" row (koppels, alleen, gezinnen, vrienden) and "Toon in Wat doen we vandaag?" (on by default for agenda items).

- **Quests:** below the planner, "Of liever een quest?": quest cards with name, who, number of stops, prize or progress. Types: *zaak-quest* (one venue, 4 questions written by the owner in Promotie → Quest-vragen: question, 3 answers, the right one, a tip; the answer must be visible only on site), *stadsquest* (3–6 stops at venues and public places, written by the Primo team, each fact checked on site with a date and the person who checked it; venues opt in), *gezinsquest* (tasks for children, "Gedaan!" instead of right/wrong). Per stop: *Ik ben er* (at a venue: scan its Primo-code; at a public place: location within 100 m, only with consent), then a multiple-choice question, a code word (printed on the venue's quest sticker from the welcome pack) or a task. Wrong answer: try again, a tip after 2 wrong. Stamp pop-up per stop; at the end a badge and the prize as a portal item (never alcohol, free to take part, no stake). Progress is kept per account until the quest is finished or reset. Tables `quests` (id, kind, city, venue_id null, title, who, prize_venue_id, prize_text, active), `quest_stops` (quest_id, pos, venue_id null, place_name, lat, lng, kind: choice|code|task, question, options, answer_hash, hint, checked_at, checked_by), `quest_progress` (quest_id, member_id, stop_pos, stamped_at).

**Acceptance**
- A wrong quest answer is refused and the tip appears after the second wrong answer; finishing all stops puts the prize in the portal.
- An owner's edited quest question is what the next customer sees.
- Every combination of the four choices gives at least one stop per slot of the chosen time.
- With the kids, a plan never contains a wine bar or anything tagged adults only.
- Iets anders changes only that stop; Verras me gives a different order with the same choices.
- A cancelled gig or a closed venue never shows up in a plan.

### 16.7.25b Ontdek je buurt in the app
Customer Primo-knop → Info → **Ontdek je buurt**: search field + trade chips; results only from published Primo venues and listed dream pages in the same town (never a general directory), each with "Bekijk en bestel" (or "Bekijk droompagina") and, for florists, gift shops and bakeries, **Verras iemand** (later: choose an item, recipient's name, a gift link sent via WhatsApp that opens a Primo gift page). Under the results always: **"Jouw {vak} nog niet op Primo? Nodig uit via WhatsApp"** with a friendly prepared text and `primoapp.org/?tip={vak}&utm_medium=klanttip`; the tip is stored in `venue_suggestions` (exists) with the customer as `suggested_by`, who gets a notification if that business joins. Growth reasoning and order: docs/GROWTH.md part 1.

### 16.7.25c Weekendparcours (Turnhout first)
**Why:** "Wat doen we vandaag?" needs a ready answer for people who do not want to choose. A parcours is a fixed walking route of 5 to 7 venues for one audience, with stamps per stop.

- **Where:** at the top of the weekend screen, above the planner: cards per parcours (name, audience, stops, distance on foot, duration). Tap opens the route: time, venue, address, one line per stop; *Start met stempels*; *Wandelroute* (maps app, travelmode walking, all stops as waypoints); *Stuur het parcours door* (WhatsApp text).
- **Stamps:** *Start met stempels* runs the parcours through the quest engine of §16.7.25: check in per stop with the venue's Primo code (or location for a park), then a small task. All stops done: a parcours badge in the portal. A real prize (a coffee, a praline) only when the venue that gives it has agreed in its owner screen; never alcohol; never a purchase condition.
- **Who is in it:** only published Primo venues of the same town, open at the planned time on that weekday (opening hours from the venue's own Primo data, never copied from Google). Public places without a venue (market, park, library) are city items with a source link, as in §16.7.25. A venue that closes or leaves Primo drops out; a parcours with fewer than 4 stops is hidden.
- **Who makes it:** the Primo team role, per town; later a venue can propose a parcours with its neighbours. Each parcours has an audience (gezin, koppel, vrienden, iedereen) and a day (zaterdag, zondag).
- **Data:** `parcours` (id, town, name, audience, day, status) and `parcours_stops` (parcours_id, position, time, venue_id or activity_id, task text). Stamp progress reuses `quest_progress`.
- **Sales use:** owners see "Jouw zaak staat in parcours X" in their dashboard; prospects can be told which parcours they would join.
- **Turnhout start set:** seed/parcours_turnhout.json (4 parcours drafted from a Google Maps scan on 4 Dec 2026). The venues in it are not on Primo yet: the file is a planning list for sales and the demo, not data to import. Rebuild each parcours from real Primo venues as they join.

**Acceptance**
- A parcours never shows a venue that is not a published Primo venue, or one that is closed at its stop time.
- Finishing all stops gives the badge once; restarting does not give it again.
- The walking link opens with all stops in order.

### 16.7.26 Primo in the app: "Heb jij een droom?"

**Why:** customers who have fun in a venue are the people who might start something themselves. Primo shows them, kindly and rarely, that Primo Start exists.

- **Customers (pop-up):** the game pop-up style, labelled **"Reclame van Primo"**. Title "Heb jij een droom?", the PRIMO logo, a short text about Primo Start (own page, work in photos, followers and waiting list, practice models via school, renting a chair or table at a venue, a mentor), the motto "Primo, een stap dichterbij". Buttons: *Ik heb een droom* (primoapp.org, dreamer side), *Ik heb al een zaak* (primoapp.org, business side), *Nu niet*, and a small *Niet meer tonen*.
- **When:** only right after a happy moment (a won game, a quest stamp or finish) has been closed; never during a game, a quest question, a booking or payment; at most once per 30 days per account; not in the first session after signup; never to people under 16, and 16–17-year-olds see the Primo Start Junior version (§7.1b) without any payment wording; *Niet meer tonen* turns it off for good (setting in /me, can be turned back on).
- **Always reachable:** customer Primo-knop → Info → "Bouw je droom met Primo" shows the same content as a page.
- **Droompagina-voorproef (funnel step, docs/FUNNEL.md):** the pop-up's main button *Maak mijn droompagina* and the Info page open a builder: name or brand (required to go live), trade (12 options + "Iets anders" with own text), slogan (placeholder per trade), colour (6). A live preview of their own Primo page updates as they type: browser bar with `primoapp.org/{slug}`, hero with name, trade, slogan, Primo Start sticker, "Mijn werk" tiles, followers and waiting-list row, a disabled "Boek een afspraak · zodra je live bent". *Bewaar als concept* keeps it on the account (Info then shows "Verder met mijn droompagina"); *Zet mijn pagina live* opens `primoapp.org/start?naam=&vak=&slogan=&kleur=[&junior=1]&utm_source=app&utm_medium=droomvoorproef`, which pre-fills the signup. An age choice (16 of 17 / 18 of ouder) switches the preview to Primo Start Junior: Junior sticker, first-name hint, "Vanaf 18" instead of "Met een plan", and the paid button explains bookings come at 18. Under the preview a two-column block: **Gratis** (own page, work in photos, followers, waiting list per service) and **Met een plan** (bookings, payments, messages to all followers); the preview's "Boek een afspraak" button carries a *betaald* tag and opens a pop-up "Je eerste klant!" explaining that the dream page stays free while dreaming or practising and that bookings, payments and broadcasts come with Primo Start active (business number required, §7.2/§7.9). Decision 4 Dec 2026: the dream page is free. No prices in the app; prices only on the site.
- **Owners (static):** a fixed card at the bottom of the owner menu: "Primo, een stap dichterbij · Ken je een dromer?" about letting a starter rent a chair or table, or practise under a school's supervision; button to primoapp.org. No pop-up for owners.
- **No prices in the app** until OPEN_CHECKS 15 is settled; prices and conditions live on primoapp.org. No pressure wording (no countdowns, no "last chance", no income promises). Links carry `utm_source=app` so visits can be counted without tracking the person.
- **Data:** `promo_events` (user_id hash, shown_at, action: droom|zaak|later|off), only for the 30-day rule and counts.

**Acceptance**
- The pop-up never appears before the second win of a session, never twice in 30 days, never for owners, and never again after *Niet meer tonen*.
- The pop-up and the page are labelled as advertising and contain no prices.

### 16.8 Acceptance
- Joining via counter QR takes ≤ 30 seconds on a phone, consent boxes unticked by default.
- A venue's 3rd broadcast within 7 days is refused; a message at 22:00 is delivered at 08:00.
- Chat never exposes phone or email; blocked users cannot send.
- A contest form cannot be saved with a random-draw winner method or a purchase condition.
- Google review link is shown to everyone or no one, never based on a rating.
- Muting a venue stops all its broadcasts and live moments within one minute.

---

## 17. Data and privacy

Principle: **the customer's data with a business belongs to that relationship.** A venue sees everything that happened between it and the customer, nothing that happened elsewhere on Primo. The customer can always see exactly what the venue sees.

### 17.1 Roles (GDPR)
- **Venue = controller** for its own customer relationship (memberships, bookings, orders, chat, notes, consents for that venue). **Primo = processor** for that data, under the data-processing clause in the venue agreement.
- **Primo = controller** for platform accounts, login, cross-venue features (/me, discovery), platform security and fraud prevention, and anonymous platform statistics.
- A venue never receives data about a customer's activity at other venues, searches, browsing of other hubs or follows elsewhere. No feature, export or API may return it.

### 17.2 Cookies and tracking
- Only strictly necessary cookies/storage: session, language, cart, consent choice.
- Statistics: cookieless, privacy-friendly analytics (e.g. Plausible-type, self-hosted or EU-hosted), no cross-site identifiers. Mention it in the privacy policy. Whether this needs consent is to be confirmed by a lawyer (OPEN_CHECKS.md); the design must allow switching it behind consent with one setting.
- No advertising pixels (Meta, TikTok, Google Ads) on Primo pages, including venue hubs. Venues cannot inject scripts (§1.5).
- Third-party embeds (maps, video) load only after a click ("Kaart tonen").
- If a consent banner is ever needed: "Alles weigeren" and "Alles aanvaarden" on the first layer, same size and style; no cookie wall; a permanent "Cookie-instellingen" link in the footer to change or withdraw.

### 17.3 Consent register
- `consents` (id, user_id, venue_id nullable, purpose: terms|privacy|marketing|notes|share_contact|analytics|push, granted bool, text_key, text_version, granted_at, withdrawn_at, source: signup|join|settings|banner, ip_hash).
- Every consent screen stores the exact i18n key and version shown. Boxes are never pre-ticked. Withdrawing is one tap in /me and takes effect immediately (queued marketing deliveries are suppressed through the engine).
- `share_contact` (new): the customer may share e-mail and/or phone with a specific venue. Without it, the venue contacts the customer only through Primo (chat, notifications).

### 17.4 Customer card (venue side)
Per member, for that venue only:
- Identity: display name, member since, level, joined via (which QR/link)
- Activity at this venue: visits (count, last), bookings/orders/requests/quotes with status, no-shows, spend through Primo, favourite items, "vaste bestelling"
- Engagement at this venue: primeur interest and pre-requests, poll votes, challenge progress, referrals, contest entries, broadcasts received/opened
- Chat history with this venue
- With consent only: notes, birthday (day-month), e-mail/phone (share_contact)
- Consent status per purpose with date
- Never: activity at other venues, search history, other memberships, device data, precise location.
- Staff roles: owner sees everything above; staff sees identity, level, today's bookings/orders, notes; viewer role sees no personal data.

### 17.5 Transparency page (customer side)
- /me → per venue: "Wat {venue} van jou ziet": the same card the venue sees, generated from the same query (one function, two views), so it can never drift.
- Actions: download my data (JSON + readable PDF/HTML), withdraw any consent, delete notes, leave the venue (membership and personal data at that venue deleted; financial/booking records kept only as long as the venue must keep them, then anonymised).
- Account deletion: removes the account and all memberships; venue-side records anonymised ("Verwijderde klant").

### 17.6 Venue insights (aggregated)
| Dashboard | Metrics |
|---|---|
| Stamgasten | total, new per week, active (visit ≤ 60 days) vs dormant, levels, join sources |
| Return | share returning after 1st/3rd/10th visit, visit frequency, cohort table per join month |
| Revenue via Primo | bookings, orders, pre-requests, average spend; only what went through Primo |
| Messages | per broadcast: recipients, opened, bookings/orders within 48 h |
| Primeurs & polls | interest → pre-request → pickup conversion |
| Busyness | heat map by weekday × hour, no-show rate, last-minute fill rate |
| Area | members by postcode, only groups ≥ 5 shown, otherwise "andere" |
| Benchmark | venue vs anonymised average of ≥ 10 similar venues (same category group + region); hidden below 10 |
- All dashboards are computed from the engine's events and the venue's own tables; no individual data from other venues enters a venue's numbers except inside anonymised benchmarks.
- Export: CSV of the venue's own aggregated metrics; member export only includes contact fields the customer shared (share_contact) and is logged in audit_log.

### 17.6.1 Reports: PDF and CSV ("Rapporten")
Every venue (and a dreamer once active) can download its own data as a tidy, printable report, and optionally receive it by email each month.

**How it is built (clean, not hand-drawn PDFs):**
1. A dedicated report route `/report/:venueId?period=2026-11` (or `from`/`to`), styled for **A4 portrait**, same Look colours, charts with **Apache ECharts in SVG mode**, all numbers formatted in nl-BE.
2. A server-side render with **Cloudflare Browser Rendering** (Puppeteer on Workers) opens that route with a short-lived signed token and calls `page.pdf({ format: 'A4', printBackground: true })`. Store the file in R2 for 30 days, served via a signed URL.
3. **Download PDF** and **Download CSV** buttons in the venue dashboard (owner, aal2, §3.8); optional **monthly email on the 1st** (owner opts in), queued and spread over the day.

**Contents (only sections with data are shown, §7.10 rule: never empty headings):**
| Section | Chart |
|---|---|
| Summary: visits, bookings/orders, new stamgasten, revenue via Primo | KPI tiles + change vs previous period |
| Bookings, orders and pre-requests per day | line |
| Top products / services | horizontal bar |
| Request types (reservation, pre-order, Bestelcode, delivery, quote) | pie / donut |
| **Busy hours per weekday** | heatmap (weekday × hour) |
| New stamgasten by source (QR, link, WhatsApp, dream page) and message reach | stacked bar |
| Primeurs: interest → pre-request → pickup | funnel bar |
| No-shows and last-minute fills | small line + numbers |
| Revenue (only when Stripe is active) | bar per week |
| Price history (only categories that track a price, e.g. mazout, fuel) | **candlestick** (open/high/low/close per day) |

Candlestick charts appear **only** where real price data exists; cafés and salons never see an empty one.

**Rules:**
- **Aggregates only.** No customer names, emails or phone numbers in a PDF; area data only for postcode groups ≥ 5 (§17.6). Member exports stay separate (CSV, logged, share_contact only).
- CSV next to every PDF: one file per section, UTF-8 with BOM, `;` separator and comma decimals (opens correctly in Belgian Excel).
- Report footer: venue name, period, generated date/time (Europe/Brussels), "Gemaakt met Primo · een product van OnePigeon".
- **Cost:** Browser Rendering is billed per browser time (free daily allowance, then per hour, Cloudflare pricing Dec 2026); a report renders in a few seconds; monthly emails are queued so they never spike.

**Acceptance:** a venue with one month of data downloads a 2–4 page A4 PDF whose numbers match the dashboard exactly (snapshot test); no personal data in any PDF (automated check for @, phone patterns); a café never shows a candlestick section; CSV opens in Excel nl-BE with correct decimals; the report route refuses requests without a valid signed token.

### 17.7 Retention
- Membership inactive 24 months (no visit, no order, no login): notify once, then anonymise after 30 days.
- Chat 12 months (§16.2), events 24 months then aggregated (ENGAGEMENT_ENGINE §8), consent records kept 5 years after withdrawal as proof.
- Booking/order records: kept as long as the venue's legal obligations require; then anonymised.
- Guest bookings/orders (P14, no account): e-mail and phone serve only that booking/order; 90 days after the booking/pickup date the name, e-mail, phone, notes, wishes and personal link are removed (`purge_guest_data()`, daily pg_cron job, heartbeat `guest-purge`). A separate news consent is logged in `consents` (with the address only while it is not withdrawn).

### 17.8 Security and rights
- RLS enforces venue scoping for every query behind the customer card and dashboards; tests prove a venue cannot read another venue's member, event or aggregate rows.
- Data subject requests (access, deletion, correction) handled via /me self-service; admin queue for anything else, answered within one month.
- Records of processing and the processor agreement template live in `docs/` (to be drafted with a lawyer, OPEN_CHECKS.md).

### 17.9 Acceptance
- A venue's customer card and the customer's "Wat zij van jou zien" page show identical data (snapshot test).
- No endpoint returns another venue's data for a shared customer (RLS test with one customer, two venues).
- Postcode groups below 5 and benchmarks below 10 venues are never shown.
- Withdrawing marketing consent suppresses already queued marketing deliveries within one minute.
- No non-essential cookie or third-party request before consent (automated check on landing, hub and /me).
