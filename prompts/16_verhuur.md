# Phase 16 — Verhuur

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §5.7

## Goal
Rental of items over date ranges with deposit, return check, empties and unopened goods.

## Build
- Use the shared booking experience of §5.0 (kind bar, 14-day strip with availability, grouped slots with laatste/vol/voorbij, eerste vrije plek, waitlist, Mijn reservaties with verzetten and annuleren, owner settings). e2e R1–R5 against the app.
- rental_items, rental_lines, return_checks; availability by quantity over overlapping dates.
- Rental bundles with products (feestpakket).
- Venue return-check screen computing settlement.
- Enable for categories with capability 'rental' (drankhandel, feestmateriaal, aanhangwagens).
- Booking window and "Kies een datum" month view from §5.0 (venue_booking_windows, per-kind override, server-side check in available_slots/day_availability); no hard-coded day limits.

## Do not
- Online deposits.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] All acceptance tests listed in §5.7 pass.
- [ ] With the window for this kind set to 365 days, a customer can pick a date 11 months ahead via "Kies een datum"; a date beyond the window is refused by the server.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
