# Phase 13 — Capaciteit

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §5.3

## Goal
Sessions and slots with limited places: sauna, car wash, yoga, workshops, pensions, halls.

## Build
- Use the shared booking experience of §5.0 (kind bar, 14-day strip with availability, grouped slots with laatste/vol/voorbij, eerste vrije plek, waitlist, Mijn reservaties with verzetten and annuleren, owner settings). e2e R1–R5 against the app.
- sessions + recurring session templates, bookings(kind=session) with party size.
- Follow §5.3 booking decision; never drop the EXCLUDE constraints.
- credit_packs + customer_credits (punch cards), decrement on check-in.
- Waitlist per full session with auto-offer of a freed place.
- Per-night mode (pension) and per-date mode (hall) using the same engine.
- Venue: sessions calendar with fill rate, attendee list, check-in. Customer: pick date, see free places, book N.
- Booking window and "Kies een datum" month view from §5.0 (venue_booking_windows, per-kind override, server-side check in available_slots/day_availability); no hard-coded day limits.

## Do not
- Payments or subscriptions billing.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] All acceptance tests listed in §5.3 pass.
- [ ] With the window for this kind set to 365 days, a customer can pick a date 11 months ahead via "Kies een datum"; a date beyond the window is refused by the server.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
