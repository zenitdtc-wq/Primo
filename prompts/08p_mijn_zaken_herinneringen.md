# Phase 08p — Mijn zaken en herinneringen

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.20 (whole section), §16.7.19 (scanner, Zaak-QR), §16.1 (memberships), §3.8 (login), §17 (privacy, export)

## Goal
A customer scans a venue's window sticker and the venue is in "Mijn zaken". They can remove venues again and keep private photo mementos per venue.

## Build
- Migration: `memberships.pinned`, `joined_via` values, table `mementos` with RLS, R2 path per user, signed URLs.
- Scanner: kind `venue` (`primoapp.org/q/{code}`, the venue's Primo-code §16.7.22) in `qr/parse.ts`; choice sheet (inchecken / alleen toevoegen, §16.7.18) and confirmation sheet "{venue} toevoegen aan Mijn zaken?".
- Venue page: "Voeg toe aan Mijn zaken" button for people who arrive via the phone camera.
- Hub home "Mijn zaken": skin-coloured cards with live line, pin, mute, remove (sheet with "Bewaar mijn foto's", undo toast 10 s).
- Herinneringen: picker (camera + gallery, multi-select), on-device resize to 1600 px, WebP, EXIF/GPS stripped, upload, grid, caption, delete; "Deel met {venue}" with the consent tick; venue inbox "Foto's van klanten" with "Gebruik op onze pagina".
- /me: export all mementos as zip, delete all.
- i18n namespace `myVenues` (nl + en), keys already in i18n/nl.json and en.json.

## Do not
- Show private mementos to the venue or anyone else.
- Keep EXIF or GPS in any uploaded photo.
- Tell a venue who removed it.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Every acceptance line of §16.7.20 passes, including the RLS test.
- [ ] Add → remove → add again works and starts with 0 stamps.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
