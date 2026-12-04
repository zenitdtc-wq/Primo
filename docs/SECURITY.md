# Primo beschermen tegen spam, bots en aanvallen (ook door AI)

Gecontroleerd op 4 december 2026. Wat gratis kan, wat we zelf bouwen, en wat nog nagekeken moet worden. Geen garantie dat niets ooit misgaat: het doel is dat aanvallen duur, traag en zichtbaar worden, en dat de schade klein blijft als er toch iets doorkomt.

## 0. Waar de echte risico's zitten

Primo heeft geen AI in de app zelf (geen chatbot, geen AI-teksten), dus niemand kan Primo "omprogrammeren" met slimme tekst. "AI-aanvallen" betekent voor Primo vooral: **bots die door AI geschreven worden of AI gebruiken**, en die lijken op echte mensen. Wat zij proberen:

| Aanval | Voorbeeld bij Primo | Grootste schade |
|---|---|---|
| Valse accounts | 500 accounts in een uur, om stempels of prijzen te halen | valse cijfers, prijzen weg, mailkosten |
| Spam | links in de chat, in uitspraken van de Leugendetector, in klanttips | klanten haken af, zaken vertrouwen Primo niet meer |
| Valse zaken of dromers | een nep-"bloemist" die geld vraagt | oplichting van klanten, naam van Primo |
| Raden van codes | tafelcodes (4 letters), quest-codewoorden, bestelcodes | meespelen zonder er te zijn, prijzen pakken |
| Overspoelen (flood) | duizenden wachtlijst-inschrijvingen of uploads | database vol, Supabase pauzeert of wordt duur |
| Leegschrapen (scraping) | alle zaken, foto's en prijzen kopiëren | concurrent kopieert, AI-modellen trainen erop |
| Overnemen van accounts | uitgelekte wachtwoorden uitproberen | uitbater-account in verkeerde handen |
| Betaalfraude | gestolen kaarten bij bestellingen | terugboekingen, kosten |
| Overbelasting (DDoS) | site plat leggen | Primo onbereikbaar |

## 1. Laag 1: Cloudflare (voor de site en de app, grotendeels gratis)

- **DDoS-bescherming:** inbegrepen in elk plan, ook gratis.
- **Bot Fight Mode (gratis):** herkent bekende bot-patronen en geeft ze een zware rekenopdracht. Aan op primoapp.org. Let op: niet uitzetbaar per pad; als het echte gebruikers of onze eigen tests hindert, uitzetten of later Super Bot Fight Mode (Pro).
- **Turnstile (gratis, geen puzzels voor mensen):** op elk formulier dat iedereen kan invullen: inloggen en registreren (staat al in de spec), wachtlijst, klanttip, contactformulier, deelname aan wedstrijden, "Tip een zaak", de droompagina-voorproef als je hem live zet. Gratis voor onbeperkt gebruik, tot 20 widgets per account.
- **Rate limiting (snelheidslimiet) aan de rand:** een regel op de gevoelige paden (inloggen, formulieren). Het gratis plan heeft maar een klein aantal zulke regels: kies de belangrijkste (de formulieren), de rest doen we in Supabase (laag 3).
- **AI-schrapers:** Cloudflare heeft een knop "Block AI bots" en een beheerde robots.txt die AI-crawlers weigert. **Beslissing nodig** (zie §7): AI-zoekdiensten kunnen ook klanten sturen ("waar koop ik bloemen in Turnhout?"). Voorstel: AI-*trainings*crawlers weigeren, gewone zoekmachines (Google, Bing) altijd toelaten, en de app zelf (`/app`, de API) voor alle bots dicht.
- **Beveiligingsheaders:** HTTPS overal, HSTS, Content-Security-Policy (alleen eigen scripts, Turnstile en Stripe), geen inbedding van Primo-pagina's op andere sites (tegen klik-trucs).

## 2. Laag 2: inloggen en accounts (Supabase Auth)

- **Turnstile op registreren, inloggen en herstel:** Supabase ondersteunt Turnstile rechtstreeks; het token gaat mee met de aanvraag.
- **Snelheidslimieten van Supabase Auth strakker zetten:** standaard 30 aanvragen per 5 minuten per IP voor registreren en inloggen; zet ze lager en test of het echt werkt (er is een melding van iemand bij wie de ingestelde limiet niet gerespecteerd werd, dus testen in plaats van aannemen).
- **Code per mail in plaats van wachtwoorden** (staat al in de spec): geen wachtwoorden om uit te proberen.
- **2FA verplicht voor uitbaters** voor gevoelige schermen (staat al in de spec).
- **Nieuw account = beperkt account:** de eerste 24 uur, of tot de eerste echte check-in in een zaak: geen links in berichten, geen klanttips, max. 1 wedstrijddeelname. Bots die nooit in een zaak komen, blijven zo onschadelijk.
- **Wegwerp-mailadressen** weigeren bij registratie (lijst bijhouden).

## 3. Laag 3: de database zelf (Supabase), het belangrijkste

De Supabase-sleutel in de app is openbaar; iedereen kan rechtstreeks met de database praten. Daarom moet **elke regel ook in de database gelden**, niet alleen in de app. En: Supabase beperkt standaard alleen inloggen, niet de rest. Die limieten bouwen we zelf.

- **Row Level Security op elke tabel** (staat al in de spec): niemand leest of schrijft iets van een andere zaak.
- **Alle schrijfacties via RPC's** (staat al: WIRING.md). Elke RPC controleert: wie ben je, mag je dit, en hoe vaak heb je dit al gedaan?
- **Eigen snelheidslimieten per gebruiker en per zaak**, in één tabel `rate_counters (key, window_start, count)` en één functie `hit(key, max, window)`. Voorbeelden:

| Actie | Limiet |
|---|---|
| chatbericht | 20 per gesprek per uur (staat al) |
| klanttip / "Tip een zaak" | 3 per dag per account |
| wachtlijst-inschrijving | 10 per dag per account |
| tafel meedoen (code proberen) | 10 per uur per account, alleen ingecheckt |
| quest- of voorwerp-codewoord | 10 per uur per account per stop (voorwerp staat al) |
| bestelcode tonen | 5 open per account |
| uploads | 30 per dag per zaak, max. grootte en alleen afbeeldingen |
| broadcast | 2 per 7 dagen per zaak (staat al) |

- **Codes moeilijk te raden én niet alleen genoeg:** een tafelcode werkt alleen voor wie in die zaak is ingecheckt; quest-antwoorden worden op de server gecontroleerd (hash), nooit naar de gsm gestuurd.
- **Uploads:** alleen JPG/PNG/WebP, grootte- en afmetingslimiet, opnieuw opslaan op de server (dat haalt verborgen inhoud en locatiegegevens weg), nooit SVG of HTML van gebruikers.
- **Geheimen:** de service-sleutel van Supabase, Stripe-sleutels en Turnstile-geheimen alleen in Edge Functions en GitHub-secrets, nooit in de app.

## 4. Laag 4: inhoud en gedrag (spam, oplichting)

- **Links:** in chat, Leugendetector-uitspraken, eigen date-vragen en klanttips: geen klikbare links van gewone klanten; links alleen van geverifieerde zaken in hun eigen pagina.
- **Woordfilter en melden:** eenvoudige lijst scheldwoorden en oplichterszinnen ("stuur je bankgegevens", "crypto", …), melden met één tik (staat al voor chat; uitbreiden naar alle tekst die anderen zien), een beheerwachtrij voor Matei.
- **Valse zaken:** een zaak gaat pas publiek met een geverifieerd ondernemingsnummer (staat al: KBO-controle); dromers zonder KBO kunnen niets verkopen (staat al). Nieuwe zaken: eerste publicatie even nakijken.
- **Valse reviews:** Primo vraagt nooit reviews op basis van een score (staat al); stempels en prijzen alleen na een echte scan in de zaak.
- **Junior-pagina's (16–17):** extra streng: geen chat met onbekenden, ouder bevestigt (staat al in §7.1b).
- **Verbergen, niet verwijderen:** gemelde inhoud gaat meteen uit beeld tot iemand kijkt; zo kan een aanval niet "winnen" door snel te zijn.

## 5. Laag 5: betalen

- **Stripe** doet de kaartbetalingen en heeft zijn eigen fraudecontrole (Radar). Primo slaat nooit kaartgegevens op.
- Bestellingen ter plaatse: betalen aan de toog of via Stripe; de bestelcode zelf geeft geen geld of producten weg zonder scan door het personeel (staat al).

## 6. Laag 6: opmerken en herstellen

- **Kijken:** Cloudflare Security Events (gratis), Supabase-logs, een dagelijkse teller "nieuwe accounts / meldingen / geblokkeerde aanvragen" in het beheerscherm, met een alarm bij plots 10× meer dan normaal.
- **Noodknoppen voor Matei:** registraties tijdelijk dicht, een zaak of account meteen bevriezen, alle links in berichten tijdelijk uit, Cloudflare "Under Attack"-modus.
- **Back-ups** (staat al: nachtelijke dump, DEPLOY.md §9).
- **Software bijhouden:** automatische meldingen voor kwetsbare pakketten (Dependabot of `npm audit` in de build), en geen pakket toevoegen zonder reden.
- **Voor de lancering:** een externe veiligheidstest (pentest) op de app en de database-regels (OPEN_CHECKS 46).
- **Als er iets misgaat:** stappenplan in §8, en bij een datalek: melden bij de Gegevensbeschermingsautoriteit binnen 72 uur en de betrokkenen inlichten als het risico hoog is (AVG).

## 7. Wat Matei moet beslissen

1. **AI-crawlers:** trainingscrawlers weigeren en zoekmachines toelaten (voorstel), of alle AI-bots weigeren (beter tegen kopiëren, minder kans dat AI-zoekdiensten klanten naar Primo sturen)?
2. **Nieuwe accounts beperken tot de eerste check-in** (voorstel: ja), of alleen de eerste 24 uur?

## 8. Stappenplan bij een aanval
1. Cloudflare: "Under Attack"-modus aan voor primoapp.org.
2. Beheerscherm: registraties dicht, links in berichten uit.
3. Kijken in Security Events en de Supabase-logs: waar komt het vandaan, wat wordt geraakt?
4. Getroffen accounts of zaken bevriezen; gemelde inhoud verbergen.
5. Limieten strakker zetten, het lek dichten, testen.
6. Alles terug open, en opschrijven wat er gebeurde en wat we veranderd hebben.

## Bronnen
- Cloudflare docs, "Stop malicious bots while allowing legitimate traffic" (Bot Fight Mode op Free)
- Cloudflare docs, Turnstile plans (gratis, tot 20 widgets)
- Cloudflare blog, "Unmetered rate limiting" (rate limiting rules in Free/Pro/Business)
- Cloudflare docs, bot custom rules (beheerde robots.txt tegen AI-crawlers op alle plannen)
- Supabase docs, "Enable CAPTCHA protection" (hCaptcha en Turnstile) en "Rate limits"
