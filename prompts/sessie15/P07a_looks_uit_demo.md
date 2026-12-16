# P07a — Look-systeem uit de demo overnemen (klantpagina + Studio)

Lees eerst AGENTS.md (UI-regel: demo = visuele bron). Bron: public/demo/index.html — const THEMES, applyTheme(), T_theme(), alle CSS met [data-th], data-scene, data-edge, data-glare en het blok "Rust-Looks: zachte diepte (3D)". Stap 1: alleen een plan (mapping demo → app-tokens/CSS, opslag van de keuze per zaak, wat al bestaat), wacht op mijn "go".

Probleem: de standaard klantpagina is vlak (wit op licht, geen schaduw/diepte/doorschijnende lagen) en de Look "Cartoon" ontbreekt.

1. Cartoon = standaard-Look voor nieuwe zaken (zoals in de demo), groep "Speels".
2. Alle 9 demo-Looks 1:1 overnemen met dezelfde namen, groepen (Stoer, Elegant, Rust) en kleuren/fonts/radius/schaduwen.
3. Opties uit de demo: Achtergrond (eigen voorkantfoto wazig + doorschijnende laag; anders kleurverloop van de Look), Randen (draaiend licht / puls / uit), Glans (willekeurig / rustig / uit; alleen strakke Looks; uit bij prefers-reduced-motion).
4. "Kies je Look" in Studio zoals de demo (kaarten per groep, live voorbeeld).
5. Bestaande zaken: huidige keuze behouden; zaken zonder expliciete keuze krijgen Cartoon.
6. Contrast WCAG AA per Look; backdrop-filter alleen op header/sticky + achtergrondlaag, met fallback; performance op goedkope Android.
7. Spelletjes blijven altijd cartoon (los van de gekozen Look).
8. Screenshots 390px: per Look klantpagina, naast dezelfde Look in de demo.

Regels: als de Look-keuze of opties in de DB moeten (kolom/enum/check): "MIGRATION READY: <bestand>" en wachten, niets naar remote. Checks: typecheck, lint, i18n:check, vitest, build, wires:check, relevante Playwright. Niet pushen zonder mijn "push".
