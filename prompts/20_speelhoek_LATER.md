# Phase 20 — Speelhoek (LATER: only after the first paying venues)

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §13.1, §4 (registry columns Speltype, Skin, Spel 18+), §14 (Look tokens), §16 (stamps, push rules), §9 (alcohol), docs/OPEN_CHECKS.md (prize games, alcohol advertising)

## Goal
One small game engine with four game types, skinned per category, that a venue can switch on as a free, skill-based extra.

## Build
- Registry: import Speltype, Skin, Spel 18+ into `categories` (game_type, game_skin, game_adult).
- Lazy-loaded canvas module with `gooien`, `vangen`, `timing`, `stapelen`; skins as vector drawings using the venue's Look tokens; reduced-motion fallback.
- Start with 4 skins only: darts, croissants, vissen, burgertoren. Other skins follow the same file pattern.
- Venue settings: on/off, weekly prize text, contest rules, stamp on/off.
- Signed round token + server check of round duration on score submit; weekly leaderboard; pruning job (8 weeks).
- 18+ gate for game_adult categories.
- i18n namespace `games` (nl + en).

## Do not
- Add chance-based prizes, paid items, streaks or game push notifications.
- Use real brands, product labels or existing characters in any drawing.
- Load game code on any page except the game screen.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] 4 skins playable at ~60 fps on a mid-range Android.
- [ ] Each game ≤ 100 KB, loaded only on the game screen.
- [ ] 18+ gate holds when the game URL is opened directly.
- [ ] Impossible scores (too fast) rejected server-side.
- [ ] Venue switch off hides every entry point.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
