# Phase 08o — Uitnodiging, "Ik ben er" en veilig bestellen

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.18 (whole section), §5.4.1 (Bestelcode), §16.7.2 (spotlight pop-up), §16.7.3 (pop-up rules), §16.7.12 (levels), §16.4 (quiet hours), §4 (registry column "Vooraf bestellen"), docs/ENGAGEMENT_ENGINE.md (rotating QR token)

## Goal
A customer can say no to an invitation with the X, say "Ik kom", and prove they arrived with "Ik ben er". Ordering in the app only works where it makes sense for the category, and nobody can order from home to cause trouble.

## Build
- Migrations: `venue_presence_codes`, `invite_answers`, `checkins`, `order_trust`, venue setting `ordering` jsonb, `categories.preorder_default` seeded from the csv column "Vooraf bestellen" (Aan (op tijd) → on_timed, Optie (standaard uit) → option_off, Uit → off, n.v.t./— → n/a). RLS on venue_id; members read only their own rows.
- RPCs (SECURITY DEFINER): `answer_invite`, `check_in(venue_code)` and `extend_checkin()` (one tap, no rescan), `check_out`, and extend `create_order` with mode, in-venue session, trust, item-limit and rate-limit checks. Prices and promotions recalculated server-side.
- Scheduled job (every 5 min): close sessions (3 h idle, closing time), mark no-shows and add strikes, release *op tijd* pre-orders to "Maken" at pickup time minus lead time.
- Customer: X on invitation pop-ups records "nee" (toast, no confirm dialog); Ik kom; "Ik ben er" button on the Nu page with the shared scanner from phase 03b, with "Laat je code scannen aan de toog" as the alternative and the states from §16.7.18; in-venue ordering inside a session with optional "Waar zit je?" (or a number list when Tafelnummers is on), session countdown, "Ik ben er nog" button, and the vibrating end-of-window push with actions (Android) / in-app prompt (iOS); pre-order screen only when the venue's mode allows it and the member qualifies (otherwise one plain sentence why).
- Owner: settings screen "Bestellen" (modes, prep trigger, lead time, max items, who may pre-order, session window 2/3/4 h, Tafelnummers gebruiken (default off), ); order queue status pills; agenda counts "komen · aanwezig · nee"; "Nu binnen" list.
- i18n namespace `presence` (nl + en), keys already in i18n/nl.json and en.json.

## Do not
- Use GPS or any background location.
- Add online payment (that is §13 Later).
- Show names of people who declined, or keep a history list of who was inside.
- Ask "Weet je het zeker?" when someone taps X.
- Switch pre-ordering on by default for café, bar, sportcafé or other drinks venues.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] Every acceptance line of §16.7.18 passes, including the direct-RPC refusals.
- [ ] X on a pop-up → no pop-up for that item after reload and on a second device of the same member.
- [ ] Check-in by scanning the printed Primo-code works on an older Android and on iPhone Safari in under 3 s; "Ik ben er nog" extends the session without scanning.
- [ ] No table QR codes exist anywhere; a café with Tafelnummers off can take an in-venue order with "Waar zit je?" only.
- [ ] A new café gets pre-ordering off; a new frituur gets it on with prep trigger *op tijd*.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
