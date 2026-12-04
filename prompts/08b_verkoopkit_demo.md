# Phase 08b — Verkoopkit: snelle demo, demomodus, claimlink, route

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §10.1, §3.8 (login, anonymous sign-in only for demo), §4 (registry Look/Accent), §7.8 (KBO), §11.1 (Maps links), §14 (contrast rule), §16.1 (stamgast join), seed/demo_templates.json

## Goal
Matei can stand in front of a venue, build a branded demo on his phone in under 2 minutes, show it live, and hand the owner a claim link that turns the demo into the real venue.

## Build
- Columns `venues.is_demo`, `demo_created_by`, `demo_expires_at`; tables `venue_claims`, `prospects` with RLS (admin only for prospects and demo creation).
- Mobile admin screen "Snelle demo": name → category → optional photo (resize on device, crop, accent suggestion with contrast check) → optional address → "Maak demo" → screen with demo QR and claim QR.
- Demo mode: "Demo" label, "Voorbeeld" on sample items, noindex, excluded from search/sitemap/discovery; anonymous sign-in for demo stamgasten; pg_cron job 04:00 wiping demo activity; expiry job deleting unclaimed demos and photos.
- Claim flow: claim QR → login (§3.8) → confirm name + KBO → owner; one transaction converting the venue; choose which sample items to keep; founders plan if available; audit_log entry.
- "Mijn route": prospect list with statuses, next visit, notes, Route / Snelle demo / Bel buttons, "Plan mijn route" (Google Maps dir URL, ≤ 10 waypoints).
- i18n keys for all new screens (nl + en).

## Do not
- Let anonymous demo users touch any non-demo venue (RLS test).
- Put demo venues in any public listing.
- Keep Matei's access after a claim.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Name → demo QR in ≤ 2 minutes on a phone over 4G.
- [ ] Owner's phone joins the demo as stamgast without email in ≤ 10 seconds; a push from the demo owner view arrives.
- [ ] Nightly wipe removes activity, keeps the venue.
- [ ] Claim works once, before expiry; demo label and unkept samples gone after claim.
- [ ] "Plan mijn route" opens Google Maps with the selected stops.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
