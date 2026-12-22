# Verwerkersovereenkomst Primo
*Versie 1.0 · CONCEPT · art. 28 AVG/GDPR*

**Tussen** de uitbater (de "Verantwoordelijke"), zoals geïdentificeerd bij het activeren van de plek (naam, ondernemingsnummer, adres),
**en** OnePigeon, Harmoniestraat 42, 2300 Turnhout, ondernemingsnummer BE 1038.239.894, handelend onder de naam Primo (de "Verwerker").

## 1. Onderwerp
De Verwerker verwerkt persoonsgegevens van klanten van de Verantwoordelijke uitsluitend om de Primo-diensten te leveren die de Verantwoordelijke gebruikt (zaakpagina, stempelkaart, bestellen, reserveren, berichten, tegoed, klantenkaart, statistieken).

## 2. Gegevens en personen
- **Betrokkenen:** klanten en bezoekers van de zaak; personeel van de zaak dat Primo gebruikt.
- **Gegevens:** naam, e-mailadres, geboortedatum (leeftijdscontrole), bestellingen, reservaties, stempels, check-ins, tegoed-bewegingen, berichten tussen zaak en klant, notities van de zaak.
- **Chatberichten (klant ↔ zaak):** weergavenaam (zonder e-mailadres of telefoonnummer te tonen aan de andere kant), berichttekst (max. 1000 tekens, geen bijlagen in v1), gelezen-status en blokkades/meldingen. E-mailmeldingen bij ongelezen berichten (na 10 min, niet tussen 22:00 en 08:00) bevatten nooit de inhoud van het bericht. Berichten worden automatisch **na 12 maanden gewist**; de klant kan zijn eigen kant eerder wissen en meldingen bij misbruik zijn alleen voor de platformbeheerder zichtbaar.
- **Gastgegevens (klanten zonder account):** naam, e-mailadres, optioneel telefoonnummer en de aparte nieuwstoestemming bij een reservatie of bestelling zonder Primo-account. Ze dienen alleen voor die reservatie of bestelling (bevestiging, herinnering, wijzigen/annuleren, no-showregel van de zaak) en worden **90 dagen na de reservatie- of afhaaldatum** automatisch verwijderd of geanonimiseerd. De Verantwoordelijke ziet ze alleen voor haar eigen reservaties en bestellingen; ze worden niet automatisch toegevoegd aan volgers of een mailinglijst.
- **Geen** bijzondere categorieën (gezondheid, religie, …). De Verantwoordelijke zet zulke gegevens niet in vrije tekstvelden.

## 3. Verplichtingen van de Verwerker
1. Verwerkt alleen op **schriftelijke instructie** van de Verantwoordelijke; de instellingen in Primo gelden als instructie.
2. **Vertrouwelijkheid:** iedereen met toegang is gebonden aan geheimhouding.
3. **Beveiliging** volgens art. 32 AVG (bijlage A).
4. **Subverwerkers:** de lijst in bijlage B. Nieuwe subverwerkers meldt de Verwerker minstens **30 dagen vooraf**; de Verantwoordelijke kan bezwaar maken en de plek dan stopzetten zonder kosten voor de resterende periode.
5. **Bijstand** bij verzoeken van betrokkenen (inzage, wissen, export: de zaak kan klantgegevens exporteren en wissen vanuit Primo).
6. **Datalekken:** melding aan de Verantwoordelijke **zonder onredelijke vertraging en uiterlijk binnen 48 uur** na ontdekking, met de gekende informatie.
7. **Einde:** na het stopzetten of wissen van de zaak worden de gegevens na de herstelperiode van 30 dagen **gewist of geanonimiseerd**, behalve wat wettelijk bewaard moet worden (bv. tegoed-boekhouding).
8. **Audit:** de Verwerker geeft de informatie die nodig is om naleving aan te tonen (dit document, bijlage A, certificaten van subverwerkers). Een audit ter plaatse kan op kosten van de Verantwoordelijke, met 30 dagen voorafgaande kennisgeving.

## 4. Doorgifte buiten de EU
Alleen met passende waarborgen (EU-standaardcontractbepalingen of adequaatheidsbesluit), zie bijlage B.

## 5. Aansprakelijkheid en duur
Volgens de Algemene voorwaarden voor uitbaters. Deze overeenkomst loopt zolang de plek actief is en daarna zolang de Verwerker gegevens van de Verantwoordelijke bewaart.

## Bijlage A — Beveiligingsmaatregelen
Versleutelde verbindingen (HTTPS/HSTS); databasebeveiliging per rij (RLS) zodat een zaak alleen haar eigen gegevens ziet; rollen (eigenaar, manager, personeel, kijker); tweestapsverificatie voor eigenaars bij klantenkaart, exports, berichten, personeel en facturatie; logboek van gevoelige handelingen; dagelijkse back-ups [nakijken]; geen wachtwoorden (inloggen met eenmalige code); geheime sleutels nooit in de app of code; minimale gegevens.

## Bijlage B — Subverwerkers
Supabase (database/login/opslag, [regio]) · Cloudflare (hosting, beveiliging) · Resend (e-mail: inlogcodes, bevestigingen en herinneringen van reservaties en bestellingen, EU) · Mollie (betalingen, EU) · [Accountable] (facturatie, EU).

*Aanvaard digitaal bij het activeren van de plek; Primo bewaart naam, ondernemingsnummer, datum, uur en versie.*
