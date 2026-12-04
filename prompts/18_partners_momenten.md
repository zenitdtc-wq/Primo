# Phase 18 — Partners + momenten

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §8

## Goal
Venues link to each other and join life-moment pages.

## Build
- partnerships (request/accept/end), 'Onze partners' block on hubs.
- moments seed (trouw, communie-lentefeest, geboorte, afscheid, feest) and moment_participations.
- /momenten/{slug} pages; afscheid in sober tone.
- Bundles may link out to a partner venue's item (no shared checkout, no commission).

## Do not
- Commission or shared payments.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Partnership shows only after both sides accept.
- [ ] Afscheid page shows no offers or primeurs.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
