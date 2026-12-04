# Phase 11 — Meekijkaccount

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §7.6

## Goal
Starters can give a mentor (VDAB, school, coach) read-only insight into their progress.

## Build
- mentor_links with invite by email, accept flow, revoke.
- Mentor view: phase, waitlist totals per service, profile views, bookings per week, revenue total if scope allows.
- No customer names, contacts, notes or messages anywhere in the mentor view or its API.
- Every mentor view logged in audit_log; starter sees the log.

## Do not
- Give mentors any write access.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Mentor API never returns personal data of customers (test).
- [ ] Revoked mentor gets 403 immediately.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
