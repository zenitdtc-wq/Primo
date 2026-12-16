# P13 — Zaakgegevens vragen bij het aanmaken van een zaak
Probleem: bij aanmelden / "Maak je eigen Primo" wordt alleen het login-e-mailadres gevraagd. Er is geen apart contact-e-mailadres van de zaak, geen telefoon en geen ondernemingsnummer — nodig voor contact, facturatie via Peppol (btw-plichtig B2B) en de verwerkersovereenkomst (§7.10, docs/legal).

1. Meld eerst: welke velden vraagt de huidige flow (signup → zaak maken)? Welke kolommen bestaan al in `venues` (email, phone, whatsapp, kbo_number, kbo_status, address, …)?
2. Stap "Gegevens van je zaak" in de zaak-aanmaakflow (demo-stijl, één scherm, 390px):
   - **E-mailadres van de zaak** (voor klanten en voor Primo) — standaard ingevuld met het login-adres, aanpasbaar; vinkje "Facturen naar een ander adres" → extra veld factuur-e-mail.
   - **Telefoon / WhatsApp** (optioneel, Belgisch formaat valideren).
   - **Ondernemingsnummer (KBO/btw)** — verplicht vóór een plek betalend wordt of de proef afloopt; tijdens de proef mag "later invullen". Formaatcontrole BE0xxx.xxx.xxx (modulo-97). Geen externe KBO-check in v1.
   - **Naam van de onderneming** (juridische naam, kan verschillen van de zaaknaam) en **facturatieadres**.
3. Opslag: bestaande kolommen gebruiken; ontbrekende (billing_email, legal_name, billing_address) via migratie → MIGRATION READY. RLS: alleen owner (en admin) leest/wijzigt facturatievelden; manager/staff niet.
4. Studio → Instellingen → "Gegevens van je zaak": dezelfde velden later aanpassen. Wijzigen van KBO/facturatie = owner + 2FA.
5. Herinnering in de uitbaters-app als KBO ontbreekt: dag 21, 27 en 30 van de proef (samen met de proefmeldingen, geen extra pop-ups).
6. Admin-zakenlijst (P06): kolom "KBO ingevuld ja/nee".
7. Tests: modulo-97 (geldig/ongeldig), RLS (staff ziet geen facturatievelden), Playwright (zaak maken met en zonder KBO tijdens proef). lint, i18n (nl-BE + en), build.
Commit "feat(onboarding): gegevens van je zaak (e-mail, telefoon, KBO, facturatie)". Wacht op "push".
