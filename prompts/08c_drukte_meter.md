# Phase 08c — Drukte-meter (crowd meter)

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.1, §16.3 (push caps), §16.5 (last-minute, waitlist), §17.6 (busy-hours heatmap), §11.2 (Ontdek je buurt), §3.8 (staff roles)

## Goal
Customers see how busy a venue is now and when it is usually quiet, always with the source of the estimate; venues control it with one tap.

## Build
- Tables crowd_reports (with bubble/reason fields), crowd_lines (seeded from §16.7.1), crowd_typical, crowd_alerts with RLS; RPC `venue_crowd_now` (venue report → live estimate → typical pattern → none).
- Venue app / counter tablet: 4-stop slider with live preview, 90-minute or 'tot sluiting' validity, 'Terug naar automatisch', on/off and source settings, "Vol" linking to waitlist or last-minute.
- Comic speech bubble over the meter: funny default line per level (random from crowd_lines, owner can pick or write ≤ 60 chars with word filter), optional reason chip + text + end time; pop animation, static under reduced motion; real text.
- Agenda meter for professionals without a venue (aan huis, offerte, active dreamers) with its own lines and reasons.
- Live estimate from bookings vs capacity in the current hour and Bestelcode scans/stamps in the last 30 min vs the venue's own normal; hidden when signals are too few.
- Nightly job building crowd_typical from ≥ 6 weeks of history; "Beste moment om te komen" today.
- Customer pill on venue page and in Ontdek je buurt (text + colour + icon + source label); "Laat me weten als het rustiger is" one-time push.
- i18n namespace `crowd` (nl + en).

## Do not
- Use cameras, wifi, Bluetooth or phone-location tracking.
- Show an estimate without its source label, or show a meter when there is no reliable source.
- Send more than one push per "Laat me weten" request.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] A venue tap shows on the public page within 5 s and expires after 90 min.
- [ ] With too few signals, no live estimate appears.
- [ ] Every pill shows its source; screen readers read the level as text.
- [ ] "Laat me weten" sends exactly one push and ends.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
