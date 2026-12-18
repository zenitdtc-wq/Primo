# Migratie 0032 (P10 Deel B) — diff per herdefinieerde functie + mechanische audit

Bron: `supabase/migrations/202612180032_p10_push_reach_digest.sql`. Automatisch gegenereerd (scripts in de P10-werkmap): vorige versie ↔ nieuwe versie per
functie, en een audit van **alle** functies in 0032. Geen enkele bestaande functie wordt gedropt of van signatuur veranderd.

## Herdefinieerde functies (1)

| Functie | Vorige versie | Wat verandert |
|---|---|---|
| `mark_non_email_notifications_sent` | 0031 (202612180031_p14_guest_flows.sql, l. 3782) | Filter `channel <> 'email'` → `channel = 'in_app'`: push-rijen worden niet meer stil als 'sent' gemarkeerd; die gaan nu echt via notify-dispatch (claim_push_notifications/complete_push_notification). Signatuur, rechten (REVOKE PUBLIC/anon/authenticated, GRANT service_role) en gedrag voor in_app ongewijzigd. |

Niet geherdefinieerd (bewust): `create_post` (fan-out via `AFTER INSERT`-trigger op `posts`), `claim_email_notifications`,
`complete_email_notification`, `dispatch_notifications_tick` (start al bij elke rij die aan de beurt is, ook uitgestelde pushes om 08:00),
`enqueue_notification`, `delete_post` (`post_stats` cascade; een wachtende push van een verwijderde post wordt bij het claimen 'skipped').

## `mark_non_email_notifications_sent`

```diff
--- 0031/mark_non_email_notifications_sent.sql
+++ 0032/mark_non_email_notifications_sent.sql
@@ -9,7 +9,7 @@ DECLARE
 BEGIN
   UPDATE public.notifications
   SET status = 'sent', sent_at = now()
-  WHERE channel <> 'email' AND status = 'queued' AND send_after <= now();
+  WHERE channel = 'in_app' AND status = 'queued' AND send_after <= now();
   GET DIAGNOSTICS v_count = ROW_COUNT;
   RETURN v_count;
 END;
```

## Mechanische audit — alle functies in 0032 (21)

| Functie | Taal | Volatiliteit | SECURITY DEFINER | search_path | REVOKE EXECUTE FROM | GRANT EXECUTE TO |
|---|---|---|---|---|---|---|
| `next_push_slot(timestamptz)` | sql | STABLE | nee | `public, pg_temp` | PUBLIC, anon, authenticated | — |
| `venue_shows_primeurs(uuid)` | sql | STABLE | ja | `public, pg_temp` | PUBLIC, anon, authenticated | — |
| `venue_is_adult_only(uuid)` | sql | STABLE | ja | `public, pg_temp` | PUBLIC, anon, authenticated | — |
| `profile_is_confirmed_adult(uuid)` | sql | STABLE | ja | `public, pg_temp` | PUBLIC, anon, authenticated | — |
| `render_post_notification(uuid, text, text, text, text, text)` | plpgsql | IMMUTABLE | nee | `public, pg_temp` | PUBLIC, anon, authenticated | — |
| `fanout_post_notifications()` | plpgsql | VOLATILE | ja | `public, pg_temp` | PUBLIC, anon, authenticated | — |
| `save_push_subscription(text, text, text, text)` | plpgsql | VOLATILE | ja | `public, pg_temp` | PUBLIC, anon | authenticated |
| `delete_push_subscription(text)` | plpgsql | VOLATILE | ja | `public, pg_temp` | PUBLIC, anon | authenticated |
| `set_venue_notifications(uuid, boolean)` | plpgsql | VOLATILE | ja | `public, pg_temp` | PUBLIC, anon | authenticated |
| `set_push_enabled(boolean)` | plpgsql | VOLATILE | ja | `public, pg_temp` | PUBLIC, anon | authenticated |
| `unread_count()` | sql | STABLE | ja | `public, pg_temp` | PUBLIC, anon | authenticated |
| `mark_notifications_read(uuid)` | plpgsql | VOLATILE | ja | `public, pg_temp` | PUBLIC, anon | authenticated |
| `record_post_open(uuid)` | plpgsql | VOLATILE | ja | `public, pg_temp` | PUBLIC | anon, authenticated |
| `record_post_views(uuid[])` | plpgsql | VOLATILE | ja | `public, pg_temp` | PUBLIC | anon, authenticated |
| `get_venue_notification_settings(uuid)` | plpgsql | STABLE | ja | `public, pg_temp` | PUBLIC, anon | authenticated |
| `set_venue_adult_only(uuid, boolean)` | plpgsql | VOLATILE | ja | `public, pg_temp` | PUBLIC, anon | authenticated |
| `set_weekly_digest(uuid, boolean)` | plpgsql | VOLATILE | ja | `public, pg_temp` | PUBLIC, anon | authenticated |
| `claim_push_notifications(integer)` | plpgsql | VOLATILE | ja | `public, pg_temp` | PUBLIC, anon, authenticated | service_role |
| `complete_push_notification(uuid, text[], text[], boolean, text)` | plpgsql | VOLATILE | ja | `public, pg_temp` | PUBLIC, anon, authenticated | service_role |
| `mark_non_email_notifications_sent()` | plpgsql | VOLATILE | ja | `public, pg_temp` | PUBLIC, anon, authenticated | service_role |
| `enqueue_weekly_digests(boolean)` | plpgsql | VOLATILE | ja | `public, pg_temp` | PUBLIC, anon, authenticated | — |

Controles:
- search_path vast op `public, pg_temp`: alle 21 functies.
- Elke functie heeft een expliciete REVOKE (Supabase geeft nieuwe functies standaard aan anon/authenticated): ja.
- Interne hulpfuncties (`next_push_slot`, `venue_shows_primeurs`, `venue_is_adult_only`, `profile_is_confirmed_adult`, `render_post_notification`, `fanout_post_notifications`, `enqueue_weekly_digests`): geen GRANT, alleen aanroepbaar door andere SECURITY DEFINER-functies, de trigger of pg_cron.
- Wachtrij (`claim_push_notifications`, `complete_push_notification`, `mark_non_email_notifications_sent`): alleen `service_role` (Edge Function).
- Anon mag alleen `record_post_open` en `record_post_views` (tellers +1, geen terugwaarde, rate limit per IP-hash, leden van de zaak tellen niet mee).
- Schrijvende klant-RPC's controleren `auth.uid()`; uitbater-RPC's `is_venue_owner()` (`set_venue_adult_only`, `set_weekly_digest`) of `is_venue_member()` (`get_venue_notification_settings`).

## Nieuwe functies (20)

- `next_push_slot(timestamptz)`
- `venue_shows_primeurs(uuid)`
- `venue_is_adult_only(uuid)`
- `profile_is_confirmed_adult(uuid)`
- `render_post_notification(uuid, text, text, text, text, text)`
- `fanout_post_notifications()`
- `save_push_subscription(text, text, text, text)`
- `delete_push_subscription(text)`
- `set_venue_notifications(uuid, boolean)`
- `set_push_enabled(boolean)`
- `unread_count()`
- `mark_notifications_read(uuid)`
- `record_post_open(uuid)`
- `record_post_views(uuid[])`
- `get_venue_notification_settings(uuid)`
- `set_venue_adult_only(uuid, boolean)`
- `set_weekly_digest(uuid, boolean)`
- `claim_push_notifications(integer)`
- `complete_push_notification(uuid, text[], text[], boolean, text)`
- `enqueue_weekly_digests(boolean)`

## Schema en policies

- `notifications`: status `skipped` toegevoegd aan `chk_notifications_status`; kolom `read_at`; 2 partiële indexen. Bestaande wachtrij push/in_app → `skipped` (`before_p10`), bestaande in_app-items `read_at = coalesce(sent_at, created_at)`.
- `profiles.push_enabled`, `categories.adult_only` (+ lijst 18+-sectoren), `venue_settings.adult_only_override` en `.weekly_digest_enabled`.
- `push_subscriptions`: policy `push_subscriptions_insert_own` gedropt (schrijven alleen via `save_push_subscription`); rijen zonder https-endpoint (nep-toestelrecords) verwijderd.
- Nieuwe tabellen `post_stats` (ENABLE + FORCE RLS, SELECT alleen `is_venue_member(venue_id)`, geen schrijfpolicies) en `weekly_digest_runs` (ENABLE + FORCE RLS, geen policies).
- Trigger `trg_posts_fanout_notifications` (AFTER INSERT ON posts). pg_cron `primo-weekly-digest` ('30 6,7 * * 1', UTC).
- DROP-lijst: geen functies of tabellen gedropt; alleen `DROP POLICY IF EXISTS push_subscriptions_insert_own`, `DROP CONSTRAINT IF EXISTS chk_notifications_status` (meteen opnieuw met `skipped`) en `DROP TRIGGER IF EXISTS trg_posts_fanout_notifications` (idempotent).
