# Phase 03 — Gedeelde kern

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §3.2, §3.3, §3.4, §3.6

## Goal
Create the shared building blocks every type uses: offerings, resources, availability, one bookings table, notifications per status change.

## Build
- services, resources, opening_hours, closures, staff_availability, staff_absences, customer_addresses.
- Generalise bookings to the §3.4 shape (kind + status) and migrate existing reservations/appointments into it.
- available_slots() as one SQL/Edge function with tests: opening hours, closures, staff hours, absences, buffers, resource capacity.
- Overlap check in a transaction for staff and for resource.
- Status-change trigger that queues the right notification template (nl/en).

## Do not
- Build new type screens.
- Add payments.

## Done when
- [ ] Slot tests cover: past time, outside hours, closure day, staff absent, buffer, double booking.
- [ ] Existing MVP reservations and appointments still work after migration.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
