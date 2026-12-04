# Phase 08r — Uitnodigingslinks via WhatsApp

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.23 (whole section), §16.7.22 (Primo-code), §16.7.19 (QR engine), §16.7.20 (Mijn zaken), §16.1 (memberships, consent), §3.8 (magic link)

## Goal
The owner makes invitation links (and QR codes) from his Primo-code, shares them via WhatsApp, and invited people become customers of the venue in a few taps.

## Build
- Migration: `venue_invites`, `invite_events`, `memberships.invite_id`; RLS on venue_id.
- Route `/q/:code?i=:invite`: invitation banner + join form; stopped/unknown invite falls back to the venue page.
- Owner screen Promotie → Uitnodigen: list with counts and actions (WhatsApp via wa.me, Web Share, copy, status image 1080×1920, edit, stop/restart/delete), form (name, message, gift from the fixed list, end date, max joins).
- Join RPC: membership + gift portal item once per person; idempotent.
- i18n namespace `invite` (nl + en), keys already in i18n/nl.json and en.json.

## Do not
- Read, upload or store the owner's contacts.
- Send WhatsApp messages from Primo's servers (that is §13 Later).
- Offer alcohol as a welcome gift.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Every acceptance line of §16.7.23 passes.
- [ ] Tested share to WhatsApp on an older Android and on iPhone Safari (installed app and browser).

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
