# Volgorde prompts (bijgewerkt 17 dec 2026, ochtend)

## ✅ Gedaan
P00 voorbereiding · P01 spec · P02 UI-regel (AGENTS.md 44a5c96) · P03 auth-vangnet · P03b /auth/confirm · P04 geboortedatum · P05 delen WhatsApp/QR · P06 admin-zakenlijst · P13 zaakgegevens (migratie 0026) · P13b nazorg · P07a Looks uit de demo (migratie 0027) · P07b klantpagina-structuur · P07c mens achter de zaak + oppervlakken (migratie 0028, e75be68) · P07d foto's + filters (migratie 0029, bf66f9a)

## ⏭️ Vóór de pilots (21 dec)
1. FIX1 openingsuren vindbaar + vakantie/sluitingsperiodes + korte knoplabels + klantgerichte tagline (+ migratie)
1b. P08 Fase A (plan uitbaters-app = demo ownerHome) — meteen na FIX1; Fase B na P07d2/P07g
2a. P07d2 pop art 4 stijlen × kleuren + drie losse beelden (kop, avatar, uitgelicht) + achtergrondstanden + aparte achtergrondfoto (+ migratie)
2a2. P07g "Over ons" volledig zoals de demo (banner+sticker, intro+CTA, verhaal, galerij, kenmerken, plank)
2b. P07e spotlight & pop-up (DJ, band, optreden, artiestenlinks) + "Ons team" + "Ik ben er"
2c. P07f boodschap per klantniveau + grappige druktemeter-teksten (klein)
3. P14 gastflows zonder login (e-mail verplicht, 90 dagen bewaren)
3b. P15 chat v1 (zonder AI): klant ↔ zaak, weergavenaam, FAQ eerst, chatmodus + chaturen, inbox + e-mail-terugval
4. P10 PWA installeren (+ web-push voor chat)
4b. E2E-FULL deel A + selectie uit D/E (zondag dicht, week vakantie, laatste tafel, uitverkocht) — vóór de pilots; B, C, rest van D/E en F (drukte & schaal) in januari
5. P08 uitbaters-app zoals de demo + Studio zonder keuzestress (Snel klaar, stijlpakketten, potloodjes) — als tijd krap: na de pilots

## 📅 Januari
5c. Concepten voor later: P18 Feest regelen, P19 Uitjes & samen (vanaf ~30–50 zaken)
5e. **P20 Basisvermeldingen & vraag-teller** (B49): OSM-import per gemeente, "Nog niet op Primo" + 👍, claimen/verwijderen, verkoopoverzicht — samen met de Ontdek-weergave (5d); import Turnhout vóór de verkoopronde in de nieuwe stad
5d. **Ontdek-segmenten** (P19 §Ontdek-segmenten, B48): segmentkeuze in Studio (1 + max. 2) mag al mee met P08 Fase B zodat zaken het meteen invullen; de Ontdek-weergave met filters en drempel 3 zaken in januari, samen met Primo-thuis (B44)
5b. P16 Spelen (14 spellen uit de demo in delen van 4, + date-spellen en vragenkaarten) — of vroeger als er tijd is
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
