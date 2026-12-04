# Phase 03d — Bedrading: elke actie komt door

Read docs/PRIMO_SPEC.md §0 and §1 first, then docs/WIRING.md completely. Also read docs/DESIGN_STANDARD.md for the dev page. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** docs/WIRING.md (whole), seed/wiring.json, §3 (stack), §16.4.1 (notifications)

## Goal
A change made by the owner (or staff, or a customer) always reaches the other side, in the right place, within the time in docs/WIRING.md, and a broken wire is caught by a test before it ships.

## Build
- Migration: `venue_events` (id, venue_id, entity, entity_id, action, by_user, at); RLS: venue staff read their venue; nobody updates or deletes.
- SQL helper `emit_venue_event(venue_id, entity, entity_id, action)` that inserts the row and sends a Realtime broadcast on channel `venue:{venue_id}`. Every write RPC (now and in later phases) calls it as its last step, inside the same transaction.
- RPC `venue_public_state(venue_id)` returning everything the customer's Nu and Over ons pages need in one answer (empty parts for features not built yet).
- `src/logic/surfaces.ts`: pure functions `reelSlides`, `portalItems`, `popupFor`, `nowTiles`, `orderModes`, `priceLine`, each with unit tests (start with the parts that exist; later phases add to them). The owner's "Bekijk als klant" and the customer app both use them.
- `src/data/realtime.ts`: subscribe to `venue:{id}` for every venue on screen; map entity → query keys exactly as docs/WIRING.md §3; refetch everything on reconnect, on app resume and every 60 s while offline.
- Adopt the ready-made Playwright suite in `e2e/` (read e2e/README.md): keep `tests/support/driver.ts` and the specs, run them with `TARGET=app` against staging. Put every `data-testid` from `e2e/tests/TESTIDS.md` on the element it names as you build each screen. Seed a test venue and two test accounts; add the staging-only endpoint `POST /api/test/expire-checkin`. Tests of phases not built yet stay red or `fixme` with the phase name; `npm run wires:check` must pass.
- Dev page `/dev/wires` (dev and staging only, never in production builds): wire list with last event per entity, "Test op de testzaak" per wire, live Realtime log with the queries it invalidated, and "Vergelijk" (server state next to what the customer screen shows, differences in red).
- CI: run unit tests, `wires:check` and the wire tests of built phases on every push.

## Do not
- Write to tables directly from the app for anything listed in docs/WIRING.md.
- Store reel, portal, pop-up or tile contents in their own tables.
- Send a push from the browser.
- Ship `/dev/wires` in production.

## Done when
- [ ] `npm run wires:check` passes (every wire has a test or a named `test.fixme`).
- [ ] A demo wire (crowd meter, W17) passes end to end: owner drags the meter, customer gauge changes within 10 s; with the customer offline, it changes within 5 s after reconnecting.
- [ ] `/dev/wires` shows the event and the invalidated queries for that test.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with screenshots of /dev/wires
- Files changed and migrations added
- Test results
- Anything you could not do, and why
