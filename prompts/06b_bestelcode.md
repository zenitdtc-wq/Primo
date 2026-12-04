# Phase 06b — Bestelcode (scan-to-order)

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §5.4, §5.4.1, §5.1 (horeca order queue), §16 (engine commands), docs/ENGAGEMENT_ENGINE.md (commands, rotating QR token)

## Goal
A customer shows one QR code at the counter and the venue sees the full order instantly; optionally the order is prepared before the customer arrives.

## Build
- "Toog zonder internet" (§5.4.1): offline detection on the scan screen, accept on the 4 digits with the order shown on the customer's cached screen, a local queue that syncs when online, and a "Te controleren" list for codes refused on sync.
- Table `order_codes` with RLS; RPCs `create_order_code(basket_id, arrive_at?)` and `claim_order_code(token | short_code)` (SECURITY DEFINER, idempotent on token, checks venue, expiry, slot cap, pause).
- Customer: "Toon bestelcode" screen — large QR, 4-digit code, countdown, "Ik kom om …" picker (only if preorder enabled and slot free).
- Venue: "Scan" screen using the shared scanner from phase 03b (§16.7.19), "Code intikken" fallback, ticket view with Accepteren / Aanpassen / Weigeren, price-change banner, 18+ flag.
- Venue settings: preorder on/off, lead time, max per 15 min, "Pauze" button.
- On accept: order enters the existing queue; emit engine command `order.completed` on pickup for the stamp.
- i18n keys in namespace `orderCode` (nl + en).

## Do not
- Put order contents in the QR.
- Add online payment.
- Keep a realtime connection open on the customer side; use push for "klaar".

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Scan → ticket in under 2 seconds on a mid-range phone.
- [ ] Expired, reused and other-venue codes are refused with clear messages.
- [ ] Double scan creates one order.
- [ ] Slot cap and pause hold when called directly via the RPC.
- [ ] Tested on an older Android and on iPhone Safari.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
