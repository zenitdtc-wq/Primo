# P07e — Spotlight & pop-up (DJ, band, optreden) + "Ons team" + knop "Ik ben er"

Lees AGENTS.md (UI-regel). Bron: public/demo/index.html — S.popup (title, sticker, btn), S.spot (name, time, kind, off), T.popups, T.spot, T.artist, S.gigs, popSave, spotSave, artistPrev, en alle "Ik ben er"-flows. Stap 1: alleen een plan (wat bestaat al: nieuws/acties/primeurs-tabellen, check-in RPC's), wacht op mijn "go".

A. Spotlight / pop-up-nieuws
1. Studio-tab "Spotlight": uitbater zet een act of gebeurtenis in de kijker — naam (bv. "DJ Ruben", "The Kempen Blues Band"), soort (DJ / band / optreden / proeverij / workshop / andere), datum + uur, korte tekst, **foto met filterkeuze (Geen / Cartoon A+ / Pop art 4 varianten — gedeelde module uit P07d)**, optionele link of video (speelt pas na een tik, zonder cookies vooraf, zoals de demo).
2. **Pop-up bij de klant** zoals de demo: titel (max 24), sticker (max 14, bv. "Lokaal talent"), knop (max 16, bv. "Ik kom!"), foto. Eén keer per bezoek/sessie tonen, makkelijk weg te tikken, nooit bij elk scherm opnieuw. Ook zichtbaar als slide in de reel "In de kijker", in het portaal en in de agenda.
3. "Ik kom!": telt interesse (anoniem, rate-limited per toestel; met account gekoppeld aan de klant). Uitbater ziet het aantal in Studio. Geen login vereist om te tikken.
4. Vervalt automatisch na het eindtijdstip; "Uit de spotlight halen" in Studio. Maximaal 1 actieve pop-up per zaak.
4b. **Artiestenprofiel met links** (zoals T.artist in de demo), herbruikbaar voor latere optredens: naam, foto (met filterkeuze), korte bio, en links naar **YouTube, Spotify, Instagram, Facebook, TikTok, SoundCloud, Bandcamp en eigen website**. Bij de klant: knoppen met herkenbare (generieke, eigen getekende) iconen in pop-up, reel-slide en agenda-item.
   - Alleen https-links; per veld domeincontrole (youtube.com/youtu.be, open.spotify.com, instagram.com, facebook.com, tiktok.com, soundcloud.com, *.bandcamp.com; website vrij maar https). Openen in nieuw tabblad met rel="noopener noreferrer".
   - Ingesloten speler (YouTube via youtube-nocookie.com, Spotify-embed) pas na een tik op "Speel af" — vooraf geen scripts/cookies van derden; anders gewone link.
   - Eerdere artiesten van de zaak kiesbaar uit een lijst ("Opnieuw in de spotlight").
5. Beschikbaar voor alle sectoren; voorbeeldteksten per sector (café/bar: DJ/band; bakker: proeverij; winkel: live demo; kapper: walk-in-dag).

A1b. Geluid (beslissing 17 dec)
- **Nooit automatisch geluid**: browsers blokkeren autoplay met geluid zonder tik, en geluid dat vanzelf start in een stil café of op het werk is storend. Pop-up toont een knop **"▶ Luister"**.
- Bronnen voor het fragment: (a) Spotify-embed (30 s-preview voor niet-ingelogde luisteraars) of YouTube-speler via youtube-nocookie — **pas laden na de tik**, officiële speler zichtbaar laten (YouTube-voorwaarden: geen verborgen speler of losgemaakte audio); (b) **eigen fragment uploaden** (mp3/m4a, max 30 s, max 2 MB) **alleen met vinkje "Ik heb de rechten of toestemming van de artiest"** (geen willekeurige hits — auteursrechten).
- Volume standaard laag (≈ 40%), fade-in, stopt bij sluiten van de pop-up of wegscrollen; één geluid tegelijk.
- **Geluidjes per sector** (optioneel, standaard UIT voor de klant; luidsprekericoon in de kopbalk zet ze aan en Primo onthoudt de keuze): café/bar glazen klinken / shaker, bakker ovenbelletje, kapper schaartje, winkel winkelbelletje, werkplaats/bandencentrale luchtsleutel "brrrt". Korte eigen of CC0-geluiden (licentie per bestand vastleggen in LICENSES-THIRD-PARTY.md), ≤ 1 s, ≤ 30 KB, lazy-loaded.
- Uitbater kiest in Studio → Spotlight: geen geluid / fragment artiest / sectorgeluidje bij de pop-up. Geen geluid in ernstige Looks tenzij de uitbater het aanzet.
- Toegankelijkheid: elke audio-knop heeft een label; ondertitel/tekst blijft de hoofdinformatie.

A2. "Ons team" — personeel in de kijker
5b. Studio: publieke **teamprofielen** (kok, barista, bakker, kapper, verkoper, …): foto met filterkeuze (Geen / Cartoon A+ / Pop art), voornaam (achternaam optioneel), rol, korte tekst (max 280), specialiteit/tip ("Mijn favoriet: …"), volgorde, zichtbaar aan/uit.
   - Los van de Team-tab met logins/rollen: een teamprofiel is géén account en heeft geen rechten. Optioneel koppelbaar aan een bestaand teamlid.
   - Privacy: verplicht vinkje "Deze persoon gaf toestemming om getoond te worden" (met datum gelogd); nooit contactgegevens, adres of leeftijd; uitbater kan een profiel meteen verbergen of wissen (foto ook uit storage).
5c. Klantpagina: blok **"Ons team"** in Over ons (kaartjes met foto, naam, rol, tekst) en optioneel **"In de kijker: <naam>, onze <rol>"** als slide in de reel of als spotlight (zelfde mechanisme als artiesten; bv. "Chef van de week").

B. "Ik ben er" (klant)
6. Knop "Ik ben er" op de klantpagina (kopbalk of Nu-tab, zoals de demo), met "Ik ben er nog · verleng".
7. Volgens P14: check-in vraagt pas dan een account (e-mail + code, geen wachtwoord), als beloning ("bewaar je stempel"), nooit vooraf.
8. Na check-in: host knipoogt (P07c), stempel/voortgang zichtbaar. Misbruik: bestaande check-in-regels (Primo-code/geo/rate limit) — niets versoepelen.

Regels: tabellen/kolommen/policies → "MIGRATION READY: <bestand>" en wachten (RLS: owner/staff schrijven, publiek leest alleen actieve gepubliceerde spotlight). Checks: typecheck, lint, i18n:check, vitest (lokale Supabase, 0 skipped), build, wires:check, relevante Playwright. Screenshots 390px naast de demo (pop-up, reel-slide, Studio-tab). Niet pushen zonder mijn "push". Na push: merge lokaal → MAIN KLAAR → Matei db push → git push.
