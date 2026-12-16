# P06 — Admin: zakenlijst met Primo-code + melding nieuwe zaak
1. Meld: tabel/kolom van de Primo-code (venues.primo_code), toont AdminPage die al, wie mag AdminPage zien?
2. AdminPage → "Zaken": naam, sector, Primo-code, eigenaar (e-mail), aangemaakt op, pilotstatus; nieuwste eerst. Knoppen "Kopieer code" en "Kopieer kit-commando":
   python3 kit.py venue "<naam>" <CODE> "<kleur>" "<sector>"
   Alleen platform-admin (RLS + UI).
3. Melding nieuwe zaak → mail naar hallo@primoapp.org via Resend (Database Webhook of Edge Function bij insert). Schrijf voorstel + migratie/functie, zet niets live: migratie → MIGRATION READY: <bestand>; Edge Function → meld deploy-commando; Resend-key als Supabase secret, nooit in code/chat.
4. RLS-test: uitbater kan de admin-lijst niet lezen. lint, i18n, build, unit.
Commit "feat(admin): zakenlijst met Primo-code + melding nieuwe zaak (voorstel)". Wacht op "push".
