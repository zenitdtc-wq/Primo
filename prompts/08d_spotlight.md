# Phase 08d — In de spotlight + game-style pop-ups

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.2, §16.7.3, §16.7.1 (crowd bubble reason, shape language), §7.11 (media pipeline), §7.10 (dream page links), §16.3 (broadcast caps), §16.5 (live moments), §3.8 (staff roles), §11.2 (Ontdek je buurt)

## Goal
A venue puts tonight's DJ, band or artist in the spotlight in under a minute; customers see a cheerful pop-up card with a photo and a short star burst.

## Build
- "Uit de spotlight halen" button (§16.7.2): hides pop-up, reel slide and portal item at once; saving an act turns it back on.
- Shared `GamePopup` component per §16.7.3 (tilted card, sticker, item tiles, pressable gold button, outlined ×, self-hosted cartoon fonts Luckiest Guy + Lilita One (WOFF2 subsets, lazy-loaded), pop-in + burst), Web Audio sound effects (pop, tap, sparkle, whoosh) off by default with a speaker toggle, vibration tick on Claim; one pop-up per visit with the priority order; used by spotlight, reward claim, primeur, last-minute, welcome and challenge done.
- Four pop-up styles per category (Speels, Vrolijk, Vakwerk, Sereen) from `categories.popup_style` and motifs from `categories.popup_motif` (§16.7.3 table); venue can move one step; Sereen never shows game pop-ups. Skins: load `seed/popup_skins.json` into `popup_skins` (117 presets); build the texture, motif, sticker and sound libraries for batch 1 only (barbershop, garage-olie, nagel-lak, bakker-bloem, frituur-neon, cafe-toog + the categories of the first signed venues); every other skin falls back to standaard until drawn (§16.7.3).
- Protruding titles (half outside the card top edge) and stickers (30–40 % outside a corner) on pop-ups, portals, reel cards and spotlight card, with room for the overhang, idle wobble + appear pop, static under reduced motion (§16.7.3).
- Fair-play guards: discount sticker only with a 30-day reference price, countdown only with a stored end time, buttons never pay directly.
- Tables `spotlights` and `spotlight_stats` with RLS (public read only while on and within the 18 h window); photo through the existing media pipeline; nightly job archiving ended spotlights and deleting unpinned photos after 30 days.
- Venue app form: act name, type chip, Lokaal talent / Te gast badge, photo with focal point, start/end or tot sluiting, text ≤ 140, links, entry, required portrait-consent checkbox (no photo without it); line-up of up to 3 acts per day; live preview of the card.
- Customer pop-up card (accessible dialog) shown once per spotlight per device, never during Bestelcode, checkout or booking flows; CSS/SVG star burst ≤ 1.2 s in the Look accent, none under reduced motion.
- "In de spotlight" strip that reopens the card; line-up list.
- Ontdek je buurt: "Vanavond live" pill and "Live vanavond" filter chip.
- Pre-fill the crowd bubble reason while a spotlight is on.
- One-tap extras: broadcast (respect caps), live moment, share image 1080×1350 generated in the browser.
- Optional link to the artist's own Primo page with accept flow and "Waar speel ik?" list.
- i18n namespace `spotlight` (nl + en).

## Do not
- Autoplay any sound, or play sound before the customer has tapped.
- Use fake timers, fake scarcity or confirmshaming text.
- Load Instagram, Spotify, YouTube or any third-party script or iframe before the customer taps a link.
- Show the pop-up more than once per spotlight per device, or over another dialog.
- Show a photo without the portrait-consent checkbox.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Only one pop-up per visit; sound is off by default and only plays after a tap when switched on.
- [ ] A "-20%" sticker cannot be saved without a valid reference price.
- [ ] Tonight's spotlight pops up once per device with the star burst; reduced motion shows no burst.
- [ ] No pop-up during checkout, booking or Bestelcode.
- [ ] "Vanavond live" appears in Ontdek je buurt and disappears after the end time.
- [ ] A screen reader reads name, type and time; Esc closes the card and focus returns.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
