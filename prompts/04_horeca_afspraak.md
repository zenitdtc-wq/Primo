# Phase 04 — Horeca + Afspraak

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §5.1, §5.2, §9 (alcohol)

## Goal
Upgrade the two live types to the full option set.

## Build
- Use the shared booking experience of §5.0 (kind bar, 14-day strip with availability, booking window 14–365 days with the "Kies een datum" month view and weekend chips (§5.0), grouped slots with laatste/vol/voorbij, eerste vrije plek, waitlist, Mijn reservaties with verzetten and annuleren, owner settings). e2e R1–R5 against the app.
- Horeca: tables as resources, reservation flow with party size and slot grid, venue day view, order & collect with pickup slots and order queue, menu as live catalog block (uses products from §3.2).
- Afspraak: staff choice or first available, buffers, series as bundles of services with remaining count, category extra fields, 24h reminder, cancellation window text, no-show counter, portfolio photos, returning-customers-only toggle.
- Venue toggles for every option listed in §5.1 and §5.2 in a settings screen.
- Age confirmation for 16+/18+ products in horeca orders.

## Do not
- Build primeurs (phase 07).
- Add online payment.

## Done when
- [ ] With a 90-day window, a customer can open "Kies een datum", jump two months ahead, see availability dots, and book the last Saturday of that month; days beyond the window and closed days cannot be picked; the month loads with one day_availability call.
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] All acceptance tests listed in §5.1 and §5.2 pass.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
