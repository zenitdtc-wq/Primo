# Phase 22 — Aanbod uit sjablonen + Betalen (Afrekenen ter plaatse) + Tegoed

Read docs/PRIMO_SPEC.md §0, §1, §3.2, §5.0, **§5.8**, **§5.9**, **§5.11**, §5.5, §5.6 and seed/category_templates.json. Build after the first venues are live (owner decides when).

## Goal
Every venue has a finished offer from a category template, the customer requests from the venue's own offer, and the venue gets paid as close to the moment as possible: prepay, deposit, or **Afrekenen** on the spot (QR, link, Tap to Pay handoff).

## Build
- Import seed/category_templates.json into `categories.default_services` / `extra_fields_schema` (script with `--check`, like seed-categories); `services.template_key`.
- Onboarding step "Wat bied je aan?" + owner offer editor (tick, price, duration, rename, add, reorder, hide).
- Customer request flow per business type with merged questions, photos, "Iets anders".
- Urgent mode "Nu nodig" (§5.8): price before confirm, accept + ETA, statuses, response timeout, "Nu beschikbaar" toggle.
- Payments (§5.9): Mollie Connect for Platforms onboarding (OAuth) per venue; `payment_accounts`, `payments`, `payment_requests` with RLS; Edge Functions for create-payment and the webhook (idempotent, signature/ID re-fetch); prepay, deposit, deposit_on_accept, after_job_link; **Afrekenen** screen with QR + link + Tap to Pay handoff + cash/transfer fallback; live "Betaald ✓"; receipts; refunds by the venue; monthly CSV export.
- Tegoed (§5.11): wallet_entries ledger + balances view + settings, top-up with bonus, 60 s single-use spend QR, spend RPC with row lock, refunds, day overview + CSV, /me history.
- Test mode only (Mollie test keys) until Matei switches a venue to live.

## Do not
- Hold customer money in a Primo account, or route funds between venues.
- Store card data, or trust payment status from the browser.
- Make online payment mandatory for any venue or service.
- Generate the venue's invoices for its work.

## Done when
- [ ] All acceptance tests of §5.8 and §5.9 pass (test mode).
- [ ] A new kapper venue has 4 starter services after onboarding and can change price and name of each.
- [ ] Slotenmaker demo: "Nu nodig" → accept with ETA → Afrekenen → QR paid in Mollie test mode → Betaald ✓ on the owner's screen; deposit and cash fallbacks work.
- [ ] All acceptance tests of §5.11 pass (incl. the double-scan race and the 1 000-entry ledger check).
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test; new wires added for request → owner, accept/ETA → customer, paid → owner + customer.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots of: offer editor, request form, Nu nodig, Afrekenen, Betaald ✓.
