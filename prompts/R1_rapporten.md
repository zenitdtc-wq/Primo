# Phase R1 — Rapporten: PDF and CSV reports (after 08b)

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** docs/STACK_DECISIONS.md, §17.6 (insights), §17.6.1 (reports), §3.8 (owner aal2), §14 (Look tokens), §15 (nl-BE formatting), docs/DEPLOY.md

## Goal
Every venue can download its own data as a tidy A4 PDF with charts and as CSV, and can opt in to a monthly report by email.

## Build
- **Step A — Data:** SQL views/RPCs per report section (aggregates only), reusing the §17.6 dashboard queries so numbers match exactly; period parameters.
- **Step B — Report page:** route `/report/:venueId` with `period` or `from`/`to`, A4 print CSS, ECharts in SVG mode (line, bar, pie/donut, heatmap, stacked bar, funnel, candlestick only for price-tracking categories), KPI tiles, sections hidden when empty, footer with venue, period, generated time and "Gemaakt met Primo · een product van OnePigeon". Access only with a short-lived signed token.
- **Step C — PDF + CSV:** Cloudflare Worker with Browser Rendering → `page.pdf({format:'A4', printBackground:true})` → R2 (30 days) → signed download URL. CSV per section (UTF-8 BOM, `;`, comma decimals).
- **Step D — Dashboard + email:** "Download PDF" and "Download CSV" for owners (aal2); monthly email opt-in on the 1st via a queue spread over the day; i18n namespace `report` (nl + en).

## Do not
- Put customer names, emails or phone numbers in any PDF.
- Draw PDFs by hand with a PDF library.
- Show a candlestick for categories without price data.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] PDF numbers equal the dashboard numbers for the same period (snapshot test).
- [ ] Automated check finds no personal data in generated PDFs.
- [ ] CSV opens correctly in Excel (nl-BE).
- [ ] Report route refuses requests without a valid signed token.
- [ ] Monthly email arrives for an opted-in test venue.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
