# Phase 08t — Weekend: "Wat doen we vandaag?"

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.25 (whole section), §16.7.25c (weekendparcours), §16.7.6 (gigs and agenda), §16.7.24 (Spelen frame, Zoek het voorwerp, Een avond uit), the café demo's planner (e2e/demo/cafe.html, Primo-knop → Wat doen we vandaag?) as the reference for layout and behaviour.

## Goal
Someone without a plan on a Saturday morning opens Primo and gets a good day: with a partner, alone, with the kids or with friends, sending them to venues on Primo.

## Build
- Table `activities` and the RLS from §16.7.25 (venue items readable by everyone when active; city items written only by the Primo team role).
- Pure function `planDay(choices, activities, now)` in `src/logic/surfaces.ts` (slots, filters, never-empty fallback, family and solo rules, seeded "Verras me"). Unit tests for every combination of choices.
- Full-screen planner from the customer Primo-knop, same frame as Spelen; buttons per stop link to the venue's own flow (book, games, Zoek het voorwerp, date route, events); Route opens the maps app; .ics export.
- Owner side: "Voor wie" and "Toon in Wat doen we vandaag?" on agenda items, gigs and promotions; they appear in plans at once (emit_venue_event, as every write).
- Admin list for city items (title, kind, who, slots, binnen/buiten, price level, hours, source link).
- Quests as in §16.7.25 (tables, check-in per stop, answer check on the server against `answer_hash`, owner screen Promotie → Quest-vragen, prize to the portal). Demo quests: e2e/demo/cafe.html.
- Weekendparcours as in §16.7.25c: tables `parcours` and `parcours_stops`, cards at the top of the weekend screen, route detail, walking link, *Start met stempels* through the quest engine, admin screen for the Primo team. Start set for Turnhout: seed/parcours_turnhout.json (planning list, NOT an import: only venues that are on Primo may appear).
- i18n namespace `weekend` (nl + en).

## Do not
- Show closed venues, cancelled gigs or items without a date that are not always on.
- Invent activities: every city item has a source link and a person on the Primo team who checked it.
- Add matching or chat between strangers for people on their own.
- Use a weather API before OPEN_CHECKS 39 is settled.

## Done when
- [ ] Every acceptance line of §16.7.25 passes.
- [ ] e2e P1–P3 (tests/games/demo-parcours.spec.ts) pass against the app.
- [ ] e2e S14 passes against the app (TARGET=app) as well as the demo.
- [ ] The wire "owner tags an agenda item → it appears in a plan" is in WIRING.md and checked by `npm run wires:check`.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
