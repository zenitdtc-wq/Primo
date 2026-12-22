# Migration 0038 (P15 Chat v1) — Per-Function Diffs & Mechanical Audit

Source: `supabase/migrations/202612240038_p15_chat_v1.sql`.
Verified locally via `npx supabase db reset` (fresh `0001 → 0038` + seed).
No existing tables or functions are dropped or have their signatures changed.

---

## Redefined Functions (4)

| Function | Previous version | What changes |
|---|---|---|
| `claim_push_notifications(integer)` | 0034 (`202612220034_p07e_lite_spotlight_live.sql`, l. 852) | Preserves 0034's `post_ended` check for spotlight/live moments and adds send-time skip check for `chat.message_for_customer` / `chat.message_for_venue` when the referenced `messages.read_at IS NOT NULL` (`already_read`) or when the customer muted/deleted the thread or muted the venue in `follows` (`muted`). Signature, grants (`service_role` only), and `post.published` behavior unchanged. |
| `venue_public_state(uuid)` | 0037 (`202612230037_p07d2_feature_image_and_bg_modes.sql`, l. 691) | Preserves every field from 0037; adds top-level `'chat'` object from `get_venue_chat_public_info(p_venue_id)` (public chat mode, chat hours, within-hours flag, and 30-day response badge when `>= 10` conversations). |
| `export_my_data()` | 0021 (`202612120021_phase06_shop_winkel.sql`, l. 2003) | Preserves every field from 0021; adds `'conversations'` (customer's non-deleted threads & messages) and `'chat_blocks'` (customer's own venue blocks) for GDPR portability. |
| `anonymize_my_account()` | 0024 (`202612150024_backfill_missing_profiles.sql`, l. 69) | Preserves every step from 0024; also deletes the customer's `chat_reports`, `chat_blocks`, `chat_user_venue_prefs`, and `conversations` (cascading `messages`). |

---

### 1. `claim_push_notifications(integer)`

```diff
--- 0034/claim_push_notifications.sql
+++ 0038/claim_push_notifications.sql
@@ -22,22 +22,42 @@
   -- Op het verzendmoment opnieuw nakijken: zaak stil gezet / niet meer gevolgd, push uit, post weg of afgelopen, chat al gelezen/gedempt, geen toestel.
   UPDATE public.notifications n
   SET status = 'skipped', locked_at = NULL,
       error = CASE
         WHEN n.template = 'post.published'
              AND NOT EXISTS (SELECT 1 FROM public.posts p WHERE p.id = (n.payload ->> 'post_id')::uuid) THEN 'post_deleted'
         WHEN n.template = 'post.published'
              AND EXISTS (
                SELECT 1 FROM public.posts p
                WHERE p.id = (n.payload ->> 'post_id')::uuid
                  AND p.type IN ('spotlight', 'live')
                  AND (p.stopped_at IS NOT NULL OR (p.ends_at IS NOT NULL AND (p.ends_at <= now() OR n.send_after >= p.ends_at)))
              ) THEN 'post_ended'
+        WHEN n.template IN ('chat.message_for_customer', 'chat.message_for_venue')
+             AND NOT EXISTS (
+               SELECT 1 FROM public.messages m
+               WHERE m.id = (n.payload ->> 'message_id')::uuid AND m.read_at IS NULL
+             ) THEN 'already_read'
         WHEN NOT coalesce((SELECT pr.push_enabled FROM public.profiles pr WHERE pr.id = n.recipient_user_id), false) THEN 'push_off'
         WHEN n.template = 'post.published'
              AND NOT EXISTS (
                SELECT 1 FROM public.follows f
                WHERE f.venue_id = n.venue_id AND f.customer_id = n.recipient_user_id AND f.push_enabled
              ) THEN 'muted'
+        WHEN n.template = 'chat.message_for_customer'
+             AND (
+               EXISTS (
+                 SELECT 1 FROM public.conversations c
+                 WHERE c.id = (n.payload ->> 'conversation_id')::uuid
+                   AND (c.customer_muted OR c.customer_deleted_at IS NOT NULL)
+               )
+               OR EXISTS (
+                 SELECT 1 FROM public.follows f
+                 WHERE f.venue_id = n.venue_id AND f.customer_id = n.recipient_user_id AND f.push_enabled = false
+               )
+             ) THEN 'muted'
         ELSE 'no_subscription'
       END
   WHERE n.channel = 'push' AND n.status = 'queued' AND n.send_after <= now()
     AND (
       (n.template = 'post.published'
         AND NOT EXISTS (SELECT 1 FROM public.posts p WHERE p.id = (n.payload ->> 'post_id')::uuid))
+      OR (n.template IN ('chat.message_for_customer', 'chat.message_for_venue')
+        AND NOT EXISTS (
+          SELECT 1 FROM public.messages m
+          WHERE m.id = (n.payload ->> 'message_id')::uuid AND m.read_at IS NULL
+        ))
       OR NOT coalesce((SELECT pr.push_enabled FROM public.profiles pr WHERE pr.id = n.recipient_user_id), false)
       OR (n.template = 'post.published'
         AND NOT EXISTS (
           SELECT 1 FROM public.follows f
           WHERE f.venue_id = n.venue_id AND f.customer_id = n.recipient_user_id AND f.push_enabled
         ))
+      OR (n.template = 'chat.message_for_customer'
+        AND (
+          EXISTS (
+            SELECT 1 FROM public.conversations c
+            WHERE c.id = (n.payload ->> 'conversation_id')::uuid
+              AND (c.customer_muted OR c.customer_deleted_at IS NOT NULL)
+          )
+          OR EXISTS (
+            SELECT 1 FROM public.follows f
+            WHERE f.venue_id = n.venue_id AND f.customer_id = n.recipient_user_id AND f.push_enabled = false
+          )
+        ))
       OR NOT EXISTS (SELECT 1 FROM public.push_subscriptions ps WHERE ps.user_id = n.recipient_user_id)
     );
```

### 2. `venue_public_state(uuid)`

```diff
--- 0037/venue_public_state.sql
+++ 0038/venue_public_state.sql
@@ -16,6 +16,7 @@
   v_settings jsonb;
   v_shop_settings jsonb;
   v_ordering_settings jsonb;
+  v_chat_public jsonb;
   v_checkin jsonb;
@@ -106,6 +107,7 @@
   v_settings := public.get_effective_booking_settings(p_venue_id);
   v_shop_settings := public.get_effective_shop_settings(p_venue_id);
   v_ordering_settings := public.get_effective_ordering_settings(p_venue_id);
+  v_chat_public := public.get_venue_chat_public_info(p_venue_id);
@@ -355,6 +357,7 @@
     'booking_windows', v_windows,
     'checkin_settings', coalesce(v_checkin, '{"session_hours":3,"checkin_via_code_paused":false,"table_numbers_enabled":false}'::jsonb),
+    'chat', v_chat_public,
     'posts', v_posts,
```

### 3. `export_my_data()`

```diff
--- 0021/export_my_data.sql
+++ 0038/export_my_data.sql
@@ -60,6 +60,36 @@
     'push_subscriptions', coalesce((
       SELECT jsonb_agg(jsonb_build_object(
         'id', ps.id, 'user_agent', ps.user_agent,
         'created_at', ps.created_at, 'last_ok_at', ps.last_ok_at
       ))
       FROM public.push_subscriptions ps WHERE ps.user_id = v_uid
+    ), '[]'::jsonb),
+    'conversations', coalesce((
+      SELECT jsonb_agg(
+        jsonb_build_object(
+          'id', c.id, 'venue_id', c.venue_id, 'venue_name', v.name,
+          'status', c.status, 'created_at', c.created_at, 'last_message_at', c.last_message_at,
+          'messages', coalesce((
+            SELECT jsonb_agg(jsonb_build_object('id', m.id, 'sender', m.sender, 'sender_label', m.sender_label, 'body', m.body, 'created_at', m.created_at) ORDER BY m.created_at ASC)
+            FROM public.messages m WHERE m.conversation_id = c.id
+          ), '[]'::jsonb)
+        ) ORDER BY c.last_message_at DESC
+      )
+      FROM public.conversations c JOIN public.venues v ON v.id = c.venue_id
+      WHERE c.customer_id = v_uid AND c.customer_deleted_at IS NULL
+    ), '[]'::jsonb),
+    'chat_blocks', coalesce((
+      SELECT jsonb_agg(jsonb_build_object('venue_id', cb.venue_id, 'created_at', cb.created_at))
+      FROM public.chat_blocks cb WHERE cb.customer_id = v_uid AND cb.blocked_by = 'customer'
     ), '[]'::jsonb)
   );
```

### 4. `anonymize_my_account()`

```diff
--- 0024/anonymize_my_account.sql
+++ 0038/anonymize_my_account.sql
@@ -26,6 +26,11 @@
   UPDATE public.orders
   SET customer_id = NULL, customer_name = '', address_id = NULL, delivery_address_snapshot = NULL, notes = NULL, gift_message = NULL
   WHERE customer_id = v_uid;
 
+  DELETE FROM public.chat_reports WHERE reporter_user_id = v_uid;
+  DELETE FROM public.chat_blocks WHERE customer_id = v_uid;
+  DELETE FROM public.chat_user_venue_prefs WHERE user_id = v_uid;
+  DELETE FROM public.conversations WHERE customer_id = v_uid;
+
   DELETE FROM public.product_holds WHERE customer_id = v_uid;
```

---

## Mechanical Audit — All Functions in 0038 (28 total)

| Function | Lang | Volatility | SECURITY DEFINER | `search_path` | `REVOKE EXECUTE FROM` | `GRANT EXECUTE TO` |
|---|---|---|---|---|---|---|
| `is_valid_chat_display_name(text)` | sql | IMMUTABLE | no | `public, pg_temp` | PUBLIC, anon, authenticated | — (internal) |
| `get_effective_chat_settings(uuid)` | plpgsql | STABLE | yes | `public, pg_temp` | PUBLIC, anon, authenticated | — (internal) |
| `is_within_chat_hours(jsonb, text, timestamptz)` | plpgsql | STABLE | no | `public, pg_temp` | PUBLIC, anon, authenticated | — (internal) |
| `venue_chat_response_badge(uuid)` | plpgsql | STABLE | yes | `public, pg_temp` | PUBLIC, anon, authenticated | — (internal) |
| `enqueue_chat_message_notifications(uuid, uuid, text)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon, authenticated | — (internal) |
| `get_venue_chat_public_info(uuid)` | plpgsql | STABLE | yes | `public, pg_temp` | PUBLIC | anon, authenticated |
| `venue_public_state(uuid)` | plpgsql | STABLE | yes | `public, pg_temp` | PUBLIC | anon, authenticated |
| `set_chat_display_name(text)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `set_venue_chat_email_enabled(uuid, boolean)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `send_chat_message(uuid, text, uuid, uuid, uuid)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `venue_start_conversation(uuid, uuid, text, uuid, uuid)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `mark_conversation_read(uuid)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `save_chat_settings(uuid, text, boolean, text, text, text, text[])` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `update_conversation_status(uuid, text)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `assign_conversation(uuid, uuid)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `flag_conversation_for_owner(uuid, text)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `clear_conversation_owner_flag(uuid)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `set_conversation_muted(uuid, boolean)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `delete_my_conversation_side(uuid)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `block_chat_customer(uuid, uuid, boolean, text)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `block_chat_venue(uuid, boolean, text)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `report_chat(uuid, text, uuid)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `get_my_chat_conversations()` | sql | STABLE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `list_venue_chat_eligible_customers(uuid)` | plpgsql | STABLE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `admin_list_chat_reports(text)` | plpgsql | STABLE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `admin_resolve_chat_report(uuid, text)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `export_my_data()` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `anonymize_my_account()` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon | authenticated |
| `enqueue_chat_email_fallbacks(timestamptz)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon, authenticated | service_role |
| `purge_expired_chat_data(timestamptz)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon, authenticated | service_role |
| `claim_push_notifications(integer)` | plpgsql | VOLATILE | yes | `public, pg_temp` | PUBLIC, anon, authenticated | service_role |

*(Total: 31 `CREATE OR REPLACE FUNCTION` statements: 5 internal helpers, 2 public metadata RPCs, 21 authenticated-only RPCs, 3 `service_role`/cron functions.)*

### Mechanical Checks
- `SET search_path = public, pg_temp`: **31 / 31** functions.
- Explicit `REVOKE EXECUTE` on every function: **31 / 31** functions.
- Zero `anon` access to any conversation, message, block, report, or write RPC.
- Table-level grants: `conversations`, `messages`, `chat_blocks`, `chat_reports`, `chat_user_venue_prefs` all have `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, `REVOKE ALL FROM PUBLIC, anon`, `REVOKE INSERT, UPDATE, DELETE FROM authenticated`, `GRANT SELECT TO authenticated`.
- Role enforcement:
  - `block_chat_customer`, `clear_conversation_owner_flag`, and mode/hours/auto-reply in `save_chat_settings`: strictly `is_venue_owner(venue_id)` (no aal2, reversible).
  - `send_chat_message` (venue side), `venue_start_conversation`, `update_conversation_status`, `assign_conversation`, `flag_conversation_for_owner`, `list_venue_chat_eligible_customers`, quick replies in `save_chat_settings`: `is_venue_editor(venue_id)` (`owner` + `staff`).
  - `viewer`: strictly read-only (`42501` on all write RPCs; `mark_conversation_read` no-ops without mutating shared read state).
  - `admin_list_chat_reports`, `admin_resolve_chat_report`, and admin RLS on reported threads: strictly `is_platform_admin()` (`is_admin AND aal2`).

---

## DROPS List

- **Tables dropped:** none (0).
- **Functions dropped:** none (0).
- **Idempotent constraint/trigger/policy drops (all recreated immediately in the same migration):**
  - `ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS chk_profiles_chat_display_name`
  - `DROP TRIGGER IF EXISTS trg_touch_conversations_updated_at ON public.conversations`
  - `DROP TRIGGER IF EXISTS trg_touch_chat_user_venue_prefs_updated_at ON public.chat_user_venue_prefs`
  - `DROP POLICY IF EXISTS conversations_select_customer ON public.conversations`
  - `DROP POLICY IF EXISTS conversations_select_venue_member ON public.conversations`
  - `DROP POLICY IF EXISTS conversations_select_admin_reported ON public.conversations`
  - `DROP POLICY IF EXISTS messages_select_customer ON public.messages`
  - `DROP POLICY IF EXISTS messages_select_venue_member ON public.messages`
  - `DROP POLICY IF EXISTS messages_select_admin_reported ON public.messages`
  - `DROP POLICY IF EXISTS chat_blocks_select_customer ON public.chat_blocks`
  - `DROP POLICY IF EXISTS chat_blocks_select_venue_member ON public.chat_blocks`
  - `DROP POLICY IF EXISTS chat_reports_select_own_or_admin ON public.chat_reports`
  - `DROP POLICY IF EXISTS chat_user_venue_prefs_select_own ON public.chat_user_venue_prefs`
