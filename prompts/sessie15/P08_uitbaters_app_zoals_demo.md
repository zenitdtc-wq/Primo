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

## Aanvulling 17 dec — Studio zonder keuzestress
Er zijn intussen veel opties (Looks, matglas, achtergrondstanden, aparte achtergrondfoto, kopfoto, avatar, uitgelicht beeld, pop-art stijlen × kleuren, motieven, verhaal, kenmerken, galerij, uren, vakantie, spotlight, team, niveaus, druktemeter-teksten, chat). Ordening:
1. **"Snel klaar" (eerste gebruik)**: 5 stappen met grote kaarten en goede standaarden per sector — ① Foto's (kopfoto, optioneel achtergrond) ② Stijl ③ Uren & vakantie ④ Over mij ⑤ Eerste actie. Elke stap overslaanbaar; voortgang "3 van 5 klaar".
2. **Stijlpakketten per sector**: één tik zet Look + achtergrondstand + motieven + filter-standaard + kaartoppervlak tegelijk (bv. café: "Gezellig bruin café", "Strakke cocktailbar"; bandencentrale: "Werkplaats" met achtergrond "Herkenbaar"; bakker: "Warme bakkerij"). Nadien alles fijn aan te passen.
3. **Bewerken op de klantpagina zelf** ("Bekijk als klant" → potloodjes): tik op de kopfoto, het verhaal, de uren… en je komt rechtstreeks in het juiste Studio-paneel. Wie niet zoekt in menu's, vindt het toch.
4. **Twee niveaus**: Studio-start toont alleen het dagelijkse (berichten, reservaties, bestellingen, actie plaatsen, druktemeter); "Je zaak inrichten" groepeert alles wat je eenmalig instelt in 4 blokken: *Beelden* · *Stijl* · *Over jullie* · *Praktisch*. Geavanceerde opties achter "Meer opties".
5. **Checklist met score** ("Je pagina is 70% af — voeg een verhaal toe voor +10%"), gekoppeld aan de proefkaart; nooit opdringerig.
6. **Uitleg op de plek zelf**: bij elke optie één zin + mini-voorbeeld (bv. de 3 achtergrondstanden als miniaturen), geen aparte handleiding.
7. Screenshots 390px: Snel klaar (5 stappen), stijlpakketten, potlood-bewerken, Studio-start.

## Aanvulling 17 dec (middag) — startscherm uitbater precies zoals demo `ownerHome()`
Matei werkt nu alles vanuit Studio en mist het plezier, de identiteit en het karakter van de demo-uitbaterskant. Neem `ownerHome()` en het PRIMO-menu 1:1 over (in de Look van de zaak):
- "Goeiemorgen/Dag/Goeienavond **{naam}!**" (host-naam uit P07c) + proefbanner (trialBanner).
- Grote knop **"Scan een code"** (stempel/bestelcode/Ik ben er van de klant scannen).
- Tegels rij 1: **druktemeter** (gauge, naald slepen of tikken, met de grappige tekstballon uit P07f) · **Reservaties** (aantal vandaag) · **Bestellingen** (open).
- Tegels rij 2: **Chats** (ongelezen, P15; tot dan verbergen) · **Aan het werk** (x/y teamleden; alleen als staff_availability bestaat).
- **Reel** "In de kijker" zoals de klant hem ziet.
- Kaart **"Vandaag"**: eerstvolgende reservaties (naam · uur · personen) + laatste bestellingen (code · bedrag), tik → detail.
- Snelle tegels: **Spotlight** · **Acties** · **Live moment** · **Portaal** (wat nog niet bestaat: verbergen of "binnenkort").
- Toog-plank onderaan (alleen Speels-Look).
- PRIMO-menu bovenaan met de demo-groepen voor de uitbater; voor de klant de groepen van CMENU (Spelen · Doen · Voor jou · Nu …) — "Spelen" pas tonen na P16.
- Eén tik vanaf elke tegel naar de juiste plek; instellen blijft in Studio ("Je zaak inrichten").
Volgorde: **Fase A (plan) mag meteen na FIX1**, Fase B na P07d2/P07g zodat de beelden en Over ons al kloppen.
