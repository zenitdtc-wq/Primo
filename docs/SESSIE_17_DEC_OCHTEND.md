# Compendium — sessie 17 december 2026 (ochtend)

Alles wat vanochtend beslist, ontdekt en voorbereid is. Beslissingen staan ook in `docs/SESSIE_14_15_DEC.md` (B33–B41). Prompts staan in `prompts/sessie15/`.

---

## 1. Stand van de app (live op primoapp.org)
- **P07d live** (bf66f9a, migratie 0029): foto's + filters (Geen / Cartoon A+ / Pop art), MediaPipe Selfie Segmenter lokaal (Apache-2.0), pop-art-avatar + 4-vak op Over ons. Matei: "high class", werkt op gsm.
- **Build-fix door Matei** (710b6c3, 01:15): package-lock opnieuw met npm 10.9.2 voor Cloudflare na de MediaPipe-installatie.
- Live bekeken: Moromăt in Strak/Rosso-Look met eigen kopfoto (mistig Turnhout), avatar, begroeting "Goeiemorgen! Kom maar binnen", Over mij met 4-vak en "Mijn tip: Carolus — Fris getapt".

## 2. Ontdekkingen
| Wat | Detail | Opgelost in |
|---|---|---|
| Openingsuren "onvindbaar" | staan in Studio onder **"Tafeloverzicht"** (horeca) / "Tafels, stoelen & ruimtes" (StudioResourcesAndHoursPanel) | FIX1 |
| Reserveren "gesloten" | geen uren ingevuld → boeken dicht; header toont "Enkel op afspraak" | FIX1 |
| Tagline is verkooptekst | klant ziet "Jouw bar op Primo: Primeurs (nieuwe cocktails), stempelkaart." | FIX1 punt 8 |
| Knoplabels te lang | "Stripfiguur", "Kleurschema" passen niet | FIX1 punt 5 |
| Melding "geen deel van de zaak" | normaal bij ander account; moet vriendelijker | FIX1 punt 4 |
| QR gaat meteen binnen | waarschijnlijk bewaarde login; testen in incognito | — (testen) |
| Sluitingsperiodes | tabel `closures` (van–tot + reden) bestaat al, maar verstopt en kaal | FIX1 punt 6–7 |
| Chat | volledig in spec §16.2, **nog niet gebouwd** (geen tabellen) | P15 |
| Over ons ≠ demo | sticker, citaat, CTA, eigen verhaal, galerij, kenmerken, plank ontbreken | P07g |
| 4-vak altijd uit avatar | geen apart veld voor teamfoto/sfeerbeeld | P07d2 |
| GitHub-repo **publiek** | geen geheimen gevonden (scan: geen keys, .env, auth-states, IBAN); wel spec/prompts/juridisch leesbaar | Privé zetten vóór eerste betalende zaken |
| e-mail hello@ | bestaat niet (alleen hallo@) → bounce | optioneel `hello@` toevoegen in Cloudflare Email Routing |

## 3. Beslissingen (B33–B41)
- **B33 Pop art in 2 stappen**: stijl (Kleurblokken · Stripverhaal met tekstballon · Poster · Neon) → kleur (handgekozen paletten; Kleurblokken = de 4 goedgekeurde varianten A geel/roze, B rood/blauw, C teal/oranje, D roze/paars + 1 Look-variant).
- **B34 Vakantie & sluitingsperiodes** by design, geen AI: van–tot, snelkeuzes (Kerstvakantie, Bouwverlof, 1/2 weken), jaarlijks herhalen, uitzonderlijke uren, klantbanner, boekingsblok, conflictlijst + klanten verwittigen.
- **B35 E2E-FULL "Grote rondgang"**: aparte suite, nooit tegen productie, delen A–F (zie §5).
- **B36 Chat zonder AI**: account nodig (e-mail + code), weergavenaam "Hoe mag de zaak je noemen?", nooit e-mail/telefoon zichtbaar, chatmodus (Uit / Alleen over reservaties en bestellingen — standaard / Open), chaturen + automatisch antwoord, FAQ eerst, inbox + e-mail-terugval na 10 min (zonder berichttekst), 12 maanden bewaren.
- **B37 Drie losse beelden**: kopfoto · avatar · **uitgelicht beeld op Over ons** (teamfoto/sfeer, één beeld of 4-vak, eigen filter, onderschrift, toestemming).
- **B38 Over ons = demo**: alle demo-elementen naar productie.
- **B39 Prijs: €30/maand per zaak, excl. btw** (€36,30 incl.); semester €180, jaar €300 (≈ €25/maand); 30 dagen proef. In algemene voorwaarden (concept 03) gezet, met 2 maanden opzeg bij prijswijziging.
- **B40 Achtergrond herkenbaarheid**: standen Sfeer / Herkenbaar / Duidelijk (minder blur = sterkere overlay voor AA) + optionele aparte achtergrondfoto (bv. werkplaats bandencentrale).
- **B42 Geluid**: nooit autoplay (browsers blokkeren het en het stoort); pop-up "▶ Luister" met Spotify-preview/YouTube na tik of eigen fragment (≤ 30 s, rechtenvinkje); sectorgeluidjes (glazen, ovenbel, schaar, winkelbel, luchtsleutel) standaard uit, luidsprekericoon in de kopbalk.
- **B41 Studio zonder keuzestress**: "Snel klaar" (5 stappen), stijlpakketten per sector, potloodjes op de klantpagina, Studio-start = dagelijks werk, inrichten in 4 blokken (Beelden · Stijl · Over jullie · Praktisch), checklist met %, uitleg ter plekke; Matei richt in tijdens het onboardingbezoek.

## 4. Inkomensprognose (€30 excl. btw; scenario, geen belofte)
| Scenario | Zaken start → M12 → M24 | Jaar 1 | Jaar 2 |
|---|---|---|---|
| Voorzichtig | 5 → 20 → 40 | ~€4.700 | ~€11.100 |
| Realistisch | 10 → 50 → 100 | ~€11.400 | ~€27.750 |
| Ambitieus | 15 → 100 → 250 | ~€22.000 | ~€65.000 |
Incl. btw zou alles 17% lager liggen (−€62,50 per zaak per jaar). Nog af te trekken: vaste kosten, proefmaand, jaarkorting, uitval, sociale bijdragen/belasting (bijberoep → Liantis bij ~€10–15k/jaar), eigen tijd vanaf ~75–100 zaken.

## 5. E2E-FULL "Grote rondgang" (prompt E2E_FULL_grote_rondgang.md)
- **A Fundament**: lokale stack + seed-testwereld (per sector zaak/owner/staff/viewer + klanten), OTP uit lokale mailbox, TOTP in test, `page.clock`, **knoppen-inventaris per rol (≥ 90% dekking)**, globale checks (console, externe requests, overflow 390/320, axe).
- **B Persona-reizen**: gast, klant, owner (volledige reis), staff/viewer, admin, negatieve paden.
- **C Matrices**: per sector, per Look (screenshots), nl/en.
- **D Verhalen**: 15 scenario's met klant + uitbater tegelijk (zondag dicht, week vakantie, vrijdag vol, code in de mail, typfout/dubbel tikken, Sam wordt stamgast, DJ-avond, bakker 's ochtends, barbier ziek, slechte verbinding, personeel en grenzen, toeriste, live aanpassen, afscheid, owner wil stoppen). Ontbrekende natuurlijke reactie = UX-gat.
- **E Logistiek**: 22 scenario's (open na middernacht, zomertijd, feestdagen, boekingsvenster, laatste tafel tegelijk, grote groep, tafel buiten gebruik, wachtlijst, no-show, walk-ins, 2 stoelen/ziekte, pauze, twee toestellen, uitverkocht, prijswijziging in mand, afhaalslots, leveringszone, annuleergrens, vaste bestelling tijdens vakantie, bestelcode verlopen, check-in-misbruik). Niet-gebouwd = `test.fixme` + UX-gat.
- **F Drukte & schaal**: lastgenerator + Playwright-waarnemers; profielen rustige dinsdag, vrijdag, zaterdagpiek, DJ-spike (200 klanten / 2 min), willekeurige week, groei over een seizoen, opschalen tot breekpunt; invarianten (geen overboeking, voorraad ≥ 0, geen dubbele stempels/meldingen, RLS onder druk); p50/p95/p99 + breekpunt + abonnementslimieten (officiële docs).
- Bugs → `docs/BUGS_E2E_FULL.md` (niet zelf fixen). Vóór de pilots: A + selectie D/E.

## 6. Prompts (nieuw of bijgewerkt)
| Prompt | Inhoud |
|---|---|
| **FIX1_openingsuren_vakantie_labels.md** | 1 uren naar tab Gegevens + checklist-link · 2 "Uren nog niet bekend" · 3 banner in Bekijk als klant · 4 vriendelijke "geen deel van de zaak" · 5 korte knoplabels (Strip, Kleur, Blokken) + 320px-check · 6 Vakantie & sluitingsdagen (snelkeuzes, jaarlijks, uitzonderlijke uren) · 7 klantbanner + boekingsblok + conflictlijst · 8 klantgerichte tagline |
| **P07d2_popart_stijlen.md** | stijl → kleur (exacte hexcodes), tekstballon (max 10 tekens), drie losse beelden, achtergrondstanden + aparte achtergrondfoto, "Sinds 2016", titel in de kopband |
| **P07g_over_ons_zoals_demo.md** | banner + sticker, intro met citaat + feitenstrip + CTA, eigen verhaal, galerij alle sectoren, kenmerken-chips, "Vraag het aan de zaak", volledige uren, toog-plank (Speels) |
| P07e_spotlight_popup_ik_ben_er.md | spotlight & pop-up, artiestenprofiel met links (YouTube, Spotify, Instagram, Facebook, TikTok, SoundCloud, Bandcamp, website; speler pas na tik), "Ons team" (toestemming), "Ik ben er" |
| P07f_niveaus_en_drukte_teksten.md | boodschap per niveau (Nieuwkomer/Vaste klant/Stamgast "meubilair"/Huisvriend), druktemeter-teksten ("Drie man en een paardenkop"…) per sector |
| **P15_chat_v1.md** | chat zonder AI (zie B36) |
| **E2E_FULL_grote_rondgang.md** | delen A–F |
| P08_uitbaters_app_zoals_demo.md | + "Studio zonder keuzestress" (B41) |
| 00_VOLGORDE.md | bijgewerkte volgorde |
| docs/legal/03_algemene_voorwaarden_uitbaters.md | prijzen excl. btw |

## 7. Volgorde vanaf nu
FIX1 → P07d2 → P07g → P07e → P07f → P14 → P15 → P10 → E2E-FULL A (+ selectie D/E) → P08. Januari: P12 juridisch (na nalezing), plekken/facturatie, P11 onderhoud, E2E-FULL B/C/F.

## 8. Verkoop & buiten de app
- Grote catalogus (bandencentrale, speciaalzaak): "Primo is geen webshop met 500 artikels — 20 à 30 toppers in de kijker + knop naar je bestaande webshop; Primo maakt het verschil met afspraken, seizoensherinneringen, acties en stempelkaart." Productimport via CSV staat op de Later-lijst (niet beloven).
- Werkverdeling: Antigravity bouwt fasen; Claude (chat) zoekt bugs, leest code, schrijft fix-prompts; Claude Code op de pc voor fixes met lokale Supabase. Altijd maar één schrijver tegelijk.
- Later-lijst aangevuld: productimport CSV, commerciële licentie AnimeGAN of betaald AI-portret, concept-foto's in private map (deels opgelost in 0029), repo privé + GitHub-token in Antigravity, `hello@` alias.

## 8b. Middag
- Tafels toegevoegd → reserveren werkt; product + bestelling werkt ("swell"). Oorzaak "alles vol": geen tafels (available_slots_at vereist actieve tafels met genoeg plaatsen) → FIX1 punt 9.
- Matei mist de **uitbaterskant van de demo** (startscherm met druktemeter, tegels, Vandaag, Spotlight/Acties/Live/Portaal, PRIMO-menu): staat in **P08**, nu uitgewerkt naar `ownerHome()`; Fase A meteen na FIX1.
- **Spelen** (14 spellen uit de demo) nog niet in productie → nieuwe prompt **P16** (januari of vroeger).
- 6 sectorgeluidjes met code gemaakt (glazen, shaker, ovenbel, schaar, winkelbel, luchtsleutel) — wachten op Matei's oordeel.

## 8c. Netwerkstrategie
Uitgewerkt in `docs/NETWERKSTRATEGIE.md` (Later-lijst): GDPR-rollen (klantdata = van de zaak, Primo = verwerker), verdienmodellen B2B (extra's, diensten, ledenvoordeel, betaalvergoeding, benchmark, stadspartnerschap), B2C alleen met opt-in ("Ontdek in Turnhout" met "Gesponsord", stempelpaspoort, cadeaubon na juridisch advies), harde grenzen, volgorde (pilots → 30–50 → 100 zaken), te laten nakijken, meetpunten.

## 8d. Kruisbestuiving
Toegevoegd aan NETWERKSTRATEGIE §3b: buren-tips, kruisbon tussen 2 zaken, Primo-route/stempelpaspoort (pilot-experiment met de 5 pilots), gezamenlijke events, "Neem een vriend mee", "Ontdek in Turnhout", co-bezoek-suggesties (later, opt-in, k ≥ 5), uitbaters brengen uitbaters (1 maand gratis). Uitbater kiest, klant kiest; geen concurrenten doorsturen.

## 8e. Primo als bestemming (B2C-vliegwiel)
NETWERKSTRATEGIE §3c: instap zonder login → Primo-account op het juiste moment ("Eén Primo-account voor al je zaken") → PWA-icoon "Primo" (één app voor alle zaken) → Primo-thuis (Mijn zaken, dit weekend, reservaties, paspoort, Ontdek) → welkomstvoordeel "Eerste bezoek via Primo" betaald door de zaak → wekelijks "Dit weekend in Turnhout" (opt-in). Uitbaters zien "X nieuwe klanten via Primo". Meetpunten: account-%, PWA-%, ≥ 2 zaken, eerste bezoeken via Primo, WAU per stad.

## 8f. Video & feesten
- Kling-video-storyboard (30 s, 9:16): verveeld thuis → Primo openen (echte schermopname) → avond uit in Turnhout → eindbeeld "Primo. Je stad, je zaken."; eigen Turnhout-beelden, geen echte logo's, AI-label (EU AI Act), commercieel Kling-plan nakijken.
- **Feest regelen** (P18-concept) + **Live momenten** (P07e/P08), zie NETWERKSTRATEGIE §3d.

## 8g. Uitjes & samen
Concept P19: date-avond (2–3 zaken in één flow), prille koppels (vragenkaarten + date-spellen), gezinsweekend ("Wat doen we vandaag?"), vrijgezellen (via Feest regelen, veilige opdrachten), vriendengroepen (stemmen). Vragenkaarten ook in P16. Grenzen: geen matchmaking, geen drinkspellen, niet expliciet, niets opgeslagen.

## 8h. Belevingszaken & deals
Zoals dealplatformen (Social Deal): wellness/massage, B&B, activiteiten, workshops als Primo-zaken; eerlijke deals door de zaak zelf; "Iets doen met z'n tweeën"; prospectielijst "Beleving". Pitch: geen 50% korting weggeven aan een dealsite. (P19, B47)

## 8i. Ontdek-segmenten
8 segmenten naar intentie (Eten & drinken, Uitgaan, Ontspannen, Beleven, Cultuur, Leren & maken, Overnachten, Shoppen & handig); "entertainment" opgesplitst in Beleven + Cultuur. 1 hoofd + max. 2 extra; dwarse filters; "Vandaag in Turnhout"; drempel 3 zaken. (P19, B48)

## 8j. Ecosysteem & basisvermeldingen
Vier lagen voor de klant: Dagelijks (vaste zaken) → Belevenissen (Ontdek, deals) → Levensmomenten (P19) → Levensgebeurtenissen (P18); bouwen in die volgorde, grote belofte pas als de stad het waarmaakt. Basisvermeldingen "Nog niet op Primo" uit OpenStreetMap + 👍-teller → pitch met echte cijfers (P20, B49).

## 9. Regels (ongewijzigd, ter herinnering)
Eén prompt per gesprek (Planning-modus) · migratie: lokaal mergen → MAIN KLAAR → Matei `migration list` → `db push --remote` → `migration list` → git push · nooit db push/reset/repair op remote door de agent, nooit `supabase config push`, nooit force-push · geen sleutels in chat of repo · packs bevatten alleen gewijzigde bestanden; nooit hele mappen vervangen.
