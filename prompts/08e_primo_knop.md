# Phase 08e — Primo-knop (owner waterfall menu), text fitting, fonts and 3D themes

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.4, §16.7.5, §16.7.8, §16.7.3 (pop-ups, skins), §16.7.2 (spotlight), §16.7.1 (crowd bubble), §16.5, §5.4.1, §3.8 (roles), §14 (Looks)

## Goal
One Primo tab in the top-right corner of the venue app header opens a waterfall menu with everything to personalise and promote; every text the owner types fits its pop-up, sticker or button without overflow.

## Build
- `OwnerHeader` (static, slim 44 px + safe area, cream, hairline; header badge left (default OnePigeon badge = white bird on marine blue from design/media/onepigeon-bird-white.png; owner can upload own logo JPEG/PNG/WebP/HEIC via the media pipeline with square crop, or choose initials / a skin motif; 1.5 px white ring; same badge reused in customer header, share images and PWA icon; `venues.badge_kind` initials|upload|motif, `venues.badge_media_id`, `venues.badge_motif`, `venues.badge_bg`); venue name + status; never hides on scroll) with `PrimoButton` flush in the top-right corner (header height, one solid marine-blue colour, white PRIMO plus the orange brand dot on the baseline like a full stop (0.22 em circle; #FF7A1A, #C2410C on a white button), no outline/shadow/overhang, turns into ×); `WaterfallMenu` = opaque 264 px panel that unrolls vertically from under the PRIMO• button, height = content (max 75 %), four section headers stacked vertically (accordion, one open at a time), rows cascading top to bottom; all menu text ≥ 4.5:1 (no light grey); `DetailWindow` sliding in from right to left with content-based height (40–85 %), Terug/×/swipe-back (40 ms, 220 ms each), reduced-motion fade, focus management, arrow keys, Esc/back/outside close; items filtered by role and by sober tone; last-used dot; "Nieuw" sticker for 14 days.
- Pop-up text editor: per kind fields title, sticker, button, tile labels (nl + en), live counters, live preview with skin and sound toggle; table `venue_popup_texts` with RLS.
- Shared `useFitText` hook: shrink to min size, then balanced wrap to max lines, `hyphens: auto` with the right `lang`, grow box/sticker up to 115 %; reports "doesn't fit" to the editor; measured with ResizeObserver; tested with long placeholder examples.
- Pinned row "Jouw Primo-code" above the tabs (§16.7.4; links to phase 03c).
- Waterfall with five tabs (Mijn pagina, Uitstraling, Promotie, Organisatie, Overzicht) per §16.7.4; Mijn pagina rows link to phase 08m (show "Binnenkort" until built); Agenda and Personeel rows link to phase 08f (show "Binnenkort" until built).
- Font pairs from `seed/font_pairs.json` (8 pairs, self-hosted WOFF2 subsets, only the chosen pair loaded) and 3D themes from `seed/themes_3d.json` (vlak default, klei, glas, papier, metaal; CSS only) with the style and sober restrictions and the low-end fallback; `venues.font_pair`, `venues.theme_3d`.
- Colour schemes from `seed/color_schemes.json` (`venues.color_scheme`), shared `useReadableColor` / contrast check (WCAG 2.2: 4.5:1 body, 3:1 large text and UI) used by header, Primo button, tiles, pop-ups and the custom-colour picker with auto-adjust; automated test over every scheme × skin × font pair.
- i18n namespaces `ownerMenu`, `popupEditor` and `looks3d` (nl + en).

## Do not
- Put text in the background's own colour or any colour below the contrast thresholds.
- Truncate with an ellipsis or let text overflow a shape.
- Show pop-up, sticker or sound items to sober-tone venues.
- Move daily actions (bookings, orders, chat, crowd slider) into the menu.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] The waterfall opens/closes within 300 ms in order; reduced motion fades.
- [ ] A 16-character button word fits at 320 px width in nl and en.
- [ ] A too-long title cannot be saved and shows the message.
- [ ] Keyboard and screen reader can open, walk and close the menu.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
