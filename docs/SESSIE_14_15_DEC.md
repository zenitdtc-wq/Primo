# Primo — overzicht sessie 14–15 december 2026

Alles wat in deze Claude-sessie besproken, beslist, gebouwd of klaargezet werd. Eén plek om niets te vergeten.
Status: ✅ gedaan · 🟡 klaar om te doen (prompt staat hieronder) · ⏳ later · ❓ open vraag

---

## 1. Beslissingen (zakelijk)

| # | Beslissing | Waar vastgelegd |
|---|---|---|
| B1 | **Plekken (licenties):** de uitbater koopt een plek, niet één vaste zaak. Eén plek = één zaak tegelijk; zaak wissen en opnieuw maken mag onbeperkt. | spec §7.10 |
| B2 | **De Primo-code (QR) hoort bij de plek**, niet bij de zaak. Drukwerk blijft geldig bij een nieuwe zaak. Nieuwe code alleen op aanvraag (waarschuwing, max 1× per 30 dagen, oude code nooit hergebruikt). | spec §7.10 + §16.7.22 |
| B3 | **Zaak wissen:** geblokkeerd bij open tegoed, open bestellingen of toekomstige boekingen; daarna 30 dagen prullenbak (herstelbaar); volgers, stempels en toestemming gaan nooit mee naar een nieuwe zaak. | spec §7.10 |
| B4 | **Facturatie per semester** (blokken van 6 maanden vanaf de start van de plek). Een begonnen semester is volledig verschuldigd. Jaar = 2 semesters vooraf met korting. Stoppen vóór semester 2 → terugbetaling = **jaarprijs − semesterprijs**. Voorstel prijzen: semester = 6× maandprijs, jaar = 10× maandprijs (*voorlopig*). | spec §7.10 |
| B5 | **Btw:** OnePigeon koos bij de start het gewone stelsel → **btw-plichtig, 21%** op Belgische B2B-facturen. Prijzen in de spec zijn excl. btw. | spec §7.10 |
| B6 | **Peppol:** B2B-facturen moeten sinds 1/1/2026 gestructureerde e-facturen zijn. **Facturen niet in de app maken**, maar in Accountable (of ander Peppol-pakket). Primo bewaart alleen betaalstatus + factuurreferentie. | spec §7.10 |
| B7 | **Tegoed: geen cash-opladingen.** | spec §5.11.1 |
| B8 | **Tegoed: hard plafond €500 opladen per klant per zaak per maand**; saldo standaard max €250, zaak kan tot €500; max 3 opladingen per dag; alarm bij > €1 000/maand over alle zaken. | spec §5.11.1 |
| B9 | **Tegoed-fraude:** terugbetaling enkel naar oorspronkelijke betaalmethode, bonus nooit terug, niet overdraagbaar, personeel kan niet voor zichzelf opladen/uitgeven, terugbetalen/correcties alleen eigenaar met 2FA + reden, signalen in beheerscherm. | spec §5.11.1 |
| B10 | **Welkomstpakket door Primo:** jij maakt en brengt stickers/kaartjes met de zaakgebonden QR; de uitbater hoeft niets zelf te maken. De deelknop in de app komt erbij voor WhatsApp. | dit overzicht (generator: printkit `kit.py venue`) |
| B11 | **Twee kanten voor de uitbater:** een mobiele **Primo-app voor de uitbater** (`/zaak/:slug`, zoals de demo, dagelijks gebruik) naast de **Studio** (`/studio/:slug`, instellingen). Eén codebase, één login, PWA. | prompt hieronder (P6) |
| B13 | **De demo is de visuele bron van waarheid** voor klant- en uitbaterskant: elk UI-scherm wordt naast de demo vergeleken (screenshots 390px). Eerst een UI-kit uit de demo, dan de schermen. | AGENTS.md (P02), P07 |
| B14 | **Primo installeerbaar als web-app (PWA)**: knop op Android/pc, uitleg op iPhone (meldingen werken daar alleen na installatie). | P10 |
| B15 | **Juridisch:** geen verplicht ISO-certificaat. Wel nodig vóór de eerste betalende zaak: privacyverklaring, verwerkersovereenkomst (Primo = verwerker voor klantgegevens van de zaak), algemene voorwaarden uitbaters + gebruiksvoorwaarden klanten, pagina Beveiliging. EAA: micro-onderneming vrijgesteld (diensten). Vrijwillig later: CyberFundamentals, ISO 27001 op vraag. | docs/legal/, P12 |
| B16 | **Klanten hoeven niet in te loggen.** Bekijken, scannen, eenmalig reserveren of vooraf bestellen kan als gast (naam + telefoon/e-mail). Een account (e-mail + code) alleen voor stempels, tegoed, chat, push, Mijn zaken, check-in, leeftijdsgebonden aanbod. Personeel logt wél altijd in met een eigen account en rol. | P14 |
| B17 | **Eén login per persoon**; geen aparte uitbaters-login en geen mailbox per zaak. De zaak heeft een eigen contact-e-mail (P13). Doorstuuradressen per zaak eventueel later als betalende extra. | P13 |
| B12 | **Flyer-QR gaat naar de demo** (`primoapp.org/demo/?via=flyer`), met uitleg "Tik rechtsboven op PRIMO en kies jouw sector". Visitekaartje blijft naar de landingspagina. | drukpakket |

---

## 2. Infrastructuur — ✅ gedaan en live

| # | Wat | Detail |
|---|---|---|
| I1 | **Primo live op Cloudflare Workers** (static assets) | `wrangler.jsonc` (assets `./dist`, SPA-fallback), `public/_headers` (HSTS, nosniff, referrer, permissions, X-Frame-Options), `public/_redirects` verwijderd. Build: `npm run build`, deploy: `npx wrangler deploy`, variabelen `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `NODE_VERSION=22` als **Build variables**. |
| I2 | **Domein** | `primoapp.org` + `www.primoapp.org` als custom domain op Worker `primo`. Ook `primo.zenit-dtc.workers.dev`. |
| I3 | **Lock-file** | `package-lock.json` gesynchroniseerd met npm 10 (Cloudflare) + `engines.node >=22`. |
| I4 | **Veiligheid workflows** | `supabase-deploy.yml` alleen nog manueel (`workflow_dispatch`); regel in AGENTS.md: migraties nooit via Actions of agent. |
| I5 | **Demo op /demo** | `public/demo/index.html` (sectorwissel, acties live, Maps-route, `?zaak=bakker|kaas|kapper|winkel`). |
| I6 | **Supabase Auth URL's** | Site URL `https://primoapp.org`; redirects `https://primoapp.org/**`, `https://primo.zenit-dtc.workers.dev/**` (+ `www` en localhost indien nodig). |
| I7 | **Mail versturen via Resend** | Domein `primoapp.org` geverifieerd (DKIM, SPF op `send`/`rsend`, regio EU); Supabase custom SMTP: `smtp.resend.com:465`, user `resend`, afzender `noreply@primoapp.org` / `Primo`. **Let op:** bij elke wijziging in het SMTP-scherm het wachtwoord (API key) opnieuw invullen (fout 535 op 15/12). |
| I8 | **Mail ontvangen** | Cloudflare Email Routing: `hallo@primoapp.org` → eigen mailbox; catch-all uit. |
| I9 | **DMARC** | `_dmarc` TXT `v=DMARC1; p=none;` |
| I10 | **Mailsjablonen NL met code** | Magic Link en Confirm signup met `{{ .Token }}` + knop; **OTP-lengte 6** in Supabase. |

---

## 3. Klaar om te bouwen — 🟡 prompts voor Antigravity

Alle prompts staan als bestand in **`prompts/sessie15/`**; de volgorde staat in `prompts/sessie15/00_VOLGORDE.md`.

| # | Bestand | Wat |
|---|---|---|
| 1 | `P01_spec_invoegen.md` | spec §5.11.1, §7.10, §16.7.22, OPEN_CHECKS, prompt 25, dit overzicht en de UI-regel in de repo zetten |
| – | `P02_agents_ui_regel.md` | tekst voor AGENTS.md (demo = visuele bron van waarheid) |
| 2 | `P03_auth_code_vangnet.md` | code-invoer bij mislukte link, OTP 6–10 cijfers, duidelijke foutmeldingen (**live bug**) |
| 3 | `P04_geboortedatum.md` | dag/maand/jaar i.p.v. kalender (**live bug**) |
| ✅ | `P03b` (in chat 16 dec) | /auth/confirm met token_hash — gedaan |
| 4 | `P10_pwa_installeren.md` | installeerbare Primo + knop/uitleg |
| 5 | `P05_delen_whatsapp_qr.md` | Primo-link delen via WhatsApp, kopiëren, QR-download |
| 6 | `P06_admin_zaken_melding.md` | admin-zakenlijst met code + mail bij nieuwe zaak |
| 7 | `P07_ui_kit_uit_demo.md` | bouwstenen uit de demo als componenten (/dev/ui-kit) |
| 8 | `P08_uitbaters_app_zoals_demo.md` | /zaak/:slug zoals de demo (Fase A plan → Fase B bouw), incl. Studio-fixes |
| 9 | `../25_plekken_licenties.md` | plekken, QR bij de plek, wissen, semesters |
| 3b | `P13_zaakgegevens_bij_aanmaken.md` | e-mail van de zaak, telefoon, KBO/btw, facturatie-adres bij zaak aanmaken (nodig voor Peppol en verwerkersovereenkomst) |
| 3c | `P14_gastflows_zonder_login.md` | klanten zonder login; account enkel waar nodig; gast → account koppelen |
| 10 | `P12_juridische_paginas.md` | /privacy, /voorwaarden, /verwerkersovereenkomst, /beveiliging + aanvaarding met versie (live na nalezing) |
| 11 | `P11_later_onderhoud.md` | npm audit, code-splitting, pg-client 17, ?via= |
| – | (bij fase 22) | tegoed-fraude §5.11.1 |

**Tijdlijn met prioriteiten:** `docs/TIJDLIJN_PRIORITEITEN.md`. **Juridische concepten:** `docs/legal/` (eerst laten nalezen).

## 4. Later — ⏳

- `npm audit` (2 critical, 1 moderate) laten tonen en oplossen **zonder** `--force`.
- Groot JS-bestand (888 KB) opsplitsen (code-splitting).
- Lokaal Node 22 LTS installeren (nu Node 25) zodat lokaal = Cloudflare.
- GitHub-secrets voor `backup-nightly.yml` en `staging-keepalive.yml` + `postgresql-client-15` → 17 (bij primo-prod).
- DMARC naar `p=quarantine` na enkele weken stabiele mail.
- Rate limit Supabase-mails verhogen indien nodig (nu 30/uur met eigen SMTP).
- Mailonderwerp zonder code ("Je inlogcode voor Primo") tegen spam; pilots melden "kijk ook in spam".
- Demo: tabtitel ("Primo café prototype") en "2 reservaties" → "bestellingen" bij bakker/kaas/winkel.
- `?via=` bron-telling: nakijken of de app het opslaat.
- Productie-project `primo-prod` (Supabase) opzetten.

---

## 5. Open vragen — ❓ (staan ook in OPEN_CHECKS)

| Vraag | Aan wie |
|---|---|
| Voorwaarden plekken: terugbetaling bij misbruik/verwijdering, B2B-voorwaarden, factuurnummering | Liantis / boekhouder |
| Verlegging btw op buitenlandse diensten (Supabase, Cloudflare, Resend); frequentie btw-aangifte | boekhouder |
| Kan Accountable Peppol-facturen versturen? | Accountable |
| Valt Primo of de zaak onder de antiwitwaswet / beperkt-netwerkuitzondering voor tegoed? | NBB / advocaat |
| Prijzen definitief (OPEN_CHECKS 15) en pilotduur | jij, na de pilots |

---

## 6. Prompt om dit in de repo te zetten (P01, ook als bestand)

```
Pak primo-antigravity-pack-15dec.zip uit in een tijdelijke map (niet in de repo). Overschrijf de repo-spec NIET; voeg in:
1. docs/PRIMO_SPEC.md: §5.11.1 (vóór §5.12), §7.10 (na §7.9, vóór de "---" naar §8), en in §16.7.22 alleen de code-regel ("never reused …") en de tekst "Dit is je code voor altijd." → "Deze code blijft bij je plek …". Niets anders wijzigen.
2. docs/OPEN_CHECKS.md: de nieuwe regels "Plekken / licenties (§7.10)" en "Tegoed: cash en witwassen (§5.11.1)".
3. prompts/25_plekken_licenties.md en de map prompts/sessie15/ toevoegen.
4. docs/SESSIE_14_15_DEC.md, docs/TIJDLIJN_PRIORITEITEN.md en de map docs/legal/ toevoegen.
5. AGENTS.md: voeg de UI-regel toe uit prompts/sessie15/P02_agents_ui_regel.md.
Toon de diff. Commit "docs: sessie 14–15 dec — plekken, semesters, tegoed-fraude, overzicht". Wacht op "push". Nog niets bouwen.
```

## 7. Drukwerk (✅ klaar, niet in de repo)
- `visitekaartje_85x55.pdf` (QR → `primoapp.org/?via=kaart`), `flyer_A5_148x210.pdf` (QR → demo), `bestelbon_kopiecenter.pdf`, `prospectielijst_A4.pdf` (pilots voorgevuld), `onboardingfiche_A4.pdf`, QR-bestanden. Pakket: `primo-drukwerk-14dec.zip`.
- Laten drukken zodra beide QR's getest zijn (gebeurd: site en demo werken).

---

## 8. Voortgang sessie 16 dec 2026 (ochtend)
| Wat | Status | Detail |
|---|---|---|
| P00 voorbereiding | ✅ | 7 oude worktrees en 15 gemergede branches opgeruimd; oude prompts naar `prompts/archief/`; `.gitignore` (bd62cf4). Alle 25 migraties stonden al op remote. |
| P01 spec + overzicht in repo | ✅ | 42b9e87 |
| P05 delen WhatsApp/QR, P06 admin-zakenlijst | ✅ (al eerder) | 389138d, 3d112e0 — nog te testen op gsm; check of de mail-melding (Edge Function + Resend-secret) gedeployd is |
| 05d eigenaar-thuis | ✅ (al eerder) | 67984b7, migratie 0025 live |
| P03 code-vangnet, OTP 6–10, foutmeldingen | ✅ | 4238e7f |
| P03b `/auth/confirm` met token_hash | ✅ | link werkt in elke browser (Chrome, Yahoo-app, Gmail-app); getest bestaande + nieuwe gebruiker |
| P04 geboortedatum | ✅ | 37e8b55; dag/maand/jaar-keuzelijsten, slot na opslaan |
| AGENTS.md bijgewerkt | ✅ | 44a5c96 (Workers, MIGRATION READY, merge-volgorde, nooit config push, UI-regel) |
| P13 zaakgegevens bij aanmaken | ✅ | 8ce21b5, migratie 0026 live. Privétabel `venue_billing` (FORCE RLS, owner/admin + aal2), KBO met BE-prefix, publiek e-mail standaard leeg. Getest op gsm: signup, 2FA-poort, publieke pagina toont geen privégegevens |
| P13b nazorg | 🟡 bezig | tab "Gegevens", geldige KBO-placeholder, checkbox-labels, "Start je Primo-zaak" |

**Supabase-instellingen (dashboard, door Matei):**
- Site URL = `https://primoapp.org` (stond per ongeluk op localhost).
- Redirect URLs: `https://primoapp.org/**`, `https://www.primoapp.org/**`, `https://primo.zenit-dtc.workers.dev/**`, `http://localhost:5173/**`.
- Sjabloon **Magic link or OTP**: onderwerp "Je inlogcode voor Primo"; knop → `https://primoapp.org/auth/confirm?token_hash={{ .TokenHash }}&type=email&redirect_to={{ .RedirectTo }}`.
- Sjabloon **Confirm sign up**: onderwerp "Welkom bij Primo – je inlogcode"; knop → `…&type=signup&…`.
- OTP-lengte 6.

**Nieuwe vaste regels (AGENTS.md toevoegen):**
- Na Matei's "push": branch mergen in main na groene checks en main pushen. Nooit --force.
- Nooit `supabase config push`. Auth-instellingen (Site URL, redirects, SMTP, sjablonen) beheert Matei in het dashboard.
- Lokaal inloggen: gebruik de code (de mailknop wijst naar primoapp.org).


## 9. Beslissingen 16 dec 2026 (na de middag)
| # | Beslissing |
|---|---|
| B18 | **Volgorde bij een migratie:** lokaal mergen in main → `npx supabase db push --remote` → `migration list` controleren (beide kanten) → pas dan `git push`. (Op 16 dec stond 0026 nog alleen op de branch; `db push` zei "up to date".) |
| B19 | OnePigeon KBO/btw: **BE 1038.239.894** — invullen in de juridische concepten (docs/legal). |
| B20 | 2FA geldt voor de hele sessie (aal2). "Sudo-modus" (KBO/facturatie alleen met 2FA van max. 15 min oud) → Later. |
| B21 | Standaard-Look klantpagina = **Cartoon** (zoals de demo). Hele Look-systeem uit de demo 1:1 overnemen (Stoer/Elegant/Rust/Speels + Achtergrond, Randen, Glans) → prompt **P07a**. Regel "geen cartoon" geldt voor illustraties/figuren, niet voor deze Look. |
| B22 | Klanten boeken zonder account, maar met **e-mail verplicht** (telefoon optioneel): bevestiging + .ics + annuleerlink met token. E-mail alleen voor die reservatie; nieuwsbrief alleen via apart vinkje (standaard uit). **Bewaartermijn 90 dagen** na de datum. → in P14. |
| B23 | **WhatsApp-bevestigingen**: niet nu. Later via WhatsApp Business Platform (Cloud API), één Primo-afzendernummer, utility-sjablonen (~€0,014/bericht in België), opt-in. Gepland feb–mrt. |
| B24 | Menuknop "Maak je eigen Primo" → **"Start je Primo-zaak"** / "Start your Primo venue". |

**Later (toegevoegd):** sudo-modus 2FA; WhatsApp Business Platform; demo-tabtitel + "2 reservaties" bij winkels (stond al).

| B25 | **Host-figuur ("de mens achter de zaak", zoals Rita in de demo) mag op de klantpagina**: getekend gezichtje of eigen foto, met begroeting, tip en verhaal. Andere cartoonfiguren niet. |
| B27 | Oppervlakken = **mix**: formulieren/tekstkaarten in bijpassende lichte Look-tint, blikvangers in contrastkleur uit het Look-palet, doorschijnend alleen kopbalk. Kaarten en formulieren krijgen **scherven** (kopband/hoek, nooit achter tekst) en **schaduw/verloop** zoals de demo. |
| B28 | **Motieven per sector** (achtergrondpatroon + stickertje op kaarten): café bier/koffie, bar cocktail/citroen, bakker brood/croissant/graan, broodjeszaak broodje/koffie, kaas & wijn, kapper schaar/kam/mes, winkel tas/label, restaurant bestek/bord/wijn. |
| B29 | Motieven alleen in **Speels/Cartoon**. Ernstige Looks: **wazige achtergrond + matglas-kaarten + fijne scherven in de kopband + zachte schaduw** (experiment, schakelbaar; Matei kiest na screenshots). Doel: zo weinig mogelijk vlakke kaarten/formulieren. |
| B30 | Avatar "Over mij": uitbater kiest 1 van 4 — getekende figuur (standaard), **pop art** (4 kleurvarianten, uitbater kiest er één; optioneel 4-vak op Over ons), **filter A+** (geschilderd), foto zonder filter. Alles in de browser, model meegeleverd (MediaPipe, Apache-2.0); geen niet-commerciële modellen. → P07d |
| B31 | Filterkeuze (Geen / Cartoon A+ / Pop art) bij **elke** foto-upload, ook acties. **Spotlight & pop-up-nieuws** (DJ, band, optreden…) met foto + filter, "Ik kom!"-teller, 1 actieve pop-up per zaak; **artiestenprofiel met links (YouTube, Spotify, Instagram, Facebook, TikTok, SoundCloud, Bandcamp, website)**, speler pas na een tik; **"Ons team"**: personeel (kok, barista…) met foto + filter, rol en tekst, met toestemmingsvinkje, ook als spotlight ("Chef van de week") → P07e (samen met "Ik ben er"). |
| B32 | **Boodschap per klantniveau** (Nieuwkomer / Vaste klant / Stamgast / Huisvriend, bv. "Jij bent al bijna deel van het meubilair") en **grappige druktemeter-teksten** ("Drie man en een paardenkop"…), standaard uit de demo, aanpasbaar per zaak, sectorvarianten → P07f |
| B33 | Pop art in 2 stappen: **stijl** (Kleurblokken, Stripverhaal met tekstballon, Poster, Neon) → **kleur** (handgekozen paletten; Kleurblokken = de 4 goedgekeurde varianten + 1 Look-variant) → P07d2 |
| B34 | **Vakantie & sluitingsperiodes** by design (geen AI): van–tot, snelkeuzes, jaarlijks herhalen, uitzonderlijke uren, klantbanner + boekingsblok, conflictlijst → FIX1 |
| B35 | **E2E-FULL "Grote rondgang"**: aparte suite (e2e/full, tag @full), nooit tegen productie, lokale Supabase + seed, knoppen-inventaris ≥ 90%, persona-reizen, sector- en Look-matrices; draait op aanvraag/wekelijks, niet per fase; bugs naar docs/BUGS_E2E_FULL.md. **Deel D = verhalen**: 15 geloofwaardige scenario's (zondag dicht, week vakantie, vrijdag vol, DJ-avond, stamgast, bakker 's ochtends, barbier ziek…) met klant + uitbater tegelijk, klok vooruit, menselijk gedrag; ontbrekende natuurlijke reacties = UX-gaten. **Deel E = logistiek**: 22 scenario's (open na middernacht, zomertijd, feestdagen, laatste tafel tegelijk, grote groep, wachtlijst, no-show, walk-ins, personeel ziek, uitverkocht, afhaalslots, leveringszone, vaste bestellingen tijdens vakantie, bestelcode verlopen, check-in-misbruik); niet-gebouwde functies als test.fixme + UX-gat. **Deel F = drukte & schaal**: bezettingsprofielen (rustige dinsdag, vrijdag, zaterdagpiek, DJ-spike, willekeurige week, groei over een seizoen, opschalen tot breekpunt), lastgenerator tegen lokale stack, invarianten (geen overboeking, voorraad ≥ 0, geen dubbele stempels/meldingen, RLS onder druk), p95-metingen + breekpunt |
| B36 | **Chat zonder AI** (spec §16.2): account nodig (e-mail + code), **weergavenaam** "Hoe mag de zaak je noemen?" (voornaam/bijnaam, aanpasbaar in /me), nooit e-mail/telefoon zichtbaar; standaardmodus "Alleen over reservaties en bestellingen"; chaturen + automatisch antwoord; inbox + e-mail-terugval na 10 min (zonder berichttekst); 12 maanden bewaren → P15 |
| B37 | **Drie losse beelden**: kopfoto (cover), avatar, en NIEUW **uitgelicht beeld op Over ons** (teamfoto/sfeerbeeld, één beeld of 4-vak, eigen filter, onderschrift, toestemmingsvinkje) — los van de avatar → P07d2 (+ migratie) |
| B38 | **Over ons = demo**: alle demo-elementen naar productie (titel + sticker, intro met citaat + feitenstrip + CTA, eigen verhaal, foto-galerij voor alle sectoren, kenmerken-chips, "Vraag het aan de zaak", volledige uren, toog-plank in Speels) → P07g |
| B40 | **Achtergrond herkenbaarheid**: standen Sfeer / Herkenbaar / Duidelijk (minder blur = sterkere overlay voor AA) + optionele aparte achtergrondfoto (bv. werkplaats bandencentrale) → P07d2 |
| B41 | **Studio zonder keuzestress** (in P08): "Snel klaar" in 5 stappen, **stijlpakketten per sector** (één tik), bewerken via potloodjes op de klantpagina, Studio-start = dagelijks werk, inrichten in 4 blokken, checklist met %, uitleg ter plekke. Daarnaast als dienst: Matei richt de pagina in tijdens het onboardingbezoek. |
| B42 | **Geluid**: nooit autoplay; pop-up met "▶ Luister" (Spotify-preview / YouTube-speler na tik, of eigen fragment ≤ 30 s met rechtenvinkje); optionele sectorgeluidjes, standaard uit voor de klant → P07e |
| B43 | **Netwerkstrategie** vastgelegd (docs/NETWERKSTRATEGIE.md), Later-lijst: eerst retentie; klantdata nooit voor Primo-marketing; alles met opt-in en "Gesponsord"-label |
| B44 | **Primo als bestemming voor klanten**: één Primo-account + PWA "Primo" voor alle zaken, Primo-thuis (Mijn zaken, dit weekend, paspoort, Ontdek opt-in), welkomstvoordeel "via Primo" betaald door de zaak; uitbater ziet "X nieuwe klanten via Primo" (NETWERKSTRATEGIE §3c) |
| B45 | **Feest regelen** (concept P18): één aanvraag naar max. 5 zaken per categorie, offertes vergelijken, kiezen → reservaties; account verplicht, contactgegevens pas na keuze; vanaf ~30–50 zaken. **Live momenten** = spontane acties van de zaak (P07e/P08). |
| B46 | **Uitjes & samen** (concept P19): date-avond, prille koppels (vragenkaarten Luchtig→Dichtbij, date-spellen op 2 gsm's), gezinsweekend, vrijgezellen (via P18), vriendengroepen; Primo koppelt geen mensen, geen drinkspellen, antwoorden lokaal |
| B47 | **Belevingszaken & Primo-deals**: categorieën wellness/massage, B&B, activiteiten (arcade zonder kansspelen), workshops; eerlijke deals door de zaak zelf (geen verplichte diepe korting); prospectielijst uitbreiden met "Beleving"; vooraf betalen/bonnen later (P19) |
| B48 | **Ontdek-segmenten** naar intentie: Eten & drinken, Uitgaan, Ontspannen, Beleven, Cultuur, Leren & maken, Overnachten, Shoppen & handig (onderaan); 1 hoofd + max. 2 extra per zaak; filters met wie/wanneer/budget/deal/binnen-buiten; rij "Vandaag in Turnhout"; segment zichtbaar vanaf ≥ 3 zaken (P19) |
| B49 | **Basisvermeldingen "Nog niet op Primo"** uit OpenStreetMap (niet Google: opslaan van Places-inhoud verboden); alleen naam/segment/adres/route, label, OSM-vermelding; knop "Ik wil deze zaak op Primo 👍" + weergaventeller zonder persoonsgegevens; claimen via KBO-flow, verwijderen binnen 5 werkdagen en nooit terug; pitch alleen met echte cijfers (P20, januari) |
| B50 | **Push bij nieuwe acties + bereik + weekoverzicht** (P10 Deel B): volgers krijgen inbox-item + web push "{Zaak} · Nieuwe actie: …" (max 1 push/zaak/dag, stille uren 22–08, per-zaak stil, 18+-filter); uitbater ziet "verstuurd/geopend/bekeken" per post; maandagmail met echte weekcijfers (geen mail bij nul activiteit). Promo's nooit per e-mail naar klanten. |
| B39 | Prijs: **€30 per maand per zaak, excl. btw** (€36,30 incl. 21% btw) — beslist 17 dec. Volgens §7.10: **semester = 6× = €180 excl. btw**, **jaar = 10× = €300 excl. btw** (≈ €25/maand). 30 dagen gratis proef. Zaken onder de vrijstellingsregeling betalen €36,30 (kunnen btw niet terugvorderen); eventueel starterskorting. Prognose realistisch: ~€11.400 jaar 1, ~€27.750 jaar 2 (scenario, geen belofte). |
| B26 | Foto's bij acties/nieuws/producten, met optioneel **cartoonfilter in de browser** (geen AI-dienst, geen kosten); alleen eigen foto's (vinkje). |

**Status 17 dec 00u:** P07d ✅ (bf66f9a, migratie 0029 live). P07c ✅ (e75be68, migratie 0028 live; Rose Noir matglas goedgekeurd).

**Status na de middag:** P13b ✅ (8f3f500), P07a Looks ✅ (0d1a7b3, migratie 0027 live), P07b klantpagina-structuur ✅ (gepusht).

**Volgende prompts:** P07c mens achter de zaak + verhaal + minder wit + sectorknoppen → P07d foto's + "Ik ben er" → P10 PWA → P14 gastflows.


## 10. Later-lijst (bijgewerkt 16 dec)
- Sudo-modus 2FA (KBO/facturatie alleen met 2FA van max. 15 min oud).
- WhatsApp-bevestigingen via WhatsApp Business Platform (feb–mrt).
- Commerciële licentie AnimeGAN vragen of echt getekend portret via betaalde AI-dienst (optie, met toestemming + verwerkersovereenkomst).
- Standaard-accentkleur Cartoon `#FFCB21` vs demo `#FFB627` gelijktrekken.
- Demo: tabtitel "Primo café prototype" en "2 reservaties" bij winkels.
- npm audit (2 critical), code-splitting (888 KB), Node 22 lokaal, backup/keepalive-secrets, DMARC naar quarantine, primo-prod.
- Admin "geboortedatum ontgrendelen" met reden.
- Redirect URL `http://localhost:5173` → `http://localhost:5173/**` (nakijken).

## 11. Nog te testen op gsm
- P05 "Deel via WhatsApp" (Studio → Primo-code).
- P06 mail naar hallo@primoapp.org bij een nieuwe zaak (Edge Function + Resend-secret gedeployd?).
- P07b live: Moromăt en roasto na P07c opnieuw bekijken.

## 12. Nog te doen buiten de app
- Juridische concepten (docs/legal) laten nalezen door Liantis/UNIZO; KBO is ingevuld, nog open: Supabase-regio, leeftijd 13/16, rechtbank.
- Nagaan of Accountable Peppol ondersteunt.
- Drukwerk: levering uiterlijk do 17 dec — QR's scannen bij ontvangst.
- Aan het einde van de sessie: docs/ en prompts/ committen (`git add docs prompts/sessie15` → commit → push).

Zie `prompts/sessie15/00_VOLGORDE.md` voor de resterende fasen.
