# P07d — Foto's + filters (avatar, acties, nieuws, primeurs, producten)

> "Ik ben er" is verhuisd naar P07e (samen met spotlight/pop-up).

Lees AGENTS.md (UI-regel). Bron: public/demo/index.html — foto-upload (input type=file accept=image/*), reel "In de kijker". Stap 1: alleen een plan (wat bestaat al: storage, cartoonFilter.ts), wacht op mijn "go".

A. Foto's
1. Bij Nieuws & acties, primeurs en producten: foto toevoegen (camera of galerij). Verschijnt als beeld in de reel-slide en de kaart.
2. **Filterkeuze bij ELKE foto-upload** (acties, nieuws, primeurs, producten, spotlight in P07e, avatar): Geen filter · **Cartoon (filter A+)** · **Pop art** (4 kleurvarianten, uitbater tikt er één aan). Altijd voorbeeld vóór opslaan; alleen het gekozen resultaat bewaren. Achtergrond-verwijdering alleen als er een persoon gedetecteerd wordt (selfie-segmenter); bij producten/zaal zonder persoon: filter op de hele foto, geen uitknippen.
3. Alleen eigen foto's: vinkje "Dit is mijn eigen foto of ik mag hem gebruiken" verplicht. Geen bewerking van beelden van anderen.
4. Opslag: Supabase Storage, bucket per zaak-map; owner/staff schrijven, publiek leest alleen gepubliceerde items. Client-side verkleinen (max 1600px, webp/jpeg ~80%), EXIF/GPS verwijderen, max 5 MB invoer, alleen image/*.
5. Zonder foto: kleurrijke slide uit het Look-palet (zoals nu), nooit een witte doos.

A2. Gezichtsfoto's voor "Over mij" (bouwt op de gedeelde module src/lib/cartoonFilter.ts uit P07c)
Uitbater kiest één van vier (avatar-bouwer blijft standaard):
   1) Getekende figuur (P07c).
   2) **Pop art**: achtergrond weg (segmentatie) → gezicht in 4 vlakke kleurtonen → halftoonstippen (Ben-Day) in de middentonen en in de achtergrond → dikke zwarte omlijning + hoofdlijnen. Toon **4 kleurvarianten naast elkaar** (afgeleid van de Look: bv. Mango geel/oranje, Rose Noir roze/goud, plus 3 contrastsets); **de uitbater tikt er één aan → wordt de ronde avatar**. Optioneel vinkje "Toon ook het 4-vak op Over ons" (alle 4 varianten in een raster).
   3) **Filter A+** ("geschilderd"): achtergrond weg → lichte lichtcorrectie (CLAHE zacht) → bilateral-smoothing + ~8 kleuren → rustige lijnen (adaptive threshold + kleine vlekjes < ~60px weg) → donkere omtrek; achtergrond in Look-kleur.
   4) Eigen foto zonder filter (rond).
   Techniek: segmentatie met MediaPipe Selfie Segmenter (bevestig licentie Apache-2.0 in het plan); het modelbestand (~250 KB) wordt **meegeleverd in de app** (public/models/), niet geladen van een externe server; alles client-side (canvas/WebGL/WASM), foto verlaat de browser niet. Altijd voorbeeld vóór opslaan; alleen het gekozen resultaat bewaren (max 800px, EXIF/GPS weg). Tip op het scherm: "Egaal licht en een rustige achtergrond geven het mooiste resultaat." Lazy-load: model + filtercode alleen laden als de uitbater dit scherm opent (geen extra gewicht voor klanten).
   Geen niet-commerciële modellen (AnimeGAN, White-box Cartoonization: licentie verbiedt commercieel gebruik).

Regels: storage-bucket/policies of kolommen → "MIGRATION READY: <bestand>" en wachten. Checks: typecheck, lint, i18n:check, vitest (lokale Supabase, 0 skipped), build, wires:check, relevante Playwright + een upload-test. Screenshots 390px naast de demo. Niet pushen zonder mijn "push". Na push: merge lokaal → MAIN KLAAR → Matei db push → git push.
