# P07f — Boodschap per klantniveau + grappige druktemeter-teksten

Lees AGENTS.md (UI-regel). Bron: public/demo/index.html — lvName(), lvNext() (Nieuwkomer < 5 bezoeken, Vaste klant 5–14, Stamgast 15–39, Huisvriend 40+), hostHello() (bv. vanaf 10 bezoeken: "Jij hoort hier zowat bij het meubilair."), LV (Rustig / Gezellig druk / Erg druk / Vol) en BUBS (2 tekstballonnen per drukteniveau). Stap 1: alleen een plan (wat bestaat al: bezoeken/stempels, crowd-data), wacht op mijn "go".

A. Boodschap per klantniveau
1. Studio-tab (bij "Over mij" of "Klantenkaart"): per niveau een eigen **welkomstboodschap** van de uitbater, getoond in de hostCard en op de stempelkaart. Standaardteksten (nl-BE, warm en een tikje grappig), aanpasbaar, max 140 tekens:
   - Nieuwkomer: "Welkom! Fijn dat je ons gevonden hebt."
   - Vaste klant: "Jij weet de weg al. Het gewone?"
   - Stamgast: "Jij bent al bijna deel van het meubilair."
   - Huisvriend: "Jouw stoel staat hier warm. Wat zouden we zonder jou doen?"
2. Drempels standaard zoals de demo (5 / 15 / 40 bezoeken), aanpasbaar per zaak; optioneel een beloning per niveau (tekst, bv. "Stamgast: koffie van het huis op je verjaardag").
3. Variabelen in de tekst: {voornaam}, {bezoeken}, {zaak}. Zonder account (gast): altijd de Nieuwkomer-tekst, plus "Begin met sparen" (P14).
4. "Nog X bezoeken tot <volgend niveau>" zoals de demo.

B. Druktemeter-teksten
5. Per drukteniveau 2+ tekstballonnen die afwisselen. Standaard (uit de demo):
   - Rustig: "Drie man en een paardenkop" · "Er is hier geen kat"
   - Gezellig druk: "Het borrelt hier" · "Gezellig vol, er is nog plaats"
   - Erg druk: "Het is hier een bijenkorf" · "Over de koppen lopen"
   - Vol: "Zo vol als een ei" · "Geen speld tussen te krijgen"
   Sectorvarianten als standaard (bv. kapper: "Stoel staat klaar" / "Even geduld, de schaar draait"; bakker: "Nog genoeg vers brood" / "Rij tot aan de deur"; winkel: "Rustig snuisteren" / "Druk aan de kassa").
6. Uitbater kan teksten aanpassen/toevoegen/verwijderen (max 40 tekens), per niveau; leeg = standaard.
7. Engelse standaardteksten voor de en-taal (geen letterlijke vertaling van uitdrukkingen; gebruik Engelse equivalenten).

Regels: kolommen/tabellen → "MIGRATION READY: <bestand>" en wachten (RLS: owner schrijft, publiek leest alleen gepubliceerde teksten; bezoekaantallen blijven privé per klant). Checks: typecheck, lint, i18n:check, vitest (lokale Supabase, 0 skipped), build, wires:check, relevante Playwright. Screenshots 390px naast de demo. Niet pushen zonder mijn "push". Na push: merge lokaal → MAIN KLAAR → Matei db push → git push.
