# Migratie 0033 (Venue publish / unpublish) — diff per herdefinieerde functie + mechanische audit

Bron: `supabase/migrations/202612220033_venue_publish_status.sql`. Strikt additieve migratie: geen enkele bestaande functie wordt geherdefinieerd, gedropt of van signatuur veranderd.

## Herdefinieerde functies (0)

Geen bestaande functies geherdefinieerd.

Niet geherdefinieerd (bewust nagekeken):
- `guest_booking_by_token`, `guest_cancel_booking`, `guest_order_by_token`, `guest_cancel_order`, `guest_withdraw_news`: lezen `public.venues` reeds op `id` zonder `status = 'published'`-filter, dus persoonlijke gastlinks blijven werken wanneer een zaak offline gehaald wordt.
- `update_booking_status`, `update_order_status`, `reschedule_booking`: laten klanten reeds hun eigen bestaande reservatie/bestelling annuleren ongeacht `venues.status`.
- `follow_venue`, `create_booking`, `create_guest_booking`, `create_order`, `create_guest_order`, `resolve_primo_code`, `venue_public_state`: handhaven reeds `status = 'published'` (en laten zaakleden toe waar bedoeld).
- `my_venues`, `admin_list_venues`: geven `venues.status` reeds terug.

## Mechanische audit — alle functies in 0033 (3)

| Functie | Taal | Volatiliteit | SECURITY DEFINER | search_path | REVOKE EXECUTE FROM | GRANT EXECUTE TO |
|---|---|---|---|---|---|---|
| `set_venue_status(uuid, text, boolean)` | plpgsql | VOLATILE | ja | `public, pg_temp` | PUBLIC, anon | authenticated |
| `check_venue_public_status(text)` | plpgsql | STABLE | ja | `public, pg_temp` | PUBLIC | anon, authenticated |
| `my_bookings_and_orders(text)` | plpgsql | STABLE | ja | `public, pg_temp` | PUBLIC, anon | authenticated |

Controles:
- `search_path` vast op `public, pg_temp`: alle 3 functies.
- Expliciete `REVOKE` op elke functie (Supabase verleent nieuwe functies standaard aan `anon`/`authenticated`): ja.
- `set_venue_status`: vereist `auth.uid() IS NOT NULL`, `is_venue_owner(p_venue_id)` én `is_venue_owner_aal2(p_venue_id)` (`aal2`). Weigert `'suspended'` (`INVALID_VENUE_STATUS`) en weigert overgang vanuit `'suspended'` (`VENUE_SUSPENDED`, platform-admin only). Controleert vereisten server-side vóór `'published'` (`name`, `category`, `opening_hours` of `hours_unknown_acknowledged`/`p_hours_unknown_ok`, `location` = `address` OF `city`). Schrijft `audit_log` (`venue_publish` / `venue_unpublish`) en `emit_venue_event('page', ...)`. Stuurt geen meldingen naar volgers en raakt geen reservaties/bestellingen/gastlinks aan.
- `check_venue_public_status`: enige anon-aanroepbare nieuwe functie; geeft strikt enkel `{"state": "published" | "offline" | "not_found"}` terug — geen naam, id, adres of andere gegevens voor concept- of geschorste zaken.
- `my_bookings_and_orders`: alleen `authenticated` (`REVOKE` van `PUBLIC, anon`), strikt gefilterd op `customer_id = auth.uid()`. Geen personeelsvelden (geen interne notities, geen gastcontactgegevens van anderen).

## Nieuwe functies (3)

- `set_venue_status(uuid, text, boolean)`
- `check_venue_public_status(text)`
- `my_bookings_and_orders(text)`

## Schema, policies en DROP-lijst

- Schema: `ALTER TABLE public.venues ADD COLUMN IF NOT EXISTS hours_unknown_acknowledged boolean NOT NULL DEFAULT false;`
- Policies: ongewijzigd (bestaande `venues_select_published` en `venues_select_staff` blijven van kracht).
- DROP-lijst: **geen** (0 functies, 0 tabellen, 0 kolommen, 0 policies, 0 triggers, 0 constraints gedropt).
