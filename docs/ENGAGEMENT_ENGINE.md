# Primo Engagement Engine

Version 1.0 · 2026-12-02 · Companion to PRIMO_SPEC.md §16 (Stamgast)

This document defines HOW the stamgast interactions work under the hood: one engine that every interaction (visits, stamps, levels, chat, broadcasts, push, last-minute, live moments, polls, challenges, referrals, contests, reviews, birthdays) runs through. If an interaction does not fit this engine, change the interaction, not the engine.

---

## 1. Design goals

1. **Correct under concurrency.** Two staff scanning the same card, fifty people tapping "Ik neem het" at once, a worker restarting mid-batch: the result is always the same as if things happened one by one.
2. **Exactly-once effects, at-least-once delivery.** A stamp, a level-up or a reward happens exactly once. A message may be retried, but the customer sees it once.
3. **Rules in one place.** Consent, mute, quiet hours, caps, age, sober tone and expiry are checked by one policy function, never scattered over screens.
4. **Nothing is sent from a request.** User actions write state and events; workers do the sending.
5. **Replayable and testable.** Rule handlers are pure functions over events; re-running them over the same events produces no new effects.
6. **Boring technology.** Postgres (Supabase) does the heavy lifting: transactions, row locks, unique constraints, `pg_cron`, Realtime. Edge Functions only for talking to the outside world (push, email).

---

## 2. The five layers

```mermaid
flowchart LR
  A[App / Studio / Staff scanner] -->|RPC| B[1. Command layer<br/>Postgres functions]
  B -->|same transaction| C[(2. Event log<br/>engagement_events)]
  C --> D[3. Reactor<br/>rule handlers]
  D -->|effects| B2[(State tables)]
  D -->|delivery intents| E[(4. Deliveries queue)]
  F[pg_cron scheduler] --> D
  F --> E
  E --> G[5. Senders<br/>push / email / in-app]
  G --> H[Customer]
  B2 -. Realtime .-> A
```

| Layer | Responsibility | Runs where |
|---|---|---|
| 1. Command layer | Validates and changes state in ONE transaction, writes the event in the SAME transaction | Postgres functions (RPC), `security definer` with explicit permission checks |
| 2. Event log | Append-only record of everything that happened | `engagement_events` table |
| 3. Reactor | Reads new events, applies rule handlers, writes effects and delivery intents | Edge Function worker every 5 s + on `NOTIFY` |
| 4. Deliveries queue | One row per message to one person on one channel, with policy and retry state | `deliveries` table |
| 5. Senders | Claim due deliveries, re-check policy, send, record result | Edge Function workers every 5 s |

---

## 3. Layer 1 — Command layer (RPCs)

Every user action is exactly one Postgres function. The client never writes engagement tables directly (RLS denies it).

| RPC | Called by | Does (in one transaction) | Event |
|---|---|---|---|
| `join_membership(venue, consents, ref_code?)` | customer | upsert membership, store consents with timestamp, link referral | `member.joined` |
| `register_visit(venue, member_token)` | staff | verify token, lock membership row, apply 3-hour rule, increment visit_count | `visit.registered` |
| `add_stamp(venue, member_token, reason)` | staff | same token rules; card row lock | `stamp.added` |
| `redeem_perk(venue, member_token, perk)` | staff | check eligibility, mark redeemed | `perk.redeemed` |
| `send_message(conversation, body, image?)` | both | start rules, rate limit, insert message | `chat.message_sent` |
| `create_broadcast(...)` / `schedule_broadcast(id, at)` | venue | validate content, audience, cap (advisory lock per venue), quiet hours shift | `broadcast.scheduled` |
| `trigger_live_moment(venue, text)` | venue | unique per venue per day | `live.triggered` |
| `offer_last_minute(slot_ref)` | system/venue | create offer with expiry = slot start − 15 min | `lastminute.offered` |
| `claim_last_minute(offer)` | customer | conditional update + booking creation (see §7.3) | `lastminute.claimed` |
| `cast_vote(poll, option)` | member | unique vote | `poll.voted` |
| `record_challenge_item(challenge, member_token, item)` | staff | unique progress row | `challenge.progress` |
| `enter_contest(contest, answers/entry)` | member 16+ | unique entry, contest open | `contest.entered` |
| `set_mute(venue, on)` / `set_notification_prefs(...)` | customer | update prefs, suppress queued deliveries | `prefs.changed` |

Rules for every RPC:
- Check the caller's role explicitly (staff of this venue, member of this venue, owner).
- Validate input lengths and enums; reject, never truncate silently.
- Take row locks in a fixed order (membership → card → offer) to avoid deadlocks.
- Write the event with a deterministic `dedupe_key` (e.g. `visit:{membership_id}:{3h-bucket}`); a unique index makes accidental double calls harmless.
- Return the new state so the UI can update without guessing.

---

## 4. Layer 2 — Event log

```sql
create table engagement_events (
  id           bigserial primary key,
  venue_id     uuid not null,
  customer_id  uuid,
  type         text not null,            -- 'visit.registered', 'poll.voted', ...
  payload      jsonb not null default '{}',
  dedupe_key   text not null unique,
  occurred_at  timestamptz not null default now()
);
create index on engagement_events (venue_id, occurred_at desc);
```

- Append-only: no updates, no deletes (except retention: 24 months, then aggregated).
- `payload` holds only ids and small values, never message bodies or personal notes.
- The event log is also the audit trail for staff actions and the source for Studio statistics.

---

## 5. Layer 3 — Reactor (rule handlers)

### 5.1 How it runs
- One reactor process; a single row `reactor_cursor(last_event_id)`.
- Loop, in one transaction: lock the cursor row (`select ... from reactor_cursor for update`) so a second reactor instance simply waits; read up to 200 events with `id > last_event_id order by id`; apply handlers; write effects and deliveries; advance the cursor; commit. A crash before commit means the batch is processed again, which is safe because of effect keys.
- Events are inserted with increasing ids, but a transaction that commits late can leave a gap behind the cursor. To never skip such an event, only process events older than 2 seconds (`occurred_at < now() - interval '2 seconds'`).
- Handlers are pure: `(event, readState) → Effect[]`. Effects are applied by the reactor, never by handlers.
- Every effect has an `effect_key`; a unique index on `engagement_effects(effect_key)` makes replays harmless.

### 5.2 Effects

| Effect | Example effect_key |
|---|---|
| `set_level(membership, level)` | `level:{membership}:{level}` |
| `award_stamp(card, n, reason)` | `stamp:{reason}:{source_event}` |
| `complete_challenge(challenge, member)` | `challenge_done:{challenge}:{member}` |
| `reward_referral(referrer, friend)` | `referral:{friend_membership}` |
| `enqueue_delivery(recipient, template, channel_pref, payload, not_before, expires_at)` | `dlv:{template}:{source_event}:{recipient}` |
| `create_draft_launch(poll_option)` | `poll_launch:{poll}` |

### 5.3 Handler table

| Event | Handler logic | Effects |
|---|---|---|
| `member.joined` | if ref_code valid and friend new to venue → create pending referral | (referral pending row) + `enqueue_delivery(welcome)` |
| `visit.registered` | recompute level from visit_count (monotonic); first visit of a referred friend → reward both (yearly cap 10) | `set_level`, `award_stamp`, `reward_referral`, deliveries `level_up` / `referral_reward` |
| `stamp.added` | if card complete → reward available | `enqueue_delivery(card_complete)` |
| `challenge.progress` | if distinct items = N → complete | `complete_challenge`, delivery |
| `poll.voted` | nothing (results are counted on read) | — |
| `poll.closed` (cron) | if venue chose "Make it a primeur" → draft launch from winner | `create_draft_launch` |
| `booking.done` / `order.completed` | schedule review invite +2 h, max once per customer per venue per 90 days | `enqueue_delivery(review_invite)` |
| `broadcast.due` (cron) | resolve audience snapshot in batches of 500 | one `enqueue_delivery` per recipient |
| `live.triggered` | audience = members opted in to live moments | deliveries with `expires_at = now()+15 min` |
| `lastminute.offered` | waves: Ereklant now, Vaste stamgast +5 min, others +10 min | deliveries with `not_before` per wave, `expires_at = offer.expires_at` |
| `lastminute.claimed` | cancel remaining queued deliveries for that offer | mark `suppressed` |
| `birthday.week` (cron) | members with consent, birthday_md in this week | delivery, effect_key includes year |
| `chat.message_sent` | notify the other side if not online (Realtime presence) and not muted | delivery `chat_new` (collapsed: max 1 per conversation per 10 min) |
| `prefs.changed` (mute) | — | suppress queued deliveries for that venue/customer |

---

## 6. Layer 4 — Deliveries and the policy function

### 6.1 Table

```sql
create table deliveries (
  id            bigserial primary key,
  delivery_key  text not null unique,        -- = effect_key, guarantees one per intent
  venue_id      uuid not null,
  recipient_id  uuid not null,
  template      text not null,               -- i18n key prefix under notify.*
  category      text not null,               -- bookings | offers | live | chat | service
  payload       jsonb not null,
  channel       text,                        -- chosen at send time: push | email | inapp
  status        text not null default 'queued', -- queued|sending|sent|failed|suppressed|expired
  not_before    timestamptz not null default now(),
  expires_at    timestamptz,
  attempts      int not null default 0,
  last_error    text,
  claimed_at    timestamptz,
  sent_at       timestamptz,
  created_at    timestamptz not null default now()
);
create index on deliveries (status, not_before) where status = 'queued';
```

### 6.2 One policy function: `can_deliver(delivery) → allow | defer(until) | suppress(reason)`
Checked when the delivery is created AND again right before sending (state can change in between).

| Check | Result if it fails |
|---|---|
| Delivery expired (`expires_at < now()`) | suppress `expired` |
| Recipient blocked the venue or muted it (offers/live categories) | suppress `muted` |
| Category is marketing (`offers`, `live`) and no `consent_marketing` | suppress `no_consent` |
| Recipient under 16 for marketing or contests | suppress `age` |
| Venue tone `sober` and category marketing | suppress `sober` |
| Customer category preference off | suppress `pref_off` |
| Quiet hours 21:00–08:00 Europe/Brussels (not for `bookings`, `service`, `chat` replies) | defer until 08:00 |
| Per-recipient marketing limit: max 3 marketing messages per 24 h across all venues | defer to next day |
| Venue broadcast cap (2 per rolling 7 days) | enforced at scheduling, not here |

Service messages (booking confirmations, order ready, quote sent) are never blocked by marketing rules.

### 6.3 Channel choice
1. `inapp` record is always written (shows in /me inbox).
2. Push if the recipient has a valid subscription and the category allows push.
3. Email if no push, or push failed permanently, and the category allows email.
4. Chat notifications collapse: one push per conversation per 10 minutes.

---

## 7. Layer 5 — Senders and the hard cases

### 7.1 Claiming work (no double sends)
```sql
update deliveries set status = 'sending', claimed_at = now(), attempts = attempts + 1
where id in (
  select id from deliveries
  where status = 'queued' and not_before <= now()
  order by not_before
  limit 100
  for update skip locked
)
returning *;
```
- A watchdog resets `sending` rows older than 2 minutes back to `queued`.
- Provider calls carry `delivery_key` as idempotency key (email provider header; push payload tag), so a retry after a crash does not create a second visible message.

### 7.2 Retries
- Transient errors: backoff 30 s, 2 min, 10 min, 1 h; after 5 attempts → `failed` (dead letter, visible in admin).
- Push `404/410`: delete the subscription, fall back to email in the same run.
- Expired before success → `expired`, never sent late.

### 7.3 Last-minute claim (exactly one winner)
```sql
-- inside claim_last_minute(offer_id), one transaction
update lastminute_offers
   set status = 'claimed', claimed_by = auth.uid(), claimed_at = now()
 where id = offer_id and status = 'open' and expires_at > now()
returning slot_ref;
-- no row → return 'taken'
-- row → create the booking via the normal booking RPC (re-checks availability);
--        if that fails, roll back the whole transaction → offer stays open
```
Fifty simultaneous claims → exactly one booking; the other 49 get "Al vergeven".

### 7.4 Visit registration (no double counting, no fraud)
- The member card QR is not static: the app shows a token = `HMAC(secret, membership_id || floor(now/30s))`, valid for the current and previous 30-second window. A screenshot stops working within a minute.
- `register_visit` locks the membership row, rejects if `last_visit_at > now() - 3h` (returns "already counted"), else increments.
- Staff device and staff user are written to the event for audit.

### 7.5 Broadcast cap (no race between two staff members)
- `schedule_broadcast` takes `pg_advisory_xact_lock(hashtext('broadcast:'||venue_id))`, counts sent + scheduled in the rolling 7 days around the target time, and refuses the third.

### 7.6 Live moment (once per day)
- Unique index on `live_moments (venue_id, (occurred_at at time zone 'Europe/Brussels')::date)`.

### 7.7 Chat
- Insert trigger enforces 20 messages per conversation per side per hour and start rules.
- Auto-reply outside opening hours: at most once per conversation per 12 h (`effect_key = autoreply:{conversation}:{12h-bucket}`).
- Realtime channel per conversation, authorised by RLS (only the member and that venue's staff).
- Retention job deletes messages older than 12 months nightly.

---

## 8. Scheduler (pg_cron)

| Job | Every | Does |
|---|---|---|
| `due_broadcasts` | 1 min | emits `broadcast.due` for scheduled broadcasts whose time has come |
| `expire_offers` | 1 min | open last-minute offers past `expires_at` → expired; queued deliveries → expired |
| `close_polls_contests` | 5 min | emits `poll.closed`, `contest.closed` |
| `reminders` | 5 min | booking reminders 24 h ahead (service category) |
| `birthday_week` | daily 08:05 | emits `birthday.week` per eligible member |
| `watchdog` | 1 min | resets stuck `sending` deliveries; alerts if reactor cursor lags > 2 min |
| `retention` | daily 03:30 | chat > 12 months, events > 24 months (aggregate first), suppressed/expired deliveries > 90 days |

All jobs are idempotent: running one twice produces the same result (dedupe keys include the period).

---

## 9. Time and calendars
- Store `timestamptz`; compute quiet hours, "per day" limits, birthdays and buckets in Europe/Brussels.
- DST: quiet hours use local wall-clock time; tests cover the last Sunday of March and October.
- `birthday_md` '02-29' is celebrated on 28 February in non-leap years.

---

## 10. Observability
- Metrics view `engine_health`: queued deliveries, oldest queued age, sending > 2 min, failed last 24 h, reactor lag (now − time of last processed event), per-channel success rate.
- Admin page shows `engine_health`, the dead-letter list with "retry" and "discard", and per-venue sent/suppressed counts with reasons.
- Alert (email to Matei) when reactor lag > 5 min, oldest queued > 10 min, or failure rate > 5 % in an hour.

---

## 11. Scale assumptions
- Up to 1,000 venues × 1,000 members = 1 M memberships; a broadcast to 1,000 members = 1,000 delivery rows, fanned out in batches of 500.
- Reactor throughput target: 200 events/s; senders: 50 pushes/s per worker, horizontally scalable thanks to `skip locked`.
- Hot paths indexed: `memberships (venue_id, customer_id)`, `deliveries (status, not_before)`, `engagement_events (id)`.

---

## 12. Tests that must exist
1. **Race tests:** 50 parallel `claim_last_minute` → exactly 1 booking; 2 parallel `schedule_broadcast` at cap-1 → exactly 1 accepted; 2 parallel `register_visit` with the same token → visit_count +1.
2. **Replay test:** run the reactor over a fixed event set twice → identical effects and deliveries, no duplicates.
3. **Policy matrix:** table-driven tests for every row of §6.2 (consent, mute, age, sober, prefs, quiet hours, per-recipient limit, expiry).
4. **Time tests:** quiet hours across DST changes; 3-hour visit rule around midnight; birthday on 29 February.
5. **Crash test:** kill a sender between "sending" and "sent" → watchdog requeues → provider idempotency prevents a second visible message.
6. **Token test:** a QR token older than 60 s is refused.
7. **Privacy test:** no event payload or delivery payload contains message bodies, notes, emails or phone numbers.
