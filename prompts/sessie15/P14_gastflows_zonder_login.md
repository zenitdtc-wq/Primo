# P14 — Klanten zonder login (gastflows)
Beslissing 16 dec 2026: klanten van zaken moeten NIET inloggen om Primo te gebruiken. Een account (e-mail + code, geen wachtwoord) alleen wanneer Primo iets per persoon moet onthouden.

1. Meld eerst (geen code): voor elke klantactie hieronder — vraagt de app nu een login? Route/component.
2. Zonder login (gast):
   - zaakpagina, kaart/aanbod, openingsuren, route, acties, reel, demo;
   - Primo-code scannen → pagina openen (zonder auto-check-in);
   - **reserveren/afspraak eenmalig**: naam + **e-mail verplicht** + telefoon optioneel; bevestigingsmail met .ics-bijlage ("zet in agenda") + herinnering; annuleer/wijzig-link met geheime token per reservatie (geen login);
   - **vooraf bestellen eenmalig**: naam + e-mail verplicht + telefoon optioneel + afhaaluur;
   - bestellen aan de toog met Bestelcode.
3. Mét account (vraag op het juiste moment, als beloning, nooit als poort vooraf):
   stempels sparen, tegoed (geverifieerd e-mailadres, §5.11.1), chat, push, "Mijn zaken", check-in, vertrouwensniveau voor vooraf bestellen, leeftijdsgebonden aanbod.
   Tekstvoorbeeld: "Wil je deze stempel bewaren? Vul je e-mail in — je krijgt een code, geen wachtwoord."
4. Gast → account: wie later een account maakt met hetzelfde e-mailadres of telefoonnummer, krijgt zijn gastreservaties en -bestellingen gekoppeld (na bevestiging met de code).
5. Misbruik: gastreservaties/-bestellingen met rate limit per telefoon/e-mail/IP en Turnstile waar al aanwezig; no-show-regels gelden ook voor gasten (op telefoon/e-mail).
6. Privacy (beslissing 16 dec):
   - e-mail/telefoon van een gast dient ALLEEN voor die reservatie/bestelling; niet automatisch naar "Volgen" of een mailinglijst;
   - optioneel vinkje, standaard UIT: "Hou me op de hoogte van nieuws van {{zaak}}" (aparte toestemming, gelogd);
   - bewaartermijn: 90 dagen na de reservatie-/afhaaldatum → verwijderen of anonimiseren (geplande job, test);
   - de zaak ziet de gegevens alleen voor haar eigen reservaties (RLS);
   - gastgegevens horen bij de zaak (Primo = verwerker); vermeld in docs/legal/01 en 02.
   - Geen WhatsApp-berichten in deze stap (later, Business Platform).
7. Migratie alleen als nodig (bv. guest_name/guest_contact op bookings/orders) → MIGRATION READY. RLS: gast leest zijn eigen reservatie alleen via de ondertekende link uit de bevestiging.
8. Tests: Playwright — reserveren en vooraf bestellen zonder login; stempel vraagt e-mail; koppeling gast→account. lint, i18n (nl-BE + en), build. Volgt de UI-regel (demo-stijl).
Commit "feat(klant): gastflows zonder login, account alleen waar nodig". Wacht op "push".
