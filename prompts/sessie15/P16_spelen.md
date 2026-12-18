# P16 — Spelen (uit de demo)

Lees AGENTS.md en public/demo/index.html — const GAMES (14 spellen) en hun speelcode, menu "Spelen" (CMENU: "Aan tafel en voor een date", "Wat doen we vandaag?"), en spec §6.2 (geen kansspelen). Stap 1: alleen een plan (welke spellen eerst, hoe ze uit de demo te porten, prestaties op goedkope Android), wacht op mijn "go". Bouw in delen van max. 4 spellen.

Spellen in de demo: Viltjes-Pong · Wie trekt eerst? · Willem Tell · IJsblokjes in de menigte · De lastige klant · Trakteer de Gremlin · Zoek het voorwerp · Mepmol · Ontwijk de pijlen · Glazen-bowling · Toogdarts · Viltjestoren · Raad wat ik denk · Leugendetector.

Ook mee te nemen uit de demo: de **date-spellen op twee gsm's** en de **vragenkaarten** (zie P19: decks Luchtig, Leer elkaar kennen, Dieper, Dichtbij — romantisch, niet expliciet — Gezin, Vrienden; antwoorden nooit opgeslagen). Principe uit de demo: "Primo koppelt geen mensen."

Regels:
1. Spellen blijven altijd in **cartoonstijl** (los van de Look van de zaak), met de zaaknaam/kleur als accent.
2. Alles client-side in de browser (canvas), geen login nodig om te spelen, geen persoonsgegevens; optioneel score/"beste van de week" pas later en alleen met account.
3. **Geen kansspelen, geen inzet, geen prijzen in geld/drank** (§6.2; alcohol nooit als prijs). Een zaak kan een spel aan/uit zetten in Studio.
4. Tafelmodus (gsm plat op tafel, 2 spelers) zoals de demo; trillen/geluid alleen na een tik (zie geluidsregels P07e/B42).
5. Toegankelijk: pauze, opnieuw, uitleg in 1 zin; geen flitsende effecten (respecteer prefers-reduced-motion).
6. Lazy-load per spel (geen extra gewicht op de zaakpagina).
7. Playwright: elk spel start, is speelbaar (basisinteractie), stopt netjes; screenshots 390px naast de demo.
Niet pushen zonder mijn "push".
