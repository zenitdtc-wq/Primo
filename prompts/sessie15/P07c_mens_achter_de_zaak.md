# P07c — "De mens achter de zaak" + verhaal + minder wit + sector-knoppen

Lees AGENTS.md (UI-regel). Bron: public/demo/index.html — blok "/* --- De mens achter de zaak (Rita) --- */": hostFace(), hostHello(), hostCard(), hostPick(), hostAbout(), T_host (uitbaterseditor) en hostSave; data in S.host per sector (name, role, since, hello, pick, pickWhy, why, note, facts). Stap 1: alleen een plan (wat bestaat al, welke velden/tabellen nodig zijn), wacht op mijn "go".

Beslissing 16 dec (Matei): de host-figuur uit de demo MAG op de klantpagina (getekend gezichtje zoals hostFace, geen andere cartoonfiguren). Spelletjes blijven apart.

1. Studio-tab "Over mij" (zoals T_host): naam, rol, "sinds", begroeting, tip (pick + waarom), "Waarom ik dit doe" = verhaal (max 600 tekens), notitie, 3 weetjes. Keuze avatar (3 opties, uitbater kiest):
   a) **Getekende figuur (avatar-bouwer)**, standaard, in de stijl van hostFace: huidskleur (6+), haarstijl (kort, lang, krullen, kaal, knot…), haarkleur (incl. grijze strepen), wenkbrauwen (dun/dik), baard (geen/stoppels/kort/vol), snor, bril, oorbellen, kledingkleur + kraag (v-hals, rits). Live voorbeeld; opgeslagen als kleine JSON-config, getekend als SVG (geen beeldbestand, geen gezichtsfoto). Stemmingen: happy, wink, shock (zoals de demo) + nieuw **"lach"** (knipoog + open mond met tanden).
   b) **Eigen foto met cartoonfilter** (filter A: bilateral-smoothing + kleurreductie ~9 kleuren + donkere randen via adaptive threshold, alles client-side in canvas). Altijd eerst voorbeeld naast het origineel; uitbater kiest. Tip op het uploadscherm: "Kies een foto met egaal licht en een rustige achtergrond."
   c) **Eigen foto zonder filter** (rond bijgesneden).
   Foto's: verkleinen (max 800px), EXIF/GPS weg, opslag zoals P07d (storage, owner schrijft). Alleen het gekozen resultaat bewaren. P07c komt vóór P07d: bouw de storage-bucket en de filtermodule nu als gedeelde module (src/lib/cartoonFilter.ts), zodat P07d ze hergebruikt.
   Alles optioneel; lege velden niet tonen.
2. Klantpagina, tab Nu: hostCard (avatar + naam + begroeting per uur: Goeiemorgen/Dag/Goeienavond + begroeting van de uitbater; knipoog na "Ik ben er" als die bestaat) en hostPick ("<naam> raadt aan", tip, citaat, knop "Bestel het" als bestellen aan staat).
3. Klantpagina, tab Over ons: hostAbout ("Over mij · <naam>", sinds, verhaal, tip, weetjes) bovenaan, vóór de zaakfeiten.
4. Oppervlakken = "mix" (beslissing 16 dec): formulieren en tekstkaarten in een bijpassende lichte tint van de Look (invoervelden net lichter dan de kaart); blikvangers (stempelkaart, reel-slides, "… raadt aan") in een contrasterende kleur uit het Look-palet; doorschijnend (met blur) alleen voor de kopbalk; puur wit alleen in Looks die zelf wit zijn (Strak, Couture). Geldt voor klantpagina én Studio (bv. "Nieuw bericht"). Plus **scherven en schaduw** zoals de demo (functie shards() en de .rib/.hpbg-blokken):
   - scherven: diagonale hoekige vlakken in 2–3 tinten van de kaartkleur — als band bovenaan de kaart (zoals "Over ons"/"Praktisch") of in een hoek van blikvangers; bij formulieren alleen in de kopband of een hoek, NOOIT achter invoervelden of lopende tekst;
   - schaduw: zachte verloop-belichting op elke kaart (licht boven → iets donkerder onder) + lichte binnenrand bovenaan, naast de bestaande harde offset-schaduw van de Look;
   - via tokens per Look (scherfkleuren afgeleid van kaart-/accentkleur), uit bij prefers-reduced-transparency waar nodig; geen extra afbeeldingen (inline SVG of CSS-gradients).
   Contrast AA blijft gelden. Nooit "plain on plain".
5. Sector-knoppen: hoofdknoppen volgen sector + wat aan staat. Bv. broodjeszaak (roasto) toont nu "Reserveer een tafel" — moet "Bestel & haal af" eerst zijn; reserveren alleen als de zaak het aanzette. Controleer alle sectoren uit de demo.
6. **Motieven per sector — ALLEEN in de Speels-Look (Cartoon)**; in Stoer/Elegant/Rust geen motieven (demo: S.motifs + MOT-patroon + optie "Motieven aan/uit"): elke sector een eigen set kleine lijn-iconen (dikke inktlijn, Look-kleuren), herhaald als zacht achtergrondpatroon (~25–30% dekking) én als 1 schuin "stickertje" op de hoek van kopkaarten/blikvangers:
   - café: bierglas, koffiekop · bar/cocktails: cocktailglas, citroenschijf · bakker: brood, croissant, graanaar · broodjeszaak: broodje, koffie · kaas & wijn: kaasblok, wijnglas, druiven · kapper/barbier: schaar, kam, scheermes · winkel: tas, prijskaartje · restaurant: bestek, bord, wijnglas.
   - Categorieregister: elke categorie verwijst naar een motiefset (fallback: neutrale set). Inline SVG-symbolen, geen afbeeldingen; respecteer de bestaande optie "Motieven aan/uit" in Studio; nooit achter invoervelden of lopende tekst op volle sterkte.
   - Nu staat bij roasto (broodjeszaak) het café-kopjespatroon → moet de broodjeszaak-set worden.
7. **Ernstige Looks (Stoer, Elegant, Rust): ook geen vlakke kaarten.** Zelfde principe als Cartoon, maar ingetogen:
   - achtergrond: **wazig** (eigen voorkantfoto sterk geblurd, anders een zacht kleurverloop met 2–3 vervaagde kleurvlekken uit de Look) — bouwt op de demo-optie "Achtergrond: mijn foto, wazig";
   - kaarten en formulieren als **matglas**: Look-oppervlak op ~72–80% dekking + backdrop-filter blur(14–18px) + dunne lichte rand (1px, ~35% wit) + zachte gelaagde schaduw (geen harde offset); fallback zonder backdrop-filter = dezelfde kleur op 95% dekking;
   - **fijne scherven** alleen in de kopband van de kaart (2–3 schuine vlakken in Look-tinten: bv. Rose Noir goud/rozé, Zen rood/papier, Strak blauw) + optioneel één in een hoek; nooit achter invoervelden of tekst;
   - lichte verloop-belichting (boven iets lichter, onder iets donkerder);
   - invoervelden duidelijk afgebakend (eigen vlak + rand), knoppen met volle accentkleur en tekstkleur die AA haalt.
   - Experiment: maak het wazige-achtergrond + matglas-effect schakelbaar in Studio ("Achtergrond: wazig / effen") en lever screenshots 390px van Rose Noir, Zen en Strak in beide standen, zodat Matei kiest.
8. i18n nl-BE + en; screenshots 390px: Moromăt (bar) en roasto (broodjeszaak), Nu + Over ons + Studio "Over mij", naast de demo.

Regels: velden in DB nodig → "MIGRATION READY: <bestand>" en wachten (RLS: alleen owner schrijft, publiek leest alleen gepubliceerde velden). Checks: typecheck, lint, i18n:check, vitest (met lokale Supabase, 0 skipped), build, wires:check, relevante Playwright. Niet pushen zonder mijn "push". Na push: merge lokaal → MAIN KLAAR → Matei db push → git push.
