# Phase 08v — Primo in the app: "Heb jij een droom?"

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.26 (whole section), §7 (Primo Start — dromers), §16.7.24 (GamePop), the café demo (e2e/demo/cafe.html: win twice, close the pop-up; customer Info → Bouw je droom met Primo; owner menu bottom card).

## Goal
Customers who have fun in a venue learn, kindly and rarely, that Primo Start can help them begin; owners see a fixed card about letting starters rent a chair or table.

## Build
- `promo_events` table and an RPC `promo_should_show()` that applies every rule of §16.7.26 on the server (30 days, not first session, 18+, off switch).
- Customer pop-up via the shared GamePop, labelled "Reclame van Primo", triggered only after a closed win pop-up.
- Info row and page "Bouw je droom met Primo"; setting in /me to turn the pop-up off or back on.
- Owner menu bottom card (static).
- Droompagina-voorproef as in §16.7.26 (builder, live preview, save as concept, link with pre-fill); primoapp.org/start reads the parameters and pre-fills the signup. Funnel counts as in docs/FUNNEL.md §4.
- Links to primoapp.org with `utm_source=app` and `utm_medium` popup|info|owner.
- i18n namespace `promo` (nl + en).

## Do not
- Show prices, countdowns, "last chance" or income promises.
- Show the pop-up during a game, quest question, booking or payment, to owners, or to people under 18.
- Track who clicked beyond the counts in `promo_events`.

## Done when
- [ ] Every acceptance line of §16.7.26 passes; e2e S19 passes against the app.
- [ ] The wire "customer taps Niet meer tonen → no pop-up on any of their devices" is in WIRING.md and checked by `npm run wires:check`.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
