# Phase 10b — Droompagina (dromers in elk vak)

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §7 (intro, 7.1–7.3, 7.10, 7.11), §4 (registry labels, starter_allowed, regulated), §11.3 (focal point, images), §12 (SEO), §16.3 (broadcast caps), seed/dream_prompts.json

## Goal
Any dreamer in any allowed category can show off their work and pitch their dream on one page, and turn visitors into followers and future first customers.

## Build
- Tables dream_pages, dream_media, dream_updates, dream_follows, dream_tips, dream_prompts (seeded from seed/dream_prompts.json) with RLS.
- Pitch helper in gentle mode (§7.10): only droomzin required, one question per screen with "Sla over"/"Later", photo-first flow, fill-in sentences, pick-3 strength words, no scores (one "Volgende kleine stap" tip), autosave drafts.
- Endorsements "Waarom ik in je geloof": invite link (max 5), one sentence each, dreamer approves or hides, never edits.
- Privacy options: first name or work name, area only, visibility link_only by default; public counts only from 5.
- Showcase per §7.11: photo pipeline (resize on device to 3 WebP sizes, strip EXIF/GPS, R2), plan limits from platform_settings (free dreamer: 12 photos), before/after slider, video link with click-to-load, automatic slideshow; hosted video (Cloudflare Stream) only for paying plans; consent checkbox per upload.
- Public page /d/{slug} with the 8 sections of §7.10; "Nog niet gestart" on every price; follow, first-customer, location-tip, practice buttons per cta_flags.
- Droomupdates to followers (respect §16.3 caps).
- Promotion kit (§7.10): short link /d/{slug} + QR, story/post/status/square visuals, A6 card, A4 poster with tear-off strips, business-card PDF, message templates via the share sheet, badge image link, gentle share moments (max 1/week), "Deel deze droom" for visitors/endorsers, class page for teachers, private cookieless source counts via ?via=.
- /dromen listing by town and category; noindex rules; report button + admin queue.
- On phase active: convert to venue page, keep "Mijn verhaal" and portfolio, one "Ik ben gestart" message inviting followers to become stamgast.
- i18n namespace `dream` (nl + en).

## Decision (4 Dec 2026)
The dream page is free (phases idea and practice). Bookings, payments and broadcasts to followers come with Primo Start active (§7.2, §7.9): show this split on the dream page and in the app's preview, and ask for payment only when the dreamer tries to switch on one of those three.

- Primo Start Junior (§7.1b): age-based limits, guardian confirmation, first name + municipality only, "Vanaf 18" on bookings/payments/broadcasts, switch at 18.

## Do not
- Allow any order, booking or payment from a dream page.
- Use salon-specific words outside beauty categories; take nouns from category labels.
- Auto-convert followers into stamgasten.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] A minimal page (droomzin + 1 photo) goes live in ≤ 3 minutes; empty sections never render.
- [ ] An endorsement shows only after approval and the dreamer cannot edit its text.
- [ ] A florist, a nail artist and a photographer each publish a full page on a phone in ≤ 15 minutes.
- [ ] All share visuals and print PDFs render on a phone and the QR scans from print.
- [ ] Source counts work with ?via= without any cookie or personal data.
- [ ] Page with < 3 photos is noindex; 3 reports hide a page.
- [ ] Regulated category shows "Vergunning nodig om te starten" and cannot go active without it.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
