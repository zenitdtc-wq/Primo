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

## 3. Studio, `/zaak` en accountpagina's: "Pro"-thema (glas, appelblauwzeegroen)
- Geldt voor: Studio, `/zaak`, **`/me` (Mijn account: mijn zaken, profiel, meldingen)** en de inlog-/registratieschermen. Dit is Primo's eigen chrome, geen Look van een zaak.
- **Visuele referentie (goedgekeurd door Matei):** `prompts/sessie16/ref/pro_look_studio.html` en `prompts/sessie16/ref/pro_look_account.html`. Open ze in de browser; neem tokens, glas-opbouw, kleuren en spacing over. Inhoud/namen in de referentie zijn voorbeelden — de echte schermen houden hun bestaande inhoud en functies.
- **Twee thema's, kiesbaar per gebruiker** (profiel → "Thema"; opslaan in localStorage met try/catch + in het profiel als dat veld al bestaat, anders alleen localStorage — géén migratie hiervoor):
  - **Pro** (standaard voor nieuwe gebruikers): glas, appelblauwzeegroen, licht + donker.
  - **Speels**: de huidige teal cartoon-look, ongewijzigd.
- **Pro-tokens (licht):** tekst `#0b1f24`, muted `#4c666b`, glas `rgba(244,252,251,.62)`, glas-sterk `rgba(248,254,253,.82)`, rand `rgba(255,255,255,.78)`, scheidingslijn `rgba(120,190,190,.22)`, tint-verloop `linear-gradient(155deg, rgba(200,232,242,.62), rgba(214,240,234,.58) 50%, rgba(175,222,226,.62))`, schaduw `0 14px 40px rgba(10,60,70,.12), inset 0 1px 0 rgba(255,255,255,.85)`, accent Primo-oranje `#e8925a` (alleen logo-punt, badges, kleine accenten). **Primaire knoppen** (Open Studio, Nieuwe actie, Mijn zaak) = zacht petrol `#3d6b70` met tekst `#f2fbfa` — **geen zwart** (te hard voor het oog).
- **Pro-tokens (donker):** primaire knop `#bfe3e0` met tekst `#0b1f24`; tekst `#ecfbf9`, muted `#9fc4c3`, glas `rgba(8,40,48,.48)`, glas-sterk `rgba(10,46,54,.72)`, rand `rgba(255,255,255,.18)`, tint `linear-gradient(155deg, rgba(4,22,36,.74), rgba(6,48,52,.62) 50%, rgba(3,22,30,.76))`.
- **Achtergrond:** `straat-poster.jpg`, stilstaand, `blur(20px) saturate(.75) brightness(1.12) hue-rotate(-25deg)`, eronder de tint-laag. **Voorvervaagd aanleveren** (build-script of statisch bestand) i.p.v. live CSS-blur op elk frame als dat merkbaar trager is op Android — meet het.
- **Glaspanelen:** `backdrop-filter: blur(26px) saturate(170%)`, radius 20–24px, 1px lichte rand, inset-highlight. Header = volle breedte glasstrook, sticky, z-index boven de inhoud (inhoud mag nooit door logo/knoppen heen schijnen).
- **Embleem-plek vóór de zaaknaam** (in `/me`, Studio-kop, zaakkiezer): toont het **embleem van de zaak** als dat bestaat (gebruik een bestaand logo-/avatarveld als dat er al is — zoek het en vermeld het in het plan). Zonder embleem: **neutraal monogram** (eerste letter, muted tekst op glas, dunne rand) — **geen felgekleurde letterblokjes meer**. Het uploaden van een embleem zelf komt in P22.
- Het ⋯-menu op een zaakkaart in `/me` bevat in P21 enkel bestaande acties (online/offline zetten, Primo-code delen). **"Zaak verwijderen" komt pas in P23** — niet bouwen in P21.
- **Menu's/sheets** (bv. ⋯ op een zaakkaart): de kaart met open menu krijgt een hogere z-index dan de kaarten eronder; menu nooit afgesneden of overlapt.
- Terugval: `prefers-reduced-transparency` of `prefers-contrast: more` → effen glas-sterk, geen backdrop-filter, geen foto. Contrast **WCAG AA** in beide modi.
- Geen cartoonfiguren in het Pro-thema; de gastheer-figuur (B25) blijft enkel in Speels en waar die nu al buiten Studio staat.
- **Klantpagina's (`/v/:slug`) en de Looks van zaken blijven byte-identiek** — bewijs met een ongewijzigde screenshot-diff van `/v/morom-t` op 390px.

## 4. Tests
- Vitest: themaschakelaar, terugvalklassen (reduced-motion, saveData, reduced-transparency), video-pauze bij verborgen tabblad.
- Playwright 390px: voorpagina (video én poster-terugval); Studio-home, Acties-sheet, Instellingen, `/zaak`, `/me` (met open ⋯-menu) — Pro licht, Pro donker én Speels; themakeuze blijft bewaard na herladen.
- axe: 0 contrastfouten op die pagina's. i18n nl-BE/en pariteit. Buildrapport met grootte van de achtergrondbestanden.

## 5. Afronden
Lokaal mergen in `main` → **MAIN KLAAR**. Geen push. Antwoord in het Engels.

## Bron
Eigen AI-gegenereerde video (Kling), watermerkvrije export. Bij vervanging: zelfde bestandsnaam.
