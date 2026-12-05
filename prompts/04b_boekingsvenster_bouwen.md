# Phase 04 add-on — Build the booking window (all kinds) + "Kies een datum"

Work on branch `phase_four_plan`. Build ONLY what is below, on top of the Phase 04 work already committed.

## 0. Checks first (stop and report if one fails)
1. `Select-String -Path docs/PRIMO_SPEC.md -Pattern "venue_booking_windows"` must find the §5.0 line.
2. `npx supabase migration list`: 0001–0008 must be on Remote. Never run db push, migration repair or any remote write.
3. Re-read docs/PRIMO_SPEC.md §5.0 and build from its current text. There is NO separate "group window": groups are one booking kind with its own override.

## 1. Plan
List the new migration, tables/functions, RLS, i18n keys, data-testids, components, tests.

## 2. Build
Database (one NEW migration; never edit 0001–0011):
- `venue_booking_windows` (id, venue_id, kind nullable = venue default, max_days_ahead int check in (14,30,90,180,365), min_lead_minutes int >= 0, unique(venue_id, kind)). RLS deny-by-default; read for anyone who can see the venue booking page; write only via is_venue_editor(), with audit_log.
- `booking_window_for(venue_id, kind)` → (max_days_ahead, min_lead_minutes): kind override, else venue default, else spec default: tafel 30, groep/feest 365, evenement 180, afspraak 60, sessie 90, aan huis 90, huren 180, meerdaags 365, offerte-bezoek 60, modelplek 60.
- `available_slots()` refuses slots before now + min_lead and after today + max_days_ahead (Europe/Brussels).
- RPC `day_availability(venue_id, kind, from, to)` → one row per day: date, status (closed|full|busy|plenty|outside_window). Max range 42 days; one call per visible month.
- `create_booking()` re-checks the window and raises OUTSIDE_BOOKING_WINDOW (mapped to an i18n error).
Owner, Reserveren instellen: venue default window + minimum lead time; "Per soort aanpassen" override per offered kind, showing the default when unset.
Customer, every kind: 14-day strip stays; "Kies een datum" after the strip when window > 14 → month calendar (Monday first, nl-BE, arrows limited to the window, dots from day_availability, closed/full/outside-window disabled, weekend chips "Za 27 dec"); picking a day returns to the slot list; huren and meerdaags pick start + end date.
i18n: all new texts in nl.json and en.json, parity green.

## 3. Tests
- Unit: booking_window_for fallback order; lead time; DST edges (last Sunday of March/October).
- Integration (live, skipped without .env.test): tafel = 90 → book last Saturday of month +2; day 91 refused with OUTSIDE_BOOKING_WINDOW; non-editor cannot write venue_booking_windows.
- Component: month view disables out-of-window days and loads a month with exactly ONE day_availability call.
- The month-view Done-when line in prompts/04_horeca_afspraak.md passes.

## 4. Finish
Paste real output of: npm run typecheck, npm run lint, npm run i18n:check, npm test, npm run build, cd e2e && npm run wires:check.
Commit: `feat(phase-04): booking window per kind (14–365 days) + "Kies een datum" month view`
No PR, no merge, no db push: say "MIGRATION READY: <names>" and wait.
