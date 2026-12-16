# P04 — Geboortedatum via dag/maand/jaar
Bug live: kalender scrolt alleen per maand (1987 = honderden tikken).
1. Zoek de geboortedatum-invoer (signup en profiel).
2. Vervang door drie native <select>: Dag · Maand · Jaar. Maandnamen via i18n. Jaar aflopend van (huidig jaar − bestaande minimumleeftijd; geen → meld en gebruik 13) tot 1920. Dagen volgen maand en schrikkeljaar. Leeg starten. Opslag blijft ISO YYYY-MM-DD; geen migratie.
3. Labels/aria, tikdoel ≥ 44px, toetsenbord. Validatie zoals nu verplicht is; foutmelding nl-BE + en.
4. Tests: unit (feb 2024 = 29, feb 2025 = 28, ISO, leeg = ongeldig), Playwright (14/maart/1987 → 1987-03-14). Screenshot 390px.
Commit "fix(signup): geboortedatum via dag/maand/jaar". Wacht op "push".
