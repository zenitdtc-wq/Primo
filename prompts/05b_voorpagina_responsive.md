# Phase 05b — Voorpagina primoapp.org + responsive pass

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §11.2, §11.2.0, §11.2.1, §11.3, §7.9 (plans), §14 (Look tokens), §17.2 (no third-party requests), design/landing/reference.html

## Goal
A fast, trustworthy front page at primoapp.org, and every existing screen working well on phone, tablet and laptop, with images that crop on their subject.

## Build
- Route `/` prerendered at build time, following design/landing/reference.html (hero with SVG/CSS animation, Voor zaken, Voor klanten, footer with company details).
- "Vraag een demo" form → `prospects`.
- OnePigeon intro overlay (once per session, skip button, fade, reduced-motion/Save-Data skip, 4.5 s safety timeout) and the translucent painting background in the lower part, from design/media and §11.2.0.
- Help page "Hoe zet ik Primo op mijn gsm?" (Android + iPhone steps).
- Friendly names (§11.2.1): hero card shows "Jouw bakkerij · nu" by default and the demo venue's name with `?demo={slug}`; category `labels.your_venue`; build check that fails on `[PLACEHOLDER]` or unreplaced `{…}` in rendered pages.
- Breakpoints, container queries, fluid type and layouts from §11.3 applied to all screens built so far.
- Focal point on images: columns, tap-to-set in Studio, object-position rendering, srcset/sizes per slot.
- Screenshot tests at the 5 sizes in §11.3.

## Do not
- Add a generic install button to the front page.
- Load fonts, maps or scripts from third parties before consent (self-host fonts).
- Use a video for the hero animation.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Lighthouse mobile Performance ≥ 90, LCP < 2.5 s.
- [ ] No horizontal scroll and no cut-off buttons at all 5 sizes.
- [ ] Changing a cover's focal point visibly changes the crop on phone and laptop.
- [ ] Reduced motion shows the still hero and no intro.
- [ ] The intro never delays LCP (page content in the HTML underneath) and shows only once per session.
- [ ] `?demo={slug}` shows the demo venue's name in the hero; no `[NAAM]`-style text anywhere.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
