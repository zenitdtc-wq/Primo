# Phase 23 — Team-rollen, push voor personeel, Ritten (taxi)

Read docs/PRIMO_SPEC.md §0, §1, §3.8 (roles + notifications), §5.0, §5.8, §5.9, **§5.10**, seed/category_templates.json (base `Rit`, taxi, ceremonieel-vervoer). Taxi stays coming_soon in production until OPEN_CHECKS "tussenpersoon" is cleared; build and test on staging.

## Build
- Roles owner|manager|staff|viewer with `positions[]` and `on_duty`; RLS and RPC checks per role (new migration). Menu filtered by role. Staff invite by e-mail or single-use QR (24 h).
- Web push for staff/owners: subscribe in the installed PWA, sound + vibration for new requests, ack tracking, owner alert after the response time. iPhone guidance screen "Zet Primo op je beginscherm" when push is not possible.
- Ritten (§5.10): request flow (ahead + "Nu een rit"), price estimate, dispatch modes a/b/c, statuses, driver screen, dispatcher board, airport price list, flight number, Afrekenen into the venue account.
- Licence number required for regulated categories; driver pass expiry date with reminder 30 days before.

## Do not
- Live map tracking, SMS, ride-sharing between venues, payments to drivers personally.
- Show taxi as live in production before the legal check.

## Done when
- [ ] All acceptance tests of §5.10 and the role rules of §3.8 pass (incl. "staff cannot open customer card/exports/settings", "deactivated staff loses access on the next request").
- [ ] A push to an on-duty driver arrives on an installed Android PWA; the first-accept race is decided server-side (one winner, idempotent).
- [ ] Wires added and passing: request → driver(s), accept/ETA → customer, status steps → customer, paid → owner.

## Report when done
- Phone screenshots: driver screen, dispatcher board, customer ride status, invite QR.
