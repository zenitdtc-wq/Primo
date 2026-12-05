# Phase 12 — Oefenkansen via je opleiding ("Modellen gezocht", "Proefshoot", "Proefles" — label per category)

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §7.4

## Goal
Verified schools can publish practice calls and the public can book a model slot.

## Build
- organizations (school|vdab|partner) with admin verification, organization_members with roles.
- Teachers create model_calls and model_slots; students can be assigned to slots.
- Public /modellen page filtered by city and category; booking a slot (name, email, phone, photo consent opt-in).
- Fixed wording 'Oefensessie door studenten onder begeleiding' on every call.
- Reminder and cancellation notifications.
- Booking window and "Kies een datum" month view from §5.0 (venue_booking_windows, per-kind override, server-side check in available_slots/day_availability); no hard-coded day limits.

## Do not
- Let non-school users publish calls.
- Handle payments; contributions are shown as text only.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Unverified org cannot publish.
- [ ] Slot over capacity rejected.
- [ ] Photo consent defaults to off.
- [ ] With the window for this kind set to 365 days, a customer can pick a date 11 months ahead via "Kies een datum"; a date beyond the window is refused by the server.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
