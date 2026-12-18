# Primo: bedrading (wiring) — elke actie, elk effect

**Waarom:** in Primo verandert de uitbater iets (een actie, de spotlight, een reel) en moet de klant dat zien, op de juiste plek, binnen een vaste tijd. Dit document is het contract daarvoor. Elke draad (W..) heeft een test. Als een draad breekt, faalt de build, en de dev-pagina `/dev/wires` toont welke.

Lees samen met docs/PRIMO_SPEC.md. De machineleesbare versie staat in `seed/wiring.json` (zelfde inhoud; de tests lezen die).

## 1. Vijf regels die alles betrouwbaar houden

1. **Eén bron per ding.** Uitbater en klant lezen dezelfde rijen. Niets wordt gekopieerd naar een tweede tabel om het "voor de klant" te tonen. Reel, portaal, pop-up en Nu-tegels worden **berekend**, niet opgeslagen.
2. **Elke schrijfactie = één RPC** (SECURITY DEFINER) die in één transactie: controleert (rol, plan, prijsregels), schrijft, een rij in `venue_events` (venue_id, entity, entity_id, action, at, by) zet, en via Supabase Realtime een bericht stuurt op kanaal `venue:{venue_id}` met `{entity, id, action}`. Nooit rechtstreeks naar een tabel schrijven vanuit de app.
3. **Elke open app luistert** op `venue:{id}` van de zaken die op het scherm staan, en maakt bij een bericht de queries van die `entity` ongeldig (tabel in §3). Bij herverbinden, app terug op de voorgrond of elke 60 s zonder verbinding: alles opnieuw ophalen. Zo komt een wijziging altijd door, ook als één bericht gemist is.
4. **Alles wat de klant ziet komt uit één module:** `src/logic/surfaces.ts` met pure functies (`reelSlides(state, member)`, `portalItems(…)`, `popupFor(…)`, `nowTiles(…)`, `orderModes(…)`, `priceLine(product, promos, history)`). Dezelfde functies tonen "Bekijk als klant" bij de uitbater. Unit-tests per functie.
5. **Meldingen alleen vanaf de server** (edge function, aangeroepen door de RPC of een job), met de regels van §16.4.1. De app zelf stuurt nooit een push. Tijd (einde live moment, check-in-venster, 24 u afgelast) wordt berekend uit tijdstempels bij het lezen, plus een job elke minuut; nooit alleen een timer in de browser.

## 2. Draden

### Uitbater → klant
| ID | Actie | Schrijft (RPC → tabel) | Wat de andere kant ziet | Melding | Max | Spec · fase |
|---|---|---|---|---|---|---|
| W01 | Spotlight opslaan (Promotie → In de spotlight) | `save_spotlight → spotlights, artists` | Pop-up 'Vanavond live!' bij de volgende keer openen (niet als de klant X tikte op deze act)<br>Reel-slide 'Vanavond'<br>Portaal-item 'Vanavond' met 'Info en muziek'<br>Nu-tegel toont uur en naam<br>Agenda: act gemarkeerd | Push 'Vanavond: {act}' aan leden met Evenementen aan (bundelregels §16.4.1) | 60 s | §16.7.2 · 08d |
| W02 | Uit de spotlight halen | `end_spotlight → spotlights.ended_at` | Pop-up, reel-slide en portaal-item weg<br>Nu-tegel toont het volgende optreden | geen | 60 s | §16.7.2 · 08d |
| W03 | Info en links van een act (spotlight of agenda) | `save_artist → artists` | Artiestenpagina: bio, genre, links met logokleur<br>Links openen via 'Je gaat naar …' | geen | 60 s | §16.7.2 · 08d |
| W04 | Reel-soorten aan/uit (Promotie → Reel) | `save_reel_prefs → venue_settings.reel` | Reel toont alleen de gekozen soorten<br>Aantal stipjes = aantal slides | geen | 60 s | §16.7.11 · 08h |
| W05 | Actie starten (Promotie → Acties) | `save_promo → promos (+ products bij nieuw product)` | Sticker op het product in Bestellen, reel-slide, 'Primeurs en aanbod'<br>Winkelmandje rekent de actie (server)<br>Nieuw product staat op de kaart | Push 'Nieuwe actie' aan leden met Aanbiedingen aan (wekelijkse cap) | 60 s | §6.1 · 06c |
| W06 | Actie aanpassen | `save_promo (update) → promos` | Nieuwe sticker en prijs overal waar W05 toont | geen | 60 s | §6.1 · 06c |
| W07 | Actie stoppen | `stop_promo → promos.stopped_at` | Sticker weg in Bestellen, reel, aanbod<br>Open mandjes herrekend; reeds geplaatste bestellingen houden hun prijs | geen | 60 s | §6.1 · 06c |
| W08 | Product toevoegen / prijs wijzigen / weghalen (Kaart en prijzen) | `save_product / remove_product → products, product_price_history` | Bestellen toont de nieuwe kaart en prijs<br>Weghalen stopt ook de acties op dat product (W07) | geen | 60 s | §6.1 · 06c |
| W09 | Live moment versturen | `send_live_moment → live_moments (until)` | Portaal-item 'Live' tot het gekozen einde, met knop en link | Push aan leden met Live momenten aan (max 1 per dag per zaak) | 60 s | §16.5 · 08 |
| W10 | Live moment aanpassen | `update_live_moment → live_moments` | Portaal-item met nieuwe tekst, knop, link of einde | geen (nooit een tweede push) | 60 s | §16.5 · 08 |
| W11 | Live moment stoppen / verlopen | `stop_live_moment → live_moments.stopped_at (of until verstreken)` | Portaal-item weg | geen | 60 s | §16.5 · 08 |
| W12 | Portaalbericht plaatsen of weghalen | `save_portal / remove_portal → portal_messages (max 3)` | Portaal toont het bericht met de gekozen knop, of niet meer | geen | 60 s | §16.7.12 · 08i |
| W13 | Optreden toevoegen (Agenda) | `save_gig → gigs, artists` | Agenda 'Wat is er te doen'<br>Reel 'Optredens' telt mee | Inbox + gebundelde push 'Nieuw evenement' (Evenementen aan) | 60 s | §16.7.6 · 08f |
| W14 | Optreden aanpassen | `save_gig (update) → gigs` | Agenda toont nieuwe naam/datum/uur | Alleen bij nieuwe datum/uur: push aan wie 'Ik kom' zei | 60 s | §16.7.6 · 08f |
| W15 | Optreden afgelasten / toch doorgaan | `cancel_gig / uncancel_gig → gigs.cancelled_at, reason` | Doorstreept met 'Afgelast' en reden, 24 uur, zonder 'Ik kom'<br>Als het de spotlight was: W02 | Push aan wie 'Ik kom' zei (afgelast / gaat toch door) | 60 s | §16.7.6 · 08f |
| W16 | Optreden verwijderen | `delete_gig → gigs, invite_answers` | Weg uit agenda en reel | geen | 60 s | §16.7.6 · 08f |
| W17 | Drukte-meter of tekstballon | `set_crowd → venue_live.crowd_level, bubble` | Meter en ballon in de klant-app en de header-regel | geen (behalve 'laat me weten als het rustiger is': 1 push) | 10 s | §16.7.1 · 08c |
| W18 | Mijn pagina: voorkant, verhaal, foto's, kenmerken, aanbod | `save_intro / save_gallery / save_features / save_lists → venue_intro, venue_gallery, venue_lists` | Over ons-pagina toont het nieuwe blok<br>Zoeken in het aanbod vindt nieuwe items | geen | 60 s | §16.7.14 · 08m |
| W19 | Openingsuren en contact | `save_hours → opening_hours, venues` | Over ons 'Praktisch'<br>Header 'Open tot …'<br>'Tot sluiting' van live moments en het einde van check-ins | geen | 60 s | §16.7.14 · 08m |
| W20 | Skin, kleuren, lettertype, motieven | `save_look → venue_settings.look` | Hele klant-app in de nieuwe look; tekstkleur automatisch leesbaar (contrast ≥ 4.5:1) | geen | 60 s | §16.7.3, §16.7.5 · 05 |
| W21 | Pop-up teksten (titel, sticker, knop) | `save_popup_texts → venue_settings.popup` | Volgende pop-up toont de nieuwe teksten, passend (fit-regels) | geen | 60 s | §16.7.4 · 08e |
| W22 | Bestelinstellingen (vooraf, tafelnummers, sessieduur, max stuks) | `save_ordering → venue_settings.ordering` | Bestellen toont alleen de toegestane wijzen<br>Tafellijst of 'Waar zit je?'<br>Nieuwe check-ins krijgen de nieuwe sessieduur | geen | 60 s | §16.7.18 · 08o |
| W23 | Chat-instelling | `save_chat_mode → venue_settings.chat` | Chat aan, alleen reservaties of uit bij de klant | geen | 60 s | §16.2 · 08e |
| W24 | Uitnodiging maken, aanpassen, stoppen | `save_invite / stop_invite → venue_invites` | Link toont het nieuwe bericht en cadeau; gestopt → 'Deze uitnodiging is afgelopen' | geen | 60 s | §16.7.23 · 08r |
| W25 | Reserveren instellen (annuleertermijn, soorten, venster) | `save_venue_booking_settings → venue_settings.booking, venue_booking_windows` | Klant ziet de nieuwe annuleertermijn, reservatiesoorten en boekingsvenster | geen | 60 s | §5.0, §5.1, §5.2 · 04 |
| W26 | Winkelcatalogus bijwerken (producten, varianten, bundels, uitgelicht, volgorde) | `save_product / save_product_variant / save_shop_bundle / reorder_products → products, product_variants, bundles` | Klant ziet meteen het bijgewerkte aanbod, voorraadstatus, allergenen/EU-claim en 'In de kijker' | geen | 60 s | §3.2, §5.4, §9 · 06 |
| W27 | Lever- en afhaalinstellingen opslaan | `save_venue_shop_settings → venue_settings.shop` | Klant ziet meteen geldige leverpostcodes, minimumbestelling, leveringskost, leverdagen en bestel-voor-uur | geen | 60 s | §5.4 · 06 |

### Personeel → klant
| ID | Actie | Schrijft (RPC → tabel) | Wat de andere kant ziet | Melding | Max | Spec · fase |
|---|---|---|---|---|---|---|
| W30 | Bestelcode scannen → Accepteren | `accept_order → orders.status='making', visits, stamps` | Klant: 'In de maak aan de toog'<br>+1 stempel en bezoek (max 1/dag) | Inbox 'Bevestigd' (geen push als de app open is) | 5 s | §5.4.1, §16.7.19 · 06b |
| W31 | Klaar | `order_ready → orders.status='ready'` | Klant: 'Klaar! Haal het aan de toog' | Push 'Je bestelling is klaar' | 5 s | §5.4.1 · 06b |
| W32 | Weigeren / Niet gevonden | `refuse_order / not_found → orders, order_trust` | Bestelling weg bij de klant<br>Niet gevonden telt als strike | Push met de reden | 5 s | §16.7.18 · 08o |
| W33 | Klantkaart scannen → Stempel geven / Inchecken | `give_stamp / staff_checkin → stamps, checkins` | Stempelkaart en niveau bij de klant<br>Bij inchecken: W43-effecten | Inbox '+1 stempel'; push alleen bij volle kaart of nieuw niveau | 5 s | §16.7.19 · 03b |
| W34 | Reservatie goedkeuren of status wijzigen | `update_booking_status → bookings` | Klant ziet de bijgewerkte status (Bevestigd / Geannuleerd / Aan tafel) in Mijn reservaties | Melding aan de klant bij statuswijziging | 10 s | §5.0, §5.1, §5.2 · 04 |
| W35 | Winkelbestelling bijwerken (Aanvaard / Klaar / Onderweg / Afgerond / Geweigerd) | `update_order_status → orders` | Klant ziet de nieuwe status voor afhaling of levering in Mijn bestellingen | Melding aan de klant bij statuswijziging | 10 s | §5.4 · 06 |
| W36 | Opzij-aanvraag klaarzetten ("Hou er een voor mij opzij") | `update_product_hold_status → product_holds` | Klant ziet de status Ligt klaar en de melding 'Je {product} ligt klaar' | Melding 'Je {product} ligt klaar' | 10 s | §5.4 · 06 |

### Klant → uitbater
| ID | Actie | Schrijft (RPC → tabel) | Wat de andere kant ziet | Melding | Max | Spec · fase |
|---|---|---|---|---|---|---|
| W40 | Reserveren | `create_booking → bookings` | Uitbater: agenda, tegel 'Reservaties', 'Vandaag' | Push aan de uitbater | 10 s | §5 · 04 |
| W41 | Bestellen aan de toog (bestelcode) | `create_order(mode=counter) → orders.status='code'` | Klant: QR + 4 cijfers<br>Uitbater: 'Wacht op scan' (geen push) | geen | 10 s | §5.4.1 · 06b |
| W42 | Bestellen in de zaak | `create_order(mode=venue) → orders.status='making'` | Uitbater: ticket 'Maken' met voornaam en 'Waar zit je?'<br>Geweigerd zonder actieve check-in | Push/geluid op het toonbankscherm | 5 s | §16.7.18 · 08o |
| W43 | Inchecken (Primo-code → 'Ik ben binnen') | `check_in(code) → checkins, visits, memberships` | Uitbater: 'Nu binnen' + aantal aanwezig bij het optreden<br>Wachtende vooraf-bestelling → 'Maken'<br>Zaak in Mijn zaken als ze er nog niet stond | Inbox bij de uitbater (geen push) | 10 s | §16.7.18 · 08o |
| W44 | 'Ik ben er nog' | `extend_checkin → checkins.expires_at` | Uitbater: nieuwe resterende tijd<br>Geen tweede bezoek | geen | 10 s | §16.7.18 · 08o |
| W45 | 'Ik vertrek' / sessie verlopen | `check_out / job → checkins.ended_at` | Uitbater: weg uit 'Nu binnen'<br>Bestellen in de zaak dicht | geen | 60 s | §16.7.18 · 08o |
| W46 | 'Ik kom' of X op een uitnodiging | `answer_invite → invite_answers` | Uitbater: 'x komen · y aanwezig · z nee' (nee alleen als aantal)<br>Pop-up van die act komt niet terug na X (ook niet op een ander toestel) | geen | 10 s | §16.7.18 · 08o |
| W47 | Chatbericht | `send_message → messages` | Uitbater: chat-tegel en inbox | Push aan de uitbater binnen chaturen | 10 s | §16.2 · 08e |
| W48 | Zaak toevoegen (Primo-code of uitnodiging) | `join_venue → memberships (joined_via, invite_id)` | Uitbater: ledenlijst; uitnodiging telt 'klant geworden'<br>Klant: zaak in Mijn zaken; welkomstcadeau in het portaal (1×) | Inbox bij de uitbater | 10 s | §16.7.20, §16.7.23 · 08p |
| W49 | Zaak verwijderen | `leave_venue → memberships, stamps, notes` | Uitbater: klant weg uit de ledenlijst (zonder melding wie) | geen | 60 s | §16.7.20 · 08p |
| W50 | Herinnering delen met de zaak | `share_memento → mementos.shared_with_venue` | Uitbater: 'Foto's van klanten' (pas na zijn goedkeuring op de pagina) | Inbox bij de uitbater | 60 s | §16.7.20 · 08p |
| W51 | Afhaalbestelling plaatsen en status volgen (Horeca) | `create_order / update_order_status → orders, order_items` | Uitbater: bestelling in wachtrij met afhaalcode en eventuele 16+/18+ ID-check<br>Klant: status (Aanvaard / In voorbereiding / Klaar) | Melding aan zaak en klant bij statuswijziging | 10 s | §5.1, §9 · 04 |
| W52 | Reservatie verzetten of annuleren (Mijn reservaties) | `reschedule_booking / cancel_booking → bookings` | Uitbater ziet de verplaatste of geannuleerde reservatie meteen in de agenda (nooit twee boekingen) | Melding aan zaak en klant bij wijziging of annulering | 10 s | §5.0, §5.1, §5.2 · 04 |
| W53 | Winkelbestelling plaatsen (afhalen of levering, optioneel met afspraak) | `create_order → orders, order_items, products/product_variants, bookings` | Uitbater ziet de bestelling per dag, in paklijst-totalen en leverronde per postcode; voorraad direct verlaagd | Melding aan zaak en klant | 10 s | §3.5, §5.4, §9 · 06 |
| W54 | 'Hou er een voor mij opzij' aanvragen | `create_product_hold → product_holds, products/product_variants` | Uitbater ziet de opzij-aanvraag met klant en aantal; voorraad direct verlaagd voor andere klanten | Melding aan de zaak | 10 s | §5.4 · 06 |

### Systeem
| ID | Actie | Schrijft (RPC → tabel) | Wat de andere kant ziet | Melding | Max | Spec · fase |
|---|---|---|---|---|---|---|
| W60 | Einde check-in-venster | `job every 1 min → checkins` | Klant: prompt 'Ben je er nog?' in de app<br>Na 15 min zonder antwoord: W45 | Trillende push met 'Ik ben er nog' (Android) / gewone push (iOS) | 60 s | §16.7.18, §16.4.1 · 08o |
| W61 | Vooraf-bestelling 'op tijd' | `job → orders.status='making' op afhaaluur − bereidingstijd` | Uitbater: ticket verschijnt bij 'Maken' | geluid op het toonbankscherm | 60 s | §16.7.18 · 08o |
| W62 | No-show en strikes | `job → order_trust` | Klant: na 2 strikes in 90 dagen vooraf bestellen uit, met uitleg | Inbox bij de klant | 300 s | §16.7.18 · 08o |
| W63 | Ongelezen-teller | `unread_count()` | Belletje-teller en icoon-badge = aantal ongelezen | — | 10 s | §16.4.1 · 08k |
| W64 | Actie / primeur / nieuws plaatsen (Nieuws & acties) | `create_post → posts, post_stats, notifications (in_app + push)` | Post op de zaakpagina<br>Inbox-item '{Zaak}: Nieuwe actie / Primeur / Nieuws: {titel}' bij elke volger met Meldingen aan; tik opent de post<br>Uitbater ziet 'Verstuurd naar X volgers · Y keer geopend · Z keer bekeken' | Push als toegestaan: max 1 per zaak per klant per dag, max 3 per zaak per 7 dagen, stille uren 22–08 (uitgesteld tot 08:00), per-zaak stil, 18+-filter | 60 s | §16.3 · §16.4 · §16.4.1 · 10 |

"Max" = de langste tijd tussen de schrijfactie en het zichtbare effect aan de andere kant, met beide apps open en online. Met de app dicht: zichtbaar bij het openen (regel 3).

## 3. Welke queries een bericht ongeldig maakt

| entity | queries opnieuw ophalen (TanStack Query keys) |
|---|---|
| spotlight, artist | `['venue', id, 'state']`, `['venue', id, 'agenda']`, `['artist', name]` |
| promo, product | `['venue', id, 'catalog']`, `['venue', id, 'state']`, open mandje herrekenen via `quote_cart` |
| live, portal, reel, crowd, popup | `['venue', id, 'state']` |
| gig, rsvp | `['venue', id, 'agenda']`, `['venue', id, 'state']` |
| page, hours, look | `['venue', id, 'page']`, `['venue', id, 'state']` |
| ordering, chat | `['venue', id, 'settings']` |
| order, booking, checkin, stamp | `['venue', id, 'owner']` (uitbater), `['me', 'orders']`, `['me', 'venue', id]` (klant) |
| membership, invite, memento | `['venue', id, 'members']`, `['venue', id, 'invites']`, `['me', 'venues']` |
| notification | `['me', 'inbox']`, badge bijwerken |

`['venue', id, 'state']` komt uit één RPC `venue_public_state(venue_id)`: alles wat de klant-app op Nu en Over ons nodig heeft, in één antwoord. Zo kan een scherm nooit half oud zijn.

## 4. Hoe je controleert of een draad werkt

**Automatisch (verplicht, faalt de build):** de kant-en-klare Playwright-suite in `e2e/` (zie e2e/README.md): `e2e/tests/wires/*.spec.ts`, twee browsercontexten in één test: uitbater en klant op een testzaak. Per draad: actie uitvoeren bij de ene, en binnen `max_delay_s` het effect zien bij de andere (zoek op `data-testid`). Een script controleert dat elke `id` in `seed/wiring.json` een test heeft; ontbreekt er één, dan faalt de build.

De tests praten met de app alleen via de `data-testid`'s in `e2e/tests/TESTIDS.md` (bv. `promo-save`, `spot-off`, `portal-next`). Die lijst is het contract: zet elke id op het element dat hij noemt. Dezelfde tests draaien vandaag al op de café-demo (`e2e/demo/cafe.html`): 42 van de 46 slagen, 4 wachten op serverfuncties. Daarnaast test `e2e/tests/failover/` wat er gebeurt als iets rond de app uitvalt (zie docs/REDUNDANCY_REPORT.md).

**Met de hand (dev en staging):** pagina `/dev/wires` (nooit in productie):
- lijst van alle draden met de laatste `venue_events` per entity en hoe lang geleden;
- per draad een knop "Test op de testzaak": voert de actie uit en toont groen of rood met de gemeten tijd;
- live log van Realtime-berichten op `venue:{id}` en welke queries daarna opnieuw geladen zijn;
- knop "Vergelijk": toont `venue_public_state` van de server naast wat het klantscherm nu toont, en kleurt verschillen rood.

**In de app voor de uitbater:** "Bekijk als klant" gebruikt dezelfde functies (regel 4), dus wat hij daar ziet is wat de klant ziet.

## 5. Als een draad niet werkt: zoekvolgorde

1. Staat de rij goed in de tabel? (Supabase table editor)
2. Is er een `venue_events`-rij en een Realtime-bericht? (/dev/wires log) — nee → de RPC stuurt niet (regel 2).
3. Heeft de klant-app de juiste query ongeldig gemaakt? (log) — nee → tabel §3 of het abonnement (regel 3).
4. Geeft `surfaces.ts` het juiste resultaat voor deze state? (unit-test met deze state toevoegen) — nee → de logica.
5. Toont het scherm wat `surfaces.ts` geeft? — nee → de component.

## 6. Bij elke nieuwe of gewijzigde functie

Voeg de draad toe aan `seed/wiring.json` en deze tabel, schrijf de test, en vink in het rapport van de fase af: "Draden bijgewerkt: W.., W..".
