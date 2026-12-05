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
