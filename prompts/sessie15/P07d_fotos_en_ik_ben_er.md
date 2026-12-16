# P07d — Foto's bij acties/nieuws (optioneel cartoonfilter) + knop "Ik ben er"

Lees AGENTS.md (UI-regel). Bron: public/demo/index.html — foto-upload (input type=file accept=image/*), reel "In de kijker", en alle "Ik ben er"-flows ("Ik ben er-code", "Ik ben er nog · verleng"). Stap 1: alleen een plan (wat bestaat al: check-in RPC's, storage), wacht op mijn "go".

A. Foto's
1. Bij Nieuws & acties, primeurs en producten: foto toevoegen (camera of galerij). Verschijnt als beeld in de reel-slide en de kaart.
2. Optioneel "Cartoon-filter" (schakelaar met voorbeeld vóór opslaan): client-side in canvas (kleuren reduceren/posterize + donkere randen), geen externe AI-dienst, geen kosten. Alleen het gekozen resultaat wordt opgeslagen.
3. Alleen eigen foto's: vinkje "Dit is mijn eigen foto of ik mag hem gebruiken" verplicht. Geen bewerking van beelden van anderen.
4. Opslag: Supabase Storage, bucket per zaak-map; owner/staff schrijven, publiek leest alleen gepubliceerde items. Client-side verkleinen (max 1600px, webp/jpeg ~80%), EXIF/GPS verwijderen, max 5 MB invoer, alleen image/*.
5. Zonder foto: kleurrijke slide uit het Look-palet (zoals nu), nooit een witte doos.

B. "Ik ben er" (klant)
6. Knop "Ik ben er" op de klantpagina (kopbalk of Nu-tab, zoals de demo), met "Ik ben er nog · verleng".
7. Volgens P14: check-in vraagt pas dan een account (e-mail + code, geen wachtwoord), als beloning ("bewaar je stempel"), nooit vooraf.
8. Na check-in: host knipoogt (P07c), stempel/voortgang zichtbaar; misbruik: zoals bestaande check-in-regels (Primo-code/geo/rate limit) — niets versoepelen.

Regels: storage-bucket/policies of kolommen → "MIGRATION READY: <bestand>" en wachten. Checks: typecheck, lint, i18n:check, vitest (lokale Supabase, 0 skipped), build, wires:check, relevante Playwright + een upload-test. Screenshots 390px naast de demo. Niet pushen zonder mijn "push". Na push: merge lokaal → MAIN KLAAR → Matei db push → git push.
