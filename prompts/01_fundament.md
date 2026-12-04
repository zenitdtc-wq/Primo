# Phase 01 — Fundament

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** docs/DEPLOY.md (repo layout, migrations in /supabase/migrations, env vars), §15, §2, §3.1, §3.8 (login, 2FA, email, push subscriptions), §3.6, §3.7 (audit_log), §7.8 (KBO format only)

## Goal
Move Primo from Express/SQLite to Supabase with real auth and RLS, keeping all current MVP features working. Put this spec in the repo.

## Build
- Redundancy basics from docs/DEPLOY.md §9: nightly `pg_dump` GitHub Action to a private R2 bucket (30 days) with a documented restore; keep-alive Action for the staging project; `health` RPC + uptime check; error monitoring; heartbeat table for scheduled jobs; QR and scanner libraries bundled, never loaded from a CDN in production.
- Copy PRIMO_SPEC.md to docs/ and seed/categories.csv to seed/ in the repo (if not there yet).
- Supabase schema for the existing MVP tables (§3.1) with RLS on every table; migrate seed/demo data.
- Supabase Auth with magic links. Remove the old join/login flows that logged in by email without verification, and remove the devMagicToken in responses.
- Disable /api/auth/demo-switch outside development (env flag).
- Store times as timestamptz, display Europe/Brussels (fix the fake-UTC times).
- notify() queue table + Edge Function stub that logs and marks sent.
- audit_log table and helper.
- i18n setup per §15: copy i18n/ to the repo, FormatJS with nl-BE as default locale, replace every literal UI string in the MVP with keys from i18n/nl.json (add missing keys to both files), and add the key-parity test.
- Remove all 'Turnhout' strings from the landing page copy (demo venues may stay local).

- Login screen with the slowed pigeon video background (design/media/login_slow.mp4, design/landing/login.html, §11.2.0), paused under reduced motion.
- Login per §3.8: magic link + 6-digit code in one mail, custom SMTP, Turnstile on login/signup.
- TOTP 2FA enrolment for owners; `aal2` checks in RLS/RPCs for customer card, exports, broadcasts, staff and billing.
- `push_subscriptions` table and /me profile page (devices, "Overal uitloggen", export, delete).

## Do not
- Add new features from later phases.
- Change the venue design renderer.

## Done when
- [ ] RLS test: staff of venue A cannot read venue B's customers, bookings, posts.
- [ ] Joining a venue with someone else's email does not log you in as them.
- [ ] All MVP flows (hub, follow, posts, reservations, appointments, stamp card) work on Supabase.
- [ ] Times show correctly in Europe/Brussels across DST.
- [ ] No literal UI strings left in components; nl.json and en.json have the same keys (test passes).

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
