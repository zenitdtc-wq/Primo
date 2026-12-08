# Primo-bouwpakket voor Antigravity

> **Design standard:** every phase follows `docs/DESIGN_STANDARD.md` (flat cartoon, shards and motifs, protruding titles and stickers, vibrant colours with strict contrast, per-category skins). Never plain on plain.

## Wat zit erin

| Map / bestand | Wat |
|---|---|
| `docs/WIRING.md` | **De bedrading:** elke actie van uitbater, personeel en klant, wat de andere kant ziet, binnen hoeveel seconden, en de test die het bewijst. Lees dit vóór je iets bouwt dat iets verandert. |
| `e2e/` | **De testsuite (Playwright):** één scène per draad, uitbater en klant naast elkaar. Draait nu al op de café-demo (42 slagen) en straks op de echte app via de `data-testid`'s in `e2e/tests/TESTIDS.md`. |
| `docs/REDUNDANCY_REPORT.md` | Redundantietest: dubbels en tegenstrijdigheden (opgelost), wat er gebeurt als iets uitvalt, en de 12 zwakke plekken in het plan met hun oplossing (DEPLOY.md §9). |
| `docs/LAUNCH_TURNHOUT.md` | Lancering Turnhout: de twaalf categorieën van de eerste golf (nu Live) en de bouwvolgorde tot de lancering. **Lees dit eerst.** |
| `docs/SECURITY.md` | Beveiliging: spam, bots (ook door AI), valse accounts, code raden, overspoelen, schrapen; zes lagen, wat gratis is, wat we bouwen, stappenplan bij een aanval. |
| `docs/GROWTH.md` | Groei: hoe klanten Primo vinden zonder uitnodiging (Google, Ontdek je buurt, klanttips, cadeaus) en Primo Start Junior voor tieners vanaf 16. |
| `docs/FUNNEL.md` | De Primo-funnel: van speler naar betalende gebruiker, wat gebouwd is, wat te beslissen, hoe meten, spelregels. |
| `docs/GAMES.md` | De spellen: 21 ideeën (o.a. Trakteer de Gremlin met Gremmie, Zoek het voorwerp, IJsblokjes in de menigte, De lastige klant, de knipselpoppetjes), Primo Casanova, Een avond uit, hoe je ze speelt (tafelmodus, doorgeven, tafelsessie), het Strafrad, de date-kaarten en hoe je ze maakt (Canvas, Blender-sprites). |
| `seed/date_cards.json` | 48 eigen date-vragen in 4 rondes en 6 uitdagingen, nl en en. |
| `seed/wiring.json` | Dezelfde draden machineleesbaar; de tests en `npm run wires:check` lezen dit bestand. |
| `docs/ENGAGEMENT_ENGINE.md` | De motor achter alle stamgast-interacties: hoe acties, regels, berichten en push betrouwbaar samenwerken. |
| `docs/OPEN_CHECKS.md` | Wat gecontroleerd is (met bron) en wat nog juridisch of fiscaal nagekeken moet worden vóór je live gaat. |
| `docs/STACK_DECISIONS.md` | Vaste keuzes: Antigravity (niet Emergent), Supabase vanaf nul met RLS, TypeScript, Cloudflare, FormatJS, ECharts, PDF via de server. |
| `docs/DEPLOY.md` | Hoe je deployt: GitHub als enige bron, Cloudflare Pages voor de voorkant, Supabase via een GitHub Action. |
| `deploy/github-workflows/` | Kant-en-klare GitHub Action voor Supabase-migraties en Edge Functions. |
| `docs/SCALING.md` | Hoeveel zaken en klanten elke kostenfase aankan, en wanneer je moet opschalen. |
| `docs/PRIMO_SPEC.md` | De volledige specificatie: principes, datamodel, de 6 types, primeurs, Primo Start, partners, regels. De enige bron van waarheid. |
| `seed/dream_prompts.json` | Voorbeeldzinnen en vragen per type voor de pitchhulp van de Droompagina. |
| `seed/demo_templates.json` | Voorbeeldinhoud per type voor demo's (altijd gelabeld "Voorbeeld"). |
| `seed/categories.csv` | De 137 categorieën uit het categorieregister, met per categorie een standaard-Look, accentkleur, speltype en skin. |
| `design/media/` | OnePigeon-intro (video), vertraagde loginachtergrond, schilderij voor de onderkant van de voorpagina. |
| `design/looks/looks.json` | De 9 Looks als design-tokens: lettertypes, kleuren, hoeken, uitlijning, coverfiguur. |
| `design/looks/reference/*.html` | Elke Look als afgewerkte gsm-pagina (390×844), als visueel voorbeeld voor Antigravity. |
| `i18n/nl.json`, `i18n/en.json` | Alle 1721 teksten van de app, Nederlands (nl-BE) en Engels. |
| `i18n/keys.csv` | Dezelfde teksten als tabel, om na te lezen. |
| `prompts/01…19` | Eén korte opdracht per bouwfase. |

## Zo gebruik je het

1. Kopieer `AGENTS.md`, `.agents/`, `docs/`, `seed/`, `design/`, `i18n/`, `prompts/` en `e2e/` naar de hoofdmap van je project (`G:\Primo`). Antigravity leest `AGENTS.md` en `.agents/` vanzelf.
2. Open Antigravity in dat project.
3. Typ `/fase 01` (dan `/fase 02`, …): één fase tegelijk, in volgorde. Wacht tot de fase klaar is.
4. Test zelf wat onder **"Done when"** staat. Pas als alles werkt: commit, en dan de volgende prompt.
5. Loopt iets mis? Plak de foutmelding terug met: *"Fix this within phase NN only."*

Tip: begin elke nieuwe Antigravity-sessie met *"Read docs/PRIMO_SPEC.md §0 and §1."*

## Volgorde en waarom

| Fase | Wat | Waarom op deze plek |
|---|---|---|
| 01 | Fundament (Supabase, login-fix, RLS) | Zonder veilige login geen echte klanten |
| 02 | Categorieregister + wachtlijst | Toont meteen de breedte, meet de vraag |
| 03 | Gedeelde kern (agenda, beschikbaarheid, boekingen) | Alle types draaien hierop |
| 03b | **QR-motor en scanner** (één module maakt alle QR-codes, één scanner leest ze; klant toont bestelcode of klantkaart, zaak scant; klant scant alleen tafelcodes) | Bevestigen aan de toog in 2 seconden, zonder de app zwaarder te maken |
| 03c | **Primo-code en welkomstpakket** (één vaste QR per zaak, gemaakt bij de aanmelding; zelf afdrukken of via het welkomstpakket, altijd dezelfde code) | Elke zaak heeft vanaf dag één zijn eigen code |
| 03d | **Bedrading** (elke actie van de uitbater komt bij de klant, en omgekeerd; Realtime per zaak, één bron, tests per draad, /dev/wires) | Wat je verandert, komt altijd door, en een kapotte draad zie je meteen |
| 04 | Horeca + Afspraak volledig | Je eerste klanten tijdens je verlof |
| 05 | **Looks** (9 stijlen, 121 categorie-voorbeelden, "Kies je Look") | Elke zaak ziet er vanaf minuut één afgewerkt uit |
| 05b | **Voorpagina** primoapp.org + alles responsive (gsm, tablet, laptop; foto's snijden op het onderwerp) | Je visitekaartje online, en de toogtablet werkt |
| 06 | Winkel (**eerst de algemene winkel**: producten in de kijker, acties, "hou er een voor mij opzij") | Het eerste doelwit van de campagne: veel in de stad, vaste buurtklanten |
| 06b | **Bestelcode** (QR tonen aan de toog, optioneel vooraf met aankomstuur) | Snelste afrekening op drukke dagen |
| 06c | **Aanbiedingen** (korting met echte referentieprijs, 2+1, 3 voor €5, bundels, gratis bij aankoop, lunchdeals; tabak en loterij uitgesloten) | Promoties die kloppen en vanzelf werken |
| 07 | Primeurs + vooraf aanvragen | Je sterkste verkoopargument |
| 08 | **Stamgast** (QR-lidmaatschap, privéchat, berichten + push, last-minute, peilingen, uitdagingen, vriend meebrengen, wedstrijden, reviews) | Je antwoord op "ik heb al een website" |
| 08b | **Verkoopkit** (snelle demo voor de deur, demomodus, claimlink, route langs prospects) | Klaar voor je kerstverlof: demo's ter plaatse |
| R1 | **Rapporten** (PDF en CSV met grafieken, maandelijks per mail) — na 08b | Zaken willen cijfers voor zichzelf en hun boekhouder |
| 08c | **Drukte-meter** (schuifregelaar voor de zaak, grappige tekstballon met reden, agenda-meter voor vakmensen, beste moment om te komen) | Klanten komen op het juiste moment |
| 08d | **In de spotlight + pop-ups in spelstijl** (gedeelde spel-pop-up met sticker, grote knop en geluidjes; DJ, band of artiest van vanavond als pop-up met foto en sterretjes, line-up, "Vanavond live" in Ontdek je buurt) | Lokale artiesten in de kijker, meer volk op de avond |
| 08e | **Primo-knop** (watervalmenu voor de zaak in vier groepen: pop-ups en stickers, lettertypes (o.a. Toon), thema's (standaard vlak cartoon), spotlight, tekstballon, skin, geluiden, deelbeelden; tekst past altijd in de knop) | Personaliseren zonder zoeken |
| 08f | **Agenda en Personeel** (één kalender voor alles; wie werkt wanneer, genoeg volk per dienst, uren-export voor het sociaal secretariaat) | Overzicht zonder extra app |
| 08g | **Klantmenu en app-motieven** (PRIMO•-menu voor klanten op elke zaakpagina; motieven en 3D-motieven van de skin in de app) | Herkenbaar, speels en overal hetzelfde |
| 08h | **Primo-reel** (automatische highlight-reel: topper van de week, DJ van vanavond, optredenskalender, eigen foto's; voor klanten ook "Jouw favoriet"; tik = volledige pagina) | De lege ruimte wordt de etalage |
| 08i | **Portalen en klantniveau** (berichten van de zaak als vaste kaart onder de reel; cartoon-medaille Nieuwkomer → Legende) | Klanten voelen zich gezien |
| 08j | **Drukte-meter als meter en fotoverbetering** (groen-geel-oranje-rood meter; tips, automatische check en "Verbeter" met Glans voor productfoto's) | Duidelijk in één blik, foto's die stralen |
| 08k | **Meldingen en teller op het app-icoon** (inbox met belletje, evenementen van je zaken, gebundelde pushberichten, getal op het icoon waar de telefoon het toelaat) | Klanten missen niets, zonder spam |
| 08l | **Knoppen en links** (vanuit reel, pop-up en portaal meteen reserveren of bestellen; links naar websites, YouTube, Spotify, Instagram; evenementen elders met route) | Van zien naar doen in één tik |
| 08m | **Over ons-pagina** (veeg van "Over ons" naar "Nu"; verhaal, etalagefoto, uitgelichte producten en een doorzoekbare lijst van al de rest) | Elke zaak stelt zich voor, ook met 500 producten |
| 08n | **Apotheek en sport** (wachtdienst aankondigen, promoties alleen op parafarmacie; wedstrijden, voetbal op tv, darts- en pooltoernooien, terreinen reserveren) | Nieuwe sectoren, met de juiste grenzen |
| 08o | **Uitnodiging en "Ik ben er"** (X = nee bedankt, Ik kom, inchecken met de QR op tafel of aan de toog; bestellen aan tafel en vooraf alleen waar het past, met limieten tegen misbruik) | Echte aanwezigheid meten, geen spookbestellingen |
| 08p | **Mijn zaken en herinneringen** (raamsticker scannen → zaak toevoegen, zaken verwijderen, privé foto's per zaak) | Klanten vinden je op straat, zonder zoeken |
| 08q | **Drukwerk** (raamsticker, toonbankkaart, tafelcodes, affiche, flyer, uitnodiging, papieren stempelkaart; drukklare PDF in de skin van de zaak) | Elke zaak hangt meteen QR-codes op |
| 08r | **Uitnodigingslinks** (links en QR uit je Primo-code, delen via WhatsApp, vrienden worden klant met een welkomstcadeau) | Je eigen netwerk wordt je eerste klanten |
| 08s | **Spelen** (Viltjes-Pong, Wie trekt eerst?, Willem Tell, Trakteer de Gremlin, Zoek het voorwerp, IJsblokjes in de menigte, De lastige klant, Toogdarts, Viltjestoren, Leugendetector, Strafrad, Date-kaarten, Primo Casanova, Een avond uit; alleen in de zaak, zonder alcohol of inzet) | Vrienden en koppels blijven langer en komen terug |
| 08t | **Weekend: "Wat doen we vandaag?"** (plan voor koppels, alleen, gezinnen, vrienden; uit zaken op Primo, hun agenda en een stadslijst) | Wie zich verveelt op zaterdag, belandt in je zaak |
| 08v | **Primo in de app: "Heb jij een droom?"** (pop-up voor klanten na een leuk moment, vaste kaart voor uitbaters, geen prijzen) | Wie plezier heeft in een zaak, ontdekt Primo Start |
| 09 | **Klantenkaart & statistieken** (cookies, toestemmingen, klantenkaart per zaak, "Wat zij van jou zien", dashboards, bewaartermijnen) | Volledig zicht voor de zaak, volledige controle voor de klant |
| 10 | Primo Start basis (profiel, wachtlijst, KBO) | Dromers in elk vak kunnen instappen |
| 10b | **Droompagina** (dromers in elk vak: showcase met foto's, pitchhulp, volgers, deelkit) | Elke droom zichtbaar, in alle 110 toegelaten categorieën |
| 11 | Meekijkaccount (VDAB, school, coach) | Maakt Primo aantrekkelijk voor de VDAB |
| 12 | Oefenkansen via je opleiding (modellen, proefshoots, proeflessen) | Samenwerking met scholen en opleidingen |
| 13 | Capaciteit | Sauna, car wash, workshops |
| 14 | Aan huis + terugkerend | Raamwassers, schoonmaak, mazout-rondes |
| 15 | Aanvraag + offerte | Vakmensen, feestzalen, traiteurs |
| 16 | Verhuur | Drankhandel, feestmateriaal |
| 17 | Werkplek huren (stoel, kabine, keukenuren, atelierbank) | Dromers starten bij een gevestigde zaak |
| 18 | Partners + levensmomenten | Netwerkeffect |
| 19 | SEO | Gevonden worden op Google |
| 21 | **Beveiliging** (limieten in de database, Turnstile op alle formulieren, nieuwe accounts beperkt, links weg uit klantteksten, noodknoppen, Cloudflare-instellingen) | Geen spam of valse accounts die zaken en klanten wegjagen |
| 22 | **Aanbod uit sjablonen + Betalen + Tegoed** (tegoed opladen bij één zaak en aan de toog afboeken; starterdiensten per categorie, "Nu nodig" voor spoed, Afrekenen ter plaatse met QR, link of tikken; voorschot; betaalverzoek na de klus) | Elke zaak heeft meteen een aanbod en krijgt betaald op het moment zelf |
| 23 | **Team en ritten** (rollen eigenaar/manager/personeel, uitnodigen met QR, push voor personeel, taxi: ritten vooraf en "Nu een rit", verdelen over chauffeurs) | Een zaak met personeel werkt in één app; de taxi krijgt zijn ritten op de gsm van de chauffeur |
| 24 | **Van de boer** (hoevewinkel, fruitteler, pluktuin, hoeve-ijs, zuivel, groentepakket, hoeveslagerij, imker: oogstkalender, "Laat me weten", voorraad per lot, afhaalmomenten, automaat, plukmomenten, abonnement) | De boer verkoopt rechtstreeks en zijn klanten zien meteen wat er vers is |
| 20 | **Speelhoek** (LATER: mini-spelletjes per categorie, pas na de eerste betalende zaken) | Leuk extraatje, geen verkoopargument |

Fase 19 (SEO) mag naar voren zodra fase 05 klaar is, als je de sectorpagina's snel in Google wilt.

**Fase 05 (Looks) en fase 08 (Stamgast) zijn de grootste fases.** Ze zijn opgedeeld in stappen (A–E en A–F). Laat Antigravity ze één stap tegelijk doen: *"Do phase 08, step A only."*

## Vóór je live gaat met echte klanten

- Loop **docs/OPEN_CHECKS.md** deel B af met een advocaat en je boekhouder. Wat daar staat is nog niet gecontroleerd.

- Fase 01 moet volledig getest zijn (vooral de RLS-test en de login-test).
- Laat de algemene voorwaarden en de GDPR-tekst nakijken.
- Taxi en zorg blijven uit tot de juridische check is gedaan (staat in de spec).

## Niet in dit pakket (bewust)

Stripe-abonnementen, online betalen namens zaken, cadeaubonnen, B2B-bestellingen tussen zaken, Antwerpen/Eindhoven. Die staan in §13 van de spec onder "Later".


**Voor je kerstverlof (minimum voor demo's ter plaatse):** fasen 01, 02, 03, 04, 05, 05b, 08 en 08b (plus 06 en 06b als je de Bestelcode wilt tonen). De rest kan na je eerste klanten.
