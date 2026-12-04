# Phase 03b — QR-motor en scanner

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.19 (whole section), §5.4.1 (Bestelcode token rules), §16.7.18 (check-in), §16.7.22 (Primo-code), §16.1 (membership QR)

## Goal
One module that makes every QR code in Primo and one scanner that reads them, shared by the venue app and the customer app, without making the app heavier.

## Build
- `src/qr/generate.ts`: `qrSvg(url, size)` with `qrcode-generator` (EC level M, quiet zone 4, dark #10142A on white), plus `<QrCard>` with the short code in large type under it.
- `src/qr/Scanner.tsx`: back camera, viewfinder, torch where supported, "Code intikken" field, haptic + optional sound. Uses `BarcodeDetector` when it supports `qr_code`, else dynamic `import('jsqr')`. Scanner and jsQR in their own lazy chunk.
- `src/qr/parse.ts`: accepts only `primoapp.org/c|m|q/…` URLs and short codes; returns `{kind: 'order'|'member'|'venue', venue?, value}` or an error key.
- Member card "Mijn code" for customers (route `/v/:venue/mijn-code`), with token per member per venue (table `member_codes`, RLS).
- Print: A6 PDF of the venue's Primo-code (counter card, §16.7.22) and the membership poster (client-side, venue skin frame, plain black-on-white code).
- i18n namespace `qr` (nl + en), keys already in i18n/nl.json and en.json.
- Unit tests for `parse.ts` (valid, other venue, foreign URL, short codes).

## Do not
- Put any personal data, items or prices in a QR.
- Open a scanned URL automatically.
- Load the scanner or jsQR on first page load.
- Keep the camera running after a successful scan or when the screen closes.

## Done when
- [ ] Every acceptance line of §16.7.19 passes.
- [ ] Build report shows the scanner chunk is not in the first-page bundle.
- [ ] Generated codes decode with the stock camera app on iPhone and Android.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
