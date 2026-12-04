# Phase 08 — Stamgast

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** docs/ENGAGEMENT_ENGINE.md (all, first), §16 (all), §3.6 (notifications), §6 (launches, for early access), §15 (keys under `stamgast`, `chat`, `broadcast`, `pwa`, `engage`, `lastMinute`).

## Goal
Turn followers into stamgasten: QR membership with levels and perks, a private chat, targeted broadcasts with push, last-minute offers, and free, legal interaction (polls, challenges, bring-a-friend, skill contests, fair review invites).

This phase is large. Do it step by step; stop after each step, run its tests, and report.

## Build

### Step 0 — The engine (before any feature)
- Build layers 1–5 from docs/ENGAGEMENT_ENGINE.md: `engagement_events`, `engagement_effects`, `reactor_cursor`, `deliveries`, the `can_deliver()` policy function, the reactor worker, the sender worker with push/email/in-app adapters, the watchdog and the `engine_health` view.
- Write the tests from ENGAGEMENT_ENGINE.md §12 (race, replay, policy matrix, time, crash, token, privacy) against a dummy event type before any real feature uses the engine.
- Every feature in steps A–F is then built as: RPC (layer 1) + event + handler + delivery template. No feature may send a message or change counters any other way.

### Step A — Membership
- Migrate `follows` → `memberships` (§16.1) without losing rows. `membership_levels` with the three defaults.
- Counter QR per venue (printable A6 in Studio) → one-screen join with two unticked consent boxes.
- Personal member QR in /me ("Mijn stamgastkaart"); staff scan → visit / stamp / redeem perk; 3-hour visit rule.
- Levels with level-up notification; perks: member-only posts, launch early access, birthday treat (month-day only), "Je vaste bestelling".
- Staff notes with consent, visible and deletable by the customer.

### Step B — Push and install
- PWA manifest + service worker; Web Push (VAPID) with `push_subscriptions`.
- Permission asked after the first meaningful action only; iPhone "Zet op je beginscherm" guide; email fallback.
- Notification settings per venue and per category in /me.

### Step C — Private chat
- `conversations` + `messages` with Supabase Realtime, unread counters, images, quick replies, auto-reply outside opening hours.
- Start rules, mute/block/report, 12-month retention job, rate limit (§16.2). Chat entry points from bookings, orders and quotes.

### Step D — Broadcasts, last-minute, live moments
- Broadcast composer with audience filters, preview of recipient count, scheduling, quiet hours, the 2-per-7-days cap, one-tap mute in every message, results (opens, bookings/orders within 48h).
- Last-minute offers on freed places (setting off/ask/automatic), first-to-confirm wins.
- Live-moment buttons (max 1/day, opt-in only), with own text, duration 1 uur / 3 uur / Tot sluiting, and a "Lopend" list with Aanpassen (no new notification) and Stoppen per §16.5.

### Step E — Interaction
- Polls with "Make it a primeur".
- Challenges (stamp quests) with progress and reward.
- Bring-a-friend referral with the limits in §16.6.
- Contests: only free participation, knowledge/skill/creativity winner selection, rules page per contest, max prize value from admin settings, 16+. The form must not offer random draws or purchase conditions.
- Review invite: same Google link for everyone, separate private feedback; no rating-based filtering.

### Step F — Discovery
- "Ook in de buurt" hub block (partners first, then up to 3 nearby venues of other categories, switchable off).
- /me suggestions without sharing customer data between venues.

## Do not
- Send any marketing message without consent_marketing.
- Store birth years, health data or phone numbers in chat.
- Build random-chance games, even "for fun".

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] All acceptance tests in §16.8 pass.
- [ ] All engine tests in ENGAGEMENT_ENGINE.md §12 pass, and the admin page shows engine_health.
- [ ] Existing followers are members after migration, with consent false (they must opt in for marketing).
- [ ] Push works on Android Chrome and on an iPhone with Primo added to the home screen; email arrives when push is not available.
- [ ] Sereen-Look / sober venues cannot send promotional broadcasts, polls or contests.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
