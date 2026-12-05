# Phase 15 — Aanvraag + offerte

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §5.6

## Goal
Customers request jobs with photos; venues send quotes; accepted quotes become scheduled jobs.

## Build
- Use the shared booking experience of §5.0 (kind bar, 14-day strip with availability, grouped slots with laatste/vol/voorbij, eerste vrije plek, waitlist, Mijn reservaties with verzetten and annuleren, owner settings). e2e R1–R5 against the app.
- job_requests, quotes, jobs with RLS.
- Request form with category extra fields and up to 8 photos; optional site-visit appointment.
- Quote builder with lines, VAT 6/21% per line, validity, templates; 'Offerte, geen factuur' label.
- Accept/decline via one-time signed magic link without account.
- Convert to job (dates) and optionally to a recurring contract (phase 14).
- Sober presentation for tone = sober categories.
- Booking window and "Kies een datum" month view from §5.0 (venue_booking_windows, per-kind override, server-side check in available_slots/day_availability); no hard-coded day limits.

## Do not
- Generate invoices.
- Take payments or deposits online.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] All acceptance tests listed in §5.6 pass.
- [ ] With the window for this kind set to 365 days, a customer can pick a date 11 months ahead via "Kies een datum"; a date beyond the window is refused by the server.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
