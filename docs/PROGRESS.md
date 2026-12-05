# Primo — Doorloop Progress Log

Tracked per the doorloop workflow (`status → finish 04 → 03b → 03c → 03d → 04 wires → 05`).
Each step records real command outputs, commits, migrations, and open items.

---

## Step 1 — Status (read-only audit + AGENTS.md rule)

- **Date:** 2026-12-05
- **Branch:** `phase_four_plan` (HEAD before Step 1 commits: `0ec8c3b`)
- **Commits added in Step 1:**
  - `docs(agents): enforce README phase order` (`AGENTS.md`)
  - `docs(progress): log step 1 status` (`docs/PROGRESS.md`)
- **Migrations present in repo (`supabase/migrations/`):**
  - On `main`: `202612040001`–`202612040008` (Phases 01, 02, 03)
  - Added on `phase_four_plan` (unmerged): `202612040009_horeca_afspraak_schema.sql`, `202612040010_horeca_afspraak_engine.sql`, `202612040011_horeca_afspraak_rls_and_rpcs.sql`
  - **Local Docker stack (`127.0.0.1:54322`):** `202612040001`–`202612040011` applied
  - **Remote (`rwjqiouoltgaxpnubito`):** UNVERIFIED from this shell — `phase_four_plan` worktree is not linked (`ProjectRefNotLinkedError`), and linked main worktree (`G:\primo IDE`) returns `401: Invalid access token` on `npx supabase migration list --remote`.
- **Real test results (Step 1):**
  - `npm test` (without live `SUPABASE_TEST_*` env vars): **13 passed (13 files), 53 passed | 5 skipped (58 tests)**
  - `cd e2e && npm run wires:check`: **All 47 wires have a test.**
- **Phase status summary:**
  - **01 auth, RLS, i18n:** Built (merged in `main`, `7cc43ff`)
  - **02 categories (138), waitlist:** Built (merged in `main`, `d4bb6d9`)
  - **03 shared core (`0006`–`0008`):** Built (merged in `main`, `e227a19`)
  - **03b QR engine + scanner:** Partly (bundled `qrcode-generator`/`jsqr` helper `src/lib/qr.ts` + 1 unit test from Phase 01; no QR token table/RPCs, no scanner UI, no stamp/redeem flow)
  - **03c Primo-code, `/q/{code}`, welkomstpakket:** Not built (no `/q/:code` route, no Primo-code tables/RPCs, no print-ready CMYK/bleed welcome pack PDF generator)
  - **03d wiring, Realtime, `tests/wires`:** Partly (spec/seed/test harness `docs/WIRING.md`, `seed/wiring.json`, `e2e/tests/wires/*`, and Phase 04 `useVenueLiveSync.ts` exist, but `venue_events`, `/dev/wires`, `surfaces.ts`, `cross-env` Windows `test:wires:app`, and staging storage-state setup from `03d_bedrading.md` are not yet built)
  - **04 horeca + afspraak:** Partly (implemented on `phase_four_plan` commit `0ec8c3b`, unmerged; missing the new §5.0 booking window / `"Kies een datum"` month view requirement and pending Phase 03d for full live wires)
  - **04b booking window (`venue_booking_windows`, `day_availability`, "Kies een datum"):** Not built (spec + `prompts/04_horeca_afspraak.md` updated in `3f2738a`/`6ac0c10`; code/migrations/tests not built yet)
  - **05 Looks incl. premium + Rust:** Partly (design pack `design/looks/looks.json` has all 18 look definitions incl. `couture/rosenoir/champagne` & `zen/wabi/matcha`, plus reference HTMLs and base `src/styles/tokens.css`/`surfaces.css`; no runtime Look engine/picker, category previews for 138 rows, or `TH1–TH4` app tests)
- **Found / Open items:**
  1. **Missing prompt file:** `prompts/04b_boekingsvenster_bouwen.md` does not exist in `prompts/` (checked both `phase_four_plan` worktree and `G:\primo IDE\prompts`). Needed before starting Step 2 (or Matei confirms building directly from `docs/PRIMO_SPEC.md` §5.0 + `prompts/04_horeca_afspraak.md`).
  2. **Remote migration status (`0001`–`0008`) unverified:** `npx supabase migration list --remote` returned `401: Invalid access token` on linked project `rwjqiouoltgaxpnubito` (`G:\primo IDE`). Matei needs to verify `0001`–`0008` are applied on Remote (via `supabase login` + `npx supabase migration list --remote` or Supabase Dashboard / GitHub Actions).
  3. **What blocks merging `phase_four_plan` → `main`:**
     - Phase 04b (`venue_booking_windows`, `day_availability`, `"Kies een datum"` month view, weekend chips, 14–365d + separate group window) is now required by `prompts/04_horeca_afspraak.md` "Done when" and not yet implemented.
     - Migrations `202612040009`–`202612040011` (and the upcoming 04b migration) are not yet pushed to Remote, and live RLS/DB tests currently show 5 skipped without `SUPABASE_TEST_*` env vars.
     - Phase 04 commits are currently WIP (`0ec8c3b`) and earlier phases `03b`, `03c`, `03d` are not yet merged into `main` (Phase 04 wire verification is deferred to Step 6 after `03d` per the doorloop order).

---

## Step 2 — Finish Phase 04 with Booking Window + "Kies een datum" (04b)

- **Date:** 2026-12-05
- **Branch:** `phase_four_plan`
- **Remote migration verification (read-only from `G:\primo IDE`):** `202612040001`–`202612040008` confirmed present on Remote (`rwjqiouoltgaxpnubito` · production).
- **Commits added in Step 2:**
  - `c9f37ff` (on `main`) & `c8cb662` (on `phase_four_plan`): `docs(prompts): add 04b booking window build prompt`
  - `feat(phase-04): booking window per kind (14–365 days) + "Kies een datum" month view` (latest commit on `phase_four_plan`)
- **Migrations ready for Remote (`supabase/migrations/` — `0001`–`0011` untouched):**
  - `202612040009_horeca_afspraak_schema.sql`
  - `202612040010_horeca_afspraak_engine.sql`
  - `202612040011_horeca_afspraak_rls_and_rpcs.sql`
  - `202612040012_booking_windows_and_month_view.sql` (NEW — `venue_booking_windows` + deny-by-default RLS + `audit_log` trigger, `booking_window_for()`, `day_availability()` max 42d, `available_slots_at()`/`day_slots_with_status()`/`available_days_summary()`/`first_available_slot()`/`create_booking()`/`reschedule_booking()` window & lead-time enforcement)
- **Real test results (Step 2):**
  - `npm run typecheck`: exit 0
  - `npm run lint`: exit 0
  - `npm run i18n:check`: `i18n OK: 2376 keys in parity (nl-BE & en), 0 forbidden placeholders, 0 landing Turnhout strings.`
  - `npm test` (default env without `.env.test`): **15 passed (15 files), 61 passed | 6 skipped (67 tests)**
  - `npm test` (against local Docker Supabase `http://127.0.0.1:54321`): **15 passed (15 files), 67 passed (67 tests), 0 skipped**
  - `npm run build`: `✓ built in 2.34s`
  - `cd e2e && npm run testids && npm run wires:check`: `120 test ids written to tests/TESTIDS.md`, `All 47 wires have a test.`
  - Live `TARGET=app` Playwright against local Docker Supabase:
    - Phase 04 wires (`W25`, `W34`, `W40`, `W51`): **4 passed (15.2s)**
    - `e2e/tests/booking-app.spec.ts` (`R1`–`R6`, incl. `R6` 90-day `"Kies een datum"` month view + 1 `day_availability` call/month): **6 passed (14.2s)**
- **Open items (Gate 2):**
  1. Push migrations `0009`–`0012` to Remote (Matei pushes; never run `db push` from agent).
  2. Run `npm test` against staging/Remote with `.env.test` (`SUPABASE_TEST_URL`, `SUPABASE_TEST_PUBLISHABLE_KEY`, `SUPABASE_TEST_SERVICE_ROLE_KEY`) to confirm 0 skipped against Remote.
  3. Phase 04 live wire suite against staging (`W25`, `W34`, `W40`, `W51`) runs in **Step 6 (after 03d)**.
  4. Merge `phase_four_plan` → `main` once Matei has pushed migrations and confirmed live tests green. *(Merged into `main` at `52bc0ec`.)*

---

## Step 3 — Phase 03b QR-motor en scanner

- **Date:** 2026-12-05
- **Branch:** `phase-03b` (branched from up-to-date `main` `52bc0ec`)
- **Commit:** `feat(phase-03b): shared QR engine, lazy scanner, member card Mijn code & A6 print sheets`
- **Migration ready for Remote (`0001`–`0012` untouched):**
  - `202612040013_qr_member_codes.sql` (`member_codes` table + deny-by-default `ENABLE`+`FORCE ROW LEVEL SECURITY`, `generate_crockford_code()`, `get_or_create_my_member_code()`, `resolve_member_code_for_staff()` with `OTHER_VENUE` & privacy-minimal first name/level/stamps, `scan_member_stamp()`)
- **Build bundle verification (§16.7.19):**
  - First-page entry bundle `index-*.js`: **1,035.65 kB** (`Entry contains Scanner/jsQR: False` — 118 kB smaller than before 03b!)
  - Separate lazy chunks: `Scanner-*.js` (**9.01 kB**), `jsQR-*.js` (**130.72 kB**), `printSheet-*.js` (**3.80 kB**)
- **Real test results (Step 3):**
  - `npm run typecheck`: exit 0
  - `npm run lint`: exit 0
  - `npm run i18n:check`: `i18n OK: 2390 keys in parity (nl-BE & en), 0 forbidden placeholders, 0 landing Turnhout strings.`
  - `npm test` (against local Docker Supabase `http://127.0.0.1:54321`, migrations `0001`–`0013` applied): **18 passed (18 files), 77 passed (77 tests), 0 skipped**
  - `npm run build`: `✓ built in 4.89s`
  - `cd e2e && npm run testids && npm run wires:check`: `120 test ids written to tests/TESTIDS.md`, `All 47 wires have a test.`
  - Headless Playwright phone QA (`390×844` screenshots + `320×668` overflow check): `MyCode 320px overflow: 0px`, `Studio QR 320px overflow: 0px`; end-to-end member code `F6WC` → staff typed scan → `Stempel geven` verified live.
- **Open items (Gate 3):**
  1. Matei merges `phase-03b` → `main` and pushes `main` (which applies `202612040013_qr_member_codes.sql` via `supabase-deploy.yml` or manual `npx supabase db push`). *(Merged into `main` at `bd489d5`.)*
  2. Physical phone check: scan a generated QR on iPhone + Android stock camera app (jsQR round-trip decode already verified automatically in unit tests).
  3. Venue permanent `venues.primo_code` (`PR 7K4Q 2M`) and `/q/{code}` route come next in **Step 4 (Phase 03c)**; until then A6 print cards cleanly encode `primoapp.org/v/{slug}` and automatically switch to `primoapp.org/q/{code}?via=…` once `primoCode` is passed.

---

## Step 4 — Phase 03c Primo-code van de zaak en welkomstpakket

- **Date:** 2026-12-05
- **Branch:** `phase-03c` (branched from up-to-date `main` `bd489d5`)
- **Commit:** `feat(phase-03c): permanent venue Primo-code, /q/:code route, pinned studio panel & print-ready CMYK welcome pack`
- **Migration ready for Remote (`0001`–`0013` untouched):**
  - `202612040014_primo_code_and_welcome_pack.sql` (`venues.primo_code char(6) unique not null` + backfill, `reserved_primo_codes` + `BEFORE INSERT`/`BEFORE UPDATE` immutability/`AFTER DELETE` reserve triggers, `welcome_packs` + `venue_settings.checkin` + cookieless `primo_code_scans`, upgraded `create_venue_onboarding()` with collision retry, `resolve_primo_code()`, `save_venue_checkin_settings()`, `request_welcome_pack_reorder()`, aal2 `admin_list_welcome_packs()` & `admin_update_welcome_pack()`)
- **Print-ready Welcome Pack PDF (`src/qr/welcomePackPdf.ts`, lazy chunk 12.94 kB):**
  - 6-page print PDF (raamsticker buiten, mirrored raamsticker binnenkant glas, A6 toonbankkaart, A4 8× A7 tafelkaartjes, 85×55 mm papieren stempelkaart, A4 teamgids), plus single-item PDFs & print-shop CSV export
  - Matches every spec print rule: **3 mm bleed** (`/BleedBox` & `/TrimBox`), registration **crop marks** (`1 1 1 1 K`), **DeviceCMYK only** (0 RGB operators), **embedded Type 3 vector font** (`/Subtype /Type3`, `/CharProcs`), **100% K pure black vector QR** (`0 0 0 1 k`) with 4-module white quiet zone, `primoapp.org/q/{code}?via=…`
- **Real test results (Step 4):**
  - `npm run typecheck`: exit 0
  - `npm run lint`: exit 0
  - `npm run i18n:check`: `i18n OK: 2412 keys in parity (nl-BE & en), 0 forbidden placeholders, 0 landing Turnhout strings.`
  - `npm test` (against local Docker Supabase `http://127.0.0.1:54321`, migrations `0001`–`0014` applied): **19 passed (19 files), 81 passed (81 tests), 0 skipped**
  - `npm run build`: `✓ built in 2.84s` (`welcomePackPdf`: 12.94 kB, `printSheet`: 3.80 kB, `Scanner`: 9.01 kB, `jsQR`: 130.72 kB — all lazy chunks)
  - `cd e2e && npm run testids && npm run wires:check`: `120 test ids written to tests/TESTIDS.md`, `All 47 wires have a test.`
  - Headless Playwright phone QA (`390×844` screenshots + `320×668` overflow check): `/q/:code 320px overflow: 0px`, `Studio Primo-code 320px overflow: 0px`
- **Open items (Gate 4):**
  1. Matei merges `phase-03c` → `main` and pushes `main` (which applies `202612040014_primo_code_and_welcome_pack.sql` via `supabase-deploy.yml` or manual `npx supabase db push`). *(Merged into `main` at `b7c32fb`.)*
  2. Live `"Nu binnen"` list is honestly labelled `"Binnenkort"` per `prompts/03c_primo_code_welkomstpakket.md` until Phase 08o.

---

## Step 5 — Phase 03d Bedrading: elke actie komt door

- **Date:** 2026-12-05
- **Branch:** `phase-03d` (branched from up-to-date `main` `b7c32fb`)
- **Commit:** `feat(phase-03d): venue_events, emit_venue_event, venue_public_state, surfaces.ts, realtime.ts, /dev/wires & Windows cross-env e2e`
- **Migration ready for Remote (`0001`–`0014` untouched):**
  - `202612040015_wiring_events_and_public_state.sql` (`venue_events` append-only table with `ENABLE`+`FORCE ROW LEVEL SECURITY` + `REVOKE INSERT, UPDATE, DELETE` from `anon, authenticated`; `venue_live` crowd meter table; `emit_venue_event(venue_id, entity, entity_id, action)` inserting row + Realtime broadcast on `venue:{venue_id}`; `set_crowd(venue_id, level, bubble)` RPC; automatic same-transaction event triggers on `bookings`, `orders`, `products`, `venue_settings`, `venue_booking_windows`, `loyalty_cards`, `opening_hours`, `posts`; single-answer `venue_public_state(venue_id)` RPC)
- **App, e2e & CI additions:**
  - `src/logic/surfaces.ts` + unit tests (`reelSlides`, `portalItems`, `popupFor`, `nowTiles`, `orderModes`, `priceLine` with 30-day Omnibus reference price)
  - `src/data/realtime.ts` + unit tests (exact `docs/WIRING.md` §3 entity → TanStack Query key map, `venue:{id}` broadcast + `postgres_changes`, reconnect on `online`, resume on `visibilitychange`, 60 s fallback poll, observable ring-buffer log)
  - `src/pages/DevWiresPage.tsx` (`/dev/wires` dev/staging only — verified **0 chunks** and **absent** from production `dist/assets/index-*.js`), `functions/api/test/expire-checkin.ts` (staging-only `POST /api/test/expire-checkin`, hard `404` in production) + Vite dev mirror
  - Windows `cross-env` for `e2e/package.json` `test:wires:app`, interactive `e2e/scripts/make-auth-states.mjs` (`npm run auth:record`), updated `e2e/README.md`, `.github/workflows/ci.yml`
  - Deduplicated duplicate `W51` entry in `seed/wiring.json` (46 distinct wires, all covered by `wires:check`)
- **Real test results (Step 5):**
  - `npm run typecheck`: exit 0
  - `npm run lint`: exit 0
  - `npm run i18n:check`: `i18n OK: 2434 keys in parity (nl-BE & en), 0 forbidden placeholders, 0 landing Turnhout strings.`
  - `npm run build`: `✓ built in 2.39s` (`DevWires chunks: 0 | Entry has DevWires: False | Entry has jsQR: False`)
  - `npm test` (against local Docker Supabase `http://127.0.0.1:54321`, migrations `0001`–`0015` applied): **21 passed (21 files), 91 passed (91 tests), 0 skipped**
  - `cd e2e && npm run testids && npm run wires:check`: `120 test ids written to tests/TESTIDS.md`, `All 46 wires have a test.`
  - Real `npm run test:wires:app` (via `cross-env` against local Vite + local Docker Supabase) for phases ≤ 03d:
    - `W17 · Drukte-meter of tekstballon`: **1 passed (2.0s)**
    - `W33 · Klantkaart scannen → Stempel geven / Inchecken`: **1 passed (2.4s)**
    - `e2e/tests/wiring-03d.spec.ts` (W17 online ≤ 10 s + offline→reconnect ≤ 5 s, `/dev/wires` event + invalidated TanStack Query keys + Vergelijk + 320 px 0 px overflow): **2 passed (6.9s)**
    - `POST /api/test/expire-checkin?venue=cafe-de-linde`: **200 OK** (and `404` in production)
- **Open items (Gate 5):**
  1. Matei merges `phase-03d` → `main` and pushes `main` (which applies `202612040015_wiring_events_and_public_state.sql` via `supabase-deploy.yml` or manual `npx supabase db push`). *(Merged into `main` at `ca5adb5`.)*
  2. To run `npm run test:wires:app` against **staging** (`https://staging.primoapp.org`), set `PRIMO_URL`, `PRIMO_VENUE`, `PRIMO_APPOINTMENT_VENUE`, `OWNER_STATE`, `CUSTOMER_STATE`, `PRIMO_INVITE_URL`, and record `.auth/owner.json` & `.auth/customer.json` via `npm run auth:record -- owner` / `customer` (no service-role key in frontend).
  3. Phase 04 wires (`W25`, `W34`, `W40`, `W51`) run next in **Step 6 (Phase 04 wires)**.

---

## Step 6 — Phase 04 wires (`phase-04-wires`)

- **Date:** 2026-12-05
- **Branch:** `phase-04-wires` (branched from up-to-date `main` `ca5adb5`)
- **Commit:** `feat(phase-04-wires): verify W25/W34/W40/W51, add W52 booking cancel/reschedule wire & map booking_settings`
- **Migrations added:** None (all Phase 04 tables/triggers/RPCs already live in `0009`–`0015`)
- **Draden bijgewerkt:** `W25`, `W34`, `W40`, `W51`, `W52`
  - Added missing Phase 04 customer → owner wire **W52** (`Reservatie verzetten of annuleren`, `reschedule_booking / cancel_booking → bookings`) to `seed/wiring.json`, `docs/WIRING.md`, `e2e/tests/support/{driver,demoDriver,appDriver}.ts`, and `e2e/tests/wires/staff-and-customer.spec.ts`.
  - Updated `W25` write metadata to include `venue_booking_windows` and mapped `'booking_settings'` explicitly in `src/data/realtime.ts` (`['venue', id, 'settings']`, `['venue', id, 'state']`).
  - Updated `R4` in `e2e/tests/booking-app.spec.ts` to select a new time slot during reschedule so `Verzetten` moves to a genuinely different slot even when earlier tests filled the default slot.
- **Real test results (Step 6):**
  - `npm run typecheck`: exit 0
  - `npm run lint`: exit 0
  - `npm run i18n:check`: `i18n OK: 2434 keys in parity (nl-BE & en), 0 forbidden placeholders, 0 landing Turnhout strings.`
  - `npm test` (against local Docker Supabase `http://127.0.0.1:54321`, migrations `0001`–`0015` applied): **21 passed (21 files), 91 passed (91 tests), 0 skipped**
  - `cd e2e && npm run testids && npm run wires:check`: `121 test ids written to tests/TESTIDS.md`, `All 47 wires have a test.`
  - Real `npm run test:wires:app` (via `cross-env` against local Vite + local Docker Supabase):
    - `W25 · Reserveren instellen (annuleertermijn, soorten, venster)`: **1 passed (2.0s)**
    - `W34 · Reservatie goedkeuren of status wijzigen`: **1 passed (3.3s)**
    - `W40 · Reserveren`: **1 passed (2.8s)**
    - `W51 · Afhaalbestelling plaatsen en status volgen (Horeca)`: **1 passed (4.1s)**
    - `W52 · Reservatie verzetten of annuleren (Mijn reservaties)`: **1 passed (3.8s)**
    - `e2e/tests/booking-app.spec.ts` (`R1`–`R6`): **6 passed (14.3s)**
    - `venue_events` emitted: `{"booking:created":7,"ordering:updated":6,"booking:updated":5,"order:updated":2,"order:created":1}`
- **Open items (Gate 6):**
  1. Matei merges `phase-04-wires` → `main` and pushes `main` (no new DB migrations required).
  2. Next step after merge is **Step 7 — Phase 05 Looks (`phase-05`)**.
