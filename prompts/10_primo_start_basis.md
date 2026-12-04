# Phase 10 — Primo Start basis

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §7.1, §7.2, §7.3, §7.7, §7.8, §7.9

## Goal
Starters can create a free profile, test demand with per-service waitlists, and unlock bookings by entering a valid KBO number.

## Build
- Proefperiode zaken (§7.9, beslist 4 dec 2026): 30 dagen alles van Pro, `trial_ends_at`, proefkaart op de uitbater-startpagina, scherm *Je plan* met echte tellingen, meldingen dag 21/27/30, pauze na de proef zonder plan (niets wissen). Founders €29 vast als ze tijdens de proef Pro kiezen. e2e Z5.
- starter_profiles, service_waitlist, manual_revenue; starter signup only for starter_allowed categories and 18+.
- Public starter profile: bio, services with indicative prices, 'Laat me weten als je start' per service, optional public counter, share link + QR. (The full showcase, pitch helper and share kit come in phase 10b; build this profile so 10b can extend it, and use category labels, never salon words.)
- Starter dashboard: waitlist per service with postcodes, views, start checklist (admin-editable content).
- KBO entry with format + mod-97 check; status unverified → verified (admin queue).
- Phase gating: bookings/requests for the starter's business type only when phase = active.
- 'Ik ben gestart' button: notifies all waitlisted people once.
- Revenue counter with manual entries and the disclaimer text; reference amounts per year in platform settings.
- Plan flags start/pro; free start plan for members of verified school/VDAB orgs (orgs table can be minimal here, expanded in phase 12).

## Do not
- Build model calls, mentor access or chair rental (later phases).

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Invalid KBO (bad checksum) rejected; valid one accepted as unverified.
- [ ] Starter in phase idea cannot receive a booking (API refuses).
- [ ] 'Ik ben gestart' sends exactly one message per waitlisted person.
- [ ] Under-18 cannot create a starter profile.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
