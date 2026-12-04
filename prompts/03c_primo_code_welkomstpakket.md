# Phase 03c — Primo-code van de zaak en welkomstpakket

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.22 (whole section), §16.7.19 (QR engine), §16.7.18 (check-in choice sheet, session window), §16.7.21 (print items), §3.8 (signup), §10 (admin)

## Goal
Every venue gets one permanent Primo-code the moment its account is created. The owner can print it himself, and OnePigeon prints the same code in the welcome pack.

## Build
- Migration: `venues.primo_code char(6) unique not null` (Crockford base32 without 0 O 1 I L U); backfill existing venues; reserved codes table for deleted venues.
- Signup RPC: create venue + code in one transaction with collision retry; code never updated afterwards (trigger refuses updates).
- Route `/q/:code` → venue page (plain browser) or choice sheet (in app); unknown/inactive code → clear message.
- Pinned row "Jouw Primo-code" at the top of the Primo-knop waterfall (QR thumbnail, short code, "Gemaakt bij je eerste aanmelding · {date}") and the owner screen Primo-knop → Organisatie → Primo-code: QR, short code `PR 7K4Q 2M`, "Gemaakt bij je eerste aanmelding op Primo, {date}. Dit is je code voor altijd.", print buttons (uses phase 08q exports when built; until then a simple A6 PDF), welcome-pack status, check-in settings, and a "Nu binnen" block (the list itself is built in phase 08o; show "Binnenkort" until then).
- Admin page "Welkomstpakketten": status flow, per-venue print PDF + CSV export, delivery date and method.
- i18n namespace `primoCode` (nl + en), keys already in i18n/nl.json and en.json.

## Do not
- Derive the code from the venue name, id or a counter.
- Allow the code to change, ever, or be reused after a venue is deleted.
- Put any secret or personal data in the code or its URL.

## Done when
- [ ] Every acceptance line of §16.7.22 passes, including the unique/collision test.
- [ ] Renaming a venue and changing its slug leaves its printed QR working.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
