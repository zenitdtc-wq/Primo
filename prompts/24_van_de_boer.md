# Phase 24 — Van de boer (hoevewinkel, fruit, pluktuin, hoeve-ijs, zuivel, groentepakket, hoeveslagerij, imker)

Read docs/PRIMO_SPEC.md §0, §1, §5.3, §5.4, §6, §5.9, **§5.12**, seed/categories.csv (group "Van de boer") and seed/category_templates.json (base "Van de boer"). Needs phases 06 (winkel), 13 (capaciteit) and 22 (aanbod + betalen) merged.

## Build
- Seed: the 8 new categories via the categories seed script (new migration, never edit 0004) + templates import.
- Oogstkalender (nu / binnenkort / gedaan) with "Laat me weten" (one notice per product per season).
- "Vers geoogst" one-tap post with stock → launch to followers.
- Stock per lot with live countdown and a row-locked reserve RPC; "Uitverkocht vandaag".
- Afhaalmomenten with capacity per window; optional afhaalpunten at partner venues.
- Automaat block (location, hours, contents, laatst aangevuld) — info only, no payment.
- Plukmomenten on the capacity engine with one-tap cancel ("te nat") + notices.
- Abonnement: recurring orders, pause/skip with cutoff, per-period payment (§5.9) or at pickup.
- FAVV number field required before selling; raw-milk and cold-chain warnings.
- Look: Markt (and Bistro/Atelier where set in the CSV); pop-up skins from the CSV.

## Do not
- Online payment at the automaat, marketplace across farms, delivery by Primo.
- Check FAVV numbers against an external register in v1.

## Done when
- [ ] All acceptance tests of §5.12 pass.
- [ ] A demo fruitteler shows "Nu vers: aardbeien (nog 12 kistjes)" and "Binnenkort: kersen"; reserving counts down live on a second phone.
- [ ] Wires added and passing: vers geoogst → followers, binnenkort→nu → "Laat me weten" customers, lot sold out → hub, pluk cancelled → booked customers.

## Report when done
- Phone screenshots: farm hub with Nu vers/Binnenkort, automaat block, plukmoment booking, abonnement pause.
