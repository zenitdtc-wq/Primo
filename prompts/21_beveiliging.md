# Phase 21 — Beveiliging tegen spam, bots en misbruik

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** docs/SECURITY.md (whole), §3.8 (identity and login), §16.4 (chat and broadcasts), §16.7.18 (check-in and order anti-abuse), §16.7.24 (table codes, code words), DEPLOY.md §6 and §9.

## Goal
Bots, spam and floods become expensive, slow and visible, and do little damage when something gets through.

## Build
- `rate_counters` table + `hit(key text, max int, window interval)` SQL function; call it from every write RPC with the limits in SECURITY.md §3. Tests that the 11th attempt is refused.
- Turnstile on every public form, verified in an Edge Function (`verify-turnstile`) before the RPC runs; Supabase Auth CAPTCHA switched on with Turnstile.
- New-account limits until the first check-in (no links, no tips, one contest entry), enforced in the RPCs.
- Link stripping in all customer-written text; word filter list in `platform_settings`; report → hidden at once → admin queue.
- Upload pipeline: type and size checks, server re-encode, no SVG/HTML.
- Admin emergency switches (close signups, freeze account/venue, links off) and a daily abuse counter with a 10× alarm.
- Cloudflare settings as a checklist in DEPLOY.md: Bot Fight Mode, security headers (HSTS, CSP for own scripts + Turnstile + Stripe, frame-ancestors none), rate-limiting rule on form paths, AI-crawler policy.
- Dependabot (or `npm audit` in CI) for vulnerable packages.

## Do not
- Put any secret (service role key, Stripe secret, Turnstile secret) in the app bundle.
- Rely on the app to enforce a limit: every limit lives in the database or an Edge Function.
- Block Googlebot or Bingbot.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W..".
- [ ] A script that calls each public RPC 100 times in a minute with the anon key is refused after the limit, for every RPC.
- [ ] No secret is found in the built bundle (search for the key prefixes).
- [ ] Turnstile is required on every public form; a request without a valid token is refused by the Edge Function.

## Report when done
- Files changed and migrations added
- Test results, including the 100-calls script output
- The Cloudflare checklist with what is on
- Anything from the spec you could not do, and why
