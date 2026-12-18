# P07g — "Over ons" volledig zoals de demo

Lees AGENTS.md (UI-regel: demo = visuele bron). Bron: public/demo/index.html — de Over ons-pagina (tab data-pg="0"): titelbanner + sticker, introBlock(), sec(storyTitle…), hostAbout(), Foto's-galerij, Kenmerken, "En nog veel meer", Praktisch (hoursLine), en de toog-plank onderaan (.tb .shelf met CUP/BEER). Vergelijk met src/components/hub/VenueAboutTab.tsx en HostAboutCard.tsx. Stap 1: alleen een plan met een tabel "demo-element → bestaat in productie? → wat te doen", wacht op mijn "go".

Matei's eis (17 dec): **alle elementen van de demo-Over-ons moeten in productie zitten**, in elke Look (Look-tokens, scherven/schaduw uit P07c, geen hardgecodeerde kleuren).

Wat volgens een eerste vergelijking nog ontbreekt of afwijkt (controleer zelf):
1. **Titelbanner**: zaaknaam groot in display-font + **sticker-burst** (bv. "Sinds 1987", eigen tekst max 14 tekens) + tagline eronder.
2. **Intro**: "Welkom bij {zaak}." + de **begroeting van de uitbater als citaat** ("“…” · Rita") in plaats van de tagline; **feitenstrip** zoals de demo: *Sinds {jaar}* · *{straat} — Adres · route ›* (opent kaart-app) · *Vandaag tot {uur} / Dicht / Uren nog niet bekend* (FIX1); **CTA-rij** "Reserveer" + "Bekijk de kaart" (volgens wat de zaak aan heeft, P07c-sectorknoppen).
3. **Verhaal van de zaak**: eigen sectie met **eigen titel** (standaard "Over ons", aanpasbaar, bv. "Ons verhaal") en eigen tekst (max 1200), los van "Waarom ik dit doe" van de uitbater. Studio: veld in tab "Gegevens" of "Over mij" → "Verhaal van je zaak".
4. **Foto's-galerij voor alle sectoren** (nu alleen portfolio bij afspraakzaken): horizontaal swipen met snap, max 12 foto's, onderschrift per foto, volgorde slepen; upload met dezelfde filterkiezer als P07d/P07d2 (Geen / Cartoon / Pop art), toestemmingsvinkje als er mensen op staan.
5. **Kenmerken-chips**: uitbater kiest uit een sectorlijst (café/bar: Speciaalbier, Terras, Live muziek, Biljart, Rolstoeltoegankelijk, Payconiq, Hond welkom…; bakker: Glutenvrij aanbod, Ontbijtmanden…; kapper: Walk-in, Baard, Kinderen…; winkel: Cadeauverpakking, Levering…) + eigen chips (max 12, max 24 tekens).
6. **"En nog veel meer"**: zoekveld "Hebben jullie …?" (bestaat: hub.searchOffering) + bij geen resultaat knop **"Vraag het aan de zaak"** → opent chat (P15) of, zolang P15 er niet is, de Praktisch-contactknoppen.
7. **Praktisch**: volledige weekuren met **vandaag gemarkeerd**, uitzonderlijke uren/vakantie (FIX1), adres, telefoon, WhatsApp (bestaat) — opmaak zoals hoursLine in de demo.
8. **Toog-plank onderaan** (demo .tb .shelf met kopje en bierglas): decoratieve plank met 2 sectormotieven (B28: café kopje+bier, bakker brood+croissant, kapper schaar+kam, …), **alleen in de Speels-Look**; in ernstige Looks weglaten.
9. Volgorde zoals de demo: banner → intro (+ CTA) → verhaal → Over mij (+ uitgelicht beeld P07d2) → Foto's → Kenmerken → En nog veel meer → Praktisch → plank. Lege onderdelen niet tonen (geen lege kaarten).

Regels: nieuwe velden (sticker, verhaaltitel/-tekst, galerij, kenmerken) → migratie, "MIGRATION READY: <bestand>" en wachten; bestaande data blijft. Checks: typecheck, lint, i18n:check, vitest (lokale Supabase, 0 skipped), build, wires:check, Playwright + 390px-screenshots **naast de demo** (Café De Kroon in de demo ↔ Moromăt; en een bakker). Niet pushen zonder mijn "push". Na push: merge lokaal → MAIN KLAAR → Matei db push → git push.
