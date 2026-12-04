# Phase 02 — Categorieregister

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §4, §9 (excluded categories, massage wording), §10 (registry editor, waitlists, suggestions), §11

## Goal
Load the 121 categories and 6 business types, let any business pick from the full list, and capture demand for types that are not built yet.

## Build
- Tables business_types, categories, category_waitlist, venue_suggestions with RLS.
- Seed script reading seed/categories.csv with the Type-text mapping from §4 (business_type + extra_capabilities).
- venues.category_id replaces free-text category; migrate existing demo venues.
- Signup: searchable category picker grouped by group_nl; live type → normal onboarding prefilled from the category; coming_soon/later → waitlist form; excluded → refusal message.
- Landing filters show only categories with ≥1 published venue; 'Tip een zaak' form on landing and on empty results.
- /sectoren and /sectoren/{slug} pages with pitch_nl, status and CTA.
- Admin: registry editor, waitlist counts per category sorted desc, suggestions list.

## Do not
- Build any business type behaviour yet.
- Hard-code category names in components.

## Done when
- [ ] All 121 rows imported; excluded categories not selectable.
- [ ] Signing up as 'Sauna' shows the waitlist form and stores a row.
- [ ] Category filter hides empty categories.
- [ ] Admin shows waitlist counts.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
