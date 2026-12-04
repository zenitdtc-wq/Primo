# Phase 07 — Primeurs

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §6

## Goal
Launches with interest votes and pre-requests for horeca, shop, appointment and capacity venues.

## Build
- launches, launch_interests, prerequests with RLS.
- Venue: create launch (concept image toggle, mode, threshold, deadline, max), dashboard with totals per variant and per customer, confirm/cancel with notifications, promote to product/service, repeat launch.
- Customer: 'Primeurs' block on the hub, launch page /v/{slug}/primeur/{id}, 'Dit wil ik proeven', pre-request form, status in /me.
- 'Conceptbeeld' badge; hidden entirely when venue tone = sober.

## Do not
- Add payments or deposits.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Pre-request after deadline or above max rejected in a transaction.
- [ ] Confirm notifies every interested customer and requester exactly once.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
