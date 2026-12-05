-- Phase 03d — Bedrading: venue_events, emit_venue_event(), venue_live (W17), venue_public_state()
-- Strictly additive migration (never edits 0001–0014).

-- ---------------------------------------------------------------------------
-- 1. venue_events table (append-only event log per venue; nobody updates or deletes)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.venue_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  entity text NOT NULL CHECK (
    entity IN (
      'spotlight', 'artist', 'promo', 'product', 'live', 'portal', 'reel',
      'crowd', 'popup', 'gig', 'rsvp', 'page', 'hours', 'look', 'ordering',
      'chat', 'order', 'booking', 'checkin', 'stamp', 'membership', 'invite',
      'memento', 'notification'
    )
  ),
  entity_id text NULL,
  action text NOT NULL CHECK (char_length(btrim(action)) BETWEEN 1 AND 64),
  by_user uuid NULL,
  at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_venue_events_venue_at
  ON public.venue_events (venue_id, at DESC);
CREATE INDEX IF NOT EXISTS idx_venue_events_venue_entity_at
  ON public.venue_events (venue_id, entity, at DESC);

ALTER TABLE public.venue_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_events FORCE ROW LEVEL SECURITY;

-- RLS: venue staff (or platform admin) read their venue; nobody updates or deletes.
DROP POLICY IF EXISTS venue_events_select_staff ON public.venue_events;
CREATE POLICY venue_events_select_staff
  ON public.venue_events
  FOR SELECT
  TO authenticated
  USING (
    public.is_venue_member(venue_id)
    OR public.is_platform_admin()
  );

REVOKE INSERT, UPDATE, DELETE ON public.venue_events FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. venue_live table (crowd meter + bubble — powers W17 demo wire & §16.7.1)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.venue_live (
  venue_id uuid PRIMARY KEY REFERENCES public.venues(id) ON DELETE CASCADE,
  crowd_level smallint NOT NULL DEFAULT 1 CHECK (crowd_level BETWEEN 0 AND 3),
  bubble text NOT NULL DEFAULT '' CHECK (char_length(bubble) <= 140),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_touch_venue_live_updated_at ON public.venue_live;
CREATE TRIGGER trg_touch_venue_live_updated_at
  BEFORE UPDATE ON public.venue_live
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.venue_live ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_live FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS venue_live_select ON public.venue_live;
CREATE POLICY venue_live_select
  ON public.venue_live
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.venues v
      WHERE v.id = venue_id
        AND (v.status = 'published' OR public.is_venue_member(v.id))
    )
  );

-- Seed default venue_live rows for existing venues
INSERT INTO public.venue_live (venue_id, crowd_level, bubble)
SELECT id, 1, ''
FROM public.venues
ON CONFLICT (venue_id) DO NOTHING;

-- Add venue_events and venue_live to supabase_realtime publication
DO $$
DECLARE
  v_tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_tbl IN ARRAY ARRAY['venue_events', 'venue_live'] LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
      END IF;
    END LOOP;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. emit_venue_event(venue_id, entity, entity_id, action)
--    Inserts append-only row into venue_events and broadcasts on Realtime channel venue:{venue_id}.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.emit_venue_event(
  p_venue_id uuid,
  p_entity text,
  p_entity_id text,
  p_action text
)
RETURNS public.venue_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.venue_events;
  v_payload jsonb;
  v_channel text;
BEGIN
  INSERT INTO public.venue_events (venue_id, entity, entity_id, action, by_user, at)
  VALUES (
    p_venue_id,
    lower(btrim(p_entity)),
    nullif(btrim(coalesce(p_entity_id, '')), ''),
    lower(btrim(p_action)),
    auth.uid(),
    now()
  )
  RETURNING * INTO v_row;

  v_channel := 'venue:' || p_venue_id::text;
  v_payload := jsonb_build_object(
    'event_id', v_row.id,
    'venue_id', v_row.venue_id,
    'entity', v_row.entity,
    'id', v_row.entity_id,
    'action', v_row.action,
    'at', v_row.at
  );

  -- Send Supabase Realtime broadcast on channel venue:{venue_id} when realtime.send is installed
  IF to_regprocedure('realtime.send(jsonb,text,text,boolean)') IS NOT NULL THEN
    BEGIN
      PERFORM realtime.send(v_payload, 'venue_event', v_channel, false);
    EXCEPTION WHEN OTHERS THEN
      -- Never fail the domain transaction if realtime broadcast helper is unavailable
      NULL;
    END;
  END IF;

  -- Also emit Postgres NOTIFY for local/worker listeners
  PERFORM pg_notify('primo_venue_events', v_payload::text);

  RETURN v_row;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. set_crowd(venue_id, level, bubble) RPC — powers W17 end-to-end
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_crowd(
  p_venue_id uuid,
  p_level integer,
  p_bubble text DEFAULT NULL
)
RETURNS public.venue_live
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.venue_live;
  v_bubble text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_venue_member(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_level IS NULL OR p_level < 0 OR p_level > 3 THEN
    RAISE EXCEPTION 'crowd_level must be between 0 and 3' USING ERRCODE = '22023';
  END IF;

  v_bubble := left(btrim(coalesce(p_bubble, '')), 140);

  INSERT INTO public.venue_live (venue_id, crowd_level, bubble)
  VALUES (p_venue_id, p_level::smallint, v_bubble)
  ON CONFLICT (venue_id) DO UPDATE
    SET crowd_level = EXCLUDED.crowd_level,
        bubble = CASE WHEN p_bubble IS NOT NULL THEN EXCLUDED.bubble ELSE public.venue_live.bubble END,
        updated_at = now()
  RETURNING * INTO v_row;

  PERFORM public.emit_venue_event(p_venue_id, 'crowd', p_venue_id::text, 'updated');

  PERFORM public.write_audit_log(
    p_venue_id,
    'set_crowd',
    'venue_live',
    p_venue_id::text,
    jsonb_build_object('crowd_level', v_row.crowd_level, 'bubble', v_row.bubble)
  );

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_crowd(uuid, integer, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Automatic same-transaction venue_events emission on built domain tables
--    Ensures every existing write RPC emits a venue_events row inside the same tx.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_emit_venue_event_generic()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_entity text := TG_ARGV[0];
  v_rec record;
  v_venue_id uuid;
  v_entity_id text;
  v_action text;
BEGIN
  v_rec := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  v_venue_id := v_rec.venue_id;
  v_entity_id := coalesce(to_jsonb(v_rec) ->> 'id', v_venue_id::text);
  v_action := CASE TG_OP
    WHEN 'INSERT' THEN 'created'
    WHEN 'UPDATE' THEN 'updated'
    ELSE 'deleted'
  END;

  IF v_venue_id IS NOT NULL THEN
    PERFORM public.emit_venue_event(v_venue_id, v_entity, v_entity_id, v_action);
  END IF;
  RETURN v_rec;
END;
$$;

DROP TRIGGER IF EXISTS trg_venue_event_bookings ON public.bookings;
CREATE TRIGGER trg_venue_event_bookings
  AFTER INSERT OR UPDATE OR DELETE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.trg_emit_venue_event_generic('booking');

DROP TRIGGER IF EXISTS trg_venue_event_orders ON public.orders;
CREATE TRIGGER trg_venue_event_orders
  AFTER INSERT OR UPDATE OR DELETE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.trg_emit_venue_event_generic('order');

DROP TRIGGER IF EXISTS trg_venue_event_products ON public.products;
CREATE TRIGGER trg_venue_event_products
  AFTER INSERT OR UPDATE OR DELETE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.trg_emit_venue_event_generic('product');

DROP TRIGGER IF EXISTS trg_venue_event_venue_settings ON public.venue_settings;
CREATE TRIGGER trg_venue_event_venue_settings
  AFTER INSERT OR UPDATE ON public.venue_settings
  FOR EACH ROW EXECUTE FUNCTION public.trg_emit_venue_event_generic('ordering');

DROP TRIGGER IF EXISTS trg_venue_event_booking_windows ON public.venue_booking_windows;
CREATE TRIGGER trg_venue_event_booking_windows
  AFTER INSERT OR UPDATE OR DELETE ON public.venue_booking_windows
  FOR EACH ROW EXECUTE FUNCTION public.trg_emit_venue_event_generic('ordering');

DROP TRIGGER IF EXISTS trg_venue_event_loyalty_cards ON public.loyalty_cards;
CREATE TRIGGER trg_venue_event_loyalty_cards
  AFTER INSERT OR UPDATE ON public.loyalty_cards
  FOR EACH ROW EXECUTE FUNCTION public.trg_emit_venue_event_generic('stamp');

DROP TRIGGER IF EXISTS trg_venue_event_opening_hours ON public.opening_hours;
CREATE TRIGGER trg_venue_event_opening_hours
  AFTER INSERT OR UPDATE OR DELETE ON public.opening_hours
  FOR EACH ROW EXECUTE FUNCTION public.trg_emit_venue_event_generic('hours');

DROP TRIGGER IF EXISTS trg_venue_event_posts ON public.posts;
CREATE TRIGGER trg_venue_event_posts
  AFTER INSERT OR UPDATE OR DELETE ON public.posts
  FOR EACH ROW EXECUTE FUNCTION public.trg_emit_venue_event_generic('portal');

-- ---------------------------------------------------------------------------
-- 6. Single-answer RPC venue_public_state(venue_id) (docs/WIRING.md §3)
--    Returns everything Nu & Over ons need in one consistent JSON response.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.venue_public_state(
  p_venue_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_venue public.venues;
  v_live public.venue_live;
  v_settings jsonb;
  v_checkin jsonb;
  v_hours jsonb;
  v_windows jsonb;
  v_posts jsonb;
  v_products jsonb;
  v_services jsonb;
  v_program jsonb;
  v_crowd_level integer;
  v_crowd_label text;
BEGIN
  SELECT * INTO v_venue
  FROM public.venues v
  WHERE v.id = p_venue_id
    AND (v.status = 'published' OR public.is_venue_member(v.id));

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_live
  FROM public.venue_live vl
  WHERE vl.venue_id = p_venue_id;

  v_crowd_level := coalesce(v_live.crowd_level, 1);
  v_crowd_label := CASE v_crowd_level
    WHEN 0 THEN 'Rustig'
    WHEN 1 THEN 'Gezellig'
    WHEN 2 THEN 'Druk'
    ELSE 'Vol'
  END;

  v_settings := public.get_effective_booking_settings(p_venue_id);

  SELECT coalesce(vs.checkin, '{"session_hours":3,"checkin_via_code_paused":false,"table_numbers_enabled":false}'::jsonb)
  INTO v_checkin
  FROM public.venue_settings vs
  WHERE vs.venue_id = p_venue_id;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object('weekday', oh.weekday, 'opens', oh.opens, 'closes', oh.closes)
    ORDER BY oh.weekday, oh.opens
  ), '[]'::jsonb)
  INTO v_hours
  FROM public.opening_hours oh
  WHERE oh.venue_id = p_venue_id;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', bw.id,
      'venue_id', bw.venue_id,
      'kind', bw.kind,
      'max_days_ahead', bw.max_days_ahead,
      'min_lead_minutes', bw.min_lead_minutes
    )
  ), '[]'::jsonb)
  INTO v_windows
  FROM public.venue_booking_windows bw
  WHERE bw.venue_id = p_venue_id;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', p.id,
      'type', p.type,
      'title', p.title,
      'body', p.body,
      'valid_until', p.valid_until,
      'is_sample', p.is_sample,
      'created_at', p.created_at
    )
    ORDER BY p.created_at DESC
  ), '[]'::jsonb)
  INTO v_posts
  FROM (
    SELECT * FROM public.posts
    WHERE venue_id = p_venue_id
    ORDER BY created_at DESC
    LIMIT 12
  ) p;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', pr.id,
      'name', pr.name,
      'description', pr.description,
      'category', pr.category,
      'base_price_cents', pr.base_price_cents,
      'allergens', pr.allergens,
      'age_restricted', pr.age_restricted,
      'active', pr.active
    )
    ORDER BY pr.sort_order, pr.name
  ), '[]'::jsonb)
  INTO v_products
  FROM (
    SELECT * FROM public.products
    WHERE venue_id = p_venue_id AND active = true
    ORDER BY sort_order, name
    LIMIT 50
  ) pr;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', s.id,
      'name', s.name,
      'duration_min', s.duration_min,
      'buffer_min', s.buffer_min,
      'price_cents', s.price_cents,
      'price_from', s.price_from
    )
    ORDER BY s.sort_order, s.name
  ), '[]'::jsonb)
  INTO v_services
  FROM public.services s
  WHERE s.venue_id = p_venue_id AND s.active = true;

  SELECT jsonb_build_object(
    'stamps_required', lp.stamps_required,
    'reward_text', lp.reward_text
  )
  INTO v_program
  FROM public.loyalty_programs lp
  WHERE lp.venue_id = p_venue_id AND lp.active = true
  LIMIT 1;

  RETURN jsonb_build_object(
    'venue', jsonb_build_object(
      'id', v_venue.id,
      'slug', v_venue.slug,
      'name', v_venue.name,
      'tagline', coalesce(v_venue.tagline, ''),
      'address', CASE WHEN v_venue.show_address THEN v_venue.address ELSE NULL END,
      'postcode', CASE WHEN v_venue.show_address THEN v_venue.postcode ELSE NULL END,
      'city', v_venue.city,
      'show_address', v_venue.show_address,
      'business_type', v_venue.business_type,
      'look_slug', coalesce(v_venue.look_slug, 'bistro'),
      'accent_color', coalesce(v_venue.accent_color, '#E07A5F'),
      'primo_code', btrim(v_venue.primo_code),
      'is_demo', v_venue.is_demo
    ),
    'crowd', jsonb_build_object(
      'level', v_crowd_level,
      'label', v_crowd_label,
      'bubble', coalesce(v_live.bubble, ''),
      'updated_at', coalesce(v_live.updated_at, v_venue.created_at, now())
    ),
    'opening_hours', v_hours,
    'booking_settings', v_settings,
    'booking_windows', v_windows,
    'checkin_settings', coalesce(v_checkin, '{"session_hours":3,"checkin_via_code_paused":false,"table_numbers_enabled":false}'::jsonb),
    'posts', v_posts,
    'products', v_products,
    'services', v_services,
    'loyalty_program', v_program,
    -- Placeholders for features built in later phases (06c, 08c-08o)
    'spotlight', NULL,
    'promos', '[]'::jsonb,
    'live_moments', '[]'::jsonb,
    'portal_messages', '[]'::jsonb,
    'gigs', '[]'::jsonb,
    'features', '[]'::jsonb,
    'gallery', '[]'::jsonb,
    'story', coalesce(v_venue.tagline, ''),
    'reel_prefs', '{}'::jsonb,
    'popup_texts', '{}'::jsonb,
    'ordering', jsonb_build_object(
      'counter', true,
      'venue', false,
      'preorder', coalesce((v_settings ->> 'order_collect_enabled')::boolean, false)
    ),
    'server_time', now()
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.venue_public_state(uuid) TO anon, authenticated;
