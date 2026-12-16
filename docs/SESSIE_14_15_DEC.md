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
