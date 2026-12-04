# Phase 06c — Aanbiedingen (promotions) en kansspel-grens

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §6.1, §6.2, §5.4 (shop), §5.4.1 (Bestelcode), §9 (age rules), §16.7.3 (stickers, fair play), §16.7.11–12 (reel, portals)

## Goal
Venues run clear, legal promotions (korting, actieprijs, 2+1, bundels, gratis bij aankoop, tijdsvensters) that apply automatically; tobacco and games of chance stay out.

## Build
- Screen "Acties": Lopende acties (Aanpassen, Stoppen with one confirmation, Afgelopen list with Opnieuw starten) + Nieuwe actie form; product field type-ahead that creates a new product (asks the regular price) when the name is not in the catalogue; screen "Kaart en prijzen" (add, inline price edit with history, remove).
- `product_price_history` (written on every price change) and RPC `reference_price` (lowest price of the previous 30 days); `promotions` table with RLS.
- Editor per type with live preview of the card and sticker; reduction types blocked without 30 days of history (offer "Introductieprijs"/"Nieuw"); required start/end; stock limit only with tracked stock; plain-language conditions.
- Promo stickers: standard templates filled from the promotion, custom text ≤ 14 chars validated against the promotion values, shapes (starburst, round, ribbon, price tag, ticket), protruding + wobble on product cards, reel, portal and pop-ups, max 2 per card (§6.1, §16.7.3).
- Checkout and Bestelcode apply promotions (multi-buy adds free items, bundle price, time windows), receipt lines show before/after.
- Category exclusions: tobacco/e-cig/lottery/medicines cannot be promoted or selected; alcohol promotions hidden by age and for logged-out users in pop-ups.
- Newsagent category: only the neutral "Verkooppunt Nationale Loterij" info line; no jackpot/draw/group-play features.
- i18n namespace `promo` (nl + en).

## Do not
- Show a struck-through price that is not the lowest of the last 30 days.
- Allow any promotion, pop-up or reel slide for tobacco or games of chance.
- Collect money or organise player groups for lotteries.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Acceptance list of §6.1 passes.
- [ ] Tobacco and lottery cannot be promoted anywhere in the app.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
