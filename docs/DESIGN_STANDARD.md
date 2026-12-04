# Primo design standard (applies to every screen, every phase)

Primo looks like a polished, friendly mobile game made for local businesses. Every new screen, card, window or feature follows these rules. When in doubt: **never plain on plain.**

## 1. Surfaces
- **Flat cartoon** is the default theme: 2.5–3 px marine outline (`#10142a`) and a hard offset shadow (3–5 px, no blur). Klei, glas, papier, metaal are optional themes; no 3D-cartoon extrusion on buttons.
- **Backgrounds are never empty:** skin colour + 2–3 lightning shards (lighter and darker shades of the panel) + the skin's motif pattern at 6–14 % with a slow drift (§16.7.3, §16.7.10).
- **Cards** on a coloured page: white body, coloured header ribbon with its own small shards, protruding title label.
- **Depth and light (the five visual musts: motifs, shards, shading, refraction/reflection, colour depth):**
  - **Shading:** 3D motifs and medals are lit from the top-left: highlight, mid tone, shade side and a soft contact shadow; cards cast the hard flat shadow.
  - **Reflection:** glossy top highlight on photos, buttons-in-glass themes, bottles and glasses (a white streak), one sweep of light on open.
  - **Refraction:** glass and liquid objects (beer glass, cocktail, perfume, polish bottle, the Glas theme) show light bending: a lighter inner band, a darker rim and bubbles or specks offset behind the glass.
  - **Colour depth:** every coloured surface uses at least three tones of its hue (light / base / deep) — shards, ribbons, gradients inside 3D motifs — never a single flat fill on large areas.
- **Photos** get the glass gloss (top highlight + one sweep on open) and pass the photo check / Verbeter (§7.11).
- **Toonbank zone** with the skin's 3D motifs closes home and About pages (§16.7.10).
- Menus and detail windows stay **calm and opaque** (white, hairlines, no motifs) — the contrast between playful pages and calm tools is intentional.

## 2. Type
- Display titles: the skin's font pair (default Toon: Luckiest Guy uppercase with 2–3 px outline + hard text shadow, two-colour words); buttons and labels: Lilita One; body text: the Look's readable body font. Self-hosted, only the chosen pair loaded (§16.7.5).
- Text always fits: shrink → wrap → grow box; never ellipsis, never overflow (§16.7.4).

## 3. Protruding elements
- Titles sit half outside the top edge of their card; stickers overlap a corner 30–40 % outside, tilted, with idle wobble and an appear pop; room is reserved for the overhang (§16.7.3).
- Promo stickers use templates or validated own text (§6.1).

## 4. Colour and contrast
- Vibrant schemes by default for Speels/Vrolijk skins; Rustig/Neutraal for Vakwerk; Sereen for sober venues (§16.7.8).
- Text never takes the background's colour; body ≥ 4.5:1, large text and UI ≥ 3:1; no light-grey text in menus; meaning never by colour alone (text + icon).
- The PRIMO• button: marine block, white letters, orange baseline dot (white block with deep-orange dot on dark schemes).

## 5. Motion
- Pop-in 300–350 ms with slight overshoot; vertical waterfall menus; detail windows slide in from the right; carousels with tappable dots, arrows, swipe, pause.
- Every animation has a `prefers-reduced-motion` fallback (fade or static).
- Sounds only after a tap, off by default.

## 6. Per-category identity
- Every category has its style (Speels / Vrolijk / Vakwerk / Sereen) and its own skin: palette, texture, motifs, sticker, burst, sound (seed/popup_skins.json). Tradespeople get the professional cartoon (straight cards, work tags, line motifs); funeral venues get none of the game elements.

## 7. Review checklist (before a phase is "done")
- [ ] Is any visible area plain on plain? Add shards, motifs or a ribbon.
- [ ] Do motifs, shards, shading, reflection/refraction and colour depth (three tones per colour) all show on the main screens?
- [ ] Do titles and stickers protrude where the component allows it?
- [ ] Does every text pass contrast in light and dark mode, nl and en, at 320 px width?
- [ ] Does it work with reduced motion and with sound off?
- [ ] Do the skin, font pair and colour scheme of at least 3 different categories (e.g. café, plumber, nail studio) look right?
- [ ] Screenshot of the screen on a phone attached to the phase report.
