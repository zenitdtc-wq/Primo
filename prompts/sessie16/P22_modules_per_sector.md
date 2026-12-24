# P22 — Optionele modules per zaak + standaard per sector: Vandaag-deal, Deze week, Recept/Tip

Pas starten **nadat P21 gepusht is** (één schrijver tegelijk). Planning-modus, eerst plan.

## Context
Zaken hebben al een `features`-jsonb (P07g, migratie 0036) en Acties/spotlight (P07e-lite, 0034). Hergebruiken. Lees eerst die migraties en de Acties-code en zet in het plan wat al bestaat (bv. een eindtijd-kolom op acties). Niets toevoegen wat al bestaat.

## 1. Modules (feature-keys, aan/uit door de uitbater in Studio → Instellingen → "Modules")
- `today_deal` — Vandaag-deal met live aftelklok
- `week_deals` — strook "Deze week"
- `posts_tips` — Recept/Tip-berichten

Uit = volledig onzichtbaar op `/v/:slug` (geen leeg blok, geen "geen deals"-tekst).

## 2. Standaard per sector
Eén keer toepassen bij de eerste keuze van sector/categorie (en voor bestaande zaken via een eenmalige backfill in de migratie). Later van sector wisselen overschrijft nooit wat de uitbater zelf instelde (bijhouden met `features.modules_initialized_at` of gelijkaardig).

| Sector | today_deal | week_deals | posts_tips |
|---|---|---|---|
| bakker, slager, kaas, delicatessen | aan | aan | aan ("Recept") |
| café, bar, restaurant | aan | aan | uit |
| winkel | aan | aan | uit |
| bandencentrale, garage | uit | aan | uit |
| kapper, schoonheid | aan | uit | uit |
| vakman (loodgieter, elektricien …) | uit | uit | uit |

Koppel aan de **echte** categorie-keys in de code; mappingtabel in het plan; categorie zonder standaard → alles uit.

## 3. Vandaag-deal
Actie gemarkeerd als "vandaag" met eindtijd (zelfde dag, max. 23:59 Europe/Brussels). Klantkaart toont aftelklok (uu:mm:ss, tikt enkel zolang zichtbaar; bij `prefers-reduced-motion` statisch "Nog X uur"). Bij afloop verdwijnt de kaart zonder herladen. Max. 1 actieve Vandaag-deal per zaak (eerst verlopen rijen opruimen, zelfde patroon als P07e). Pushregels ongewijzigd (max. 1/dag/zaak, stille uren 22–08, 18+, dempen).

## 4. Deze week
Horizontale strook met lopende Acties op `/v/:slug`, alleen bij ≥ 2 actieve Acties; bij 1 volstaat de gewone Actie-kaart. Gesorteerd op vroegste einde.

## 5. Recept/Tip-bericht
Eén berichttype; label volgt de sector (voeding "Recept", anderen "Tip"; uitbater kan wijzigen). Velden: titel, foto (eigen upload, bestaande fotopijplijn), korte tekst, optioneel ingrediëntenlijst (enkel Recept), optioneel link naar product/Actie. Standaard geen push bij publiceren; vinkje "Stuur melding" volgt de gewone pushregels.

## 5b. Embleem van de zaak
- Als er nog geen logo-/embleemveld bestaat: kolom `venues.emblem_path` (storage-pad) toevoegen; anders het bestaande veld hergebruiken.
- Studio → Instellingen (of Over ons) → "Embleem": upload eigen beeld (PNG/JPG/WebP/SVG→ gerasterd naar PNG), vierkant bijsnijden, 512×512, < 150 KB, bestaande fotopijplijn. Verwijderen kan (terug naar neutraal monogram).
- Getoond in `/me`, Studio-kop, zaakkiezer, en als favicon/icoon van de klantpagina indien de Look dat toelaat. Klantpagina-Looks zelf blijven verder ongewijzigd.
- Storage-RLS: alleen eigenaar/manager schrijft; publiek leesbaar enkel voor gepubliceerde zaken.

## 6. Beveiliging
RLS: enkel eigenaars/managers schrijven; klanten lezen enkel bij gepubliceerde zaken met module aan. Nieuwe/gewijzigde functies SECURITY DEFINER waar nodig met `SET search_path = public, pg_temp`. Exacte GRANT/REVOKE-lijst.

## 7. Tests
Vitest 0 skipped op lokale stack (standaard per sector, geen overschrijven bij sectorwissel, module uit → niets terug, max. 1 Vandaag-deal, afloop aftelklok, RLS-schrijven geweigerd voor niet-eigenaar/anon). Playwright 390px: bakker met alle drie modules, vakman zonder (geen lege blokken), Studio-schakelaars Modules; embleem uploaden → zichtbaar in `/me`, verwijderen → neutraal monogram. i18n-pariteit. Demo blijft visuele bron — kaartstijlen volgen.

## 8. Afronden
Bij migratie: **MIGRATION READY** + diff per functie + mechanische audit (DROPS-lijst, exacte GRANT/REVOKE) + deployvolgorde. Lokaal mergen → **MAIN KLAAR**. Geen push. Antwoord in het Engels.
