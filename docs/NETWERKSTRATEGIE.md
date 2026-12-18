# Netwerkstrategie Primo (concept, 17 dec 2026)

Status: **Later-lijst** — niet bouwen vóór de pilots. Eerst product en klantenbinding (retentie) bewijzen.
Kernregel: **je verdient alleen aan een netwerk dat je vertrouwt.** Eén keer verkeerd pushen en uitbaters én klanten haken af.

---

## 1. Rollen en gegevens (GDPR)
| Gegevens | Wie is verantwoordelijke | Wat Primo mag |
|---|---|---|
| Uitbater (contract, facturatie) | **OnePigeon/Primo** | aanbiedingen voor Primo-diensten en partnerdeals (B2B, gerechtvaardigd belang + afmeldlink) |
| Klanten van een zaak (volgers, stempels, reservaties, bestellingen) | **de zaak** | alleen verwerken in opdracht van de zaak (verwerkersovereenkomst, docs/legal/02). **Niet** gebruiken voor eigen marketing van Primo |
| Primo-account van de klant (login, weergavenaam) | **Primo** | alleen wat in de gebruiksvoorwaarden staat; eigen marketing **enkel met aparte, uitdrukkelijke opt-in** (niet vooraf aangevinkt, los van toestemming voor een zaak) |
| Geaggregeerde cijfers (drukte, bezoeken per uur) | Primo | alleen anoniem en geaggregeerd (minstens k ≥ 5 zaken per cijfer), nooit herleidbaar tot één zaak of persoon |

## 2. Verdienmodellen uitbaters (B2B)
| Idee | Inkomsten | Drempel |
|---|---|---|
| Extra's op het abonnement: Spelen, chat + WhatsApp, productimport (CSV), extra plek, AI-portret, uitgebreide statistieken | meerprijs per maand | na de pilots |
| Diensten: pagina inrichten bij onboarding, fotoshoot, drukwerkpakketten (menukaarten, stickers, tafel-QR's) | eenmalige prijs / marge | nu al |
| **Primo-ledenvoordeel**: groepsaankoop met brouwerijen, groothandels, betaalterminals/Payconiq, verzekeraars, boekhouding | doorverwijsvergoeding | vanaf ~30–50 zaken |
| Betalingen / tegoed (Mollie) | kleine, transparante platformvergoeding per online betaling | als betalen gebouwd is (§5.11.1-regels) |
| Lokale benchmark ("jouw vrijdag vs. Turnhout") | premiumoptie | vanaf voldoende zaken per stad (k ≥ 5) |
| Stadspartnerschap (Stad Turnhout, handelaarsvereniging, centrummanagement): stadsbrede acties, kerstroute, stempelpaspoort, campagnes | betaald door stad/vereniging | vanaf ~30 zaken in één stad |

## 3. Waarde voor klanten (B2C) — alleen met opt-in
- **"Ontdek in Turnhout"**: klant kiest zelf om andere zaken te zien; zaken kunnen betalen voor een plaats die **duidelijk "Gesponsord"** heet.
- Stadsbrede belevingen: stempelpaspoort over zaken heen, kroegentocht, evenementenkalender, "Wat doen we vandaag?".
- **Primo-cadeaubon** geldig bij deelnemende zaken — **eerst juridisch laten nakijken** (regels voor waardebonnen, mogelijk e-geld).
- Eigen Primo-nieuwsbrief/push: alleen met aparte opt-in; frequentielimiet.

## 3b. Kruisbestuiving tussen zaken (klanten van zaak A ontdekken zaak B)
Principe: **de uitbater kiest, de klant kiest** — geen algoritme dat klanten zonder toestemming doorstuurt.
| Mechanisme | Hoe | Privacy | Wanneer |
|---|---|---|---|
| **Buren-tips** ("Rita raadt ook aan") | uitbater kiest zelf 1–3 bevriende zaken (complementair: bakker ↔ koffiebar, barbier ↔ bar ernaast); wederzijds akkoord; kaartje op Over ons/Nu | geen klantdata gedeeld | **al bij de pilots** |
| **Kruisbon tussen 2 zaken** | "Toon je bestelling bij Bakkerij Mie → 10% bij Kaashuis Merel" — afgesproken tussen 2 zaken, verzilverd via Primo-code | alleen een code, geen gegevens | pilots / kort erna |
| **Primo-route / stempelpaspoort** | 3–6 zaken vormen een route (kerstroute, kroegentocht, "Zaterdag in Turnhout"); stempel bij elke zaak; volle kaart = beloning (geen alcohol als prijs voor min-18; nooit "gratis alcohol") | stempels per zaak; route-overzicht alleen voor de klant zelf | **pilot-experiment met de 5 pilots** |
| **Gezamenlijke events** | spotlight die meerdere zaken delen (quiz-avond, braderie, markt) | geen | na P07e |
| **"Neem een vriend mee"** | klant deelt een link; vriend krijgt welkomststempel, klant een extra stempel (binnen dezelfde zaak) | link zonder persoonsgegevens | na P14 |
| **"Ontdek in Turnhout"** | lijst/kaart van Primo-zaken voor klanten die dat zelf aanzetten; gesponsorde plaatsen gelabeld | opt-in op Primo-niveau | ~30–50 zaken |
| **"Klanten van X komen ook graag bij Y"** | gebaseerd op geaggregeerde co-bezoeken | alleen met Primo-opt-in, k ≥ 5, nooit voor gevoelige sectoren | ~100 zaken |
| **Uitbaters brengen uitbaters** | uitbater die een collega aanbrengt: 1 maand gratis voor beiden | contractueel | vanaf nu |

Regels: zaken bepalen zelf met wie ze samenwerken; standaard **geen** suggesties binnen dezelfde sector (geen concurrent doorsturen) tenzij beide akkoord; elke kruispromotie toont van wie ze komt; uitzetten met één tik; meetpunt: % klanten dat ≥ 2 zaken volgt.

## 3c. Primo als bestemming: klant van een zaak → Primo-gebruiker → klant van nieuwe zaken
Doel: Primo wordt een **merk voor de klant** ("even in Primo kijken"), niet alleen een tool van de uitbater. Hoe groter het Primo-publiek, hoe meer een zaak de €30 waard vindt (nieuwe klanten), hoe meer zaken, hoe meer reden voor klanten.

**Het vliegwiel**
1. **Instap bij de zaak** (QR aan tafel, stempel, reservatie, bestelling) — zonder login (P14).
2. **Primo-account op het juiste moment**: "Bewaar je stempel", "Volg je bestelling", "Chat met de zaak", "Verjaardagsverrassing" → e-mail + code. Het account heet uitdrukkelijk **Primo-account** ("Eén Primo-account voor al je zaken in Turnhout").
3. **De app op het beginscherm is "Primo"**, niet die ene zaak (PWA, P10): één icoon voor alle zaken. Installatievoorstel pas na een waardevol moment (2e bezoek, stempel), nooit bij het eerste scherm.
4. **Primo-thuis voor de klant** (primoapp.org na login): *Mijn zaken* (alle gevolgde zaken met stempels en niveaus), *Vandaag/dit weekend* (spotlights, events, acties van gevolgde zaken), *Mijn reservaties & bestellingen*, *Stempelpaspoort / routes*, *Ontdek* (opt-in).
5. **Ontdekken → nieuwe zaak**: via Ontdek, routes, gezamenlijke events, buren-tips; **welkomstvoordeel "Eerste bezoek via Primo"** (bv. welkomststempel of klein extraatje), **betaald door de zaak** als klantenwerving — dat is meteen het verkoopargument naar uitbaters ("Primo brengt je nieuwe klanten").
6. **Terugkomen**: "Dit weekend in Turnhout" (opt-in, max 1x per week), seizoensroutes (kerst, zomer), spellen-klassement per stad (P16), verjaardagsbericht van gevolgde zaken.

**Merk en evenwicht**
- Zaakpagina blijft in de Look van de zaak (hun identiteit); Primo is het kader: kleine "via Primo"-chip, het menu, het account, de app-icoon.
- Uitbaters zien in Studio: "**X nieuwe klanten kwamen via Primo**" — bewijs van meerwaarde.

**Gegevens (laten nakijken)**: de lijst "Mijn zaken" en de Primo-accountinstellingen zijn data van **Primo** (gebruiksvoorwaarden + toestemming bij het volgen); bestellingen, reservaties, notities en stempels bij één zaak blijven data **van die zaak** (Primo = verwerker). Ontdek/aanbevelingen alleen met aparte opt-in; nooit gegevens van zaak A tonen aan zaak B.

**Meetpunten**: % bezoekers dat een Primo-account maakt · % accounts met de PWA geïnstalleerd · % accounts dat ≥ 2 zaken volgt · aantal eerste bezoeken "via Primo" per zaak per maand · wekelijks actieve Primo-gebruikers per stad.

**Volgorde**: nu → P14 (gast zonder login) + account op het juiste moment + P10 (PWA "Primo") + *Mijn zaken*; ~30–50 zaken → Ontdek, welkomstvoordeel via Primo, weekoverzicht; ~100 → co-bezoek-suggesties en stadsklassementen.

## 3d. "Feest regelen" — gecentraliseerd plezier
Eén aanvraag voor verjaardag/feest/huwelijk/teamuitstap → max. 5 geschikte zaken per categorie (zaal, taart, traiteur, DJ/band, kapper, bloemen…) → offertes naast elkaar → kiezen → reservaties bij die zaken. Uitgewerkt als concept in `prompts/sessie15/P18_feest_regelen.md` (vanaf ~30–50 zaken). Sterkste vorm van kruisbestuiving: één feest = meerdere Primo-zaken.

**Live momenten** (demo-tegel "Live moment" bij de uitbater) zijn iets anders: de zaak zet iets spontaan live ("Happy hour nu 30 min", "Verse wafels uit de oven", "Laatste 3 plekjes vanavond") → verschijnt meteen bij volgers (reel, pop-up, later push). Hoort bij P07e/P08.

## 3e. Uitjes & samen
Koppels (date-avond, prille koppels), verveelde gezinnen (weekendplan), vrijgezellen (via Feest regelen) en vriendengroepen: Primo plant 2–3 zaken in één uitje, met spellen en vragenkaarten aan tafel. Concept: `prompts/sessie15/P19_uitjes_en_samen.md`. Grenzen: Primo koppelt geen mensen, geen drinkspellen, "Dichtbij"-vragen romantisch maar nooit expliciet, antwoorden lokaal.

## 3f. Belevingszaken & Primo-deals
Wellness/massage, B&B, activiteiten (escape room, arcade zonder kansspelen, bowling, lasergame, karting, minigolf), workshops: nieuwe categorieën + **eerlijke deals** die de zaak zelf instelt (geen verplichte diepe korting zoals bij dealsites). Zichtbaar bij "Iets doen met z'n tweeën", gezinsplannen en Ontdek. Vooraf betalen/waardebonnen pas na juridisch advies. Zie P19.

## 3g. Ontdek-segmenten
Ontdek naar wat de klant wil doen: Eten & drinken, Uitgaan, Ontspannen, Beleven, Cultuur, Leren & maken, Overnachten, Shoppen & handig (onderaan). Zaak = 1 hoofd + max. 2 extra segmenten. Dwarse filters: met wie, wanneer, budget, deal, binnen/buiten. "Vandaag in Turnhout"-rij bovenaan. Segment pas zichtbaar vanaf 3 zaken; lege segmenten = prospectielijst. Zie P19 (B48).

## 3h. Basisvermeldingen & vraag-teller
Zaken die nog niet op Primo zijn, verschijnen in Ontdek als neutrale vermelding uit **OpenStreetMap** (ODbL, met vermelding; nooit Google-data opslaan). Klanten tikken "Ik wil deze zaak op Primo 👍"; weergaven anoniem geteld. Matei stapt binnen met echte cijfers: *"Deze maand bekeken 38 mensen je vermelding en 12 tikten 'Ik wil deze zaak op Primo'."* Bij 0: gewone pitch. Claimen via KBO-flow; verwijderen op verzoek. Meeste 👍 = eerste bezoek. Zie P20 (B49).

## 4. Harde grenzen (spec-stijl)
1. **Nooit** persoonsgegevens verkopen of delen met partners; partners krijgen alleen geaggregeerde, anonieme cijfers of niets.
2. **Nooit** klanten van een zaak benaderen namens Primo of een partner op basis van de toestemming die ze aan die zaak gaven.
3. Reclame is altijd herkenbaar ("Gesponsord"/"Advertentie"), met de naam van de adverteerder.
4. Uitgesloten (§6.2 / §9): tabak en e-sigaretten, kansspelen en loterij, geneesmiddelen; alcohol nooit voor min-18 (bier/wijn min-16), nooit als "gratis" voor anonieme bezoekers, nooit in pop-ups voor niet-ingelogde gebruikers. Volg de Belgische zelfregulering voor alcoholreclame.
5. Zaken kunnen cross-promotie uitzetten (eigen pagina toont geen andere zaken).
6. Frequentielimiet: max. 2 commerciële berichten per klant per maand vanuit Primo, max. 1 per uitbater per maand voor partnerdeals; altijd afmelden met één tik.
7. Commissies en partnerschappen transparant vermelden in de algemene voorwaarden (docs/legal/03) en de privacyverklaring (01).
8. Geen dark patterns: geen verborgen opt-ins, geen nep-schaarste, geen misleidende "Gesponsord"-labels.

## 5. Volgorde
1. **Nu → pilots:** product, retentie, verhalen van tevreden uitbaters. Diensten (inrichten, drukwerk) mogen al.
2. **~30–50 zaken:** Primo-ledenvoordeel, "Ontdek in Turnhout" (opt-in), eerste stadsgesprek.
3. **~100 zaken / meerdere steden:** benchmarks, stadspartnerschappen, betaalvergoeding, cadeaubon (na juridisch advies).

## 6. Te laten nakijken (Liantis / UNIZO / jurist)
- Waardebonnen/cadeaubon en eventuele e-geldregels.
- Doorverwijsvergoedingen en vermelding op facturen (btw).
- Gebruiksvoorwaarden Primo-account + aparte marketing-opt-in.
- Platformvergoeding bij betalingen (Mollie-voorwaarden, btw).

## 7. Meetpunten (wanneer is het netwerk "rijp"?)
- Retentie uitbaters na 3 en 6 maanden.
- Aantal actieve klanten per zaak per maand; % klanten met account.
- % klanten dat meer dan één zaak volgt (netwerkeffect).
- Signaal om te starten: klanten die zelf vragen "waar is er vanavond iets te doen?".
