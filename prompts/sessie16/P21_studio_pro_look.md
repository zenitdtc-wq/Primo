# P21 — Straat-achtergrond, Studio "Pro"-look en tekstfix voorpagina

Alleen frontend. **Geen migratie.** Eén schrijver, Planning-modus, eerst plan met lijst van alle bestanden.

## 1. Tekstfix voorpagina (B51)
- Op de kaart "Rechtstreeks / Directly" van de voorpagina (nl + en) de regel "Gericht: enkel wie kerstbrood vroeg" / "Targeted: only those who requested Christmas bread" **verwijderen**.
- Vervangen door iets dat klopt: acties gaan naar **alle volgers** van de zaak, binnen de pushregels (max. 1 melding per dag per zaak, nooit tussen 22 en 8 uur).
- Nergens in voorpagina/marketing per-product-targeting beloven. Grep `nl.json`, `en.json` en `LandingPage` op "kerstbrood", "Christmas bread", "gericht", "targeted" en zet elke treffer in het plan.

## 2. Straat-achtergrond op de voorpagina (primoapp.org `/`)
Bronbestanden (al in de repo):
- `public/achtergrond/straat-loop.mp4` — 720×1280, ±43 s naadloze loop, al vertraagd (⅓) en licht vervaagd, zonder geluid, 1,4 MB
- `public/achtergrond/straat-poster.jpg` — stilstaand beeld uit dezelfde loop

Gekozen instellingen (preview goedgekeurd door Matei): **sluier "Midden", achtergrond "Scherp"**.
- Video `position: fixed`, `object-fit: cover`, achter alle inhoud; `autoplay muted loop playsinline`, `poster` = straat-poster, `preload="metadata"`.
- **Geen extra CSS-blur** ("Scherp": de lichte vervaging zit al in het bestand).
- Sluier = warme crème verloop over de hele pagina, `--veil: 0.72`:
  `linear-gradient(180deg, rgba(245,240,230,.87) 0%, rgba(245,240,230,.47) 38%, rgba(245,240,230,.47) 55%, rgba(245,240,230,.92) 100%)`
- Tekst die direct op de achtergrond staat (hero-titel, lead) krijgt een zachte crème onderlaag zodat contrast **WCAG AA** haalt; kaarten blijven massief (wit met zwarte rand + harde schaduw, of donker) — nooit effen op effen.
- Terugvallen naar **alleen de poster** (geen video) bij: `prefers-reduced-motion: reduce`, `navigator.connection.saveData === true`, of als de video niet laadt.
- Video pauzeren als het tabblad verborgen is (`visibilitychange`).
- Desktop: zelfde video, gecentreerd `object-fit: cover`; op brede schermen mag de sluier iets sterker (max. 0.80).

## 3. Studio en `/zaak`: rustige professionele look
- Vervang de cartoonachtige chrome door een rustige look. **Klantpagina's (`/v/:slug`) en de Looks van zaken blijven byte-identiek** — bewijs met een ongewijzigde screenshot-diff van `/v/morom-t` op 390px.
- Achtergrond Studio = **stilstaande** `straat-poster.jpg` (geen video: Studio is een werkinstrument), met dezelfde sluier "Midden"; lichte modus crème, donkere modus ±70 % bijna-zwart.
- Kaarten: massief of frosted met subtiele schaduw en rand, één Primo-accentkleur. Donkere Look blijft als optie.
- `prefers-reduced-transparency` of `prefers-contrast: more` → effen achtergrond, geen foto.
- Geen cartoonfiguren in Studio-chrome; de gastheer-figuur (B25) blijft enkel waar die nu al buiten Studio staat.

## 4. Tests
- Vitest: themaschakelaar, terugvalklassen (reduced-motion, saveData, reduced-transparency), video-pauze bij verborgen tabblad.
- Playwright 390px: voorpagina (video én poster-terugval), Studio-home, Acties-sheet, Instellingen, `/zaak` — licht en donker.
- axe: 0 contrastfouten op die pagina's. i18n nl-BE/en pariteit. Buildrapport met grootte van de achtergrondbestanden.

## 5. Afronden
Lokaal mergen in `main` → **MAIN KLAAR**. Geen push. Antwoord in het Engels.

## Bron
Eigen AI-gegenereerde video (Kling), watermerkvrije export. Bij vervanging: zelfde bestandsnaam.
