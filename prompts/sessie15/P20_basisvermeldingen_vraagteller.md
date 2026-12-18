# P20 — Basisvermeldingen "Nog niet op Primo" & vraag-teller (B49, januari, samen met Ontdek)

Lees eerst: docs/PRIMO_SPEC.md, docs/WIRING.md, prompts/sessie15/P19_uitjes_en_samen.md (§Ontdek-segmenten, B48), docs/NETWERKSTRATEGIE.md §3g–3h.
Werkwijze: Planning mode, stap 1 = alleen het plan. Migraties volgens B18 (merge lokaal → MAIN KLAAR → Matei doet db push). Per-functie-diff bij herdefinitie.

## Doel
Ontdek voelt compleet vanaf dag 1, en Matei kan bij een zaak binnenstappen met **echte, controleerbare cijfers**: "X mensen bekeken je vermelding, Y tikten 'Ik wil deze zaak op Primo'".

## Harde grenzen (niet onderhandelbaar)
1. **Geen Google Maps-data opslaan of tonen.** Google verbiedt opslaan van Places-inhoud (behalve place_id). Geen scraping, geen Places API voor deze vermeldingen.
2. **Bron = OpenStreetMap (ODbL).** Commercieel gebruik toegestaan, met vermelding "Kaartgegevens © OpenStreetMap-bijdragers" (link naar openstreetmap.org/copyright) bij elke vermelding en in Ontdek.
3. **We wijzigen OSM-gegevens niet in Primo** (anders geldt share-alike voor onze afgeleide databank). Fout gezien? Link "Klopt iets niet? Pas het aan op OpenStreetMap". Na claim vult de uitbater zijn eigen gegevens in; die zijn van hem, niet van OSM.
4. Een vermelding mag **nooit lijken alsof de zaak meedoet**: geen foto's, logo, reviews, sterren, reserveerknop, deals, chat, druktemeter. Duidelijk label **"Nog niet op Primo"**, neutrale grijze kaart (wel frosted/schaduw, niet plat-op-plat).
5. **Geen verzonnen cijfers.** De pitch gebruikt alleen tellers uit deze prompt. Bij 0 tikken: geen "mensen zijn geïnteresseerd".
6. **Verwijderen op verzoek**, zonder discussie, en de zaak komt bij een volgende import niet terug.

## Deel A — Import (script, geen runtime-afhankelijkheid)
- Script `scripts/osm/import_listings.ts` (Node, lokaal door Matei te draaien, nooit in de browser):
  - Bron: Geofabrik-extract België (`belgium-latest.osm.pbf`) gefilterd met osmium, óf Overpass API per gemeente met beleefde rate limit (max 1 query tegelijk, cache lokaal). Plan kiest en motiveert.
  - Filter op gemeente (bv. Turnhout) via administratieve grens.
  - Tag → categorie → segment-mapping in `src/lib/discover/osmMapping.ts`, bv.:
    - amenity=restaurant/fast_food/ice_cream, shop=bakery/pastry/deli/chocolate → Eten & drinken
    - amenity=cafe → Eten & drinken (+ extra Uitgaan); amenity=bar/pub/nightclub → Uitgaan
    - shop=massage/beauty, leisure=sauna, amenity=spa (indien aanwezig) → Ontspannen (zie moderatie)
    - leisure=escape_game/bowling_alley/amusement_arcade/miniature_golf/trampoline_park, sport=karting/laser_tag → Beleven
    - amenity=theatre/cinema/arts_centre, tourism=museum/gallery → Cultuur
    - tourism=guest_house/hostel/chalet/camp_site → Overnachten
    - shop=*, craft=*, amenity=car_repair, shop=hairdresser/tyres → Shoppen & handig
    - onbekende tags → overslaan (lijst in rapport)
  - **Overslaan**: zaken met `gambling`, `adult_gaming_centre`, `shop=erotic`, `amenity=stripclub/brothel`, `amenity=casino`; vermeldingen zonder naam; `disused:*`/`was:*`.
  - Upsert op (osm_type, osm_id); zaken die uit OSM verdwijnen → `status='inactive'`; nooit iets terugzetten dat in `listing_suppressions` staat.
  - Output: rapport per segment (aantal, overgeslagen, onbekende tags) → `docs/osm_import_<gemeente>_<datum>.md`.
- Draait met de service-key **alleen via `.env.test` (staging) of door Matei lokaal voor prod**; nooit committen, nooit in de agent-chat plakken.

## Deel B — Datamodel (migratie)
- `listings`: id, osm_type, osm_id, name, category, discover_segment, address (straat/nr/postcode/gemeente uit addr:*-tags), lat, lng, opening_hours_raw (OSM-tekst, alleen getoond als "volgens OpenStreetMap"), website (alleen https), status ('active'|'inactive'|'claimed'|'hidden'), claimed_venue_id null, imported_at, updated_at. Unique (osm_type, osm_id).
- `listing_suppressions`: osm_type, osm_id, reason, created_at (blijft bestaan na verwijdering).
- `listing_interest`: listing_id, user_id, created_at — **unique (listing_id, user_id)**; account vereist (eerlijke telling, geen spam). Gebruiker kan zijn 👍 intrekken.
- `listing_views_daily`: listing_id, day, views int — **geaggregeerd, geen IP, geen user_id**; teller via RPC `record_listing_view(listing_id)` met eenvoudige dedup per sessie client-side.
- `listing_suggestions`: user_id, name, address, segment, note, created_at, status — "Zaak voorstellen" door klanten.
- `listing_removal_requests`: listing_id, contact_email, message, created_at, handled_at.
- RLS:
  - `listings`: select publiek alleen status='active'; insert/update alleen via service role (import) of beheerders-RPC.
  - `listing_interest`: insert/delete eigen rij; select eigen rij; aantallen alleen via RPC `listing_interest_count(listing_id)` (publiek getal mag).
  - `listing_views_daily`: geen directe select voor klanten; beheerder via RPC.
  - suggestions/removal_requests: insert door iedereen (removal ook zonder account, met rate limit), select alleen beheerder.
- **Beheerder**: bestaat er nog geen platformbeheerdersrol, voeg een minimale `platform_admins (user_id)` toe + helper `is_platform_admin()`. Matei voegt zichzelf toe via SQL in Studio (niet via de agent op remote).

## Deel C — Klantkant (Ontdek)
- In elk segment: eerst Primo-zaken (B48-volgorde), daaronder inklapbaar blok **"Ook in de buurt — nog niet op Primo"**.
- Segment met < 3 Primo-zaken (B48-drempel): toont "Binnenkort volledig: ontspannen in Turnhout" + de basisvermeldingen met 👍. Zo wordt een leeg segment een vraagmeter in plaats van een dode tab.
- Kaart van een vermelding: naam, segment-icoon, adres, "Route" (gewone link naar kaart-app via `geo:`/maps-URL, geen ingesloten Google-kaart), eventueel website, label "Nog niet op Primo", knop **"Ik wil deze zaak op Primo 👍"** (+ teller "12 mensen willen dit"), OSM-vermelding, link "Klopt iets niet?", link "Ben jij de uitbater?".
- "Zaak voorstellen" onderaan Ontdek (account vereist).
- Ontdek blijft opt-in (NETWERKSTRATEGIE §3c); vermeldingen verschijnen nooit op de pagina van een Primo-zaak en nooit als "concurrent" naast een zaak.

## Deel D — Uitbaterkant: claimen & verwijderen
- "Ben jij de uitbater?" → twee keuzes:
  1. **Claimen**: inloggen/registreren → bestaande zaakaanmaak (P13: KBO-check, 2FA) met naam/adres voorgevuld (uitbater bevestigt) → beheerder keurt v1 handmatig goed → `listings.status='claimed'`, `claimed_venue_id` gezet, vermelding verdwijnt, de echte Primo-pagina neemt de plaats in. Bestaande 👍 blijven zichtbaar voor de uitbater als "X mensen vroegen naar je".
  2. **Verwijderen**: formulier (e-mail + optioneel bericht) → `listing_removal_requests` + melding naar hallo@primoapp.org → beheerder verbergt binnen **5 werkdagen** (status='hidden' + suppression). Bevestigingsmail naar de aanvrager.

## Deel E — Verkoopoverzicht voor Matei (alleen beheerder)
- Route `/beheer/vraag`: tabel per gemeente/segment met vermeldingen gesorteerd op 👍, weergaven laatste 30 dagen, suggesties, status. Export CSV.
- Per zaak een **pitchkaart** met alleen echte cijfers: "Deze maand bekeken {views} mensen je vermelding; {interest} tikten 'Ik wil deze zaak op Primo'." Toont "Nog geen interesse gemeten — gebruik de gewone pitch" bij 0.
- Lijst "Lege segmenten" (B48) = prospectielijst.

## Deel F — Juridisch & teksten
- Privacybeleid aanvullen: basisvermeldingen uit OpenStreetMap, gerechtvaardigd belang, recht op verwijdering, telling zonder persoonsgegevens. **Laten nakijken door jurist** (handelsnaam = soms naam van een eenmanszaak → persoonsgegeven). Zet op `docs/OPEN_CHECKS.md`.
- i18n nl-BE + en voor alle nieuwe teksten.

## Tests
- Vitest: osmMapping (incl. uitgesloten tags), import-upsert, suppression blijft gelden bij herimport, inactive bij verdwijnen.
- RLS-tests: klant ziet alleen active; kan alleen eigen 👍 toevoegen/intrekken; ziet geen views/suggesties/aanvragen; beheerder wel.
- Playwright: vermelding toont label + OSM-vermelding en géén reserveer/deal/foto; 👍 → teller +1, nogmaals → intrekken; claimflow eindigt met echte pagina en verdwenen vermelding; verwijderverzoek → verborgen en komt niet terug na herimport; segment met 2 Primo-zaken toont "Binnenkort" + vermeldingen.
- Nooit tegen prod; import-test op staging met kleine fixture (.osm/.json in repo, geen echte grote extracten committen).

## Rapport aan het einde
Diff per bestand, migratienummer, per-functie-diff indien van toepassing, testoutput (vitest + playwright), importrapport van de fixture, lijst open punten. Daarna "MAIN KLAAR" volgens B18.
