# Phase 08h — Primo-reel (highlight reel, full-page views, gig calendar)

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.11, §16.7.2 (spotlights), §16.7.7 (staff board), §16.7.1 (crowd pattern), §6 (primeurs), §5.4/§5.4.1/§16.1 (sales and stamps), §7.11 (media limits), §17 (privacy)

## Goal
The empty space under the quick tiles becomes a living reel: top sellers, tonight's act, upcoming gigs, the owner's own photos and, for customers, their own favourites — each tappable into a full page with real actions.

## Build
- Carousel controls for every carousel (reel, portal, full view, featured items, galleries): swipe, tappable dots with 24 px tap targets that jump to a slide, a 44 px dot strip that jumps to the nearest dot on touch and scrubs through slides on drag (vibration tick where supported), ‹ › arrows (mouse always, touch for 3 s), active-dot time line, 8 s pause after manual moves.
- `Reel` component: 16:10 cards with peek, dots, 4 s auto-advance (3–6 s setting), pause on touch/hover, pause/play button, swipe, no auto-advance under reduced motion, lazy WebP, stops when hidden.
- `ReelFullView`: FLIP zoom from card to full screen, swipe between slides, ×/back returns to the same slide; full pages per kind (top 5, spotlight edit, gig calendar, staff, own image + link, crowd hours, popular, primeur, personal stats).
- Gig calendar for customers: month list, "Ik kom" (`gig_interest`, once per user/device), .ics download, reserve link.
- Tables `reel_slides`, `reel_settings`, `gig_interest` with RLS; RPCs `owner_reel` and `customer_reel` (personal slides only for auth.uid(), off switch, off by default under 16); top seller only with ≥ 10 sales.
- Owner editor (Primo-knop → Promotie → Reel): reorder, kinds on/off per audience, own slides with crop, title/subtitle/link/audience/dates, speed; media limits per plan.
- i18n namespace `reel` (nl + en).

## Do not
- Offer an interval under 3 seconds or auto-advance without a pause control.
- Show owner-only slides or another customer's data on a customer page.
- Use one venue's customer data for another venue.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Auto-advance, pause, swipe and reduced motion work as specified.
- [ ] Tap → zoomed full page → × returns to the same slide.
- [ ] "Ik kom" counts once; .ics opens in the phone calendar.
- [ ] Personal slides appear only for the logged-in customer and can be switched off.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
