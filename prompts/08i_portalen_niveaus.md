# Phase 08i — Portalen en klantniveau (docked venue messages and level badge)

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §16.7.12, §16.7.3 (pop-ups, skins, fair play), §16.7.11 (reel), §16.1 (stamps, members), §16.3 (broadcasts), §9 (age rules)

## Goal
Under the reel, customers see the venue's current message in a docked game-style card with their own level medal; owners write these messages and set up levels.

## Build
- `Portal` component under the reel: one message at a time by priority, "1/n" + arrows, no auto-advance, skin styling, fitted text; closed pop-ups live on in the portal until they end.
- Owner editor (Primo-knop → Promotie → Portalen): kinds incl. Bericht van de zaak, audience (all/members/min level), start/end, max 3 active, live preview; fair-play guards reused from 08d.
- `LevelBadge` (5 medal SVGs, progress ring) in the portal corner; level ladder full page; `member_levels` settings (names, thresholds, perks) with defaults per style; `member_level` computation (max 1 visit per day); one-time level-up pop-up; age rule for alcohol perks.
- Vacature and Oproep kinds: `job_postings`, `job_applications`, `call_responses`; apply/reply forms in the detail window (CV PDF via media pipeline, consent); owner inboxes Personeel → Sollicitaties and Promotie → Oproepen with statuses and email reply; discriminating-wording check in the editor; 6-month auto-delete job.
- Toonbank zone at the end of the customer and owner home content for the 3D motifs (§16.7.10).
- Tables `portal_messages`, `member_levels`, `level_ups` with RLS.
- i18n namespaces `portal` and `levels` (nl + en).

## Do not
- Show applications to staff roles or other venues, or keep them longer than 6 months after closing.
- Auto-advance the portal or let it cover the screen.
- Show levels publicly or share them between venues.
- Show levels or playful portals for sober-tone venues.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] A closed pop-up reappears in the portal until its end time.
- [ ] A level-gated message is hidden below the level.
- [ ] A new stamp updates badge and progress; level-up pop-up shows once.
- [ ] No alcohol perk for members under 18.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
