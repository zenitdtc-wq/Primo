# Beveiliging en privacy bij Primo (publieke pagina)

**Kort:** jouw gegevens zijn van jou, de klantgegevens van een zaak zijn van die zaak. Primo bewaart zo weinig mogelijk en beschermt wat het bewaart.

- **Inloggen zonder wachtwoord:** je krijgt een eenmalige code per e-mail. Geen wachtwoord dat kan lekken.
- **Uitbaters:** tweestapsverificatie (authenticator-app) voor gevoelige schermen: klantenkaart, exports, berichten aan alle klanten, personeel en facturatie.
- **Elke zaak ziet alleen haar eigen gegevens.** Dat wordt afgedwongen in de database zelf (beveiliging per rij), niet alleen in de app.
- **Versleuteld verkeer:** alle verbindingen via HTTPS met HSTS.
- **Geen tracking:** geen advertentiecookies, geen verkoop van gegevens.
- **Betalingen** via Mollie (EU); Primo ziet of bewaart geen kaartnummers.
- **Tegoed** alleen per zaak, met plafonds, zonder cash, met logboek van elke handeling.
- **Logboek** van gevoelige handelingen (wie, wat, wanneer).
- **Infrastructuur** van leveranciers met erkende certificaten (o.a. ISO 27001 en SOC 2 bij Supabase en Cloudflare [nakijken op hun trust-pagina's voor publicatie]).
- **Iets gezien?** Meld een beveiligingsprobleem aan hallo@primoapp.org. Wij antwoorden binnen 2 werkdagen.
