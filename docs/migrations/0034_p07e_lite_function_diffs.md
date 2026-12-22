# Migration 0034 (P07e-lite Spotlight + Live moment) — Per-Function Diff + Mechanical Audit

Source: `supabase/migrations/202612220034_p07e_lite_spotlight_live.sql`.
Strictly additive migration: `0001`–`0033` untouched, **0 functions dropped**, **0 function signatures changed**, **0 RLS weakenings**.

---

## Redefined Functions (4)

| Function | Previous Version | What Changes |
|---|---|---|
| `render_post_notification(uuid, text, text, text, text, text)` | `0032` (`202612180032_p10_push_reach_digest.sql`, l. 187) | Adds `WHEN 'spotlight'` (`'In de spotlight: '` / `'Spotlight: '`) and `WHEN 'live'` (`'Live: '`) prefixes. All other types, payload shape, signature, volatility (`IMMUTABLE`), `search_path`, and grants unchanged. |
| `fanout_post_notifications()` | `0032` (`202612180032_p10_push_reach_digest.sql`, l. 229) | Adds `'spotlight', 'live'` to the `venue_shows_primeurs(NEW.venue_id)` sober-venue guard, and adds `v_push_timing_ok := public.live_push_allowed(NEW.type, now(), NEW.ends_at)` so a live moment (or spotlight) whose push would be deferred past `ends_at` still creates inbox items (`recipients`) but enqueues 0 pushes (`push_queued = 0`). All P10 limits (`1/venue/day`, `3/7 days`, quiet hours `22–08`, 18+, per-venue mute, global push switch, `post_stats`) unchanged. |
| `claim_push_notifications(integer)` | `0032` (`202612180032_p10_push_reach_digest.sql`, l. 610) | Adds send-time skip check (`error = 'post_ended'`) if a queued `post.published` push references a `spotlight` or `live` post that was stopped (`stopped_at IS NOT NULL`) or expired / deferred past `ends_at` (`ends_at <= now() OR send_after >= ends_at`). Signature, `service_role`-only grant, and all other checks unchanged. |
| `venue_public_state(uuid)` | `0030` (`202612180030_fix1_closures_tagline_slots.sql`, l. 3176) | Scopes `posts` array to `type IN ('update', 'offer', 'primeur')` and populates `spotlight` (active spotlight + public `going_count` + caller's own `user_going`, zero identities) and `live_moments` (active live moments) when `v_show_primeurs` is true. Signature and all other keys unchanged. |

Intentionally **NOT** redefined: `create_post` (0029 — still accepts only `'update'`, `'offer'`, `'primeur'`, preventing bypass of `save_spotlight`/`start_live_moment` validation and `is_venue_editor`), `delete_post` (0002), `next_push_slot` (0032), `record_post_open` (0032), `record_post_views` (0032), `complete_push_notification` (0032), `enqueue_weekly_digests` (0032).

---

### 1. Diff: `render_post_notification`

```diff
--- 0032/render_post_notification.sql
+++ 0034/render_post_notification.sql
@@ -18,6 +18,8 @@ BEGIN
   v_prefix := CASE p_type
     WHEN 'offer' THEN CASE WHEN v_en THEN 'New offer: ' ELSE 'Nieuwe actie: ' END
     WHEN 'primeur' THEN CASE WHEN v_en THEN 'First look: ' ELSE 'Primeur: ' END
+    WHEN 'spotlight' THEN CASE WHEN v_en THEN 'Spotlight: ' ELSE 'In de spotlight: ' END
+    WHEN 'live' THEN 'Live: '
     ELSE CASE WHEN v_en THEN 'News: ' ELSE 'Nieuws: ' END
   END;
   v_body := v_prefix || v_title;
```

### 2. Diff: `fanout_post_notifications`

```diff
--- 0032/fanout_post_notifications.sql
+++ 0034/fanout_post_notifications.sql
@@ -9,6 +9,7 @@ DECLARE
   v_slot timestamptz;
   v_adult boolean;
   v_venue_cap_ok boolean;
+  v_push_timing_ok boolean;
   v_recipients integer := 0;
   v_pushes integer := 0;
   v_payload jsonb;
@@ -23,8 +24,8 @@ BEGIN
     RETURN NEW;
   END IF;
 
-  -- Sobere zaken (of een Look zonder primeurs) tonen acties/primeurs niet: dan ook geen melding.
-  IF NEW.type IN ('offer', 'primeur') AND NOT public.venue_shows_primeurs(NEW.venue_id) THEN
+  -- Sobere zaken (of een Look zonder primeurs) tonen acties/primeurs/spotlight/live niet: dan ook geen melding.
+  IF NEW.type IN ('offer', 'primeur', 'spotlight', 'live') AND NOT public.venue_shows_primeurs(NEW.venue_id) THEN
     RETURN NEW;
   END IF;
 
@@ -36,6 +37,8 @@ BEGIN
 
   v_slot := public.next_push_slot(now());
   v_adult := public.venue_is_adult_only(NEW.venue_id);
+  -- Een live moment (of spotlight) waarvan de push voorbij ends_at uitgesteld zou worden, wordt nooit gepusht.
+  v_push_timing_ok := public.live_push_allowed(NEW.type, now(), NEW.ends_at);
   -- Plafond per zaak: max 3 posts met push per rollende 7 dagen (§16.3).
   v_venue_cap_ok := (
     SELECT count(*) FROM public.post_stats s
@@ -64,7 +67,7 @@ BEGIN
     v_recipients := v_recipients + 1;
 
     -- Push alleen als alles toestaat.
-    IF r.has_sub AND r.global_push AND v_venue_cap_ok
+    IF r.has_sub AND r.global_push AND v_venue_cap_ok AND v_push_timing_ok
        AND (NOT v_adult OR public.profile_is_confirmed_adult(r.customer_id))
        -- max 1 push per zaak per klant per (Brusselse) verzenddag
        AND NOT EXISTS (
```

### 3. Diff: `claim_push_notifications`

```diff
--- 0032/claim_push_notifications.sql
+++ 0034/claim_push_notifications.sql
@@ -23,12 +23,19 @@ BEGIN
   SET status = 'failed', error = coalesce(n.error, 'max_attempts'), locked_at = NULL
   WHERE n.channel = 'push' AND n.status = 'sending' AND n.locked_at < now() - interval '10 minutes' AND n.attempts >= 5;
 
-  -- Op het verzendmoment opnieuw nakijken: zaak stil gezet / niet meer gevolgd, push uit, post weg, geen toestel.
+  -- Op het verzendmoment opnieuw nakijken: zaak stil gezet / niet meer gevolgd, push uit, post weg of afgelopen, geen toestel.
   UPDATE public.notifications n
   SET status = 'skipped', locked_at = NULL,
       error = CASE
         WHEN n.template = 'post.published'
              AND NOT EXISTS (SELECT 1 FROM public.posts p WHERE p.id = (n.payload ->> 'post_id')::uuid) THEN 'post_deleted'
+        WHEN n.template = 'post.published'
+             AND EXISTS (
+               SELECT 1 FROM public.posts p
+               WHERE p.id = (n.payload ->> 'post_id')::uuid
+                 AND p.type IN ('spotlight', 'live')
+                 AND (p.stopped_at IS NOT NULL OR (p.ends_at IS NOT NULL AND (p.ends_at <= now() OR n.send_after >= p.ends_at)))
+             ) THEN 'post_ended'
         WHEN NOT coalesce((SELECT pr.push_enabled FROM public.profiles pr WHERE pr.id = n.recipient_user_id), false) THEN 'push_off'
         WHEN n.template = 'post.published'
              AND NOT EXISTS (
@@ -41,6 +48,13 @@ BEGIN
     AND (
       (n.template = 'post.published'
         AND NOT EXISTS (SELECT 1 FROM public.posts p WHERE p.id = (n.payload ->> 'post_id')::uuid))
+      OR (n.template = 'post.published'
+        AND EXISTS (
+          SELECT 1 FROM public.posts p
+          WHERE p.id = (n.payload ->> 'post_id')::uuid
+            AND p.type IN ('spotlight', 'live')
+            AND (p.stopped_at IS NOT NULL OR (p.ends_at IS NOT NULL AND (p.ends_at <= now() OR n.send_after >= p.ends_at)))
+        ))
       OR NOT coalesce((SELECT pr.push_enabled FROM public.profiles pr WHERE pr.id = n.recipient_user_id), false)
       OR (n.template = 'post.published'
         AND NOT EXISTS (
```

### 4. Diff: `venue_public_state`

```diff
--- 0030/venue_public_state.sql
+++ 0034/venue_public_state.sql
@@ -22,6 +22,8 @@ DECLARE
   v_closures jsonb;
   v_windows jsonb;
   v_posts jsonb;
+  v_spotlight jsonb := NULL;
+  v_live_moments jsonb := '[]'::jsonb;
   v_products jsonb;
   v_bundles jsonb;
   v_services jsonb;
@@ -160,11 +162,59 @@ BEGIN
   FROM (
     SELECT * FROM public.posts
     WHERE venue_id = p_venue_id
+      AND type IN ('update', 'offer', 'primeur')
       AND (v_show_primeurs OR type NOT IN ('offer', 'primeur'))
     ORDER BY created_at DESC
     LIMIT 12
   ) p;
 
+  IF v_show_primeurs THEN
+    SELECT jsonb_build_object(
+      'id', sp.id, 'title', sp.title, 'name', sp.title, 'body', sp.body,
+      'image_url', sp.image_url, 'starts_at', sp.starts_at, 'ends_at', sp.ends_at,
+      'time', to_char(sp.starts_at AT TIME ZONE 'Europe/Brussels', 'HH24:MI'),
+      'links', sp.links,
+      'going_count', (SELECT count(*)::integer FROM public.spotlight_attendance sa WHERE sa.post_id = sp.id),
+      'user_going', CASE WHEN auth.uid() IS NULL THEN false
+        ELSE EXISTS (SELECT 1 FROM public.spotlight_attendance sa WHERE sa.post_id = sp.id AND sa.user_id = auth.uid())
+      END,
+      'created_at', sp.created_at
+    )
+    INTO v_spotlight
+    FROM public.posts sp
+    WHERE sp.venue_id = p_venue_id AND sp.type = 'spotlight'
+      AND sp.stopped_at IS NULL AND sp.ends_at > now()
+    ORDER BY sp.created_at DESC LIMIT 1;
+
+    SELECT coalesce(jsonb_agg(
+      jsonb_build_object(
+        'id', lm.id, 'title', lm.title, 'text', lm.title, 'body', lm.body,
+        'image_url', lm.image_url, 'starts_at', lm.starts_at,
+        'ends_at', lm.ends_at, 'until', lm.ends_at, 'created_at', lm.created_at
+      ) ORDER BY lm.created_at DESC
+    ), '[]'::jsonb)
+    INTO v_live_moments
+    FROM public.posts lm
+    WHERE lm.venue_id = p_venue_id AND lm.type = 'live'
+      AND lm.stopped_at IS NULL AND lm.ends_at > now();
+  END IF;
...
-    'spotlight', NULL,
+    'spotlight', v_spotlight,
     'promos', '[]'::jsonb,
-    'live_moments', '[]'::jsonb,
+    'live_moments', v_live_moments,
```

---

## `posts` RLS Policy Comparison (Old vs New — Strictly Adding Restrictions)

### Old (`0002`, `202612040002_fundament_rls_and_rpcs.sql` l. 163–170)
```sql
CREATE POLICY posts_select_published_venue ON public.posts
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.venues v
      WHERE v.id = posts.venue_id AND v.status = 'published'
    )
  );
```

### New (`0034`)
```sql
CREATE POLICY posts_select_published_venue ON public.posts
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.venues v
      WHERE v.id = posts.venue_id AND v.status = 'published'
    )
    AND (
      posts.type NOT IN ('spotlight', 'live')
      OR (posts.stopped_at IS NULL AND posts.ends_at > now())
    )
  );
```

- `update` / `offer` / `primeur` of published venues: **identical** visibility to `0002`.
- Draft / suspended venues: **invisible** to public (first `EXISTS` fails).
- Active `spotlight` / `live` of published venues (`stopped_at IS NULL AND ends_at > now()`): visible to public.
- Expired or stopped `spotlight` / `live`: **invisible** to public, **visible** to venue members via unchanged `posts_select_staff` (`USING (public.is_venue_member(venue_id))`) together with their `post_stats`.

---

## Mechanical Audit — All Functions in 0034 (13)

| Function | Language | Volatility | SECURITY DEFINER | `search_path` | REVOKE EXECUTE FROM | GRANT EXECUTE TO |
|---|---|---|---|---|---|---|
| `validate_spotlight_links(jsonb)` | plpgsql | IMMUTABLE | no | `public, pg_temp` | `PUBLIC, anon, authenticated` | — |
| `live_push_allowed(text, timestamptz, timestamptz)` | sql | STABLE | no | `public, pg_temp` | `PUBLIC, anon, authenticated` | — |
| `render_post_notification(uuid, text, text, text, text, text)` | plpgsql | IMMUTABLE | no | `public, pg_temp` | `PUBLIC, anon, authenticated` | — |
| `fanout_post_notifications()` | plpgsql | VOLATILE | yes | `public, pg_temp` | `PUBLIC, anon, authenticated` | — |
| `claim_push_notifications(integer)` | plpgsql | VOLATILE | yes | `public, pg_temp` | `PUBLIC, anon, authenticated` | `service_role` |
| `save_spotlight(uuid, text, timestamptz, timestamptz, text, text, jsonb, uuid)` | plpgsql | VOLATILE | yes | `public, pg_temp` | `PUBLIC, anon` | `authenticated` |
| `stop_spotlight(uuid, uuid)` | plpgsql | VOLATILE | yes | `public, pg_temp` | `PUBLIC, anon` | `authenticated` |
| `start_live_moment(uuid, text, integer, text)` | plpgsql | VOLATILE | yes | `public, pg_temp` | `PUBLIC, anon` | `authenticated` |
| `stop_live_moment(uuid, uuid)` | plpgsql | VOLATILE | yes | `public, pg_temp` | `PUBLIC, anon` | `authenticated` |
| `toggle_spotlight_attendance(uuid)` | plpgsql | VOLATILE | yes | `public, pg_temp` | `PUBLIC, anon` | `authenticated` |
| `list_spotlight_attendees(uuid)` | plpgsql | STABLE | yes | `public, pg_temp` | `PUBLIC, anon` | `authenticated` |
| `get_spotlight_attendance_summary(uuid)` | plpgsql | STABLE | yes | `public, pg_temp` | `PUBLIC` | `anon, authenticated` |
| `venue_public_state(uuid)` | plpgsql | STABLE | yes | `public, pg_temp` | `PUBLIC` | `anon, authenticated` |

### Audit Checklist
- `SET search_path = public, pg_temp` on all 13 functions: **yes**.
- Explicit `REVOKE EXECUTE` on all 13 functions: **yes**.
- Internal helpers (`validate_spotlight_links`, `live_push_allowed`, `render_post_notification`, `fanout_post_notifications`): revoked from `PUBLIC, anon, authenticated`, 0 grants.
- Queue RPC (`claim_push_notifications`): `service_role` only.
- Owner write RPCs (`save_spotlight`, `stop_spotlight`, `start_live_moment`, `stop_live_moment`): `authenticated` only, enforce `auth.uid() IS NOT NULL` AND `public.is_venue_editor(p_venue_id)`.
- Attendance write/member RPCs (`toggle_spotlight_attendance`, `list_spotlight_attendees`): `authenticated` only; `list_spotlight_attendees` enforces `public.is_venue_member(v_venue_id)`.
- Public read RPCs (`get_spotlight_attendance_summary`, `venue_public_state`): expose aggregate count + caller's own boolean only, never attendee identities.
- `spotlight_attendance`: `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`, SELECT policies strictly `user_id = auth.uid()` and `is_venue_member(venue_id)`, zero anon policies, zero direct write policies.

---

## DROPS List (Complete)

- **Functions dropped:** `NONE (0)`
- **Tables dropped:** `NONE (0)`
- **Columns dropped:** `NONE (0)`
- **Constraints dropped (immediately recreated):**
  - `posts` type check constraint (via dynamic `pg_constraint` loop) → immediately recreated as `posts_type_check CHECK (type IN ('update', 'offer', 'primeur', 'spotlight', 'live'))`.
  - `DROP CONSTRAINT IF EXISTS posts_spotlight_fields_check` → immediately recreated (idempotent).
  - `DROP CONSTRAINT IF EXISTS posts_live_fields_check` → immediately recreated (idempotent).
- **Policies dropped (immediately recreated tighter / idempotent):**
  - `DROP POLICY IF EXISTS posts_select_published_venue ON public.posts` → immediately recreated with stricter restriction for `spotlight`/`live`.
  - `DROP POLICY IF EXISTS spotlight_attendance_select_own ON public.spotlight_attendance` → immediately recreated (idempotent).
  - `DROP POLICY IF EXISTS spotlight_attendance_select_venue_member ON public.spotlight_attendance` → immediately recreated (idempotent).
