# P08 — Primo-app voor de uitbater (/zaak/:slug) zoals de demo
Doel: naast de Studio komt een mobiele Primo-app voor de uitbater op /zaak/:slug, die eruitziet en werkt als de uitbaterskant van public/demo/index.html. Studio (/studio/:slug) blijft voor instellingen; de app linkt ernaar voor alles wat "instellen" is. Eén codebase, één login, dezelfde data en RLS. Installeerbaar (P10). Na login op gsm standaard naar /zaak/:slug.

FASE A — PLAN (geen code, Plan mode):
1. Inventaris demo-uitbaterskant: header, startscherm-tegels, PRIMO-menu (Uitstraling, Promotie, Organisatie, Overzicht) en alle rijen, "Bekijk als klant", Look-toepassing, acties die live verschijnen bij de klant (reel + portaal).
2. Mappingtabel: demo-element → hoort in app of Studio → bestaande route/component → status (bestaat/deels/ontbreekt) → databron.
3. Elementen zonder echte data (drukte-meter, "47 klanten in je cirkel"): verbergen tot de functie bestaat. Niets verzinnen.
4. Volgorde in kleine commits; migraties enkel als apart voorstel (MIGRATION READY).
Wacht op akkoord.

FASE B — BOUW (na akkoord en na P07), achter flag ?zaak=v2:
- Startscherm met echte tegels, PRIMO-menu-lade met demo-labels, elke rij → bestaande pagina of Studio.
- Look van de zaak geldt ook hier. Cartoon enkel als de zaak die Look kiest.
- ≥1024px: secties als zijbalk, geen dubbele chip-rij (lost ook Studio-dubbele navigatie op).
- Studio-fixes mee: losse "PRIMO."-chip verklaren/verwijderen; label "Standaard" boven de Look-kaarten leesbaar (contrast ≥ 4.5:1).
- i18n nl-BE + en, geen hardgecodeerde demo-namen. Playwright-screenshots 390/1440 naast de demo. RLS ongewijzigd.
Kleine commits, telkens wachten op "push". Geen db push/reset/repair, geen force-push, public/demo niet wijzigen.
