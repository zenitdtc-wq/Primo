# P23 — Zaak verwijderen (zacht verwijderen met 30 dagen herstel)

Pas starten **nadat P22 gepusht is**. Planning-modus, eerst plan met lijst van alle bestanden. Waarschijnlijk **migratie nodig** → B18-volgorde.

## Doel
Een eigenaar kan een eigen zaak verwijderen vanuit `/me` (⋯ op de zaakkaart → "Zaak verwijderen…"). Visuele referentie: `prompts/sessie16/ref/pro_look_account.html` (bevestigingssheet + "Ongedaan maken").

## 1. Gedrag
- **Zacht verwijderen:** zaak krijgt `deleted_at` (+ `deleted_by`) en gaat **meteen offline** (niet meer zichtbaar voor klanten, niet vindbaar in zoeken, geen pushes, geen nieuwe reservaties/bestellingen/stempels/chat).
- **30 dagen herstelbaar** door de eigenaar ("Herstellen" in `/me` onder een aparte sectie "Verwijderd — nog X dagen"). Herstel zet de zaak terug als **offline (draft)**, nooit automatisch online.
- **Na 30 dagen definitief wissen** via pg_cron-job: foto's in storage, galerij, posts, acties, volgers, stempels, chatberichten, push-abonnementen voor die zaak. **Niet wissen:** facturatie-/boekhoudgegevens (wettelijke bewaarplicht 7 jaar) — die blijven, losgekoppeld/geanonimiseerd waar nodig. Zet in het plan per tabel: wissen / anonimiseren / bewaren.
- **Vooraf annuleren:** open (toekomstige) reservaties en bestellingen worden geannuleerd met de bestaande annuleringsmail aan de gast (hergebruik P14-mails, zelfde 6u-regel van notify-dispatch).

## 2. Blokkades (verwijderen geweigerd met duidelijke uitleg)
- Openstaand **tegoed** van klanten bij die zaak (zodra tegoed bestaat; nu: controle voorbereiden, check die op 0 uitkomt als de tabel nog niet bestaat).
- Lopende **betaalde periode** (zodra facturatie bestaat; nu: zelfde voorbereiding).
- Zaak met andere **beheerders/managers**: alleen de eigenaar mag verwijderen; managers zien de optie niet.

## 3. Bevestiging
- Sheet met gevolgen (offline, 30 dagen herstel, annuleringen, facturen blijven) en **zaaknaam intypen** om te bevestigen (hoofdletterongevoelig, spaties getrimd).
- Als 2FA (aal2) actief is voor de eigenaar: aal2 vereist voor verwijderen én herstellen.
- Na verwijderen: toast met "Ongedaan maken" (= herstel-RPC).

## 4. Server
- RPC's `delete_my_venue(p_venue_id uuid, p_confirm_name text)` en `restore_my_venue(p_venue_id uuid)`: SECURITY DEFINER, `SET search_path = public, pg_temp`, controle `auth.uid()` = eigenaar, rate limit, alles in één transactie. GRANT EXECUTE alleen aan `authenticated`; REVOKE van PUBLIC/anon.
- Alle bestaande klant-RPC's/views/RLS-policies die zaken tonen, filteren `deleted_at IS NULL` (lijst ze allemaal in het plan: zoeken, `/v/:slug`, volgen, push-dispatch, reach, digest, reservatie-/bestel-RPC's, chat). `/v/:slug` van een verwijderde zaak = zelfde "bestaat niet"-pagina als een draft.
- Slug blijft 30 dagen gereserveerd; na definitief wissen vrij.
- pg_cron job `primo-venue-purge` dagelijks 03:30 Europe/Brussels.

## 5. Tests
Vitest 0 skipped op lokale stack: eigenaar kan verwijderen/herstellen; manager/andere gebruiker/anon geweigerd; verkeerde naam geweigerd; verwijderde zaak onzichtbaar in alle klant-RPC's; geen push naar volgers; open reservaties geannuleerd + mail in wachtrij; herstel = offline; purge na 30 dagen wist juiste tabellen en bewaart facturatie; aal2-vereiste. Playwright 390px: ⋯-menu → sheet → bevestigen → toast → ongedaan maken; sectie "Verwijderd" met herstelknop. i18n nl-BE/en.

## 6. Afronden
**MIGRATION READY** + diff per functie + mechanische audit (DROPS-lijst, exacte GRANT/REVOKE) + deployvolgorde. Lokaal mergen → **MAIN KLAAR**. **Nooit zelf `git push` of `db push`.** Antwoord in het Engels.
