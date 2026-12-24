# Migration 0041 (P22 Optional Modules per Sector + Venue Emblem) — Per-Function Diff + Mechanical Audit

Source: `supabase/migrations/202612270041_p22_modules_per_sector.sql`.
Strictly additive migration: `0001`–`0040` untouched, **0 functions dropped**, **0 tables dropped**, **0 columns dropped**, **0 function signatures changed**, **0 RLS weakenings**.

---

## Redefined Functions (5)

| Function | Previous Version | What Changes |
|---|---|---|
| `live_push_allowed(text, timestamptz, timestamptz)` | `0034` (`202612220034_p07e_lite_spotlight_live.sql`, l. 225) | Adds `'today_deal'` alongside `'live', 'spotlight'` so a Vandaag-deal created during quiet hours (22:00–08:00) whose deferred slot is after `ends_at` is never pushed. |
| `render_post_notification(uuid, text, text, text, text, text)` | `0034` (`202612220034_p07e_lite_spotlight_live.sql`, l. 704) | Adds `WHEN 'today_deal'` (`'Vandaag-deal: '` / `'Today''s deal: '`) and `WHEN 'tip'` (`'Tip: '`) prefixes. All other types, payload shape, signature, volatility (`IMMUTABLE`), `search_path`, and grants unchanged. |
| `fanout_post_notifications()` | `0034` (`202612220034_p07e_lite_spotlight_live.sql`, l. 746) | Adds early return when `NOT coalesce(NEW.send_push, true)` (default `false` for `tip` posts), adds `'today_deal'` to `venue_shows_primeurs` guard, and guards `'today_deal'` / `'tip'` on `venue_module_enabled(...)`. All P10 limits (`1/venue/day`, `3/7 days`, quiet hours `22–08`, 18+, mute, global push switch, `post_stats`) unchanged. |
| `claim_push_notifications(integer)` | `0038` (`202612240038_p15_chat_v1.sql`, l. 2137) | Preserves every `0038` chat skip check (`already_read`, `muted`) and adds `'today_deal'` to `p.type IN ('spotlight', 'live', 'today_deal')` in the `post_ended` send-time skip check. Signature and `service_role`-only grant unchanged. |
| `venue_public_state(uuid)` | `0038` (`202612240038_p15_chat_v1.sql`, l. 2273) | Preserves every `0038` field (`chat`, `bg_mode`, `feature_image_*`, `spotlight`, `live_moments`, etc.); adds `venue.logo_url`, `modules`, `today_deal` (`NULL` when off), `week_deals` (`[]` when off or `< 2` active offers, sorted by earliest `coalesce(ends_at, valid_until)`), and `tips` (`[]` when off). |

Intentionally **NOT** redefined: `create_post` (0029 — still accepts only `'update'`, `'offer'`, `'primeur'`, preventing bypass of `save_today_deal` / `save_tip_post`), `delete_post` (0002), `my_venues` (0025 — `venues.logo_url` already enriched in `src/lib/myVenues.ts`), `venues.features` (0036 `text[]` for Over ons amenities).

---

### 1. Diff: `live_push_allowed`

```diff
--- 0034/live_push_allowed.sql
+++ 0041/live_push_allowed.sql
@@ -9,7 +9,7 @@ STABLE
 SET search_path = public, pg_temp
 AS $$
   SELECT CASE
-    WHEN p_type NOT IN ('live', 'spotlight') OR p_ends_at IS NULL THEN true
+    WHEN p_type NOT IN ('live', 'spotlight', 'today_deal') OR p_ends_at IS NULL THEN true
     ELSE public.next_push_slot(p_sent_at) < p_ends_at
   END;
 $$;
```

### 2. Diff: `render_post_notification`

```diff
--- 0034/render_post_notification.sql
+++ 0041/render_post_notification.sql
@@ -20,6 +20,8 @@ BEGIN
     WHEN 'primeur' THEN CASE WHEN v_en THEN 'First look: ' ELSE 'Primeur: ' END
     WHEN 'spotlight' THEN CASE WHEN v_en THEN 'Spotlight: ' ELSE 'In de spotlight: ' END
     WHEN 'live' THEN 'Live: '
+    WHEN 'today_deal' THEN CASE WHEN v_en THEN 'Today''s deal: ' ELSE 'Vandaag-deal: ' END
+    WHEN 'tip' THEN CASE WHEN v_en THEN 'Tip: ' ELSE 'Tip: ' END
     ELSE CASE WHEN v_en THEN 'News: ' ELSE 'Nieuws: ' END
   END;
   v_body := v_prefix || v_title;
```

### 3. Diff: `fanout_post_notifications`

```diff
--- 0034/fanout_post_notifications.sql
+++ 0041/fanout_post_notifications.sql
@@ -18,14 +18,26 @@ BEGIN
   IF NEW.is_sample THEN
     RETURN NEW;
   END IF;
+
+  IF NOT coalesce(NEW.send_push, true) THEN
+    RETURN NEW;
+  END IF;
 
   SELECT * INTO v_venue FROM public.venues WHERE id = NEW.venue_id;
   IF NOT FOUND OR v_venue.status <> 'published' OR v_venue.is_demo THEN
     RETURN NEW;
   END IF;
 
-  -- Sobere zaken (of een Look zonder primeurs) tonen acties/primeurs/spotlight/live niet: dan ook geen melding.
-  IF NEW.type IN ('offer', 'primeur', 'spotlight', 'live') AND NOT public.venue_shows_primeurs(NEW.venue_id) THEN
+  -- Sobere zaken (of een Look zonder primeurs) tonen acties/primeurs/spotlight/live/today_deal niet: dan ook geen melding.
+  IF NEW.type IN ('offer', 'primeur', 'spotlight', 'live', 'today_deal') AND NOT public.venue_shows_primeurs(NEW.venue_id) THEN
+    RETURN NEW;
+  END IF;
+
+  -- Uitgeschakelde modules sturen geen meldingen.
+  IF NEW.type = 'today_deal' AND NOT public.venue_module_enabled(NEW.venue_id, 'today_deal') THEN
+    RETURN NEW;
+  END IF;
+  IF NEW.type = 'tip' AND NOT public.venue_module_enabled(NEW.venue_id, 'posts_tips') THEN
     RETURN NEW;
   END IF;
```

### 4. Diff: `claim_push_notifications`

```diff
--- 0038/claim_push_notifications.sql
+++ 0041/claim_push_notifications.sql
@@ -33,7 +33,7 @@ BEGIN
              AND EXISTS (
                SELECT 1 FROM public.posts p
                WHERE p.id = (n.payload ->> 'post_id')::uuid
-                 AND p.type IN ('spotlight', 'live')
+                 AND p.type IN ('spotlight', 'live', 'today_deal')
                  AND (p.stopped_at IS NOT NULL OR (p.ends_at IS NOT NULL AND (p.ends_at <= now() OR n.send_after >= p.ends_at)))
              ) THEN 'post_ended'
@@ -69,7 +69,7 @@ BEGIN
         AND EXISTS (
           SELECT 1 FROM public.posts p
           WHERE p.id = (n.payload ->> 'post_id')::uuid
-            AND p.type IN ('spotlight', 'live')
+            AND p.type IN ('spotlight', 'live', 'today_deal')
             AND (p.stopped_at IS NOT NULL OR (p.ends_at IS NOT NULL AND (p.ends_at <= now() OR n.send_after >= p.ends_at)))
         ))
```

### 5. Diff: `venue_public_state`

```diff
--- 0038/venue_public_state.sql
+++ 0041/venue_public_state.sql
@@ -20,12 +20,20 @@ DECLARE
   v_shop_settings jsonb;
   v_ordering_settings jsonb;
   v_chat_public jsonb;
+  v_modules jsonb;
+  v_today_deal_enabled boolean := false;
+  v_week_deals_enabled boolean := false;
+  v_posts_tips_enabled boolean := false;
   v_checkin jsonb;
   v_hours jsonb;
   v_closures jsonb;
   v_windows jsonb;
   v_posts jsonb;
   v_spotlight jsonb := NULL;
   v_live_moments jsonb := '[]'::jsonb;
+  v_today_deal jsonb := NULL;
+  v_week_deals jsonb := '[]'::jsonb;
+  v_week_deals_count integer := 0;
+  v_tips jsonb := '[]'::jsonb;
@@ -91,6 +99,11 @@ BEGIN
   v_show_primeurs := coalesce((v_look.rules ->> 'show_primeurs')::boolean, true)
     AND coalesce(v_venue.tone, 'normal') <> 'sober';
 
+  v_modules := public.get_effective_venue_modules(p_venue_id);
+  v_today_deal_enabled := v_show_primeurs AND public.venue_module_enabled(p_venue_id, 'today_deal');
+  v_week_deals_enabled := v_show_primeurs AND public.venue_module_enabled(p_venue_id, 'week_deals');
+  v_posts_tips_enabled := public.venue_module_enabled(p_venue_id, 'posts_tips');
+
@@ -220,6 +233,64 @@ BEGIN
       AND lm.ends_at > now();
   END IF;
 
+  IF v_today_deal_enabled THEN
+    SELECT jsonb_build_object(...) INTO v_today_deal FROM public.posts td ...;
+  END IF;
+
+  IF v_week_deals_enabled THEN
+    SELECT count(*)::integer, coalesce(jsonb_agg(... ORDER BY coalesce(wd.ends_at, wd.valid_until) ASC NULLS LAST, wd.created_at DESC), '[]'::jsonb)
+    INTO v_week_deals_count, v_week_deals FROM public.posts wd WHERE ...;
+    IF v_week_deals_count < 2 THEN v_week_deals := '[]'::jsonb; END IF;
+  END IF;
+
+  IF v_posts_tips_enabled THEN
+    SELECT coalesce(jsonb_agg(... ORDER BY tp.created_at DESC), '[]'::jsonb) INTO v_tips FROM (...) tp;
+  END IF;
+
@@ -307,6 +378,7 @@ BEGIN
       'look_slug', v_effective_look,
       'accent_color', coalesce(v_venue.accent_color, '#FFCB21'),
+      'logo_url', v_venue.logo_url,
       'cover_url', v_venue.cover_url,
@@ -330,6 +402,12 @@ BEGIN
       'show_primeurs', v_show_primeurs,
       'starter_badge', coalesce((v_look.rules ->> 'starter_badge')::boolean, false)
     ),
+    'modules', jsonb_build_object(
+      'today_deal', v_today_deal_enabled,
+      'week_deals', v_week_deals_enabled,
+      'posts_tips', v_posts_tips_enabled,
+      'posts_tips_label', coalesce(v_modules ->> 'posts_tips_label', 'tip')
+    ),
     'host', v_host_json,
@@ -347,6 +425,9 @@ BEGIN
     'chat', v_chat_public,
     'posts', v_posts,
+    'today_deal', v_today_deal,
+    'week_deals', v_week_deals,
+    'tips', v_tips,
     'products', v_products,
```

---

## `posts` RLS Policy Comparison (Old vs New — Strictly Additive Restrictions)

### Old (`0034`)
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

### New (`0041`)
```sql
CREATE POLICY posts_select_published_venue ON public.posts
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.venues v
      WHERE v.id = posts.venue_id AND v.status = 'published'
    )
    AND (
      posts.type IN ('update', 'offer', 'primeur')
      OR (
        posts.type IN ('spotlight', 'live')
        AND posts.stopped_at IS NULL
        AND posts.ends_at > now()
      )
      OR (
        posts.type = 'today_deal'
        AND posts.stopped_at IS NULL
        AND posts.ends_at > now()
        AND public.venue_module_enabled(posts.venue_id, 'today_deal')
      )
      OR (
        posts.type = 'tip'
        AND posts.stopped_at IS NULL
        AND public.venue_module_enabled(posts.venue_id, 'posts_tips')
      )
    )
  );
```

- Helper function `public.venue_module_enabled(uuid, text)` is `SECURITY DEFINER`, returns `boolean` only, and is explicitly granted `EXECUTE` to `anon, authenticated` so the policy runs cleanly under both `anon` and `authenticated` roles.
- `update` / `offer` / `primeur` and `spotlight` / `live` visibility: **100% identical** to `0034`.
- `today_deal`: visible publicly **only** when venue is published, `today_deal` module is enabled (`AND venue_shows_primeurs`), `stopped_at IS NULL`, and `ends_at > now()`.
- `tip`: visible publicly **only** when venue is published, `posts_tips` module is enabled, and `stopped_at IS NULL`.
- `posts_select_staff` (`0002`): untouched (`public.is_venue_member(venue_id)`).

---

## Mechanical Audit — All Functions in 0041 (14)

| Function | Language | Volatility | SECURITY DEFINER | `search_path` | REVOKE EXECUTE FROM | GRANT EXECUTE TO |
|---|---|---|---|---|---|---|
| `default_modules_for_category(text)` | sql | IMMUTABLE | no | `public, pg_temp` | `PUBLIC` | `anon, authenticated` |
| `init_venue_sector_modules_trigger()` | plpgsql | VOLATILE | yes | `public, pg_temp` | `PUBLIC, anon, authenticated` | — |
| `get_effective_venue_modules(uuid)` | plpgsql | STABLE | yes | `public, pg_temp` | `PUBLIC` | `anon, authenticated` |
| `venue_module_enabled(uuid, text)` | plpgsql | STABLE | yes | `public, pg_temp` | `PUBLIC` | `anon, authenticated` (RLS helper) |
| `save_venue_modules(uuid, boolean, boolean, boolean, text)` | plpgsql | VOLATILE | yes | `public, pg_temp` | `PUBLIC, anon` | `authenticated` (owner-only) |
| `save_venue_emblem(uuid, text)` | plpgsql | VOLATILE | yes | `public, pg_temp` | `PUBLIC, anon` | `authenticated` (owner-only) |
| `save_today_deal(uuid, text, timestamptz, text, text, uuid)` | plpgsql | VOLATILE | yes | `public, pg_temp` | `PUBLIC, anon` | `authenticated` (editor) |
| `stop_today_deal(uuid, uuid)` | plpgsql | VOLATILE | yes | `public, pg_temp` | `PUBLIC, anon` | `authenticated` (editor) |
| `save_tip_post(uuid, text, text, text, text[], text, uuid, uuid, boolean, uuid)` | plpgsql | VOLATILE | yes | `public, pg_temp` | `PUBLIC, anon` | `authenticated` (editor) |
| `live_push_allowed(text, timestamptz, timestamptz)` | sql | STABLE | no | `public, pg_temp` | `PUBLIC, anon, authenticated` | — |
| `render_post_notification(uuid, text, text, text, text, text)` | plpgsql | IMMUTABLE | no | `public, pg_temp` | `PUBLIC, anon, authenticated` | — |
| `fanout_post_notifications()` | plpgsql | VOLATILE | yes | `public, pg_temp` | `PUBLIC, anon, authenticated` | — |
| `claim_push_notifications(integer)` | plpgsql | VOLATILE | yes | `public, pg_temp` | `PUBLIC, anon, authenticated` | `service_role` |
| `venue_public_state(uuid)` | plpgsql | STABLE | yes | `public, pg_temp` | `PUBLIC` | `anon, authenticated` |

### Audit Checklist
- `SET search_path = public, pg_temp` on all 14 functions: **yes**.
- Explicit `REVOKE EXECUTE` on all 14 functions: **yes**.
- RLS policy helper (`venue_module_enabled`) granted to `anon, authenticated` (boolean only, `SECURITY DEFINER`): **yes**.
- Owner-only write RPCs (`save_venue_modules`, `save_venue_emblem`): enforce `auth.uid() IS NOT NULL` AND `is_venue_owner(p_venue_id) OR is_platform_admin()` (staff & viewer rejected): **yes**.
- Editor write RPCs (`save_today_deal`, `stop_today_deal`, `save_tip_post`): enforce `auth.uid() IS NOT NULL` AND `is_venue_editor(p_venue_id)` (viewer, other venues, customers, anon rejected): **yes**.
- Queue RPC (`claim_push_notifications`): `service_role` only: **yes**.
- `create_post` bypass refused: `0029` already restricts `p_type IN ('update', 'offer', 'primeur')` — `'today_deal'` and `'tip'` rejected with `22023`: **yes**.
- Storage RLS on `venue-media`: unchanged (`0011`/`0028`/`0029` — editor write, published-only public read); raw SVG never uploaded (rasterized client-side to PNG/WebP).

---

## DROPS List (Complete)

- **Functions dropped:** `NONE (0)`
- **Tables dropped:** `NONE (0)`
- **Columns dropped:** `NONE (0)`
- **Triggers dropped (immediately recreated):**
  - `DROP TRIGGER IF EXISTS trg_venues_init_sector_modules ON public.venues` → immediately recreated (idempotent).
- **Constraints dropped (immediately recreated):**
  - `posts` type check constraint (via dynamic `pg_constraint` loop) → immediately recreated as `posts_type_check CHECK (type IN ('update', 'offer', 'primeur', 'spotlight', 'live', 'today_deal', 'tip'))`.
  - `DROP CONSTRAINT IF EXISTS posts_today_deal_fields_check` → immediately recreated (idempotent).
  - `DROP CONSTRAINT IF EXISTS posts_tip_fields_check` → immediately recreated (idempotent).
- **Policies dropped (immediately recreated tighter / idempotent):**
  - `DROP POLICY IF EXISTS posts_select_published_venue ON public.posts` → immediately recreated with additive `today_deal` and `tip` module gates.

---

## Deploy Order

1. **Database migration first** (Matei runs manually): `npx supabase db push --remote` (applies `202612270041_p22_modules_per_sector.sql` cleanly; backwards-compatible with existing frontend).
2. **Frontend / Worker deploy second**: `git push origin main` (deploys updated Studio + Hub UI consuming `venue_settings.modules`, `save_venue_modules`, `save_venue_emblem`, `save_today_deal`, `stop_today_deal`, `save_tip_post`, and `posts.meta`).
