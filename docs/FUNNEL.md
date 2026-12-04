# Primo-funnel: van speler naar betalende gebruiker

Hoe mensen die in een zaak spelen, Primo Start ontdekken en uiteindelijk een betaald plan nemen. Wat al gebouwd is in de demo, wat nog beslist moet worden, en hoe we meten. Eerlijk en zonder trucs: geen valse cijfers, geen aftellers, geen druk.

## 1. De trechter

| Stap | Wat de persoon doet | Waar | Status |
|---|---|---|---|
| 1. Plezier | speelt een spel, doet een quest, gebruikt de app van de zaak | Spelen, quests, weekend | gebouwd |
| 2. Zien | krijgt na een leuk moment "Heb jij een droom?" (max. 1 keer per 30 dagen) of vindt het onder Info | pop-up, Info, kaart voor uitbaters | gebouwd |
| 3. Proberen | maakt in 1 minuut een **voorproef van zijn eigen Primo-pagina**: naam, vak, slogan, kleur, en ziet ze meteen | Droompagina-voorproef in de app | gebouwd |
| 4. Bewaren | bewaart de voorproef als concept, komt later terug via Info | in de app | gebouwd |
| 5. Starten | tikt "Zet mijn pagina live": primoapp.org/start opent met het concept al ingevuld (naam, vak, slogan, kleur) | primoapp.org | te bouwen op de site (lezen van de parameters) |
| 6. Account | maakt een account, ziet wat Primo Start kost en kiest | primoapp.org | te bouwen |
| 7. Waarde | eerste volgers, eerste wachtlijst, eerste boeking | Primo | gebouwd (wachtlijst, boekingen) |
| 8. Betalen | Primo Start actief (€9/maand) zodra boekingen, betalingen en berichten nodig zijn, met ondernemingsnummer (zie §3) | Primo | beslist, te bouwen |
| 9. Doorgeven | uitbaters en dromers sturen anderen door | Primo | voorstel |

**Waarom de voorproef de belangrijkste stap is:** een droom wordt pas echt als je je eigen naam op een echte pagina ziet staan. Van "misschien ooit" naar "dit kan ik morgen hebben". Daarom gaat de grote knop in de pop-up nu naar de voorproef, niet naar de website.

## 2. Meer mensen bovenaan de trechter (voorstellen)

1. **"Gemaakt met Primo" op elke zaakpagina:** een klein, net label onderaan elke publieke pagina van een zaak: "Ook zo'n pagina? Primo, een stap dichterbij". Elke zaak wordt zo een uithangbord. Vraag: mag een betalende zaak het uitzetten? (voorstel: ja, vanaf het hogere plan)
2. **Quest-prijs met een knipoog:** bij het einde van een quest, naast de prijs: "Zelf ooit een zaak die in een quest staat? Maak je droompagina." Telt mee in de 30-dagenregel.
3. **Scholen en VDAB** (staat al in het plan): klassen maken samen hun droompagina in de les; de leraar krijgt een meekijk-account.
4. **Uitbaters als ambassadeur:** de kaart onderaan hun menu ("Ken je een dromer?") met een eigen doorstuurlink. Wat krijgt de uitbater ervoor? (te beslissen, zie §5)

## 3. Betalen op het juiste moment

Mensen betalen als het iets oplevert, niet als ze het nog moeten geloven. Dus de vraag om te betalen komt op een moment van waarde:

- de eerste **boekingsaanvraag** komt binnen, terwijl boekingen nog niet aan staan;
- de **wachtlijst** voor een dienst haalt 10 mensen;
- de dromer wil zijn eerste **bericht naar alle volgers** sturen;
- een zaak wil een **stoel of tafel verhuren** aan een starter.

Op zo'n moment: één duidelijke kaart met wat het plan kost, wat je erbij krijgt, en dat je maandelijks kan stoppen (alleen als dat echt zo is in de voorwaarden). Geen aftellers, geen "laatste kans".

## 4. Meten

Alleen tellingen, geen personen volgen:

- `promo_events`: getoond, voorproef geopend, concept bewaard, naar de site, "Nu niet", "Niet meer tonen".
- Op primoapp.org (met `utm_source=app`): bezoek, account gemaakt, pagina live, eerste betaling.
- Elke maand: het percentage per stap. De zwakste stap is waar we het volgende verbeteren.

**Proeven (A/B), één tegelijk:** twee teksten voor de pop-up; pop-up na een gewonnen spel of na een quest; de voorproef met of zonder voorbeeldfoto's per vak. Pas iets definitief aan als het verschil duidelijk is over genoeg mensen.

## 5. Wat Matei nog moet beslissen

1. **Is een droompagina gratis? BESLIST (4 december 2026): ja.** Gratis: je pagina, je werk in foto's, volgers, een wachtlijst per dienst (fases idee en oefenen). Betalen pas als je boekingen, betalingen en berichten naar al je volgers wil: dat is de fase *actief*, met een geldig ondernemingsnummer, aan €9 per maand excl. btw (spec §7.2 en §7.9; gratis mogelijk voor leden van een geverifieerde school of VDAB-traject). De betaalvraag komt dus vanzelf op een moment van waarde: de eerste boeking.
2. **Proefperiode voor zaken? BESLIST (4 december 2026): elke zaak krijgt 30 dagen gratis, alles van Pro, zonder kaart.** Korter dan de vroegere 2 maanden, zodat de stap naar betalen dichterbij ligt. Kiezen kan op elk moment tijdens de proef, betalen pas op dag 31. Founders (eerste 10 zaken) die Pro kiezen tijdens de proef betalen €29 vast voor 24 maanden. In de uitbater-app: een proefkaart op de startpagina, het scherm *Je plan* met *Wat Primo je al opbracht* (echte tellingen) en meldingen op dag 21, 27 en 30. Zonder plan na dag 30: pagina blijft zichtbaar, bestellen, stempels en berichten pauzeren, niets gaat verloren (spec §7.9).
3. **Prijzen zaken:** €25 (basis) en €49 (pro) staan in de spec maar worden eerst getest met de eerste 10 zaken (OPEN_CHECKS 15). Klanten zien in de app nooit prijzen van Primo. Uitbaters zien in *Je plan* de prijzen uit `platform_settings`, met het label *voorlopig* zolang OPEN_CHECKS 15 open staat.
4. **Doorverwijzen:** wat krijgen een uitbater of dromer als ze iemand aanbrengen die betaalt? (bv. een maand gratis). Pas beloven als het geregeld is.
5. **"Gemaakt met Primo"-label:** voor iedereen, of uit te zetten vanaf een bepaald plan?

## 6. Spelregels voor de funnel

- Reclame is altijd herkenbaar als reclame ("Reclame van Primo").
- Nooit tijdens een spel, een quest-vraag, een boeking of een betaling. Hoogstens 1 keer per 30 dagen. Nooit voor wie jonger is dan 18. "Niet meer tonen" werkt meteen en overal.
- Geen verzonnen cijfers ("50 dromers gingen je voor") tenzij ze echt zijn en kloppen op het moment dat je ze toont.
- Geen inkomensbeloftes. Wel echte verhalen van echte dromers, met hun toestemming.
- Opzeggen moet even makkelijk zijn als beginnen.
- Te laten nakijken: OPEN_CHECKS 42.
