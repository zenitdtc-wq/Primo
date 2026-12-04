# Phase 06 — Winkel

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §3.2 (products, variants, bundles), §3.5, §5.4, §9 (alcohol)

## Goal
Shops can sell from a live catalog with pickup and delivery, stock and age rules.

## Build
- Catalog editor (products, variants, bundles, drag-sort, units kg/l/piece, allergens, age restriction, stock mode).
- Customer catalog with categories and search, cart, pickup slot or delivery day, age checkbox, reorder.
- Delivery settings: postcode list, minimum order, fee, delivery weekdays, lead time / order-before time.
- Venue: orders by day, packing list totals, delivery list grouped by postcode.
- Secondary appointment for categories with it (tyres + fitting in one flow).

## First target: algemene winkel
Build and test every screen of this phase first with category `algemene-winkel` (status Live, §5.4 and §9): product kinds verzorging / voeding / supplement, the supplement rules (claim from a list, refused words, fixed line), featured products, "hou er een voor mij opzij" with stock count and the ready message, quick-demo content from `seed/demo_templates.json` → `categories.algemene-winkel`.

## Do not
- Build primeurs (next phase).
- Charge online.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] All acceptance tests listed in §5.4 pass.
- [ ] Mazout-style order in liters with a minimum works.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
