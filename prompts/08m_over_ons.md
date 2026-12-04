# Phase 08m — Over ons-pagina en paginaswitch (venue introduction and bulk assortment)

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.14, §16.7.9 (customer header), §16.7.11–12 (Nu page content), §16.7.3 (protruding titles/stickers), §7.11 (photos), §11.1 (location block), §16.2 (chat), §16.7.13 (actions)

## Goal
Customers swipe between an introduction of the venue (story, shop-window photo, featured items and a searchable bulk list of everything else) and the live "Nu" page.

## Build
- Over ons as the introduction page of §14.1b for every Look: welcome + key facts + CTAs, Over ons, Over mij (incl. the new *waarom* field), photos, Kenmerken, Aanbod, Praktisch. e2e TH7.
- De mens achter de zaak (§16.7.24b): uitbaterscherm "Jij achter de toog", begroetingskaart op Nu, *{naam} raadt aan*, *Maak kennis met {naam}* met handgeschreven briefje, getekend portret zolang er geen foto is. e2e Z1 en Z2 (tests/games/demo-soul.spec.ts).
- Primo-knop tab **Mijn pagina** (first tab, opens first time): screens Voorkant (hero upload + Verbeter + name, slogan, sticker), Ons verhaal (block title + story, local draft), Foto's (gallery: upload multi, on-device resize/WebP/EXIF strip, reorder, caption, delete, Maak voorkant), Kenmerken (pick or type, max 12), Openingsuren en contact (per weekday), Aanbod (bulk lists), Uitgelicht, Bekijk als klant (customer view with a "Terug naar bewerken" bar).
- `VenuePager`: two pages with swipe, page switch "Over ons · Nu", dots, 14 px peek, first-two-visits nudge + "Veeg voor meer →", reduced-motion fallback, keyboard; default page logic (first visit intro, returning last used, owner override).
- Full skin treatment on the Over ons page (shards + motif layer on the background, coloured header ribbons with shards and protruding labels per section, glass reflection sweep on the hero, tinted chips, toonbank 3D motifs) — never plain on plain.
- Over ons page: hero (pipeline + Verbeter, protruding name + tagline sticker), story with Lees meer, feature chips, 3–6 featured items with actions, bulk assortment groups as chips with search and "Vraag het aan de zaak" → chat prefill, praktisch block.
- Owner editor (Primo-knop → Mijn pagina): hero, tagline, story (templates per category), features, featured items, assortment by paste/CSV (dedupe, limits), default page.
- Tables `venue_intro`, `featured_items`, `assortment_groups` with RLS; trigram search.
- i18n namespace `intro` (nl + en).

## Do not
- Show prices, stock or order buttons for bulk assortment items (information only) unless they link to a real product.
- Publish category template text unchanged.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Acceptance list of §16.7.14 passes.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
