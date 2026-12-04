# Phase 08q — Drukwerk (print kit)

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.21 (whole section), §16.7.19 (QR engine), §16.7.3 and §16.7.4 (skins, fit rules), §6.1 (offers on flyers), docs/DESIGN_STANDARD.md

## Goal
Venues download print-ready QR materials in their own skin: window sticker, counter card and table cards with the venue's permanent Primo-code (§16.7.22), poster, flyer, invitation and a paper stamp card.

## Build
- Studio → Promotie → Drukwerk: gallery of the 7 items with live preview in the venue skin, editable texts with the fit rules.
- PDF export in the browser (e.g. pdf-lib, lazy-loaded): 3 mm bleed, crop marks, embedded fonts, QR from `qr/generate` as vector; PNG export for social media.
- CMYK-range warning for skin colours; QR size minimums enforced.
- `?via=` per item; source counts on the owner dashboard.
- Redirects for changed slugs and revoked spots.
- i18n namespace `print` (nl + en), keys already in i18n/nl.json and en.json.

## Do not
- Put the QR on a coloured or patterned background.
- Add a print-shop API or payment.
- Load the PDF library before the owner opens Drukwerk.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Every acceptance line of §16.7.21 passes.
- [ ] Printed test sheets (A4 home printer) of all 7 items decode with an iPhone and an Android camera.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
