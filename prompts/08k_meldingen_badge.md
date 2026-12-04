# Phase 08k — Meldingen-inbox, evenementen en teller op het app-icoon

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.4.1, §16.3 (caps, quiet hours), §16.4 (push, PWA), §16.7.2 (spotlight), §16.7.4 (detail windows), §16.7.9 (customer header)

## Goal
Customers and owners see one inbox with an unread counter; new events at followed venues arrive as notifications without spam; the installed app shows the count on its icon where the phone allows it.

## Build
- `notifications`, `notification_prefs`, `event_publications` with RLS; RPC `unread_count()`.
- Bell icon with counter in customer and owner headers; inbox list with unread dots, swipe/mark all read, tap → detail window.
- Event publishing hook (spotlight/gig/workshop/market) → inbox items for opted-in members; push rules: max 1 per venue per day, bundled daily push at the chosen time (default 18:00), quiet hours, weekly cap; per-venue/per-type switches and "Stil voor deze zaak".
- Badging: `setAppBadge(unread)` / `clearAppBadge()` from the page and the service worker (on push and on read), feature-detected; Android relies on the system dot.
- i18n namespace `notifications` (nl + en).

## Do not
- Send more than one event push per venue per day or any push in quiet hours.
- Keep a separate badge counter that can drift from the inbox.
- Fail when the Badging API is missing.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Acceptance list of §16.4.1 passes on iPhone (Home-Screen app), Android (installed PWA) and desktop Chrome.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
