# P15 — Chat tussen zaak en klant (v1, zonder AI)

Lees AGENTS.md en docs/PRIMO_SPEC.md §16.2 (Private chat), §16.4 (Push), §16.4.1 (Meldingen-inbox), §16.1 (membership). Stap 1: alleen een plan (wat bestaat: follows, notifications, push_subscriptions, Resend-Edge-Function, realtime.ts), wacht op mijn "go". Mag in 2 delen (A = data + klantkant, B = Studio-inbox + meldingen).

## Uitgangspunten (beslissing Matei, 17 dec)
- Geen AI. Gewone chat: tabellen `conversations` + `messages` (zoals §16.2), Supabase Realtime voor live, meldingen via de bestaande inbox/bel en **e-mail als terugvalkanaal** (Resend). Web-push volgt met P10/PWA.
- **Klant heeft een account nodig om te chatten** (e-mail + code, geen wachtwoord). Gasten zonder account (P14) kunnen vanuit hun bevestigingsmail "Stel een vraag over je reservatie" tikken → inloggen met code → het gesprek opent aan die reservatie gekoppeld.
- **Weergavenaam**: bij het eerste gebruik vraagt Primo "Hoe mag de zaak je noemen?" (voornaam of bijnaam, 2–30 tekens, geen e-mail/telefoon in de naam). Aanpasbaar in /me → "Mijn naam in berichten". Nooit e-mailadres of telefoon zichtbaar voor de andere kant.
- Zaakkant: berichten verschijnen met de zaaknaam (+ optioneel voornaam van het teamlid, bv. "Rita · De Kroon").

## Klantkant
1. Knop "Stuur een bericht" op de zaakpagina (volgens de chatmodus van de zaak) en "Vraag over je reservatie/bestelling" bij een eigen reservatie of bestelling.
2. **FAQ eerst**: vóór een nieuw gesprek toont Primo openingsuren, vakantie, adres/route, reservatie-info; "Staat je antwoord hier niet? Stuur je vraag".
3. Chatvenster in Primo-stijl (Look van de zaak): tekst ≤ 1000 tekens, optioneel 1 foto (zelfde upload-regels als P07d, zonder filterkeuze), gelezen-vinkje, "Antwoordt meestal binnen X" (pas vanaf 10 gesprekken).
4. Klant kan een zaak dempen of blokkeren; meldknop → admin-wachtrij.
5. Mijn berichten: overzicht van alle gesprekken in /me + teller op de bel.

## Zaakkant (Studio)
6. Tab "Berichten": inbox met ongelezen-teller, gesprek openen, antwoorden, snelle antwoorden (opgeslagen zinnetjes), gesprek "Gesloten", toewijzen aan teamlid (rollen owner/staff; viewer alleen lezen).
7. **Chatmodus** per zaak: Uit · Alleen over reservaties en bestellingen (standaard) · Open voor volgers/leden. **Chaturen** (bv. 10–17u) + automatisch antwoord buiten die uren met verwachte antwoordtijd.
8. Zaak kan zelf een gesprek starten **alleen** met klanten die een open reservatie/bestelling hebben of marketing-toestemming gaven.

## Meldingen
9. Nieuw bericht → item in de Meldingen-inbox (bel + teller) voor de ontvanger.
10. **E-mail-terugval**: als het bericht na 10 min nog ongelezen is → één mail "Je hebt een nieuw bericht van {zaak}" met knop naar het gesprek (zonder de volledige berichttekst in de mail; max 1 mail per gesprek per 6 uur; uitschakelbaar per zaak in de klantinstellingen). Uitbater: zelfde, naar het Primo-e-mailadres uit venue_billing.
11. Stille uren 22–08u: geen mails, berichten komen wel binnen.

## Veiligheid & privacy
12. RLS: alleen de klant van het gesprek en actieve owner/staff van die zaak lezen/schrijven; viewer alleen lezen; admin alleen bij een melding (rapport). Rate limits: 20 berichten/uur/gesprek/kant, klant max 1 bericht/minuut zolang de zaak niet antwoordde, max 3 open gesprekken per klant per zaak.
13. Bewaartermijn 12 maanden (geplande job), klant kan zijn kant wissen; vermelden in docs/legal/01 (privacy) en 02 (verwerker).
14. Geen telefoonnummers/e-mails automatisch zichtbaar; waarschuwing bij het typen van een telefoonnummer/IBAN ("Deel liever geen persoonlijke gegevens in de chat").

## Tests
15. Unit + RLS-tests (lokale Supabase, 0 skipped): vreemde klant/zaak kan niets lezen; viewer kan niet schrijven; rate limits.
16. Playwright met 2 contexten: Lotte stuurt een vraag over haar reservatie → Rita ziet live + bel-teller → Rita antwoordt → Lotte ziet live; buiten chaturen automatisch antwoord; ongelezen na 10 min → mail in de lokale mailbox.
17. Voeg dit verhaal toe aan E2E-FULL Deel D ("Vraag over de reservatie").

Regels: migratie → "MIGRATION READY: <bestand>" en wachten. Checks: typecheck, lint, i18n:check, vitest (lokale Supabase, 0 skipped), build, wires:check, Playwright + 390px-screenshots. Niet pushen zonder mijn "push". Na push: merge lokaal → MAIN KLAAR → Matei db push → git push.
