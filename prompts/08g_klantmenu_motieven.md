# Phase 08g — Klantmenu en app-motieven (customer menu, motifs and 3D motifs)

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.9, §16.7.10, §16.7.4 (menu motion, detail window), §16.7.3 (skins, batches), §16.7.8 (colours, contrast), §3.8 (login), §4–§6, §16.1–§16.5

## Goal
Customers use the same PRIMO• header and vertical waterfall menu on every venue page; owner and customer screens carry the venue's motifs and a few 3D motifs.

## Build
- Reuse `OwnerHeader`/`PrimoButton`/`WaterfallMenu`/`DetailWindow` from 08e as shared components; `CustomerHeader` with venue badge, name and live line.
- Customer menu tabs Doen / Voor jou / Nu / Info built from the venue's enabled features (hide disabled items and empty tabs); login inside the detail window when needed; booking/checkout full height.
- `MotifLayer` (skin motifs as pattern, 6–10 %, 60 s drift, static under reduced motion, never in menus/windows) and `Motif3D` (1–3 shaded objects per batch-1 skin, edge-placed, floating 4 px/6 s, lazy, hidden on Save-Data); owner setting Aan/Rustig/Uit and 3D Aan/Uit; contrast test with motifs on.
- i18n namespace `customerMenu` (nl + en).

## Do not
- Put motifs inside the menu or detail windows, or behind body text without a card/tint.
- Show disabled features as greyed-out items.
- Load 3D motifs before first paint.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] A café page shows its four tabs with only enabled items; detail windows size to content.
- [ ] Owner dashboard and customer page show the motif layer and batch-1 3D motifs; reduced motion and Save-Data behave as specified.
- [ ] Automated contrast test passes with motifs on.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
