# Phase 19 — SEO

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §12

## Goal
Make every public page indexable and well described.

## Build
- Prerender the routes in §12 on Cloudflare Pages.
- Titles, meta descriptions, canonical URLs, JSON-LD per §12.
- Auto sitemap.xml and robots.txt.

## Do not
- Change page content or layout.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Fetching a venue page without JavaScript shows its name, address and offerings in the HTML.
- [ ] sitemap.xml lists all published venues, sectors, moments and open launches.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
