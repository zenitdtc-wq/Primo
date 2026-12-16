# P00 — Voorbereiding sessie (opruimen en status, alleen lezen + veilig verplaatsen)
Doel: vóór de sessie van vandaag weten in welke staat de repo, de branches, de worktrees en de migraties zijn. NIETS verwijderen, mergen, pushen of migreren zonder mijn uitdrukkelijk "akkoord".

## Stap 1 — Pakket uit de repo halen (veilig, mag je doen)
- Als `prompts/primo-antigravity-pack-15dec/` of `prompts/primo-build/` bestaat: verplaats die map naar `C:\Users\m_mih\Downloads\` (niet verwijderen). Controleer daarna dat ze niet meer in `git status` staat.
- Voeg aan `.gitignore` toe (aparte regel, toon diff): `prompts/primo-*/` zodat een pakket nooit per ongeluk gecommit wordt.

## Stap 2 — Status rapporteren (alleen lezen)
Voer uit en vat samen in tabellen (geen ruwe dumps):
1. `git status`, `git log --oneline -5` op main, `git fetch --prune` en of main gelijk loopt met origin/main.
2. `git worktree list` — welke worktrees bestaan, op welke branch, met of zonder niet-gecommit werk (`git -C <pad> status --short`).
3. `git branch --merged main` en `git branch --no-merged main`.
4. Per **niet-gemergede** branch: aantal commits voor op main (`git log main..<branch> --oneline`), gewijzigde bestanden (`git diff main...<branch> --stat`), en in één zin wat het doet. Zeker voor: `fix/05d-owner-home`, `missing_profiles_backfill_migration`, `fix/profiles-orphans`.
5. Migraties: lijst `supabase/migrations/` op main én op elke niet-gemergede branch; vergelijk met de remote via `npx supabase migration list --remote` (alleen lezen). Rapporteer: welke migraties lokaal bestaan maar niet op remote staan, op welke branch, en wat ze doen. Voor `202612150025*cleanup_duplicate_test_venues*`: toon de SQL en welke rijen ze zou raken (alleen een SELECT-voorstel tonen, NIET uitvoeren).
6. Untracked bestanden in de repo: welke zijn oude prompt-kopieën (00_bundel_*, 05c_*, 05d_*, prompts/files/, 04a_*)? Voorstel: verplaatsen naar `prompts/archief/` of negeren.
7. Basislijn op main: `npm ci`, `npm run lint`, `npm run i18n:check`, `npm run build`, `npx vitest run src/` — groen of niet?

## Stap 3 — Voorstel (nog niet uitvoeren)
Geef per item een aanbeveling met reden:
| Item | Voorstel (mergen / parkeren / opruimen / migratie pushen door Matei) | Risico |
- Branches die volledig in main zitten: voorstel om lokale branch + worktree op te ruimen (`git worktree remove <pad>` alleen als er geen niet-gecommit werk is, nooit `--force`; daarna `git branch -d <branch>`, nooit `-D`).
- `fix/05d-owner-home`: overlapt met de geplande uitbaters-app (prompts/sessie15/P07/P08, demo = visuele bron van waarheid). Zeg of het mergen nu verstandig is of dat we het parkeren.
- Migraties: zeg welke Matei zelf moet pushen met `npx supabase db push --remote`, in welke volgorde, en of er afhankelijkheden zijn.

## Regels
- Geen `git push`, geen merge, geen `branch -D`, geen `worktree remove --force`, geen `git reset --hard`, geen `git clean`.
- Geen `supabase db push`, `migration repair`, `db reset` op remote. `migration list --remote` is toegelaten (alleen lezen).
- Geen sleutels of wachtwoorden lezen of tonen; `.env*` niet openen.
- Eindig met: "Klaar voor akkoord" en wacht.
