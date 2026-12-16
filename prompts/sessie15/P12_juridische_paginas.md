# P12 — Juridische pagina's, aanvaarding en bewijs
Lees docs/legal/00_LEES_MIJ.md en 01–05. Dit zijn CONCEPTEN; toon bovenaan elke pagina tijdelijk niets extra (geen "concept"-label publiek), maar zet ze pas live na mijn "akkoord juridisch nagelezen".

1. Pagina's (statisch, nl-BE + en, demo-stijl volgens UI-regel, leesbaar op 390px):
   /privacy (01), /verwerkersovereenkomst (02), /voorwaarden/uitbaters (03), /voorwaarden (04), /beveiliging (05). Footer-links op alle publieke pagina's. Inhoud uit markdown, geen hardgecodeerde tekst in componenten.
2. Versies: tabel `legal_documents` (slug, version, published_at, content_hash) en `legal_acceptances` (id, user_id, venue_slot_id nullable, slug, version, accepted_at, ip_hash, user_agent). Migratie → MIGRATION READY.
3. Aanvaarding:
   - Klant: bij aanmelden een zin "Door verder te gaan aanvaard je de gebruiksvoorwaarden en lees je hoe wij met je gegevens omgaan (privacy)." + links; registreer acceptance (voorwaarden v1, privacy v1). Geen vooraf aangevinkte vakjes voor optionele dingen (push, nieuwsbrief): die apart en uit.
   - Uitbater: bij activeren van een plek (of bij de eerste login als uitbater) een scherm met twee vakjes: "Ik aanvaard de algemene voorwaarden voor uitbaters" en "Ik aanvaard de verwerkersovereenkomst"; naam + ondernemingsnummer zichtbaar; zonder beide geen activatie.
   - Nieuwe versie gepubliceerd → bij volgende login opnieuw aanvaarden (uitbaters verplicht; klanten: melding + aanvaarden bij volgende actie).
4. Mijn profiel: "Mijn gegevens downloaden" (JSON) en "Account wissen" nakijken of ze bestaan en werken; anders melden (bouwen = aparte prompt).
5. Admin: per zaak zien welke versie aanvaard werd en wanneer.
6. Tests: RLS (gebruiker ziet alleen eigen acceptances), Playwright (zonder vakjes geen activatie), i18n, build.
Commit "feat(legal): juridische pagina's + aanvaarding met versie". Wacht op "push".
