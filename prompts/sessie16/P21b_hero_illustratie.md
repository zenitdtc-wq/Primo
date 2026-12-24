# P21b — Nieuwe hero-illustratie voorpagina (vier zaken + Primo-pin)

Klein vervolg op P21. Alleen frontend, **geen migratie**. Pas starten **nadat P21 gepusht is** (zelfde bestanden: `LandingPage.tsx`, `landing.css`).

## Wat
De platte blokhuisjes met oranje pin (`HeroIllustration` in de kaart onder de hero op `/`) vervangen door de goedgekeurde 3D-illustratie (versie 5):
- `public/achtergrond/straat-pin.webp` (1200×904, ±38 KB)
- `public/achtergrond/straat-pin.jpg` (1200×904, ±78 KB, terugval)

Eigen AI-beeld (Kling), geen merklogo's, geen Google-pin.

## Hoe
- `<picture>` met WebP-bron + JPG-terugval, `width`/`height` attributen (1200/904) tegen layout-verschuiving, `loading="eager"` + `fetchpriority="high"` omdat het boven de vouw staat, `decoding="async"`.
- `alt`: nl "Vier lokale zaken in een rij, met een Primo-pin boven het café" / en "Four local shops in a row, with a Primo pin above the café" (i18n-keys, pariteit).
- De kaart behoudt haar huidige vorm (witte kaart, zwarte rand, harde schaduw); de afbeelding vult de kaartbreedte, achtergrond van de kaart = `#f5f0e6` zodat de crème rand naadloos aansluit.
- Prerender (`scripts/prerender-landing.mjs`) blijft werken: de `<picture>` staat in de vooraf gerenderde HTML.
- Oude `HeroIllustration`-component: verwijderen als hij nergens anders gebruikt wordt (grep en vermeld in het plan); anders laten staan.
- `/v/:slug` en Looks blijven byte-identiek (zelfde 0-pixel-baselinecontrole als P21).

## Tests
- Vitest: landing rendert `<picture>` met beide bronnen + alt uit i18n.
- Playwright 390px + 1280px: screenshot van de hero-kaart, geen horizontale overflow, geen layout shift (CLS-meting rapporteren).
- Volledige `npm test` op de lokale Supabase-stack (alle ±501 tests, 0 skipped), typecheck, lint, i18n:check, build (rapporteer grootte van beide afbeeldingen).

## Afronden
Lokaal mergen in `main` → **MAIN KLAAR**. **Nooit zelf `git push` of `db push`.** Antwoord in het Engels.
