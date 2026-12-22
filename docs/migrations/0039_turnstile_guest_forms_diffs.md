# Migration 0039 (Cloudflare Turnstile on Guest Forms & New-Account Chat) — Per-Function Diffs & Mechanical Audit

Source: `supabase/migrations/202612250039_turnstile_guest_forms.sql`.
Verified locally via `npx supabase db reset` (fresh `0001 → 0039` + seed).

> **Required production deploy order:**
> 1. `npx supabase secrets set TURNSTILE_SECRET_KEY=<real-secret-key>` (if not already set)
> 2. `npx supabase functions deploy auth-verify-turnstile --no-verify-jwt`
> 3. `npx supabase db push --remote`
> 4. `git push` (triggers Cloudflare Pages build with `VITE_TURNSTILE_SITE_KEY` immediately so the frontend calls `auth-verify-turnstile` right after `anon` EXECUTE is revoked)

---

## Redefined Functions (4)

| Function | Previous version | What changes |
|---|---|---|
| `guard_profile_updates()` | 0001 (`202612040001_fundament_schema.sql`, l. 80) | Preserves `is_admin` and `birth_date_locked` guards; adds guard blocking `authenticated`/`anon` from altering `profiles.chat_turnstile_verified_at` (`42501`). |
| `submit_venue_suggestion(text, uuid, text, text, text, uuid)` | 0005 (`202612040005_category_registry_rls_and_rpcs.sql`, l. 211) | Drops previous 5-arg overload (`anon`/`authenticated` callable); adds trailing `p_actor_user_id uuid DEFAULT NULL` (set exclusively by `auth-verify-turnstile` from verified JWT); preserves existing `3/24h` `hit_rate_limit` and adds IP-hash backstop `hit('tip:ip:' \|\| guest_request_ip_hash(), 10, 86400)`; `REVOKE` from `PUBLIC, anon, authenticated`, `GRANT` to `service_role` only. |
| `set_chat_display_name(text)` | 0038 (`202612240038_p15_chat_v1.sql`, l. 625) | Preserves auth, name validation, rate limit (`15/hr`), and profile/conversation updates; adds `IF public.is_chat_turnstile_required(v_uid) THEN RAISE EXCEPTION 'TURNSTILE_REQUIRED' USING ERRCODE = '42501'; END IF;`. |
| `send_chat_message(uuid, text, uuid, uuid, uuid)` | 0038 (`202612240038_p15_chat_v1.sql`, l. 688) | Preserves every check, mode, block, rate limit, auto-reply, and notification; adds `IF public.is_chat_turnstile_required(v_uid) THEN RAISE EXCEPTION 'TURNSTILE_REQUIRED' USING ERRCODE = '42501'; END IF;` in the `v_side = 'customer'` branch only (venue staff/owners unaffected). |

---

### 1. `guard_profile_updates()`

```diff
--- 0001/guard_profile_updates.sql
+++ 0039/guard_profile_updates.sql
@@ -9,6 +9,13 @@
   IF current_user IN ('authenticated', 'anon') AND NEW.is_admin IS DISTINCT FROM OLD.is_admin THEN
     RAISE EXCEPTION 'Cannot modify admin privilege' USING ERRCODE = '42501';
   END IF;
+
+  -- Prevent clients from forging Turnstile verification state.
+  IF current_user IN ('authenticated', 'anon')
+     AND NEW.chat_turnstile_verified_at IS DISTINCT FROM OLD.chat_turnstile_verified_at
+  THEN
+    RAISE EXCEPTION 'Cannot modify turnstile verification state' USING ERRCODE = '42501';
+  END IF;
 
   -- Birth date can be set once, then locked (§3.8).
```

### 2. `submit_venue_suggestion(text, uuid, text, text, text, uuid)`

```diff
--- 0005/submit_venue_suggestion.sql
+++ 0039/submit_venue_suggestion.sql
@@ -4,7 +4,8 @@
   p_city text DEFAULT '',
   p_contact text DEFAULT NULL,
-  p_suggested_by_email text DEFAULT NULL
+  p_suggested_by_email text DEFAULT NULL,
+  p_actor_user_id uuid DEFAULT NULL
 )
 RETURNS jsonb
 LANGUAGE plpgsql
@@ -16,6 +17,8 @@
   v_contact text := nullif(btrim(coalesce(p_contact, '')), '');
   v_email text := nullif(lower(btrim(coalesce(p_suggested_by_email, ''))), '');
+  v_uid uuid := coalesce(auth.uid(), p_actor_user_id);
+  v_ip text := public.guest_request_ip_hash();
   v_rate_key text;
   v_row public.venue_suggestions;
 BEGIN
@@ -37,10 +40,14 @@
-  v_rate_key := 'tip:' || coalesce(auth.uid()::text, v_email, lower(v_city) || ':' || lower(v_business));
+  v_rate_key := 'tip:' || coalesce(v_uid::text, v_email, lower(v_city) || ':' || lower(v_business));
   IF NOT public.hit_rate_limit(v_rate_key, 3, interval '24 hours') THEN
     RAISE EXCEPTION 'Daily suggestion limit reached' USING ERRCODE = '42501';
   END IF;
+
+  IF NOT public.hit('tip:ip:' || v_ip, 10, 86400) THEN
+    RAISE EXCEPTION 'Daily suggestion limit reached' USING ERRCODE = '42501';
+  END IF;
 
   INSERT INTO public.venue_suggestions (
@@ -56,7 +63,7 @@
     v_email,
-    auth.uid()
+    v_uid
   )
   RETURNING * INTO v_row;
```

### 3. `set_chat_display_name(text)`

```diff
--- 0038/set_chat_display_name.sql
+++ 0039/set_chat_display_name.sql
@@ -11,6 +11,10 @@
   IF v_uid IS NULL THEN
     RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
   END IF;
+
+  IF public.is_chat_turnstile_required(v_uid) THEN
+    RAISE EXCEPTION 'TURNSTILE_REQUIRED' USING ERRCODE = '42501';
+  END IF;
 
   IF NOT public.is_valid_chat_display_name(v_clean) THEN
     RAISE EXCEPTION 'CHAT_NAME_INVALID' USING ERRCODE = '22023';
```

### 4. `send_chat_message(uuid, text, uuid, uuid, uuid)`

```diff
--- 0038/send_chat_message.sql
+++ 0039/send_chat_message.sql
@@ -66,6 +66,10 @@
   -- Enforce blocks in both directions.
   IF v_side = 'customer' THEN
+    IF public.is_chat_turnstile_required(v_uid) THEN
+      RAISE EXCEPTION 'TURNSTILE_REQUIRED' USING ERRCODE = '42501';
+    END IF;
+
     IF EXISTS (
       SELECT 1 FROM public.chat_blocks b
       WHERE b.venue_id = v_venue.id AND b.customer_id = v_uid AND b.blocked_by = 'venue'
```

---

## Mechanical Audit — All Functions & GRANT/REVOKE Changes in 0039

### Defined / Redefined Functions (6 total)

| Function | Lang | Volatility | SECURITY DEFINER | `search_path` | `REVOKE EXECUTE FROM` | `GRANT EXECUTE TO` |
|---|---|---|---|---|---|---|
| `guard_profile_updates()` | plpgsql | VOLATILE | no (trigger) | `public, pg_temp` | PUBLIC, anon, authenticated | — (trigger) |
| `is_chat_turnstile_required(uuid)` | plpgsql | STABLE | yes | `public, pg_temp` | PUBLIC, anon, authenticated | — (internal) |
| `mark_chat_turnstile_verified(uuid)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon, authenticated | `service_role` |
| `submit_venue_suggestion(text, uuid, text, text, text, uuid)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon, authenticated | `service_role` |
| `set_chat_display_name(text)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | `authenticated` |
| `send_chat_message(uuid, text, uuid, uuid, uuid)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | `authenticated` |

### Exact GRANT / REVOKE Tightening on Existing P14 Guest RPCs (4 functions)

| Function (exact signature) | Before (0031) | After (0039) |
|---|---|---|
| `public.create_guest_booking(uuid, text, timestamptz, text, text, text, timestamptz, integer, text, text, uuid, uuid, uuid, jsonb, text, text[], boolean, boolean, text, boolean, text)` | `GRANT TO anon` | `REVOKE FROM PUBLIC, anon, authenticated` · `GRANT TO service_role` |
| `public.request_guest_email_code(uuid, text, text)` | `GRANT TO anon` | `REVOKE FROM PUBLIC, anon, authenticated` · `GRANT TO service_role` |
| `public.create_guest_order(uuid, jsonb, timestamptz, text, text, text, text, boolean, text, boolean, text)` | `GRANT TO anon` | `REVOKE FROM PUBLIC, anon, authenticated` · `GRANT TO service_role` |
| `public.create_guest_order_code(uuid, jsonb, timestamptz, boolean, text, text, text, text, text, boolean, text)` | `GRANT TO anon` | `REVOKE FROM PUBLIC, anon, authenticated` · `GRANT TO service_role` |

### Mechanical Checks
- `SET search_path = public, pg_temp`: **6 / 6** functions.
- Explicit `REVOKE EXECUTE`: **10 / 10** touched functions (6 defined/redefined + 4 P14 privilege tightenings).
- Zero `anon` execute access on any Turnstile-protected write RPC (`create_guest_booking`, `request_guest_email_code`, `create_guest_order`, `create_guest_order_code`, `submit_venue_suggestion`, `mark_chat_turnstile_verified`).
- Unchanged by design: `verify_guest_email_code` (6-digit code entry after Turnstile-protected code request; 5-attempt lockout + 30/hr IP limit), `guest_*_by_token` / `guest_cancel_*` / `guest_reschedule_booking` / `guest_withdraw_news` (128-bit secret link token), and `guest_records_to_claim` / `claim_guest_records` (authenticated).

---

## DROPS List

- **Tables dropped:** none (0).
- **Columns dropped:** none (0).
- **Functions dropped (1 — replaced immediately with 6-arg `service_role`-only signature so no `anon` overload remains):**
  - `DROP FUNCTION IF EXISTS public.submit_venue_suggestion(text, uuid, text, text, text);`
