# Phase 17 — Werkplek huren (stoel, kabine, keukenuren, atelierbank, standplaats)

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §7.5

## Goal
Established venues rent a chair or cabin to active starters; the starter books clients on that resource.

## Build
- chair_offers on resources with rentable_to_starters; chair_requests with accept/decline/end.
- Accepted starters can book on that resource on agreed days; bookings show in both agendas; resource conflicts enforced.
- Simple agreement template text to download; 'Maak een schriftelijke overeenkomst' notice.

## Do not
- Move money between venue and starter.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Starter not in phase active cannot request.
- [ ] Double booking of the rented chair is impossible across both agendas.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
