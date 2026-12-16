# P11 — Onderhoud (later, aparte kleine commits)
1. npm audit: toon de 3 kwetsbaarheden (2 critical) met pad; los op ZONDER --force; meld wat alleen dev-tools raakt.
2. Code-splitting: dist/assets/index-*.js (888 KB) opsplitsen met lazy routes; doel < 400 KB initieel.
3. backup-nightly.yml: postgresql-client-15 → 17 (Supabase draait Postgres 17). Secrets niet aanraken.
4. Bewaart de app ?via= (bron)? Meld waar; zo niet, voorstel zonder cookies (telling per code + bron).
Telkens: lint, build, tests, wacht op "push".
