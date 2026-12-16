# P05 — Primo-link delen: WhatsApp, kopiëren, QR-download
1. Meld: publieke URL van een zaak (/q/{code}), waar de Primo-code/QR in de Studio staat, bestaat er al een deelknop?
2. Op het Primo-code-scherm drie knoppen:
   - "Deel via WhatsApp": navigator.share({title,text,url}); fallback https://wa.me/?text=<encodeURIComponent(tekst + url)>
   - "Kopieer link" (bevestiging "Gekopieerd")
   - "Download QR (PNG)"
   Tekst (i18n): "Volg {zaaknaam} in Primo: acties, stempelkaart en meer. Tik hier: {url}"
3. ?via=whatsapp / ?via=qr enkel als de app ?via al bewaart; anders melden.
4. Geen migraties. Playwright: zichtbaar voor owner/manager, niet voor viewer. Volgt de UI-regel (demo-stijl).
Commit "feat(studio): Primo-link delen via WhatsApp, kopiëren en QR-download". Wacht op "push".
