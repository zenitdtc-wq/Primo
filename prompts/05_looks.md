# Phase 05 — Looks

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §14 (all), §4 (look_slug, accent_color), §11 (/sectoren). Then open `design/looks/looks.json` and every file in `design/looks/reference/` and study them before writing any UI.

## Goal
Give every venue and every one of the 121 categories a finished, high-quality visual identity from day one, using the 9 Looks as a token-based theme system on one shared hub renderer.

## Build

### Step 0 — Premium Looks (§14.1b) and Rust Looks (§14.1c)
- Seed the six premium Looks from looks.json (`premium: true`). Every venue can pick them in Kies je Look; the category only suggests. Apply the no-cartoon rules of §14.1b to every hub component and to pop-ups, toasts, menu and drawers; games keep their own style. e2e TH1–TH4 (tests/games/demo-themes.spec.ts) must pass against the app.


### Step A — Theme system (no visual changes yet)
- `looks` table seeded from `design/looks/looks.json`; `categories.look_slug` + `accent_color` seeded from `seed/categories.csv` (columns Look, Accent); `venues.look_slug` + `accent_color` with defaults from the category.
- A `LookProvider` that sets the CSS custom properties from §14.3 on the hub root, computes `--p-on-accent`, and loads only that Look's two Google font families.
- Contrast helper (WCAG) used by the provider and by the accent picker.

### Step B — Hub renderer on Looks
- Refactor the hub components to read only `--p-*` variables. Remove hard-coded colors and fonts from hub components.
- Section order and CTA labels exactly as §14.3. Cover: venue photo or the Look's motif (draw motifs in CSS/SVG as in the reference files).
- Rules: Sereen hides primeurs, offers, stamp cards and countdowns; sober categories may only choose Sereen or Atelier; starters in phase idea/practice use Start with the badge.
- Desktop: centred, max-width 480px, cover 160px.

### Step C — Make each Look match its reference
- For each of the 9 Looks, render the sample content from `looks.json` → `sample` and compare against `design/looks/reference/<Look>.html`: same fonts, colors, radius, button shape, alignment, cover motif and spacing rhythm. Fix until they match.

### Step D — Studio "Kies je Look"
- Gallery with live previews using the venue's own content; accent picker (4 options + custom with contrast check); cover photo upload with crop; draft/publish as for the rest of the design.

### Step E — 121 category previews
- A preview generator per category: default Look + accent, friendly venue name via `resolveYourVenueLabel()` (§11.2.1, e.g. "Jouw bakkerij", fallback "Jouw zaak"), tagline = `pitch_nl` (fallback: Hoofdfunctie), default services/products, business-type CTA labels.
- Use it on `/sectoren/{slug}` (phone frame) and as the first screen of onboarding.
- Admin page "Looks overzicht": grid of all 121 previews for visual review.

## Do not
- Invent new Looks or change the tokens in looks.json (propose changes in the report instead).
- Copy the reference files' markup; they are canvas files. Rebuild the look with the app's own components.
- Use emoji, gradients or stock photos as decoration.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] All 9 Looks render the sample content and visually match their reference file.
- [ ] Every non-excluded category shows a complete preview in the admin grid (no missing fonts, empty sections or broken contrast).
- [ ] Automated contrast test over Looks × accent options passes (4.5:1 normal text, 3:1 ≥24px).
- [ ] Werkplaats yellow is never used as text on a light surface.
- [ ] Switching Look keeps all content; Sereen never shows primeurs.
- [ ] Lighthouse mobile on a published hub: performance ≥ 85, accessibility ≥ 95.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
