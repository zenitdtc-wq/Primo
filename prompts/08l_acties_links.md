# Phase 08l — Knoppen en links (interactive reel/pop-ups/portals, external links, off-site events)

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.13, §5.2–§5.4 (booking, capacity, shop), §16.5 (waitlist), §16.7.2, §16.7.11, §16.7.12, §16.4.1, §11.1 (maps), §17.2 (no third-party requests before a tap)

## Goal
Every reel slide, pop-up, portal, spotlight and event can lead straight to a booking, order or route inside Primo, or safely to a website, YouTube, Spotify or Instagram.

## Build
- Tables `actions`, `links`, `events` with RLS; shared `ActionButton` and `LinkList` components used by reel, pop-up, portal, spotlight and event detail windows.
- In-app actions: book a capacity session with live spots and waitlist (child first name + age for kids' sessions, safety line), appointment with service pre-selected, order with product in basket, going + .ics, route, call/WhatsApp, apply/reply.
- Link recognition and previews (YouTube still + click-to-load youtube-nocookie player; Spotify click-to-load; others open externally); "Je gaat naar …" sheet; https only; shortener expansion/refusal; daily link check with dead-link flag to owner; report link.
- Off-site events: location "Elders" with address, organiser, ticket URL; "Elders · {town}" sticker everywhere the event appears.
- Owner editor: main action dropdown (only offered actions) + up to 4 links with live preview.
- i18n namespace `actions` (nl + en).

## Do not
- Load any YouTube, Spotify, Instagram or other third-party resource before the customer taps.
- Show a link without its domain, or allow http links.
- Track customers on external sites.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Acceptance list of §16.7.13 passes.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
