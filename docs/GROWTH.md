# Groei: hoe vinden mensen Primo, en hoe bereiken we tieners?

Gecontroleerd op 4 december 2026. Bronnen onderaan. Geen juridisch advies: punten met ⚖ gaan naar OPEN_CHECKS.

## Deel 1 — Anna wil een boeket kopen

Anna woont in Turnhout en wil bloemen. Ze opent Google Maps en tikt "bloemist". Daar moet Primo dus ook zijn: we gaan niet proberen Anna's gewoonte te veranderen, we zorgen dat Primo op haar weg ligt.

### Eerlijk antwoord eerst
In het begin komen de meeste klanten via de zaken. Dat is normaal voor een platform als Primo: elke zaak brengt haar eigen klanten mee (QR aan de toog, uitnodigingslinks, het welkomstpakket). Klanten die Primo zelf gaan opzoeken, komen pas als er genoeg zaken per vak in de stad op staan. Zonder bloemist op Primo kan Anna daar geen bloemen vinden. Daarom: **eerst dichtheid in één stad** (meerdere zaken per vak in Turnhout), dan de wegen hieronder.

### Waar Anna al kijkt, daar staat Primo
1. **Google-bedrijfsprofiel van elke zaak (gratis, nu):** bij het instappen zetten we samen met de uitbater de Primo-pagina als website-link en als bestel- of afspraaklink in zijn Google-bedrijfsprofiel. Anna tikt in Maps op de bloemist, op "Website" of "Bestellen", en komt op de Primo-pagina. Stap toevoegen aan de onboarding (Studio: "Zet je Primo-link in Google").
2. **Primo-pagina's die Google goed leest (staat in prompt 19):** elke zaakpagina vooraf gerenderd met naam, adres, aanbod en LocalBusiness-gegevens.
3. **Stads- en vakpagina's:** `primoapp.org/turnhout/bloemisten`, `/turnhout/bakkers`… met de zaken die op Primo staan, plus de momentpagina's (trouw, geboorte…). Pas tonen vanaf 2 à 3 zaken per vak, anders is de pagina leeg. Let op: de landingspagina noemt de stad niet (eerdere keuze); deze vakpagina's zijn aparte pagina's.

### Wie al op Primo zit, ontdekt de rest
4. **Ontdek je buurt in de app (gebouwd in de demo):** Anna kent Primo van haar café. Onder Info zoekt ze "bloemist" en vindt Bloemist Roos. Alleen zaken en dromers die op Primo staan, geen gewone gids.
5. **Klanten nodigen zaken uit (gebouwd in de demo):** staat haar bloemist er niet op? "Nodig uit via WhatsApp": een vriendelijk bericht met een link. Komt de zaak erbij, dan krijgt Anna een bericht. Klanten worden zo verkopers voor Primo, gratis.
6. **Verras iemand (gebouwd in de demo als knop, nog niet uitgewerkt):** Anna stuurt bloemen naar Lisa. Lisa krijgt een cadeaulink in WhatsApp en komt zo zelf op Primo. Elk cadeau = een nieuwe gebruiker.
7. **Weekendplanner, quests en partners:** de bloemist zit in de stadsquest, in een "Wat doen we vandaag?"-plan, of als partner van de trouwzaak (momenten). Zo komt Anna er via iets leuks.

### Buiten de app
8. **Raamsticker en QR uit het welkomstpakket**, ook op zakjes, kassabonnen en visitekaartjes: "Bestel ook via Primo".
9. **Dromers en tieners delen hun pagina** met vrienden en klasgenoten (deel 2): elke dromer brengt zijn volgers mee.
10. **Lokale partners:** handelaarsvereniging, stadsmarketing, evenementen (een stadsquest tijdens een kerstmarkt), scholen en VDAB.
11. **Kleine betaalde proeven, pas later:** Google- of Instagram-advertenties op "bloemen bestellen Turnhout" naar de vakpagina. Klein budget, meten, alleen doorzetten als het werkt.

### Volgorde
| Wanneer | Wat |
|---|---|
| Nu, bij elke nieuwe zaak | Google-link in het bedrijfsprofiel, sticker en QR, uitnodigingslinks |
| Vanaf ±30 zaken in Turnhout | Ontdek je buurt, klanten nodigen zaken uit, vakpagina's per stad |
| Daarna | Verras iemand (cadeaulinks), stadsquest met de stad, kleine advertentieproeven |

### Meten
Per nieuwe klant: hoe kwam die binnen (QR van een zaak, uitnodiging, Google-link, vakpagina, Ontdek, klanttip, cadeaulink)? Zo zien we welke weg werkt. Alleen tellingen per weg, geen personen volgen (`utm_source`/`utm_medium` en een veld `joined_via`, dat al in de klantkaart staat).

## Deel 2 — Tieners: dromen vanaf 16

### Wat de wet zegt (België)
- Een eigen onderneming starten kan pas vanaf 18. Er liggen wetsvoorstellen om dat vanaf 15 jaar mogelijk te maken, maar dat is (voor zover gevonden) geen wet.
- Wel kan een tiener vanaf 16 jaar als jobstudent of als helper meewerken in de eenmanszaak van een ouder.
- Op school bestaan de **Vlajo Mini-ondernemingen**: leerlingen uit de derde graad secundair richten samen een bedrijfje op, met marktonderzoek, startkapitaal en verkoop, begeleid door Vlajo.
- Betalen via Stripe: onder 18 moet een ouder of voogd eigenaar van het account zijn; de account-types die een platform als Primo meestal gebruikt (Express/Custom), vragen 18 jaar. Dus: geen betalingen voor tieners via Primo.
- Privacy: in België mag een kind vanaf 13 jaar zelf toestemming geven voor een online dienst. Voor een openbare pagina met commerciële bedoeling vragen we toch een bevestiging van een ouder (⚖).

### Primo Start Junior (16 en 17 jaar)
- **Wat wel, gratis:** een droompagina (werk in foto's, wat je wil aanbieden, volgers, wachtlijst per dienst), de deelkit, de startchecklist, een mentor (ouder, leraar, Vlajo-coach) die meekijkt.
- **Wat niet:** boekingen, betalingen, prijzen die je aanrekent, berichten naar al je volgers. Vanaf 18: met één tik over naar Primo Start (en dan het statuut student-zelfstandige, 18–25).
- **Bescherming:** alleen voornaam (of merknaam) en gemeente, nooit adres, telefoon of e-mail op de pagina; geen chat met onbekenden, alleen "Zet me op je wachtlijst"; foto's van je werk, een ouder of voogd bevestigt de pagina via e-mail; melden en verbergen met één tik.
- **Mini-ondernemingen op school:** een klas maakt een teampagina onder een geverifieerde school (bestaat al: school-orgs, §7.4). Bestellingen lopen als aanvraag; de mini-onderneming regelt de betaling volgens de afspraken van Vlajo, buiten Primo.
- **Reclame in de app:** 16- en 17-jarigen krijgen de Junior-versie ("Toon nu al wat je kan"), zonder prijzen of betaalknop; jonger dan 16: geen Primo-reclame.
- **Hoe we tieners bereiken:** via scholen en Vlajo (klasproject: "Maak je droompagina"), via hun vrienden (elke dromer deelt zijn pagina), via jeugdhuizen, en via de spellen in de zaken waar ze komen.

### Beslist (4 december 2026)
1. **Junior vanaf 16.** Jonger dan 16: geen droompagina, geen Primo-reclame.
2. **Vlajo aanspreken** voor een klasproject "Maak je droompagina" (eerste bericht: docs/outreach/vlajo.md). Matei kan zich ook als gastspreker aanbieden via Vlajo's "Ondernemers voor de Klas".

## Bronnen
- VLAIO, Veelgestelde vragen statuut student-zelfstandige (18 jaar om te starten; meewerken in de zaak van een ouder vanaf 16)
- De Kamer, wetsvoorstellen 54K2894 (2018) en 56K0737 over minderjarige ondernemers vanaf 15 jaar
- Vlajo, programma secundair onderwijs (Mini-onderneming); VLAIO-nieuws over de Mini-onderneming van het Jaar
- Stripe Support, "Age requirement to create a Stripe account"
- Wet van 30 juli 2018, art. 7 (digitale toestemming vanaf 13 jaar)
