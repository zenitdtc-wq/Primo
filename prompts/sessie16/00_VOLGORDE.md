# Sessie 16 — volgorde

Stand 24 dec: Turnstile (0039) live, P15 chat (0038) live.

1. **P21** — straat-achtergrond voorpagina (video, sluier "Midden", "Scherp") + Pro-thema (glas, appelblauwzeegroen, licht/donker) voor Studio, `/zaak`, `/me` en inloggen; Speels (huidige teal) blijft kiesbaar + tekstfix kaart "Rechtstreeks" (B51). Geen migratie. Referentie: `ref/pro_look_*.html`.
2. **P22** — optionele modules per zaak met standaard per sector: Vandaag-deal met aftelklok, Deze week, Recept/Tip. Start pas na push van P21.
3. **P23** — zaak verwijderen (zacht, 30 dagen herstel, purge-job, facturen bewaard). Start pas na push van P22.
4. Daarna: P08 B2 (Snel klaar-wizard; zet ook de module-standaard per sector), facturatie na antwoord boekhouder, E2E-opruiming.

## Besluiten (B51–B53)
- **B51** Geen per-product-targeting beloven. Acties gaan naar alle volgers binnen de pushregels. Gerichte acties ("enkel wie kerstbrood bestelde") = mogelijk later, na facturatie.
- **B52** Achtergrond voorpagina = eigen AI-gegenereerde straatloop (Kling), statische camera, mensen op de rug, ⅓ snelheid. Studio gebruikt enkel de stilstaande poster. Watermerkvrije export staat in de repo.
- **B54** Twee thema's voor Primo-chrome: Pro (glas, appelblauwzeegroen, standaard) en Speels (huidige teal cartoon). Klantpagina's volgen altijd de Look van de zaak.
- **B55** Zaak verwijderen = zacht met 30 dagen herstel; facturatie blijft 7 jaar bewaard.
- **B53** Modules zijn optioneel per zaak; uit = onzichtbaar. Standaard per sector één keer gezet, nooit overschreven.

## Vaste regels
Eén prompt per gesprek (nieuw gesprek, Planning-modus). **Agent pusht nooit zelf** (geen git push, geen db push). B18-volgorde bij migraties. Nooit sleutels in de chat. Docs/prompts zijn pas zichtbaar in een agent-worktree nadat ze gecommit zijn.
