# Phase 08j — Drukte-meter als meter (gauge) en fotoverbetering

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.1 (gauge display), §7.11 (photo quality and enhancement), §16.7.11 (reel), §16.7.12 (portals)

## Goal
The crowd meter becomes a clear green-to-red gauge, and every uploaded photo looks bright enough to sit next to Primo's vibrant colours.

## Build
- `CrowdGauge` (SVG half circle, four zones green/yellow/orange/red, marine outline, needle with overshoot, level text + icon under it, 120 px and 56 px mini versions, reduced motion = jump); in the owner app the gauge is also the control (drag needle / tap zone); agenda-meter labels for professionals; colour modes Kleur and Neutraal (neutral steel→marine, default Vakwerk, only mode for sober); customer gauge tile (96 px) on the venue home and full gauge (160 px) in Drukte nu.
- Upload tip card; on-device quality check (brightness, sharpness score, size, horizon) with a friendly suggestion; `enhancePhoto()` with Canvas/WebGL: auto exposure/contrast, white balance, vibrance with skin protection, clarity, Glans preset; presets Auto/Helder/Warm/Glans/Toon-hybride/Toon/Primo-sticker/Origineel (toon: edge-preserving smoothing, ~9-tone quantisation, outlines on main contours, shine dabs; sticker: colour-contrast cut-out with fallback to framed sticker; product/menu pages keep the real photo as main image; reference results in design/photo_tests/) + strength slider + press-and-hold before/after; runs before the WebP versions are made; owner setting "Verbeter nieuwe foto's automatisch".
- i18n keys in `crowd` and `photos` (nl + en).

## Do not
- Use colour alone for the crowd level, or zone colours as text colour.
- Change the product in a photo (only light, colour, sharpness); no generative AI.
- Upload or process photos on the server for enhancement.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Gauge shows all four levels with text, swings with overshoot, jumps under reduced motion.
- [ ] Owner can set the level by dragging the needle.
- [ ] A dark test photo triggers the suggestion; Auto visibly brightens it; Origineel restores it.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
