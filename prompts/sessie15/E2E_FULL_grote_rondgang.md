# E2E-FULL — "Grote rondgang": aparte, grootschalige end-to-end-suite

Lees AGENTS.md, docs/WIRING.md, e2e/tests/TESTIDS.md en de bestaande e2e/-config. Stap 1: alleen een plan (structuur, inventaris, tijdsbudget, wat al bestaat), wacht op mijn "go". Bouw in 6 delen (A, B, C, D, E, F), elk apart te pushen.

## Doel
Eén aparte suite die (bijna) alle knoppen en functies van Primo logisch doorloopt, los van de snelle per-fase-tests. Wordt NIET bij elke fase gedraaid, maar op aanvraag (`npm run e2e:full`) vóór een release/pilot en wekelijks.

## Harde regels
- **Nooit tegen productie** (project rwjqiouoltgaxpnubito). Draait tegen de **lokale Supabase-stack** (`npx supabase db reset` + eigen seed `supabase/seed_e2e_full.sql`) en `vite preview`. Geen echte mails, geen echte betalingen.
- Geen sleutels in code; alles uit gitignored `.env.test`. Testaccounts alleen lokaal.
- Eigen map + config: `e2e/full/`, `e2e/playwright.full.config.ts`, tag `@full`. De bestaande specs en `wires:check` blijven ongewijzigd en snel.
- Tijdsbudget: < 30 min lokaal, sharding mogelijk (`--shard`). Retries 1, trace/video/screenshot bij falen.

## Deel A — Fundament + inventaris (eerst)
1. Seed met vaste testwereld: 1 admin, per sector (café, bar, bakker, broodjeszaak, kaas & wijn, kapper, winkel, restaurant) 1 zaak + owner + 1 staff + 1 viewer; 3 klanten (nieuwkomer, vaste klant, stamgast met bezoeken); producten, acties, primeurs, host-profiel, openingsuren, een vakantieperiode, reservaties.
2. **Mails**: OTP-codes lezen uit de lokale Supabase-mailbox (Inbucket/Mailpit-API), niet uit echte mail.
3. **2FA**: TOTP-codes in de test genereren (bv. otplib) voor owner/admin-stappen.
4. **Klok**: `page.clock` voor openingsuren, vakanties, verlopen pop-ups, drempels.
5. **Knoppen-inventaris ("crawler")**: per rol (gast, klant, staff, viewer, owner, admin) elke route bezoeken, alle `data-testid`-knoppen/links/inputs verzamelen → `e2e/full/inventory.json`. Rapport: welke testids door géén enkele full-test aangeraakt worden (doel ≥ 90% dekking; uitzonderingen met reden in `e2e/full/allowlist.json`).
6. Globale checks op elke bezochte pagina: geen console-errors, geen mislukte requests, **geen externe requests** behalve toegestane (lijst), geen horizontale overflow op 390px én 320px, basis-a11y met axe-core (geen "serious/critical").

## Deel B — Reizen per persona (happy paths + belangrijkste foutpaden)
7. **Gast** (geen login): zaakpagina via Primo-code/QR-URL, tabs Nu/Over ons, reel, druktemeter, reserveren als gast (e-mail verplicht) incl. annuleerlink, bestellen & afhalen, "Ik kom!", taal wisselen nl/en.
8. **Klant**: inloggen met code, profiel + geboortedatum (slot), volgen, stempel/"Ik ben er" (indien gebouwd), niveaus + boodschap, eigen reservaties, account verwijderen.
9. **Owner**: signup → zaakgegevens (KBO met BE, 2FA-poort) → openingsuren + vakantie (banner + boekingsblok) → Look kiezen (alle Looks, matglas wazig/effen) → Over mij (avatar-bouwer, pop art stijl→kleur, 4-vak) → nieuws/actie/primeur met foto + filter → menu/producten → reservatie-instellingen → bestellingen → Primo-code delen → team → Bekijk als klant.
10. **Staff/viewer**: wat ze wél en níet mogen (o.a. geen facturatiegegevens, geen KBO wijzigen).
11. **Admin**: zakenlijst, meldingen, pauzeren.
12. **Negatieve/veiligheid**: andere zaak openen → nette melding; directe URL naar Studio zonder rechten; aal1 vs aal2; formulieren met foute invoer (KBO, telefoon, e-mail, te lange teksten).

## Deel C — Matrices
13. Kernreis (gast boekt/bestelt + owner ziet het) **per sector**.
14. **Per Look** één screenshot van klantpagina + Studio (visuele vergelijking met `toHaveScreenshot`, tolerantie instelbaar; baselines in repo).
15. nl/en voor de hoofdreizen.

## Deel D — Verhalen: echt menselijk gedrag van klant én uitbater
Doel: niet "elke knop eens indrukken", maar **geloofwaardige dagen uit het leven** van een zaak in Turnhout, met natuurlijke acties, vergissingen en de natuurlijke reacties van de app.

Werkwijze:
- Elk verhaal = één Playwright-test met **meerdere browsercontexten tegelijk** (bv. klant op gsm 390px + uitbater op Studio), tijd via `page.clock` (dagen/weken vooruit), stappen met `test.step("…")` in gewone Nederlandse zinnen, en per stap een screenshot. Het rapport moet leesbaar zijn als verhaal voor Matei.
- Menselijk gedrag nabootsen: typen met korte pauzes, terugknop, pagina herladen, dubbel tikken, app wegleggen en later terugkomen, taal wisselen, trage of wegvallende verbinding (`page.route`/offline), andere browser voor de mail.
- Elke stap heeft een **verwachte natuurlijke reactie** (vriendelijke uitleg, alternatief, bevestiging). Ontbreekt die reactie in de app, dan is dat geen crash maar een **UX-gat**: noteer het in docs/BUGS_E2E_FULL.md onder "UX-gaten" (niet zelf bouwen).

Personages (seed): Rita (uitbaatster Café De Kroon, zondag + maandag dicht), Sam (stamgast, 14 bezoeken), Lotte (nieuwe klant, gsm, nooit ingelogd), Jef (oudere klant, trage typer), Emma (toeriste, Engels), Bram (barbier), Mie (bakker, open vanaf 6u30), Tom (staff bij De Kroon), Ruben (DJ).

Verhalen (minimaal):
1. **Zondag is dicht** — Lotte wil zondag 19u met 4 reserveren. Verwacht: "Op zondag zijn we gesloten" + voorstel van de eerstvolgende open dag/uren; ze kiest zaterdag, geeft e-mail, krijgt bevestiging (+ .ics); woensdag annuleert ze via de link; Rita ziet de annulatie meteen.
2. **Een week vakantie** — Rita plant 3 weken vooruit een week sluiting. Er staan al 2 reservaties in die week → ze ziet de conflictlijst en verwittigt die klanten; die klanten krijgen een nette mail. Lotte probeert daarna een dag in die week → banner "Met vakantie van … t.e.m. …" + geen boeking mogelijk + voorstel na de vakantie. Klok vooruit voorbij de vakantie → alles weer normaal.
3. **Vrijdagavond vol** — alle tafels bezet om 20u. Verwacht: ander uur voorstellen of wachtlijst, geen foutmelding.
4. **De code in de mail** — Jef vraagt een inlogcode, opent de mail in een andere browser (Yahoo-app-scenario), tikt de knop → /auth/confirm werkt; hij vraagt per ongeluk 2 codes, de oude is ongeldig met duidelijke uitleg.
5. **Typfout en dubbel tikken** — Lotte typt een fout e-mailadres bij een gastreservatie, merkt het, verbetert; tikt 2x op Bevestig → precies één reservatie.
6. **Sam wordt stamgast** — Sam tikt "Ik ben er" voor de 15e keer → niveau Stamgast, boodschap "Jij bent al bijna deel van het meubilair", knipoog van de host. Dinsdag 15u druktemeter "Drie man en een paardenkop"; zaterdag 22u "Zo vol als een ei".
7. **DJ-avond** — Rita zet DJ Ruben vrijdag 21u in de spotlight met pop-art-foto en links; Lotte ziet de pop-up één keer, tikt "Ik kom!" (teller +1), herlaadt → geen pop-up opnieuw; zaterdag is de pop-up weg.
8. **Bakker 's ochtends** — klant bestelt om 7u voor afhaling om 8u; Mie ziet de bestelling, zet "klaar"; klant krijgt melding; klant komt 20 min te laat → bestelling blijft vindbaar.
9. **Barbier ziek** — Bram meldt zich een dag afwezig; de 3 afspraken van die dag worden zichtbaar als conflict en de klanten krijgen een voorstel om te verzetten.
10. **Uitbater onderweg met slechte verbinding** — Rita uploadt een actie met foto + pop art op 4G; verbinding valt weg tijdens upload → duidelijke melding, niets half opgeslagen, opnieuw proberen lukt.
11. **Personeel en grenzen** — Tom (staff) zet een actie online (mag), probeert KBO te wijzigen (mag niet → nette uitleg); viewer ziet geen facturatiegegevens.
12. **Toeriste** — Emma zet de taal op Engels, reserveert, krijgt de bevestiging in het Engels.
13. **Live aanpassen** — Lotte heeft de zaakpagina open; Rita wisselt de Look en zet een nieuwe actie → Lottes pagina toont het zonder herladen (of na een duidelijke vernieuwing).
14. **Afscheid** — een klant verwijdert zijn account → persoonsgegevens weg, toekomstige reservaties geannuleerd/geanonimiseerd volgens de regels; Rita ziet geen naam meer.
15. **Owner wil stoppen** — Rita probeert haar account te verwijderen terwijl De Kroon nog bestaat → duidelijke uitleg + weg via "Zaak verwijderen/overdragen".

## Deel E — Logistieke scenario's (capaciteit, tijd, voorraad, mensen, middelen)
Zelfde werkwijze als Deel D (verhaalvorm, meerdere contexten, `page.clock`, screenshots per stap). Bouwt op wat in de database bestaat: opening_hours, closures, resources, bookings, booking_waitlist, services, bundles, staff_availability, staff_absences, products, product_variants, orders, order_items, customer_addresses, customer_series, loyalty_cards, venue_settings (incl. check-in session_hours, bestelcode). Scenario's voor functies die nog niet bestaan: `test.fixme("nog niet gebouwd: …")` + vermelding als UX-gat — nooit rood laten falen zonder reden.

Tijd & kalender
1. **Open tot na middernacht** — café open tot 1u: reservatie 00:30 hoort bij de avond ervoor; status "Open tot 1u" klopt om 23:59 en 00:30; om 01:01 "gesloten".
2. **Zomertijd/wintertijd** — laatste zondag van maart en oktober (Europe/Brussels): slots verdwijnen of verdubbelen niet; herinneringen gaan op het juiste uur.
3. **Feestdagen** — Kerstavond met uitzonderlijke uren (tot 18u), Kerstdag dicht, Nieuwjaar; boekingen buiten die uren geweigerd met uitleg.
4. **Boekingsvenster** — minimum voorbereidingstijd (bv. niet binnen 2u) en maximum vooruit (bv. 60 dagen); grensgevallen precies op de minuut.
5. **Jaarlijkse vakantie herhaald** — volgend jaar automatisch geblokkeerd.

Capaciteit & tafels/middelen
6. **Laatste tafel, twee klanten tegelijk** — 2 klanten boeken op exact hetzelfde moment de laatste plek → één slaagt, de ander krijgt een alternatief of de wachtlijst (geen dubbele boeking; test met parallelle requests).
7. **Grote groep** — groep van 14: tafels combineren of doorverwijzen naar "Groep of feest"-aanvraag; nooit stil over capaciteit heen.
8. **Tafel buiten gebruik** — Rita zet tafel 5 tijdelijk buiten gebruik terwijl er een reservatie op staat → conflict zichtbaar + verplaatsen.
9. **Wachtlijst** — iemand annuleert → eerste op de wachtlijst krijgt een melding met tijdslimiet; niet bevestigd → volgende.
10. **No-show en te laat** — klant 20 min te laat: tafel nog vast tot de ingestelde grens, daarna vrijgegeven; no-show geregistreerd.
11. **Walk-ins** — zaal deels gevuld met walk-ins (staff registreert) → online beschikbaarheid daalt mee.

Mensen (personeel)
12. **Barbier met 2 stoelen** — Bram + collega: beschikbaarheid per persoon; collega ziek (staff_absences) → enkel diens afspraken in conflict; klant kiest "eender wie".
13. **Dienst over middernacht / pauze** — kapper met middagpauze 12–13u: geen slots in de pauze.
14. **Twee toestellen tegelijk** — Tom en Rita zetten dezelfde bestelling tegelijk op "klaar" → één consistente status, geen dubbele melding.

Bestellen, voorraad & afhalen/levering
15. **Uitverkocht tijdens bestellen** — laatste 3 croissants: twee klanten bestellen er elk 2 → tweede krijgt "nog 1 beschikbaar" i.p.v. een te grote bestelling.
16. **Prijs/product gewijzigd tijdens winkelmand** — Mie past de prijs aan of haalt een product weg terwijl een klant afrekent → klant ziet de wijziging vóór bevestigen.
17. **Afhaalslots vol** — max X bestellingen per kwartier; volgende klant krijgt het eerstvolgende vrije slot.
18. **Levering buiten de zone** — winkel levert alleen binnen bepaalde postcodes (customer_addresses / bezorginstellingen) → adres buiten zone geweigerd met uitleg + afhalen voorgesteld.
19. **Annuleren na de grens** — bestelling of afspraak annuleren na de toegelaten termijn → duidelijke uitleg, geen stille fout.
20. **Vaste bestelling (customer_series)** — wekelijkse broodbestelling: tijdens de vakantie van de bakker automatisch overgeslagen + klant verwittigd; daarna loopt ze weer.
21. **Bestelcode aan tafel** — bestelcode gebruiken na het verlopen van de sessie (session_hours) → nieuwe code nodig, met uitleg.

Stempels & check-in
22. **Ik ben er misbruik** — 5x "Ik ben er" binnen een uur → telt maar één keer; check-in buiten openingsuren of tijdens vakantie → geweigerd met uitleg.

Elke stap noteert: wat de klant ziet, wat de uitbater/staff ziet, en welke melding/mail verstuurd wordt (uit de lokale mailbox/notifications-tabel gelezen).

## Deel F — Drukte & schaal: bezettingsgraden, stijgende en hoge klantaantallen
Doel: nagaan hoe Primo zich gedraagt bij **wisselende bezetting** (willekeurig én gepland), **stijgende** en **hoge** aantallen klanten die tegelijk dingen doen — en of de regels dan nog kloppen.

Opzet (geen echte productie!):
- **Lastgenerator**: Node-script met supabase-js (of k6) dat "virtuele klanten" laat handelen via dezelfde RPC's als de app, tegen de **lokale stack**. Willekeur altijd met een vaste seed (herhaalbaar). Optioneel later: een apart Supabase-staging-project voor realistische cijfers — nooit het productieproject.
- **Waarnemers**: tegelijk een paar echte Playwright-browsers (Rita in Studio, Lotte op de klantpagina, Tom op een tweede toestel) die kijken of de UI vlot blijft en live updates binnenkomen.
- **Gedragsmix per virtuele klant** (instelbaar): ~60% kijken/scrollen, ~15% reserveren, ~15% bestellen, ~10% "Ik ben er"/stempel; met denkpauzes, annulaties (~5%), dubbel tikken, herladen.

Bezettingsprofielen (elk als scenario, met `page.clock`/tijdstempels):
1. **Rustige dinsdagmiddag** — 5–10 klanten verspreid; druktemeter "Rustig".
2. **Normale vrijdagavond** — oplopend naar 70% bezetting tussen 18u en 21u.
3. **Zaterdagpiek** — 95–100% bezetting, wachtlijst loopt vol, alternatieven worden voorgesteld.
4. **DJ-avond (piek-spike)** — pop-up gaat live → binnen 2 minuten 200 klanten openen de pagina, 80 tikken "Ik kom!", 30 proberen te reserveren voor dezelfde 10 plaatsen.
5. **Willekeurige week** — geplande basis + willekeurige pieken/dalen (seed), 7 dagen in versneld tempo.
6. **Groei over een seizoen** — klantenbestand stijgt week na week (50 → 500 → 2000 volgers), meer vaste klanten en stamgasten; stempels en niveaus blijven correct.
7. **Opschalen tot het breekpunt** — stapsgewijs 10 → 50 → 100 → 250 → 500 gelijktijdige virtuele klanten op één zaak, daarna 20 zaken tegelijk; stoppen bij foutpercentage > 2% of p95 > 2 s.

Invarianten na elke run (moeten altijd waar zijn):
- nooit overboeking (capaciteit per slot/tafel/persoon nooit overschreden), geen dubbele reservaties of bestellingen door dubbel tikken;
- voorraad nooit negatief; uitverkocht correct getoond;
- stempels/check-ins niet dubbel geteld; niveaus kloppen met het aantal bezoeken;
- druktemeter volgt de werkelijke bezetting; "Ik kom!"-teller = aantal unieke tikken;
- elke melding/mail precies één keer (notifications + lokale mailbox);
- rate limits (rate_counters) houden misbruik tegen zonder gewone klanten te blokkeren;
- geen data-lek tussen zaken onder druk (RLS blijft gelden).

Meten & rapporteren:
- per stap: p50/p95/p99-responstijd per RPC (reserveren, bestellen, check-in, venue_public_state), foutpercentage, tijd tot een live update bij Rita/Lotte zichtbaar is;
- grafiek "gelijktijdige klanten vs. responstijd" (HTML/CSV) en het **breekpunt** met de vermoedelijke oorzaak (databank-lock, ontbrekende index, realtime-verbindingen, rate limit);
- noteer welke limieten van het Supabase-abonnement (gelijktijdige realtime-verbindingen, DB-connecties) bij echte groei eerst geraakt zouden worden — opzoeken in de officiële documentatie, niet gokken;
- bevindingen naar docs/BUGS_E2E_FULL.md onder "Prestaties & schaal" (niet zelf optimaliseren in deze opdracht).

## Rapport
- HTML-rapport + `e2e/full/coverage.md` (inventaris-dekking per rol, per sector, open uitzonderingen) + samenvatting in het eindrapport: aantal tests, duur, gevonden bugs met screenshot.
- Gevonden bugs: NIET meteen fixen in deze opdracht; lijst ze in `docs/BUGS_E2E_FULL.md` (stap, verwacht, gekregen, screenshot), zodat Matei ze apart laat oplossen.

Regels: geen migratie verwacht (alleen seed). Niet pushen zonder mijn "push". Na push: merge lokaal → checks → git push.
