# P10 — Installeerbare Primo (PWA) + installatieknop
1. Meld: manifest, service worker, iconen (192/512/maskable, apple-touch-icon), wat doet InstallHelpPage? Installeerbaar volgens Chrome/Lighthouse?
2. Aanvullen: manifest (name/short_name "Primo", start_url "/?via=app", display "standalone", kleuren uit de huisstijl, lang nl-BE), iconen, apple-touch-icon + apple-meta, eenvoudige service worker (app-shell; nooit API-antwoorden of persoonlijke data cachen).
3. "Installeer Primo":
   - Android/desktop: beforeinstallprompt opvangen, knop enkel tonen als het kan, verbergen na installatie (appinstalled / display-mode standalone).
   - iPhone/iPad Safari: uitleg "Tik op Deel ⎙ en kies Zet op beginscherm" met afbeelding; één keer, wegklikbaar. Vermeld: meldingen werken op iPhone alleen na installatie.
   - Plaatsen: landingspagina, na eerste login van een uitbater, Mijn profiel.
4. Niet in /demo.
5. Tests: manifest + iconen bereikbaar (Playwright), unit voor zichtbaarheidslogica. lint, i18n, build.
Commit "feat(pwa): installeerbare Primo + installatieknop/uitleg". Wacht op "push".

---

# Deel B — Web push, meldingen bij nieuwe acties, bereikcijfers & weekoverzicht (B50, 18 dec)
Volg spec §16.3–§16.4 (push, stille uren, limieten). Werkwijze: Planning mode, stap 1 = alleen het plan. Migratie volgens B18 (MAIN KLAAR + MIGRATION READY; Matei doet db push). Per-functie-diff + mechanische audit (zoals FIX1/P14) voor elke geherdefinieerde functie.

## B1. Web push (VAPID)
- VAPID-sleutels: Matei maakt ze zelf aan (`npx web-push generate-vapid-keys`) en zet de **privésleutel** met `npx supabase secrets set VAPID_PRIVATE_KEY=… VAPID_PUBLIC_KEY=… VAPID_SUBJECT=mailto:hallo@primoapp.org`; de **publieke** sleutel als build-variabele `VITE_VAPID_PUBLIC_KEY` in Cloudflare. Nooit een sleutel in de repo of de chat.
- Service worker: `push`-handler (titel, tekst, icoon, badge, `data.url`), `notificationclick` opent/focust de juiste pagina (deep link), Badging API (`setAppBadge`/`clearAppBadge`) voor ongelezen inbox-items.
- Toestemming vragen **na een betekenisvolle actie** (zaak volgen, eerste reservatie/bestelling), nooit bij het eerste bezoek. iPhone: alleen in de geïnstalleerde app (standalone, iOS 16.4+); anders de "Zet op beginscherm"-uitleg uit Deel A tonen.
- `push_subscriptions` echt gebruiken (de huidige code bewaart alleen een toestelrecord): endpoint + keys, `last_ok_at`; abonnement verwijderen bij HTTP 404/410.
- Verzenden via de bestaande `notify-dispatch`-wachtrij (P14): nieuw kanaal `push` naast `email`/in-app; Deno-compatibele Web Push-implementatie (licentie vermelden in LICENSES-THIRD-PARTY.md); geen meldingsinhoud of endpoints in logs.

## B2. Melding bij een nieuwe actie / primeur / nieuws
- Bij publicatie van een post (`create_post`, types actie/primeur/nieuws): elke **volger** die meldingen voor die zaak aan heeft krijgt **altijd** een inbox-item in de app, en **push** als die toegestaan is.
- Tekst (nl-BE/en, met zaaknaam): titel **"{Zaak}"**, tekst **"Nieuwe actie: {titel}"** / **"Primeur: {titel}"** / **"Nieuws: {titel}"**; tik opent die post op de zaakpagina (`?via=push&post={id}`).
- **Anti-spam (hard, server-side):** max **1 push per zaak per klant per dag** (verdere posts die dag: alleen inbox); **stille uren 22:00–08:00** (push wordt uitgesteld tot 08:00, inbox meteen); telt mee voor het wekelijkse plafond per zaak (§16.3); bundeling van meerdere zaken op één dag mag later.
- Klant beheert het zelf: per zaak "Meldingen" aan/uit + "Stil voor deze zaak" (één tik vanuit de melding/inbox), en een algemene schakelaar in Mijn profiel. Standaard: aan voor zaken die je volgt, pas na toestemming voor push.
- **Alcohol/18+:** posts van zaken met een 18+-categorie (OPEN_CHECKS B) gaan als push alleen naar klanten met een bevestigd 18+-profiel; anderen krijgen alleen het inbox-item.
- Spotlight en Live moment (P07e-lite) gebruiken later hetzelfde mechanisme.

## B3. Bereikcijfers per post (meerwaarde voor de uitbater)
- Bij elke post in Studio en op /zaak: **"Verstuurd naar X volgers · Y keer geopend · Z keer bekeken"**; als het eenvoudig kan ook "N reservaties/bestellingen via deze actie" (attributie via `?via=push&post=` → bron op de boeking/bestelling).
- Alleen **geaggregeerde tellers** (geen lijst van wie opende); opens via `notificationclick` → RPC die alleen een teller verhoogt; weergaven via de bestaande zaakpagina. Alleen zichtbaar voor leden van die zaak.

## B4. Weekoverzicht voor de uitbater (e-mail)
- Elke **maandag ±08:30 Europe/Brussels** (pg_cron → wachtrij → Resend), naar eigenaar(s) van de zaak: reservaties, bestellingen, nieuwe volgers, stempels/beloningen, bereik van de posts van die week, en één concrete tip (bv. "Je hebt deze week nog geen actie geplaatst").
- **Alleen echte cijfers**; week zonder enige activiteit → geen mail. Uitschakelbaar in Studio ("Weekoverzicht per e-mail"). Transactioneel aan de uitbater zelf, geen marketing aan klanten.

## Tests
- Vitest/integratie: subscribe/unsubscribe-RLS, 404/410 verwijdert abonnement, limiet 1 push per zaak per dag, stille uren (uitstel tot 08:00), per-zaak mute, 18+-filter, tellers zonder persoonsgegevens, weekoverzicht niet bij nul activiteit, alleen eigen zaak.
- Playwright (lokale stack): post plaatsen → inbox-item bij volger; toestemmingsflow verschijnt pas na volgen; bereikteller zichtbaar voor uitbater, niet voor klant.
- Lokaal end-to-end: push naar een test-abonnement (mock push service) + weekmail in de lokale mailbox.

Commit in kleine stappen. Eindrapport: diff per bestand, per-functie-diff + audit, testoutput, MAIN KLAAR + MIGRATION READY, plus de handmatige stappen voor Matei (VAPID-sleutels, secrets, Cloudflare-variabele, functions deploy). Geen db push, geen git push.
