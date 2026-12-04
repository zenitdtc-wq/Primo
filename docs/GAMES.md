# Primo Spelen — spellen voor aan tafel en voor een date

Spellen in de klant-app, onder de Primo-knop → **Spelen** (een volledig scherm). Ze werken alleen als je ingecheckt bent in een zaak (§16.7.18): zo brengen ze mensen naar de zaak in plaats van ze thuis te houden. Spec: PRIMO_SPEC §16.7.24. Bouwfase: prompt 08s.

## 1. Drie manieren van spelen

| Vorm | Hoe | Waarom |
|---|---|---|
| **Tafelmodus** | één gsm plat op tafel tussen 2 spelers, elk speelt vanaf zijn kant (het scherm is in tweeën, de helft van de overkant staat ondersteboven) | geen installatie, geen tweede toestel, werkt offline; het meest "café" |
| **Doorgeven** | één gsm gaat de tafel rond | voor 3–8 spelers, beurt per beurt |
| **Tafelsessie** | elke speler op zijn eigen gsm, samen in één sessie van de zaak (Primo-code → "Speel mee") | voor geheime keuzes (wie is de mol?) en grotere groepen; via Supabase Realtime-kanaal `table:{id}` |

## 2. De spellen

Cartoonstijl, de skin van de zaak (kleuren, motieven, scherven). Gemeen maar nooit echt: tomaten, waterpistolen, schuimpijlen, boinggeluid, een pleister op de cartoonkop.

| # | Spel | Vorm | Hoe het werkt | Status |
|---|---|---|---|---|
| 1 | **Viltjes-Pong** | Tafel, 2 | Pong met een bierviltje als bal. Elk bestuurt het batje aan zijn kant met de duim. De bal versnelt; eerst aan 5. | speelbaar in de demo |
| 2 | **Wie trekt eerst?** (sheriff-duel) | Tafel, 2 | Twee cowboys met waterpistolen. Na een willekeurige wachttijd verschijnt "TREK!". Wie eerst tikt, wint. Te vroeg getikt? Je schiet in je eigen laars. Best van 5. | speelbaar in de demo |
| 3 | **Willem Tell** | Tafel, 2 | Speler A houdt de cartoonkop met de appel en mag hem heen en weer laten wiegen. Speler B mikt met een vizier dat zelf zwiept en tikt om een tomaat te gooien. Appel = punt voor B; kop geraakt = "BOING", pleister, en punt voor A. 3 worpen, dan wissel. | speelbaar in de demo |
| 4 | **Mepmol** | Sessie, 2–6 | Eén speler is de mol en kiest op zijn eigen gsm, onzichtbaar voor de rest, uit welk gat hij piept. De anderen meppen op de tafel-gsm. De mol scoort per keer dat hij ontsnapt. | concept |
| 5 | **Ontwijk de pijlen** | Sessie, 3–5 | De ontwijker kantelt zijn gsm om een cartoonfiguurtje te laten wegduiken; de schutters vegen op hun gsm om schuimpijlen af te vuren vanaf hun kant. 30 seconden overleven. | concept |
| 6 | **Glazen-bowling** | Doorgeven, 2–6 | Een lege-glazen-opstelling achteraan een lange toog; veeg een bierviltje over de toog. 5 beurten. | concept |
| 7 | **Toogdarts** | Doorgeven, 2–4 | Veeg omhoog om te gooien; de hand trilt een beetje (sneller vegen = meer trillen). 301 af in zo weinig mogelijk pijlen. Het bord heeft de kleuren van de zaak. | concept |
| 8 | **Viltjestoren** | Doorgeven, 2–6 | Stapel bierviltjes door de gsm te kantelen; wie de toren laat vallen, verliest. | concept |
| 9 | **Raad wat ik denk** | Doorgeven, 3–8 | De denker krijgt een geheim kaartje (thema van de zaak, "iets in dit café", "een Turnhoutenaar"). De anderen stellen ja/nee-vragen; de gsm telt vragen en tijd. Variant **Thermometer**: de hint-gever zegt één woord, de groep draait een meter tussen twee uitersten ("koud–heet", "saai–spannend") en scoort op hoe dicht ze zitten. | concept |
| 10 | **Leugendetector** | Sessie, 3–8 | Iemand vertelt twee ware dingen en één leugen over zichzelf; iedereen stemt geheim op zijn eigen gsm. | concept |
| 11 | **Wie kent wie?** | Sessie, 3–8 | Een vraag over één speler ("Wat bestelt Jens altijd?"); iedereen antwoordt geheim, dan het echte antwoord. | concept |
| 12 | **Stille post-tekenen** | Doorgeven, 4–8 | Tekenen, doorgeven, raden wat het is, doorgeven, weer tekenen. | concept |
| 13 | **Toogquiz-duel** | Sessie, 2 teams | Snelle quiz met vragen over de stad en de zaak; de uitbater kan eigen vragen toevoegen. Grote versie: quizavond met de uitbater als host en de scores op de tv. | concept |
| 14 | **Café-competitie** | via de zaak | Café tegen café (quiz, darts, pool) op de toernooi-motor (§16.7.17). | concept |
| 15 | **Trakteer de Gremlin** | Doorgeven, 2–6 | Elke speler krijgt 3 verzonnen drankjes en 1 glas water, en neemt na elke beurt een nieuw drankje van de stapel. Alle 12 drankjes zitten in de stapel, goed geschud, en een hand heeft nooit twee keer hetzelfde drankje, zodat elk spel vol afwisseling zit. Om de beurt geef je Gremmie (de Primo-gremlin) een drankje; zijn misselijkheidsmeter loopt van 0 tot 10. Elk spel heeft hij 3 willekeurige maagregels (4 bij 4+ spelers) ("nooit Kersenkanon na Moerasmojito": +3) en zin in één drankje (−1). Drie dezelfde na elkaar = boer (−3). Water: −2 en het laatste drankje verdwijnt, één keer per speler. Wie hem doet overgeven, verliest en draait het Strafrad. Drankjes op en hij houdt het binnen: iedereen wint. | speelbaar in de demo |
| 16 | **Zoek het voorwerp** | Iedereen, in de zaak | De uitbater kiest iets wat goed zichtbaar in de zaak staat (een vat, een rendierkop), fotografeert het en zet een codewoord op een klein label ernaast. De klant ziet een wazig, sterk ingezoomd stukje; om de 30 s wordt het duidelijker en komt er een tip. Codewoord intikken = gevonden, met de tijd; optionele prijs (geen alcohol) in het portaal. | speelbaar in de demo |

| 17 | **IJsblokjes in de menigte** | 1 speler, doorgeven voor de hoogste score | Een dansende menigte voor het podium, met de rug naar je toe. Wie het warm heeft, krijgt stoom en een ballonnetje "Warm!": raak die met een ijsblokje, +3, en die draait zich om met een glimlach. Raak je iemand anders: die schrikt (−1), wordt boos en stapt op je af. Komt die bij je: POW, je verliest een hartje. De knop "Sorry!" (elke 5 s) stuurt de dichtstbijzijnde boze persoon terug. 20 ijsblokjes, 3 hartjes, 45 seconden. | speelbaar in de demo |
| 18 | **De lastige klant** | 1 speler, voor uitbaters (Overzicht → Pauze) en klanten | Sluitingstijd. Groene klanten met spiraal-ogen hangen aan je toog, hikken ("Nog eentje...") en willen niet naar huis. Kies je projectiel: ijsblokje (30, 1 treffer), ei (15, 2) of ingelegd ei (8, 3). Elke lastige klant heeft 3 levens; op nul: "Ik ga al, ik ga al!". Wie te lang blijft, geeft over op de toog: 3 plassen en je verliest. Gewone klanten met koffie gaan na een tijdje tevreden weg; raak je er een, dan is die weg en heb je een slechte review (3 = verloren). Hou 60 s vol. | speelbaar in de demo |

| 19 | **Toogdarts** | 1 tegen de computer, of 2 spelers | Een dartbord in flat 3D voor de foto van de zaak. Het vizier wiebelt (twee golfbewegingen door elkaar); tik op het juiste moment. Echte puntentelling: roos 50, 25, enkel, dubbel, triple. 3 rondes van 3 pijlen. Tegenstanders: **Fons** (makkelijk, gooit vaak naast), **Gremmie** (normaal, mikt goed maar hikt soms), **De kampioen** (moeilijk, mikt op triple 20). Met 2: geef door, de verliezer draait het Strafrad. | speelbaar in de demo |
| 20 | **Viltjestoren** | 1 speler, doorgeven voor het record | Een viltje schuift heen en weer boven de toren; tik om het te laten vallen. Wat uitsteekt valt eraf, het volgende viltje is smaller. Perfect gelegd = de breedte blijft, na 3 keer perfect groeit hij weer. Steeds sneller. | speelbaar in de demo |
| 21 | **Leugendetector** | Speel samen aan tafel, 3–6 | Iedereen schrijft op zijn eigen gsm twee waarheden en een leugen over zichzelf en duidt de leugen aan. Dan om de beurt: de drie uitspraken van één speler staan op alle gsm's, de anderen stemmen geheim. Juist geraden = 1 punt voor de rader; elke gefopte speler = 1 punt voor de verteller. Uitslag op het einde. De teksten blijven alleen aan die tafel, Primo bewaart ze niet. | speelbaar in de demo (aan tafel) |

**De knipselpoppetjes.** Eigen Primo-figuurtjes in een vlakke knipselstijl: brede ovale kop, wanten als handen, dikke lijnen, effen kleuren met één lichtvlak, mutsen, petjes en strikjes in de kleuren van de zaak. Ze lijken op niemand bekend: geen figuren of kleding uit een bestaande tekenfilm. Reacties: knipperen, rondkijken, schrikken (grote ogen, O-mond), blij, boos (V-wenkbrauwen, rood gezicht, schokstreepjes, ze komen op je af), misselijk (groen, spiraal-ogen, golvende mond), het warm hebben (rood, stoom). Van achteren zie je haar, oren en muts. In Blender later: dezelfde figuren als spritesheet.

**Gremmie, de Primo-gremlin.** Een eigen figuur, geen kopie van een bestaande gremlin of goblin: peervormig, grote vleermuisoren met roze binnenkant, paarse kuif, oranje ogen, Primo-strikje, en een doorzichtige buik die zich vult met de kleuren van wat hij gedronken heeft. Animaties (CSS, in de demo): wiebelen in rust, knipperen, oren die trillen, een hik bij elk drankje, zwaaien als hij misselijk is, overgeven bij 10. Bij "prefers-reduced-motion" staat alles stil. Later in Blender: dezelfde figuur, poses *rust / hik / misselijk / overgeven*, als spritesheet.

**De drankkaart (verzonnen):** Moerasmojito (groen, hoog glas), Kersenkanon (rood, coupe), IJsbergblub (blauw, bolglas), Modderbrouwsel (bruin, mok), Zonneslurp (geel), Paarse Pruttel (paars), Roze Ruis (roze), Oranje Orkaan (oranje), Muntmist (mint), Nachtnevel (donkerblauw), Kokoskriebel (crème), Hemelhikje (lichtblauw). Elk drankje heeft een eigen kleur en glasvorm in flat 3D, zodat je ze ook zonder te lezen uit elkaar houdt.

**Waarom verzonnen drankjes?** Primo zet geen alcohol in spellen of prijzen (zie Strafrad hieronder), en een spel dat echte cocktails en sterke drank laat mengen tot iemand overgeeft, lijkt op een drinkspel en op alcoholreclame. Verzonnen drankjes geven dezelfde puzzel zonder dat risico. Echte drankmerken of -namen alleen na OPEN_CHECKS 38.

**Na elk spel: het Strafrad.** De verliezer draait: een refrein zingen, de volgende bestelling aan de toog gaan halen (halen, niet betalen), een compliment geven aan iedereen aan tafel, de uitbater nadoen, een gênant verhaal vertellen. De groep mag zelf vakjes toevoegen, en "de verliezer trakteert" mag erop als de groep dat zelf intikt. **Primo zet nooit alcohol in een vakje, een prijs of een opdracht** (geen drinkspelletjes; Belgische regels rond alcoholreclame, en het past niet bij een app voor iedereen).

**Prijzen van de zaak** (optioneel): de wekelijkse winnaar van een spel krijgt een gratis koffie of wafel. Gratis meedoen, geen inzet in geld: dan is het geen kansspel. Volgens de Belgische Kansspelwet vraagt een kansspel vier dingen: een spel, een inzet, kans op winst of verlies, en toeval. Primo vraagt nooit een inzet (OPEN_CHECKS 37 om dit te laten bevestigen).

## 2a. Tegen een gast (alleen spelen) en volledig scherm
- **Spelletjes voor twee op één gsm** (Willem Tell, Viltjes-Pong, Wie trekt eerst?) vragen eerst *Tegen wie?*: Fons, de vaste klant (makkelijk), Gremmie (normaal), de uitbater zelf met de naam uit "Jij achter de toog" (moeilijk, spec §16.7.24b), of *Met z'n twee*. Toogdarts had dit al.
- De gast speelt zelf de bovenkant: in Pong volgt zijn batje het viltje (sneller per niveau, de uitbater mikt vooruit), in Wie trekt eerst? trekt hij na een reactietijd (Fons ± 0,6 s, Gremmie ± 0,4 s, de uitbater ± 0,3 s), in Willem Tell wiegt hij de kop of gooit hij als het vizier dicht genoeg bij de kop is.
- Einde tegen een gast: geen Strafrad, wel een pop-up met een zin van de gast ("Beginnersgeluk, hè. Volgende keer trakteer ik.") en *Revanche* / *Ander spel*. Met z'n twee blijft het Strafrad.
- **Volledig scherm op een gsm:** een spel opent over het hele zichtbare scherm (vast gepositioneerd, hoogte = zichtbare hoogte, `100svh`), los van waar de pagina gescrold staat, en de pagina eronder scrolt niet mee. Zo start elk spel in het midden van het scherm en valt er niets onderaan weg.

## 2b. De look: flat 3D, pop-ups en de zaak als decor

- **Flat 3D:** alle figuren (knipselpoppetjes, Gremmie, Fons, de drankjes) zijn 2D getekend maar met volume: een licht van linksboven (zachte lichtvlek, donkere schaduwkant), een witte randlijn bovenaan, een glimstip in de ogen, en een schaduw op de grond. Dikke donkere lijnen zoals de rest van Primo. Eigen figuren, geen kopieën van bestaande games of tekenfilms.
- **Fons** (Willem Tell): de vaste klant met de appel op zijn hoofd. Bruine krullen, groen hemd met geel kraagje, grote angstige ogen die naar de appel kijken, O-mond, zweetdruppel. Raak: de appel splijt in twee helften. Mis en op de kop: kruisjes als ogen, een pleister en draaiende sterretjes.
- **Pop-ups:** alles wat een spel wil zeggen op een groot moment (winnen, verliezen, een prijs, de opdracht van het Strafrad, gevonden!) komt als pop-up zoals de pop-up van de uitbater: de achtergrond wordt wazig en donker, de kaart springt binnen met een veer, de titel stempelt erop, zonnestralen draaien erachter, confetti valt bij winst, de gsm trilt kort (Android). Verliezen krijgt groene stralen en geen confetti. Altijd een duidelijke knop om verder te gaan. Kleine meldingen tijdens het spel ("Mis!", "+3") blijven in het spel zelf, zodat het niet stilvalt.
- **De zaak als decor:** achter elk spel staat de zaak zelf: de voorfoto van de uitbater (of de eerste foto uit de galerij), lichtjes overschilderd met de spelkleuren. Heeft de zaak nog geen foto, dan een getekend café met de naam van de zaak op het krijtbord. De uitbater kiest later zelf welke foto (Promotie → Spelen).
- **Spelkaarten in het menu:** elk spel heeft een eigen beeldje (Gremmie, Fons, de rendierkop, een boze klant...), scherven en kleur van de zaak, een glans die over de kaart schuift, en een knop met diepte.

## 3. Voor een date: "Een avond uit"

- **Date-kaarten:** 4 rondes van 12 vragen, van licht naar dieper: *Opwarmen, Verhalen, Dieper, Samen*. Eigen vragen voor Primo (seed/date_cards.json, nl en en), geïnspireerd door onderzoek dat vervolgvragen en geleidelijk meer over jezelf vertellen een gesprek beter maken. Geen vragenlijsten van anderen overnemen.
- **Uitdagingen tussendoor:** 6 kaarten zoals "Raad wat de ander als volgende bestelt" en "Teken samen dit café op één bierviltje".
- **Eén gsm voor twee:** de kaart staat in het midden, tik om te draaien; "Volgende" pas na een paar seconden, zodat er tijd is om door te vragen (de tip onderaan zegt dat ook).
- **Een avond uit (date-route):** kies *wanneer* (vanavond, zaterdagmiddag, zondag), *zin in* (rustig praten, iets doen, lekker eten) en *budget* (€ tot €€€); Primo stelt 3 stops voor met uur, uitleg en knoppen Reserveer en Route, plus "Stuur naar je date". Alleen zaken die op Primo staan en die dag open zijn; budget € slaat €€€-zaken over. Een stempel per check-in, drie stempels = een date-badge. Zaken kunnen een kleine aanbieding voor koppels toevoegen ("2 desserts, 1 lepel"). In de demo zijn de andere zaken verzonnen.
- **Samen op twee gsm's (Speel samen aan tafel, precies 2 spelers):** elk zet zijn naam in, die staat bovenaan bij allebei ("Anna ♥ Bram").
  - *Date-kaarten samen:* dezelfde kaart op beide gsm's; om de beurt stelt één de vraag ("Anna vraagt aan Bram"), alleen de vrager tikt Volgende. Elk kan ook zijn **eigen vraag** typen (max 140 tekens) en naar de andere gsm sturen. Rondes Opwarmen → Samen kies je bovenaan.
  - *Zelfde golflengte:* 8 keer "dit of dat" (Bergen of zee, Plannen of zien wat komt…). Allebei kiezen geheim; pas als beiden gekozen hebben, zie je elkaars keuze. Score in procent: zielsverwanten, goed bezig, of tegenpolen.
  - *Hoe goed ken je mij?:* 6 vragen, om de beurt: de ene antwoordt eerlijk over zichzelf, de andere raadt op zijn eigen gsm. Punt voor juist raden.
  - Alle vragen zijn eigen Primo-vragen. Antwoorden blijven alleen aan die tafel; Primo bewaart ze niet.
- **Primo Casanova (flirten voor beginners):** voor wie verlegen is aan de toog. Kies op wie je een oogje hebt (een vrouw, een man, maakt niet uit); 9 situaties met telkens 3 antwoorden (3, 1 of 0 charmepunten) en meteen een tip waarom. Op het einde een titel, de 5 gouden regels (nee is nee, ook stilte of wegkijken; nooit aandringen of volgen; niet aanraken zonder dat het wederzijds is; wees wie je nuchter bent; een fijne babbel is al gewonnen) en 8 eigen openers. Geen trucs om iemand te overtuigen die geen zin heeft, geen "pick-up"-technieken, geen drank als moed. Primo koppelt geen mensen.
- **Weekend: "Wat doen we vandaag?"** Geen spel maar een planner, voor koppels, alleen, gezinnen met kinderen en vrienden. Zie §16.7.25 in de spec.
- **Quests (onder de weekendplanner):** een tocht met stops, bij elke stop een vraag of opdracht waarvan het antwoord alleen ter plekke te vinden is. Drie soorten: de **zaak-quest** (vier vragen over één zaak, gemaakt door de uitbater), de **stadsquest** (een rondje langs zaken en plekken, bv. "Rondje stad"), de **gezinsquest** (eenvoudige opdrachten voor kinderen, geen fout antwoord). Stempel per stop, badge en prijs (nooit alcohol) aan het einde.
- **Geen koppelen van onbekenden.** Primo is geen datingapp: geen profielen, geen matches, geen chat tussen klanten. Een "singles-avond" kan wel als gewoon evenement van een zaak.

## 3b. Spelers verbinden via Primo (voorstel, nog niet gebouwd)

Kan het? Ja, met wat Primo al gebruikt: Supabase Realtime (kanalen, wie er online is, berichten tussen gsm's). Maar met grenzen, eerlijk gezegd:

- **Wat de gratis Supabase aankan:** 200 gelijktijdige verbindingen, 100 berichten per seconde en 2 miljoen berichten per maand. Pro: 500 verbindingen, 500 per seconde, 5 miljoen per maand, daarboven betalen. Bron: supabase.com/docs/guides/realtime/limits en /pricing (gecontroleerd 3 december 2026).
- **Gevolg:** snelle actiespellen over het netwerk (Pong tussen twee gsm's, 30 berichten per seconde per speler) eten die limiet op: op het gratis plan kunnen er maar een paar tegelijk lopen. **Beurtspellen** (Gremlin, quiz, Leugendetector, Wie kent wie, Mepmol met lage snelheid) gebruiken maar enkele tientallen berichten per spel: die passen ruim.

**Vier manieren, van veilig naar ver:**
1. **Tafelsessie (gebouwd in de demo, 3 december 2026):** iemand tikt "Speel samen", krijgt een code van 4 letters en een QR; de anderen aan tafel scannen met de Primo-scanner. Alleen wie ingecheckt is in dezelfde zaak kan meedoen. Iedereen speelt op zijn eigen gsm, de host-gsm bewaakt de spelregels. Grootste winst: bij Trakteer de Gremlin ziet niemand nog elkaars drankjes.
2. **Tafel tegen tafel, in dezelfde zaak:** een tafelsessie zet zich "open voor een uitdaging". Andere tafels zien "Team Paarse Pruttel (3) daagt uit" (namen verzint Primo, nooit echte namen) en kunnen aannemen. Quiz- of score-duel; de uitbater kan de stand op zijn tv tonen.
3. **Vrienden in Primo:** vrienden toevoegen alleen in het echt (elkaars code scannen). Daarna: uitnodigen voor een weekendplan of "Ik ben in De Kroon, kom je ook?". Zien of een vriend ergens is: alleen als je dat allebei aanzet, en het gaat vanzelf weer uit.
4. **Café tegen café:** de toernooi-motor (§16.7.17), met scores per zaak.

**Spelregels voor verbinden:** geen vrije chat tussen onbekenden, alleen vaste reacties ("Goed gespeeld!", "Revanche?"); blokkeren en melden met één tik; vanaf 16 jaar; geen locatie delen; de sessie stopt als het check-in-venster stopt; Primo bewaart alleen tellingen, niet wie tegen wie speelde. Te laten nakijken: OPEN_CHECKS 40.

## 3c. Spelen via de wifi van de zaak (onderzoek, nog niet gebouwd)

**Wat kan, wat niet (gecontroleerd 3 december 2026):**
- **Een webapp ziet het lokale netwerk niet.** Primo draait in de browser (PWA): die kan de wifi niet afzoeken naar andere gsm's. Gsm's vinden elkaar dus altijd via Primo zelf (code, QR of "wie is er in deze zaak"), daarna kunnen ze rechtstreeks met elkaar praten.
- **Rechtstreeks praten = WebRTC.** Primo stelt twee gsm's aan elkaar voor via Supabase Realtime (een handvol berichten). Daarna gaan de speldata rechtstreeks van gsm naar gsm, op dezelfde wifi zonder omweg. Dat is snel genoeg voor actiespellen (Pong tussen twee gsm's, Wie trekt eerst? over de hele zaak) en kost geen Supabase-berichten.
- **Veel publieke wifi blokkeert dat:** "client isolation" laat gsm's op dezelfde wifi niet met elkaar praten. Dan gaat het via een relay-server (TURN). Cloudflare Realtime TURN: eerste 1.000 GB per maand gratis, daarna $0,05 per GB. Een spel stuurt maar kilobytes, dus dat blijft gratis.
- **De wifi is dus geen voorwaarde:** het werkt ook op 4G/5G. De wifi van de zaak maakt het alleen sneller. Primo vraagt dus nooit om op de wifi te gaan.
- **Wifi als hint voor check-in:** de uitbater tikt één keer "Dit is onze wifi" terwijl hij erop zit; Primo onthoudt het publieke internetadres. Zit een klant later op hetzelfde adres, dan stelt Primo voor: "Je bent in De Kroon, inchecken?". Alleen een hint, geen bewijs: het adres kan veranderen en is soms gedeeld.
- **Echte lokale spellen zonder internet** kunnen alleen met een eigen app (iOS en Android vragen dan toestemming voor het lokale netwerk). Niet nodig voor wat hieronder staat.

**Wat je zo samen kunt spelen:**
| Spel | Hoe | Verbinding |
|---|---|---|
| Viltjes-Pong op twee gsm's | elk zijn eigen gsm, het viltje vliegt van scherm naar scherm | WebRTC (snel) |
| Wie trekt eerst? door de zaak | twee tafels, wie eerst tikt na TREK! | WebRTC |
| Trakteer de Gremlin, verborgen handen | iedereen ziet alleen zijn eigen drankjes | Realtime (beurten) |
| Toogquiz op de tv | de vragen op de tv van de zaak, de gsm's zijn de knoppen | Realtime |
| Tekenen en raden op de tv | één tekent op zijn gsm, de rest raadt | Realtime |
| Mepmol, Leugendetector, Wie kent wie | elk zijn eigen gsm, geheim stemmen | Realtime |
| Zoek het voorwerp, als race | tafels tegen elkaar, wie eerst | Realtime |

**De tv van de zaak als speelbord:** de uitbater opent op de tv (of een laptop met beamer) `primoapp.org/scherm/{code}`. Daar komen de quiz, de tekeningen en de stand. Geen app nodig op de tv, alleen een browser.

## 3d. Spelen zonder account (voorstel)

Wie in de zaak zit en zich verveelt, moet meteen kunnen spelen: scan de QR van de zaak → **Spelen** opent als gast, zonder account. Het check-in-venster geldt ook voor gasten. Voor tafel-tegen-tafel, scores, prijzen en vrienden vraagt Primo pas dan een account (in één stap). Gastspelers krijgen een verzonnen naam (Team Kokoskriebel), Primo bewaart niets over hen behalve tellingen.

## 4. Spellen van anderen inbouwen?

Niet doen. Bekende partyspellen (Heads Up, Jackbox, "2 Player Games") hebben eigen reclame, aankopen in de app en eigen gegevensverzameling, en ze passen niet in de skin van de zaak. Een link naar een andere app haalt mensen weg uit de zaak en uit Primo. Wel nuttig: de **echte bordspellen** van de zaak in het Aanbod zetten ("Catan, Codenames, Jungle Speed") zodat je er een kan vragen aan de toog.

## 5. Hoe je de spellen maakt

**Begin in 2D, niet in 3D.** Elk spel hierboven werkt met een canvas van 2D-figuurtjes, en dat is klein, snel en werkt op elke gsm.

1. **Code:** HTML Canvas 2D, of een klein framework zoals Phaser voor de grotere spellen. Elk spel is één module die pas laadt als je hem opent; maximaal ~100 KB per spel inclusief beelden. 60 beelden per seconde op een gewone Android van een paar jaar oud.
2. **Beelden uit Blender, als sprites:** modelleer de cartoonkop, de appel, de cowboy, de mol in Blender, low-poly en met een toon-shader (Freestyle-lijnen of een eenvoudige 2-kleuren-belichting). Render ze vanuit een vaste camera naar PNG (een paar standen per figuur: rust, geraakt, juichen) en zet ze samen in één spritesheet. Zo krijg je de diepte van 3D zonder 3D in de browser.
3. **Echte 3D alleen waar het iets toevoegt** (bowling, darts): exporteer uit Blender naar glTF (.glb) en laad het met three.js. Houd modellen klein: Decimate-modifier, gedeelde geometrie (in Blender Alt+D in plaats van Shift+D), texturen ≤ 1024 px, onverlichte of eenvoudige materialen op gsm, en Draco-compressie. Doel: ≤ 300 KB per model.
4. **Geluid:** korte geluidjes met Web Audio, standaard uit tot de speler het aanzet (zoals de rest van Primo).
5. **Tafelmodus testen:** twee duimen tegelijk (multi-touch), de bovenste helft gedraaid; testen op een oudere Android en een iPhone met de gsm plat op tafel.

## 6. Volgorde

1. Viltjes-Pong, Wie trekt eerst?, Willem Tell (tafelmodus, geen server nodig) en de Date-kaarten.
1b. Trakteer de Gremlin, Zoek het voorwerp, Primo Casanova en Een avond uit (geen server nodig behalve de foto en het codewoord van het voorwerp, en de lijst zaken voor de route).
2. Raad wat ik denk en het Strafrad.
3. Tafelsessie (meerdere gsm's): Mepmol, Leugendetector, Wie kent wie?.
4. Quizavond met de uitbater als host.
5. 3D-spellen (bowling, darts) en de date-route.
