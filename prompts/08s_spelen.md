# Phase 08s — Spelen (games at the table and for a date)

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.24 (whole section), docs/GAMES.md (whole), seed/date_cards.json, §16.7.18 (check-in), §16.7.3 (skins), the café demo's Spelen screen (e2e/demo/cafe.html, PRIMO-knop → Spelen) as the reference for look and feel

## Goal
Friends and couples in a venue can play short, funny games together and talk with the date cards, in the venue's own look, without alcohol or stakes.

## Build
- Tegen een gast (GAMES.md §2a): *Tegen wie?* voor Willem Tell, Viltjes-Pong en Wie trekt eerst?, NPC-gedrag per niveau, einde met Revanche; de uitbater als moeilijkste tegenstander (§16.7.24b). Spellen openen op een gsm over het hele zichtbare scherm (§2a).
- Full-screen Spelen view from the customer Primo-knop (tabs Met vrienden / Voor een date), locked to checked-in customers as in §16.7.24.
- Shared `TableCanvas` (split screen, far half rotated 180°, multi-touch, keyboard fallback for desktop testing, devicePixelRatio, pause on tab hide).
- Games: Viltjes-Pong, Wie trekt eerst?, Willem Tell, each a lazy-loaded module ≤ 100 KB; Strafrad with the alcohol filter; Date-kaarten from seed/date_cards.json (nl + en).
- Owner screen Promotie → Spelen (games on/off, weekly non-alcoholic prize, counts, which photo is the game backdrop).
- Toogdarts (computer opponents and pass-and-play), Viltjestoren, and Leugendetector as a table game, as in the demo.
- Spelregels pop-up per game (? in the header, link under each card), texts as in the demo.
- The three date games on two phones (Date-kaarten samen with own questions, Zelfde golflengte, Hoe goed ken je mij?) as table games for exactly 2 players; names required at every table.
- Speel samen aan tafel exactly as §16.7.24 describes: Realtime channel per table, host-authoritative state, hands on a per-player channel, join RPC that checks the check-in, the demo's lobby and screens as reference. The demo players are a demo tool only.
- Shared `GamePop` component (pop-up for big moments, as in the demo) and the flat-3D drawing helpers (`ball`, `shade`), used by every game.
- Trakteer de Gremlin with the Gremmie mascot (SVG + CSS animation as in the demo; Blender sprite sheet later), Zoek het voorwerp (owner editor + customer hunt, server-side code-word check, table `venue_hunts`, rate-limited `hunt_attempts`), Primo Casanova (content from the demo, nl + en), Een avond uit (route from real Primo venues open that day, stamps per check-in), IJsblokjes in de menigte and De lastige klant with the shared cut-out-people renderer (also reachable from the owner's Overzicht → Pauze).
- Art: placeholder vector shapes now; sprite sheets from Blender later (docs/GAMES.md §5), same sizes so they drop in.
- i18n namespace `games` (nl + en), keys already in i18n/nl.json and en.json.

## Do not
- Put alcohol in any forfeit, prize or challenge, or let players buy anything.
- Embed third-party games or ads.
- Store player names, forfeits or answers on the server.
- Use real alcoholic drink names in Trakteer de Gremlin (OPEN_CHECKS 38), or add pick-up tricks, matching or chat between strangers to Casanova.
- Use characters or outfits from existing cartoons or games; only Primo's own figures (knipselpoppetjes, Gremmie, Fons).
- Build table-vs-table, friends or WebRTC in this phase (docs/GAMES.md §3b–3c are proposals); only Speel samen aan tafel.

## Done when
- [ ] Every acceptance line of §16.7.24 passes, tested with the phone flat on a table by two people.
- [ ] 60 fps on a mid-range Android in all three games; each game module ≤ 100 KB.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
