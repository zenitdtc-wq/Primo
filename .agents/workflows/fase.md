---
description: Build one Primo phase from prompts/ (usage: /fase 03b)
---
1. Read AGENTS.md, then prompts/ for the phase number the user gave, then every spec section that prompt names.
2. Write a plan: files, migrations, RLS policies, i18n keys, data-testids, tests. Stop and wait for approval.
3. Implement only that phase.
4. Run `npm run typecheck`, `npm run lint`, and in e2e/: `npm run wires:check` and `npm run test:wires:app`. Fix failures inside this phase only.
5. Report: what changed, real test output, what is left open. Suggest the commit message; do not start the next phase.
