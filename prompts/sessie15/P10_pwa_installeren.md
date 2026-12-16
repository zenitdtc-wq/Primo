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
