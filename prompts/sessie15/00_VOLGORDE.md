# Volgorde prompts (bijgewerkt 16 dec 2026, avond)

## ✅ Gedaan
P00 voorbereiding · P01 spec · P02 UI-regel (AGENTS.md 44a5c96) · P03 auth-vangnet · P03b /auth/confirm · P04 geboortedatum · P05 delen WhatsApp/QR · P06 admin-zakenlijst · P13 zaakgegevens (migratie 0026) · P13b nazorg · P07a Looks uit de demo (migratie 0027) · P07b klantpagina-structuur · P07c mens achter de zaak + oppervlakken (migratie 0028, e75be68) · P07d foto's + filters (migratie 0029, bf66f9a)

## ⏭️ Vóór de pilots (21 dec)
2a. P07d2 pop art: 4 stijlen (Kleurblokken, Stripverhaal, Poster, Neon) × kleurvarianten (klein)
2b. P07e spotlight & pop-up (DJ, band, optreden, artiestenlinks) + "Ons team" + "Ik ben er"
2c. P07f boodschap per klantniveau + grappige druktemeter-teksten (klein)
3. P14 gastflows zonder login (e-mail verplicht, 90 dagen bewaren)
4. P10 PWA installeren
5. P08 uitbaters-app zoals de demo (Fase A plan → akkoord → Fase B) — als tijd krap: na de pilots

## 📅 Januari
6. P12 juridische pagina's (pas na nalezing Liantis/UNIZO)
7. prompts/25_plekken_licenties.md (plekken + semesterfacturatie, Mollie, Peppol via boekhoudpakket)
8. P11 onderhoud

P07 (UI-kit uit de demo) is grotendeels opgegaan in P07a–d; restpunten nemen we mee in P08.
Tegoed-fraude (§5.11.1) wordt gebouwd samen met fase 22 (aanbod + betalen).

## Vaste regels
- Eén prompt per gesprek (nieuw gesprek, Planning-modus), kleine commits, wachten op "push".
- **Volgorde bij een migratie (B18):** agent merget lokaal in main → "MAIN KLAAR" → Matei `npx supabase migration list --remote` → `npx supabase db push --remote` → opnieuw `migration list` (beide kanten) → pas dan "git push".
- Nooit db push/reset/repair op remote door de agent, nooit `supabase config push`, nooit force-push, nooit sleutels in de chat.
- Docs/prompts die Matei lokaal kopieert, zijn niet zichtbaar in een agent-worktree tot ze gecommit zijn.
