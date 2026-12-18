# P07d2 — Pop art: 4 stijlen × kleurvarianten + drie losse beelden (vervolg op P07d)

Lees AGENTS.md. Bouwt op src/lib/photoFilterPipeline.ts / cartoonFilter.ts / PhotoFilterUploader.tsx uit P07d. Stap 1: alleen een plan, wacht op mijn "go".

Doel: bij "Pop art" kiest de uitbater in 2 stappen: **1) stijl** (4 knoppen) → **2) kleur** (voorbeelden van die stijl, tik = avatar/foto). Het 4-vak op Over ons gebruikt de 4 kleuren van de gekozen stijl.

Kleuren per variant als [donker, midden, licht, hoogtelicht, achtergrond, achtergrondstippen]. Gebruik handgekozen paletten (geen pure kleurrotatie). Per stijl: de vaste varianten hieronder + **1 extra variant afgeleid van de Look** van de zaak.

1. **Kleurblokken** (huidige pop art: 4 tonen, Ben-Day-stippen in middentonen + achtergrond, dikke zwarte omlijning). Vaste varianten (= de 4 die Matei goedkeurde):
   - A geel/roze: #2b1d6e, #e8336d, #ff9ec4, #fff3f8, bg #ffd400, stippen #ffb000
   - B rood/blauw: #103a7a, #1fa3ff, #ffd400, #ffffff, bg #ff3d7f, stippen #e0215f
   - C teal/oranje: #5a1a00, #ff6a00, #ffd23f, #fff8e1, bg #00c2b8, stippen #009c94
   - D roze/paars: #1b1b1b, #7b2ff7, #38e8a0, #f4fff9, bg #ff7ad9, stippen #e055bd
2. **Stripverhaal**: 3 tonen in primaire kleuren, grote schuine stippen (45°) op huid en achtergrond, donker haar, dikke inktlijnen + **tekstballon** met eigen tekst (max 10 tekens, standaard "HALLO!"; ballon altijd volledig binnen de cirkel, niet over de ogen). Varianten: blauw bg #1e63d6 / huid-schaduw #e0302a; rood bg #e0302a / schaduw #1e63d6; geel bg #ffd400 / schaduw #e0302a; groen bg #2fae5a / schaduw #ff7a1a.
3. **Poster**: 3 vlakke tonen zonder stippen, horizontale kleurband onderaan, inktlijnen in de donkerste tint. Varianten: navy/rood/crème (#13294b, #c8322a, #f3e6c8); bosgroen/oker/crème (#1f3d2b, #d99a2b, #f4ecd8); aubergine/roze/zand (#3a1838, #e0607e, #f2e3d5); zwart/goud/ivoor (#141414, #c9a24a, #f6f0e2).
4. **Neon**: donkere achtergrond met fijne stippen, gloeiende omtrek, 3 neontinten. Varianten: roze/cyaan (#ff2bd6, #22e5ff, bg #120a2a); oranje/paars (#ff7a1a, #7b2ff7, bg #1a0b1e); limoen/roze (#b6ff2b, #ff2b8a, bg #0d1a12); cyaan/geel (#22e5ff, #ffe02b, bg #061a24).

## Drie losse beelden (beslissing Matei, 17 dec)
Nu wordt het 4-vak op Over ons altijd gemaakt uit de **avatarfoto** (`venue_hosts.avatar_popart_grid_url`, alleen als avatar_mode = photo_popart en show_popart_grid). Maak daar **drie aparte velden** van, elk met eigen upload en eigen filterkeuze (Geen / Cartoon A+ / Pop art stijl→kleur):
1. **Kopfoto** (bestaat: `venues.cover_url`, nu in Studio → Look → "Achtergrond: mijn foto") — maak hem ook vindbaar in tab "Gegevens" of "Over mij" onder "Beelden van je zaak", met focuspunt (FocalPointPicker bestaat).
2. **Avatar** (bestaat: Over mij) — blijft zoals nu.
3. **NIEUW: "Uitgelicht beeld" op Over ons** — los van de avatar: bv. teamfoto, de zaak, een product, een sfeerbeeld. Velden: afbeelding, weergave **Eén beeld** of **4-vak** (bij Pop art: de 4 kleuren van de gekozen stijl; bij Geen/Cartoon: alleen Eén beeld), optioneel onderschrift (max 80 tekens), zichtbaar aan/uit. Snelkoppeling "Gebruik mijn avatarfoto" (zoals nu) blijft mogelijk.
   - Bij Pop art met een groepsfoto: achtergrond alleen weg als er precies één persoon groot in beeld is; anders filter op de hele foto (geen half uitgeknipte mensen).
   - Toestemmingsvinkje zoals bij "Ons team" als er andere mensen dan de uitbater op staan ("Iedereen op deze foto gaf toestemming").
   - Migratie: nieuwe kolommen (bv. `venue_hosts.feature_image_url`, `feature_image_mode`, `feature_layout` single|grid, `feature_caption`, `show_feature`, `feature_consent_at`) + `save_venue_host` en `venue_public_state` uitbreiden — "MIGRATION READY" en wachten; bestaande `avatar_popart_grid_url`/`show_popart_grid` migreren naar het nieuwe veld zodat niets verdwijnt.
   - Klantpagina Over ons: uitgelicht beeld bovenaan (vóór of na "Over mij", volgens de demo-stijl), met scherven/schaduw van de Look.

## Achtergrond: hoe herkenbaar (beslissing Matei, 17 dec)
Nu is de achtergrond (Achtergrond: "mijn foto, wazig") een sterk vervaagde versie van de kopfoto — perfect voor een mistige nachtfoto, maar te vaag voor zaken waar de werkplek de identiteit is (bandencentrale met banden en brug, kapperszaak, bakkerij).
- Studio → Look → Achtergrond: schuif of 3 standen **"Sfeer"** (zoals nu, sterk wazig) · **"Herkenbaar"** (minder blur, vormen zichtbaar) · **"Duidelijk"** (licht wazig, bijna scherp). Live voorbeeld.
- Leesbaarheid automatisch bewaken: hoe minder blur, hoe sterker de donkere/lichte Look-overlay en de matglas-kaarten (P07c) zodat tekst altijd AA haalt; test per Look in elke stand.
- Optioneel **aparte achtergrondfoto** (bv. de werkplaats) naast de kopfoto; standaard = kopfoto. Zelfde upload-regels, filterkeuze Geen/Cartoon (geen pop art voor achtergrond), focuspunt.
- Bewaar in de bestaande Look-instellingen (venue_settings.look) als dat kan; anders migratie → MIGRATION READY.
- Performance: blur via vooraf verkleinde afbeelding (bv. 480px) + CSS-filter, niet op elke scroll herberekenen; goedkope Android vlot.

Kleine afwerking Over mij (uit Matei's gsm-screenshot 17 dec):
- Jaartal "2016" alleen is onduidelijk → toon "Sinds 2016" (i18n: "Since 2016").
- De titel "Over mij · <naam>" staat nu boven de scherven-kopband → zet de titel ín de kopband (zoals "Over ons"/"Praktisch" in de demo, witte tekst met donkere omlijning), of laat de band boven de titel beginnen.

Verder:
- Bewaar de gekozen stijl + variant (+ ballontekst) zodat de uitbater later opnieuw kan kiezen zonder opnieuw te uploaden zolang de bronfoto in de sessie staat; opgeslagen wordt alleen het eindresultaat (zoals P07d). Voor de stijl/kleur zelf geen migratie; voor het uitgelicht beeld wel (zie hierboven).
- Werkt voor avatar én voor acties/nieuws/primeurs/producten (dezelfde kiezer).
- Contrast: tekst over foto's in de reel blijft leesbaar (scrim zoals P07d).
- Screenshots 390px: de stijlkiezer, de 4 kleuren van elke stijl met Matei's testfoto of een seed-foto, en het 4-vak op Over ons.

Checks: typecheck, lint, i18n:check, vitest (lokale Supabase, 0 skipped), build, wires:check, p07d-photos + nieuwe Playwright-test voor stijl→kleur. Niet pushen zonder mijn "push".
