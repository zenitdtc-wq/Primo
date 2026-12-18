# P19 — Uitjes & samen: koppels, gezinnen, vrijgezellen (concept)

Status: **concept** — deels vroeg bouwbaar (vragenkaarten, date-spellen = P16), deels vanaf ~30–50 zaken (uitjesplanner met meerdere zaken). Bouwt op de demo: CMENU "Spelen" (*Aan tafel en voor een date*, *Wat doen we vandaag? — Een plan voor je weekend*), de date-spellen op twee gsm's, GAMES, FORFEITS, en het principe uit de demo: **"Primo koppelt geen mensen."**

## Doelgroepen en wat Primo ze geeft
| Wie | Behoefte | Primo |
|---|---|---|
| **Koppel, avondje uit** | iets leuks, zonder plannen | "Date-avond": 2–3 zaken achter elkaar (eten → drankje → dessert), reserveren in één flow, date-spellen + vragenkaarten aan tafel |
| **Pril koppel / eerste dates** | ijs breken, elkaar leren kennen | vragenkaarten "Leer elkaar kennen" (luchtig → dieper), samen-spellen op 2 gsm's (bv. "Raad wat ik denk", "Leugendetector"), rustige zaken met "Gezellig"-drukte |
| **Verveeld gezin, weekend** | "Wat doen we vandaag?" met kinderen | weekendplan: kindvriendelijke zaken (kenmerk-chips P07g: kinderstoel, speelhoek, terras), ontbijt bij de bakker → activiteit → frietje; gezinsspellen (doorgeefspellen), stempelpaspoort voor kinderen |
| **Vrijgezellen (bachelor/bachelorette)** | groep, programma, plezier | via "Feest regelen" (P18): route met meerdere zaken, groepsreservaties, **opdrachtenlijst** (leuk, veilig, niet vernederend), groepsstempelkaart, gedeelde planning in de groep |
| **Vriendengroep** | waar gaan we heen? | stemmen in de groep tussen 2–3 voorstellen; "Ik kom!" op events |

## Belevingszaken & Primo-deals (beslissing 17 dec, geïnspireerd op dealplatformen zoals Social Deal)
Kleine ondernemers die **een beleving** verkopen, zijn ideale Primo-zaken voor koppels, gezinnen en vrienden:
- **Wellness & verzorging**: massage, wellness, sauna, beautysalon, nagelstudio (alleen erkende, legitieme zaken; moderatie bij aanmelding).
- **Overnachten**: B&B, gastenkamer, vakantiewoning, glamping (boekingsvorm "meerdere dagen", spec §3.4).
- **Activiteiten**: escape room, arcadehal (alleen behendigheidsspellen — **geen kansspelautomaten**, §6.2), bowling, lasergame, karting, minigolf, trampolinepark, VR-hal, boottocht, fietsverhuur.
- **Workshops**: cocktail-, kook-, bak-, keramiek-, schilder-, bloemschik-, proefworkshop (boekingsvorm "les of sessie").
1. **Categorieregister** uitbreiden met deze sectoren (eigen motieven, sectorknoppen, kenmerk-chips, standaardteksten, druktemeter-teksten), via de bestaande categorie-mechaniek.
2. **Primo-deals**: zaak zet zelf een **beperkte, eerlijke deal** online (bv. "Duo-massage + thee, dinsdag –15%", "Escape room 4 personen, laatste plekjes vanavond", "B&B midweek 2 nachten"): prijs vóór/na, geldig van–tot, max. aantal, voorwaarden. **Geen verplichte diepe korting** (anders dan klassieke dealsites): Primo verdient aan het abonnement, niet aan de korting van de ondernemer.
3. Deals verschijnen in de reel van de zaak, bij volgers, in "Wat doen we vandaag?" / "Iets doen met z'n tweeën" (filter: koppel / gezin / vrienden / binnen / buiten / budget) en in Ontdek (opt-in), altijd met de zaaknaam en "Deal"-label; gesponsord apart gelabeld.
4. Reserveren rechtstreeks bij de zaak (bestaande boekingsvormen). **Vooraf betalen / waardebonnen pas later** (Mollie + juridisch advies voor bonnen, NETWERKSTRATEGIE §6).
5. Meetpunt: eerste bezoeken via een deal, herhaalbezoek na een deal (doel: vaste klant, niet eenmalige koopjesjager).

**Verkoop**: deze ondernemers proactief benaderen ("voorverwittigen") bij de start in een stad — prospectielijst uitbreiden met categorie "Beleving" (wellness, B&B, activiteiten, workshops). Pitch: *"Geen 50% korting weggeven aan een dealsite: met Primo bereik je koppels en gezinnen in je stad die iets willen doen, aan je eigen prijs, en ze komen terug."*

## Vragenkaarten (nieuw, bij P16)
- Decks: **Luchtig** · **Leer elkaar kennen** · **Dieper** · **Dichtbij** (romantisch, warm — **niet seksueel/expliciet**) · **Gezin** (kindvriendelijk) · **Vrienden**.
- Op 1 gsm (doorgeven) of 2 gsm's (elk antwoordt geheim, dan samen onthullen).
- Altijd overslaan of "pas" mogelijk; geen score op persoonlijke antwoorden; **antwoorden worden niet opgeslagen** (alles lokaal in de browser).
- Eigen Nederlandstalige vragen schrijven (geen vragenlijsten van anderen kopiëren — auteursrecht); en-versie mee.

## Ontdek-segmenten (beslissing B48, 17 dec)
Ontdek wordt ingedeeld naar **wat de klant wil doen**, niet naar het soort zaak.

| Segment | Dekt | Voorbeelden (categorieën) |
|---|---|---|
| 🍽️ **Eten & drinken** | gastronomie | restaurant, koffiebar, bakker, traiteur |
| 🌙 **Uitgaan** | avond uit | bar, café, club, live muziek |
| 💆 **Ontspannen** | wellness | massage, sauna, beauty |
| 🎳 **Beleven** | plezier & activiteiten | escape room, bowling, arcade (zonder kansspelen), karting, lasergame, minigolf |
| 🎭 **Cultuur** | cultuur & entertainment | theater, bioscoop, galerie, concertzaal |
| 🎨 **Leren & maken** | workshops | cocktail-, kook-, keramiekworkshop |
| 🛏️ **Overnachten** | verblijf | B&B, gastenkamer, glamping |
| 🛍️ **Shoppen & handig** | winkels & diensten | speciaalzaak, kapper, bandencentrale |

1. **Toewijzing**: elke categorie heeft een standaardsegment; de zaak kiest **1 hoofdsegment + max. 2 extra** (bv. café met keuken = Uitgaan + Eten & drinken). Geen "overal in". Datamodel: `venues.discover_segment` (hoofd) + `venues.discover_segments_extra text[]` (max 2, check-constraint), segmentlijst als vaste enum/tabel in code + i18n nl-BE/en.
2. **Dwarse filters** over alle segmenten: **Met wie** (koppel / gezin / vrienden / solo), **Wanneer** (nu open / vanavond / weekend), **Budget** (€–€€€), **Deal**, **Binnen/buiten**. Filters op basis van gegevens die de zaak zelf invult (openingsuren, sluitingen, kenmerk-chips, deals) — niets verzonnen.
3. **"Vandaag in Turnhout"**-rij bovenaan: actieve pop-ups (P07e), deals (Belevingszaken hierboven) en live momenten; stad volgt uit de zaken, niet hardcoded.
4. **Geen lege segmenten**: segment pas zichtbaar vanaf **≥ 3 gepubliceerde zaken** in die stad (drempel als instelling); daaronder verborgen of als "Binnenkort: ontspannen in Turnhout" (niet klikbaar). Een lege tab laat de app dood aanvoelen.
5. **Volgorde**: segmenten met de meeste open zaken eerst; **Shoppen & handig** altijd onderaan (nuttig, maar geen uitje). Binnen een segment: open nu → afstand → recent actief; gesponsord apart gelabeld.
6. Ontdek blijft **opt-in** (NETWERKSTRATEGIE §3c) en toont alleen gepubliceerde zaken (RLS zoals `venue_media_select_public`).
7. **Verkoop**: elk segment onder de drempel = gat in de prospectielijst (intern overzicht voor Matei, niet zichtbaar voor klanten).
8. **E2E**: segment verborgen bij 2 zaken, zichtbaar bij 3; zaak in hoofd- én extra segment; max-2-check; filters "nu open" respecteert sluitingsperiodes (FIX1); Shoppen & handig onderaan.

## Uitjesplanner (later, met genoeg zaken)
- Start: "Wat doen we vandaag?" → wie (koppel/gezin/vrienden/vrijgezellen) → wanneer → budget → afstand → Primo stelt 2–3 **plannen** voor (combinaties van open zaken met plaats/beschikbaarheid), met reserveren in één flow.
- Volgorde = geschiktheid + afstand; gesponsorde voorstellen apart en gelabeld.

## Harde grenzen
1. **Primo koppelt geen mensen** — geen dating/matchmaking, geen profielen van vreemden, geen "wie is er in de buurt".
2. **Geen drinkspellen**, geen opdrachten met alcohol, geen alcohol als prijs; min-18-regels (§6.2/§9). Vrijgezellen-opdrachten: veilig, met toestemming, niet vernederend, niets onwettigs.
3. Vragenkaarten "Dichtbij": romantisch en respectvol, nooit expliciet; geen vragen over gezondheid, seksualiteit, geloof of politiek in standaarddecks.
4. Kinderdecks/gezinsspellen: geen account, geen gegevens, geen reclame.
5. Alles lokaal; niets van antwoorden of spelresultaten naar de server, behalve optionele anonieme speltellers.

## Meetpunten
Aantal date-avonden/weekendplannen per maand · % met ≥ 2 zaken (kruisbestuiving) · gebruik vragenkaarten per zaak · terugkerende koppels/gezinnen.
