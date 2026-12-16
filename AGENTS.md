# Primo: rules for the agent (read every session)

Primo is a multi-tenant app for local businesses in Turnhout, run by OnePigeon (owner: Matei).
Customers use it without installing anything; venues manage everything from the Primo-knop.

## Sources of truth (read before you change anything)
- @docs/PRIMO_SPEC.md: the only spec. If code and spec disagree, the spec wins; if the spec is unclear, STOP and ask.
- @docs/STACK_DECISIONS.md: fixed choices. Do not swap libraries or services.
- @docs/WIRING.md and seed/wiring.json: every owner action must reach the customer (and back) within the stated time.
- docs/DESIGN_STANDARD.md and design/looks/: Looks, tokens, references. Never plain on plain.
- i18n/nl.json + i18n/en.json: every visible text. No hard-coded strings.
- docs/OPEN_CHECKS.md: legal/price items still open. Do not invent answers for them.

## Stack
React + Vite + TypeScript (strict) · Supabase (Postgres, RLS on every table, RPCs for writes) · Cloudflare Workers (static assets, wrangler.jsonc) · FormatJS · Playwright.
Absolute Vite aliases (`@/…`), no magic plugins. GitHub is the only source. Migrations: the agent says MIGRATION READY: <file>; Matei pushes them himself with `npx supabase db push --remote`.

## How we work
1. One phase at a time, from prompts/NN_*.md, in the order of README.md. Never start the next phase on your own.
2. Plan first (Planning mode): list files you will touch, migrations, RLS policies, i18n keys, testids. Wait for "go".
3. Smallest change that satisfies "Done when". No refactors outside the phase.
4. Every interactive element gets the `data-testid` from e2e/tests/TESTIDS.md.
5. Finish with: `npm run typecheck`, `npm run lint`, `cd e2e && npm run wires:check && npm run test:wires:app`. Paste the real output. Never say a test passed if you did not run it.
6. End each phase with a short report: what changed, what you did NOT do, open questions.
- Follow the phase order of README.md. Never start a phase whose earlier phases are not merged into main, unless Matei explicitly says so.
- Before saying MIGRATION READY, always run `npx supabase db reset` locally (fresh 0001→latest).
- Migraties worden NOOIT via GitHub Actions of door de agent gepusht. De agent meldt MIGRATION READY: <bestand>; Matei pusht zelf.
- Na Matei's 'push': eerst git fetch en main bijwerken, dan de branch mergen in main, alle checks opnieuw op de gemergede main, pas bij groen pushen. Bij conflict: stop en meld. Nooit --force.
- Nooit `supabase config push`. Auth-instellingen (Site URL, redirect URLs, SMTP, e-mailsjablonen) beheert Matei in het Supabase-dashboard.
- Lokaal inloggen: gebruik de code uit de mail (de knop in de mail wijst naar primoapp.org).
- Na een afgeronde taak: eigen worktree opruimen met `git worktree remove <pad>` (zonder --force).

## Hard rules
- No fake data presented as real. Demo content is always labelled "Voorbeeld".
- Security: RLS deny-by-default; owner actions that touch customer data need aal2 (2FA). No service-role key in the frontend.
- Never commit secrets (.env, keys). Never put bank details (IBAN) in code, seeds or public pages.
- No third-party images, fonts or brand assets without a licence. No copyrighted characters.
- QR codes: always black on white with quiet zone; URLs exactly as in the spec (`primoapp.org/q/{code}` etc.).
- Dutch (nl-BE) is the default language; English must stay in parity.

## UI-regel (15 dec 2026)
De verkoopdemo public/demo/index.html is de visuele bron van waarheid voor de klant- én uitbaterskant.
Elk scherm dat een uitbater of klant ziet, moet er zo uitzien en zo aanvoelen: zelfde kaarten (dikke rand, verschoven schaduw), tegels, PRIMO-menu, Looks, animaties en toon van de teksten.
Bij elke UI-taak lever je screenshots naast elkaar (390px): demo-scherm ↔ jouw scherm. Zonder die vergelijking is de taak niet af.
Een "zakelijk beheerpaneel"-stijl (grijze tabellen, chip-rijen, standaard formulieren) is niet toegelaten voor uitbaters, behalve in /admin.
