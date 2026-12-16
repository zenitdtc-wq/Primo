# Phase 25 — Plekken (licenties): zaak verwijderen en opnieuw maken, code blijft bij de plek

Read docs/PRIMO_SPEC.md §7.9, **§7.10**, §5.11 (tegoed), §16.7.22 (Primo-code), §17 (data). Needs phases up to 06b merged; payments (22) only for the billing part.

## Fase A — plan (no code)
1. Where is `venues.primo_code` read and written today (RPCs, pages, print sheets, /q/{code} resolver)? List every place.
2. Migration plan: new `venue_slots` + `primo_code_history`, `venues.slot_id`, backfill one plek per existing venue with its current code. Show the SQL; say MIGRATION READY only after `npx supabase db reset` locally passes.
3. RLS plan: owner sees only own plekken; staff never sees billing; admin sees all.
Wait for "akkoord".

## Fase B — build (small commits, each waits for "push")
1. Migration + RLS + RPCs: `remove_venue(venue_id)` (checks: tegoed > 0, open orders, future bookings → refuse with reasons), `restore_venue(venue_id)`, `create_venue_in_slot(slot_id, …)`, `request_new_code(slot_id)` (2FA, max 1 per 30 days, history row). Nightly job: venues removed > 30 days → erase/anonymise customer data per §17.
2. /q/{code} resolver via the plek; retired codes → "Deze Primo-code is niet meer actief." (never another venue).
3. Studio → Instellingen: "Zaak verwijderen" check screen + warning texts from §7.10; "Herstellen" during 30 days; "Nieuwe zaak maken" in the plek.
4. Primo-code screen: text "Deze code blijft bij je plek…", button "Nieuwe code aanvragen" with warning.
5. Mijn zaken: removed venue → one notice "{naam} is niet meer actief op Primo."; never move followers/stamps/consent.
6. Billing per plek in semesters (§7.10; only if phase 22 is merged): semester or jaar from `platform_settings`, a started semester is due in full, stop before semester 2 → refund (jaarprijs − semesterprijs), reminders 30 and 7 days before a new semester. Unit-test the refund calculation with dates around the semester boundary (Europe/Brussels). Otherwise: store `billing_period` and dates and show them, no payments.
All texts via i18n (nl-BE + en).

## Do not
- Change any existing Primo-code. Reuse a retired code. Move followers or consent to a new venue.
- Run `supabase db push`, `migration repair`, `db reset` on remote, or force-push.

## Done when
- [ ] All acceptance tests of §7.10 pass (incl. RLS tests: owner B cannot remove venue of owner A).
- [ ] Demo flow on a phone: remove Marichon → restore → remove → create "Bakkerij Test" → scanning the old sticker QR opens Bakkerij Test.
- [ ] lint, i18n:check, build, unit, e2e green.

## Report when done
- Diff summary, the migration file name, screenshots (390px) of the check screen, the warning, the Primo-code screen.
