# Phase 08n — Apotheek (wachtdienst) en sport (wedstrijden, toernooien)

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.15, §16.7.16, §16.7.17, §6.1–6.2, §16.7.13 (events, actions), §5.3/§5.5 (capacity, recurring), §16.4.1 (notifications), §16.7.12 (calls)

## Goal
Pharmacies announce their night duty and promote only parafarmacie; sport venues publish matches, TV games, competitions and bookable courts.

## Build
- `pharmacy_duty_shifts` (venue_id, starts_at, ends_at) + CSV import; duty header line, duty card on and off duty (apotheek.be, 0903 99 000), opt-in "Wachtdienst" notification on the duty morning; medicine products flagged `is_medicine` and blocked in promotions, pop-ups, stamps and levels.
- Event type `match` (home, away, competition, home/away, kick-off, location, link, score) and `tournament` (format, max teams/players, registration form, schedule); "Op tv vanavond" for sport cafés; crowd reason pre-fill.
- Self-service tournaments (§16.7.17): self sign-up + waitlist, schedule generator (round robin, groups→knock-out, knock-out) over courts/time slots, next-match notifications, score entry by captains via match card or court QR with two-sided confirmation (15 min auto-confirm, disputes to organiser), offline queue, live standings/bracket, hall screen mode, organiser attention list with audit trail.
- Court/hall/class booking via capacity resources from reel and pop-ups.
- i18n namespaces `pharmacy` and `sport` (nl + en).

## Do not
- Promote medicines in any way, or show other pharmacies' duty data.
- Publish any betting content.
- Show youth players' names or photos without parental consent.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Acceptance lists of §16.7.15, §16.7.16 and §16.7.17 pass.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
