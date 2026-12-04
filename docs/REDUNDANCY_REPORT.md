# Primo: redundantietest (3 december 2026)

Two checks: **doubles** (the same thing twice, or two things that contradict each other) in the spec, prompts, translations, wiring and demo, and **failover** (what still works when something around Primo fails), tested on the café demo and checked in the plan. Primo itself is not running on servers yet, so the server side is a review of the plan, not a live test.

## Result in one look

| | Found | Fixed now | Left as a choice |
|---|---|---|---|
| Doubles and contradictions | 9 | 7 | 2 |
| Failover in the demo (tests F1–F9) | 3 weak spots | 3 | — |
| Single points of failure in the plan | 12 | 12 written as requirements (DEPLOY.md §9, prompts 01 and 06b) | — |

After the fixes: all 9 failover tests and 42 of 46 wire tests pass on the demo; the other 4 need a server (W50, W61, W62, W63).

## 1. Doubles and contradictions

Fixed:
1. **"Acties" meant two things:** the promotions screen (§6.1) and "Acties en links" (§16.7.13, buttons on reels and pop-ups). §16.7.13 and prompt 08l are now **"Knoppen en links"**.
2. **Live moments were built in two prompts** (08 and 08l). Now only phase 08 builds them, including the "Lopend" list; the wires W09–W11 point to phase 08.
3. **"Nu binnen" in two prompts** (03c and 08o). 08o builds the list; 03c shows the block with "Binnenkort" until then.
4. **The rotating counter-screen QR** was dropped from the check-in design but still listed in the "Bestellen" settings (spec and prompt 08o). Removed.
5. **Old names left over from table codes:** "Zaak-QR" and the short link `primoapp.org/v/de-kroon` in §16.7.20 and §16.7.21. Now the venue's Primo-code (`primoapp.org/q/…`).
6. **Translations for removed features:** 6 keys of the old table-code screen duplicated the Primo-code texts (`qr.spots.*`, `presence.owner.settings.spots|print|counterScreen`): deleted. `ownerMenu.intro` still said "Over ons-pagina": now "Ons verhaal". Added `ownerMenu.groupMyPage`. Key `presence.order.mode.table` renamed to `…venue` (it means "in de zaak"). 1716 keys, nl and en in sync.
7. **Dead code in the demo:** the old table-code screen. Removed.

Left as a choice:
8. **113 texts are used by more than one key** (e.g. "Niet opgedaagd" 4×, "Geldig tot {date}" 3×). That is normal for translations, because the same Dutch words can need different English in different places. Advice: leave them; only merge into `common.*` when the meaning is truly the same everywhere.
9. **Several prompts mention the scanner or the Bestelcode** (03b, 06b, 06c, 08c, 08d, 08o, 08p). Checked: they all *use* the one scanner from 03b and the Bestelcode from 06b, none builds its own. No change needed.

Checked and clean: no double categories (137), no double section numbers in the spec, no double wires, every README phase has a prompt and every prompt has a README row, every wire's phase exists.

## 2. Failover tests on the demo (`e2e/tests/failover/`)

| Test | What breaks | Before | Now |
|---|---|---|---|
| F1 | QR library does not load | "Toon deze QR" with "QR laadt…" forever | "Geen QR zonder internet. Gebruik de code hieronder"; staff type the 4 digits; order accepted |
| F2 | Web fonts do not load | works | works |
| F3 | Camera refused | works: message + typed code | works |
| F4 | Scanner library does not load | **screen stuck on "Camera starten…"** | after 2.5 s: "Scanner kon niet laden. Tik de code in." |
| F5 | Clipboard refused | works: link shown in a message | works |
| F6 | Pop-up windows blocked (WhatsApp, links) | works: "gebruik Kopieer" | works |
| F7 | No vibration, no share sheet, no sound (like iPhone) | works, no errors | works |
| F8 | A broken photo | **error message vanished at once** (screen redrew over it) | message stays 2 s on every screen; all messages now survive a redraw |
| F9 | Page reloaded | everything gone | expected in the demo (no server); in the app this must survive: WIRING.md rule 3 |

## 3. Single points of failure in the plan

Now requirements in docs/DEPLOY.md §9 (and prompts 01 and 06b):

1. **No backups on the Free plan.** Supabase Free projects have no backups. → nightly `pg_dump` to R2 from day one, restore test every quarter, Pro once pilots pay.
2. **Free projects pause** after 7 days of low activity. → keep-alive for staging; production on Pro before real customers depend on it.
3. **The domain is the single most critical part:** every printed Primo-code and welcome-pack sticker points to primoapp.org, for years. If the domain lapses, every sticker in every venue dies. → auto-renew, 10-year term, registrar lock, 2FA, second contact.
4. **Login depends on one e-mail provider.** → a second SMTP provider as fallback; the 6-digit code in the same mail; 30-day sessions.
5. **Counter phone without internet** could not confirm orders. → new "Toog zonder internet" mode in §5.4.1: accept on the 4 digits, queue, sync later, "Te controleren" for refused codes.
6. **Realtime drops** → already covered (refetch on reconnect, resume, every 60 s).
7. **Push fails** → already covered (inbox is the source of truth, retries, expiry).
8. **Scheduled jobs stop silently** → heartbeat per job, alert after 5 minutes.
9. **Nobody sees errors or downtime** → error monitoring and a 5-minute uptime check with alerts.
10. **One admin** → second admin account with 2FA and a sealed recovery sheet.
11. **QR and scanner libraries from a CDN** → bundled with the app in production.
12. **Cloudflare Pages down** → installed apps open from the service-worker cache; one-click rollback.

## How to run it again

```bash
cd e2e && npm install && npx playwright install chromium
npm run test:wires      # wires + failover on the demo
```
