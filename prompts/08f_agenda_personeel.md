# Phase 08f — Agenda en Personeel (owner calendar and staff overview)

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.6, §16.7.7, §16.7.4 (menu entry), §3.8 (roles), §4–§5 (bookings, capacity), §16.7.1, §16.7.2, §17 (privacy, retention)

## Goal
The owner sees everything that happens at the venue in one calendar, and at a glance whether there are enough people working.

## Build
- Gigs: Aanpassen (same form as adding), Afgelasten (count of people messaged, optional reason, 24 h "Afgelast" for customers, Toch doorgaan), Verwijderen (directly when nobody said Ik kom) per §16.7.6.
- Agenda: Dag/Week/Maand views reading existing bookings, sessions, jobs, spotlights, primeurs, live moments, shifts and `venue_closures`; quick add; busy and "Weinig personeel" markers; secret iCal feed with reset (`ical_tokens`).
- Personeel: `staff_members`, `staff_availability`, `shifts`, `shift_needs` with RLS (staff read own rows + team schedule, never others' totals); availability with recurring rules and leave; week grid with drag-and-drop shifts per position; confirm and swap flow with owner approval; needs per weekday/block; coverage board Gedekt/Krap/Tekort and "Nu aan het werk"; hours overview and CSV export; optional one-tap lowering of online capacity for a Tekort block.
- Legal notice on the Personeel screen (no Dimona, no legal time registration, no payroll); retention job deleting staff data 12 months after leaving.
- i18n namespaces `agenda` and `staff` (nl + en).

## Do not
- Store national register numbers, bank details or wages.
- Present the hours overview as a legal time registration.
- Build two-way calendar sync in this phase.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] A booking, spotlight and shift on one day show in all three views.
- [ ] Needs 2 / planned 1 shows Krap or Tekort on the board and in the Agenda.
- [ ] A staff member cannot see another person's hours total.
- [ ] CSV export lists planned and confirmed hours per person.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
