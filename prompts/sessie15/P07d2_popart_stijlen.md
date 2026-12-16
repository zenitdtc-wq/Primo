# P07d2 — Pop art: 4 stijlen × kleurvarianten (klein, vervolg op P07d)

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

Verder:
- Bewaar de gekozen stijl + variant (+ ballontekst) zodat de uitbater later opnieuw kan kiezen zonder opnieuw te uploaden zolang de bronfoto in de sessie staat; opgeslagen wordt alleen het eindresultaat (zoals P07d). Geen migratie verwacht; als toch nodig: MIGRATION READY en wachten.
- Werkt voor avatar én voor acties/nieuws/primeurs/producten (dezelfde kiezer).
- Contrast: tekst over foto's in de reel blijft leesbaar (scrim zoals P07d).
- Screenshots 390px: de stijlkiezer, de 4 kleuren van elke stijl met Matei's testfoto of een seed-foto, en het 4-vak op Over ons.

Checks: typecheck, lint, i18n:check, vitest (lokale Supabase, 0 skipped), build, wires:check, p07d-photos + nieuwe Playwright-test voor stijl→kleur. Niet pushen zonder mijn "push".
