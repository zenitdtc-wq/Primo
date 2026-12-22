-- Venue publish / unpublish workflow ("Zet je zaak online" / "Offline halen")
-- Strictly additive migration (never modifies 0001–0032; redefines 0 existing functions).
-- Spec references: PRIMO_SPEC.md §3.1, §3.7, §3.8, §5.0; B18 migration discipline.

-- ---------------------------------------------------------------------------
-- 1. Schema addition: persist explicit "Uren nog niet bekend" acknowledgment
-- ---------------------------------------------------------------------------
ALTER TABLE public.venues
  ADD COLUMN IF NOT EXISTS hours_unknown_acknowledged boolean NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------------
-- 2. Owner RPC: set_venue_status(venue_id, 'published'|'draft', hours_unknown_ok?)
--    - Requires authenticated active venue owner + 2FA (aal2).
--    - Staff, viewers, customers and owners of other venues are refused.
--    - 'suspended' is platform-only: rejected as target status, and owners
--      cannot transition a venue out of 'suspended'.
--    - Before publishing, enforces server-side prerequisites:
--        name (>= 2 trimmed chars), category (non-excluded),
--        opening_hours (>= 1 row OR hours_unknown_acknowledged/p_hours_unknown_ok),
--        location (address OR city non-empty).
--    - Unpublishing never cancels or hides existing bookings, orders or guest links,
--      and never notifies followers.
--    - Writes audit_log entry and emits realtime 'page' venue event.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_venue_status(
  p_venue_id uuid,
  p_status text,
  p_hours_unknown_ok boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_next_status text := lower(btrim(coalesce(p_status, '')));
  v_venue public.venues;
  v_old_status text;
  v_has_hours boolean := false;
  v_hours_ack boolean := false;
  v_missing text[] := ARRAY[]::text[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF v_next_status NOT IN ('published', 'draft') THEN
    RAISE EXCEPTION 'INVALID_VENUE_STATUS' USING ERRCODE = '22023';
  END IF;

  IF NOT public.is_venue_owner(p_venue_id) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_venue_owner_aal2(p_venue_id) THEN
    RAISE EXCEPTION 'Owner with 2FA (aal2) required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_venue
  FROM public.venues
  WHERE id = p_venue_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Venue not found' USING ERRCODE = 'P0002';
  END IF;

  -- Platform-suspended venues can only be reinstated by platform admin.
  IF v_venue.status = 'suspended' THEN
    RAISE EXCEPTION 'VENUE_SUSPENDED' USING ERRCODE = '42501';
  END IF;

  IF v_next_status = 'published' THEN
    IF char_length(btrim(coalesce(v_venue.name, ''))) < 2 THEN
      v_missing := array_append(v_missing, 'name');
    END IF;

    IF v_venue.category_id IS NULL OR NOT EXISTS (
      SELECT 1
      FROM public.categories c
      WHERE c.id = v_venue.category_id
        AND c.status <> 'excluded'
    ) THEN
      v_missing := array_append(v_missing, 'category');
    END IF;

    SELECT EXISTS (
      SELECT 1
      FROM public.opening_hours oh
      WHERE oh.venue_id = p_venue_id
    ) INTO v_has_hours;

    v_hours_ack := coalesce(p_hours_unknown_ok, false) OR coalesce(v_venue.hours_unknown_acknowledged, false);
    IF NOT v_has_hours AND NOT v_hours_ack THEN
      v_missing := array_append(v_missing, 'opening_hours');
    END IF;

    IF nullif(btrim(coalesce(v_venue.address, '')), '') IS NULL
       AND nullif(btrim(coalesce(v_venue.city, '')), '') IS NULL
    THEN
      v_missing := array_append(v_missing, 'location');
    END IF;

    IF coalesce(array_length(v_missing, 1), 0) > 0 THEN
      RAISE EXCEPTION 'PUBLISH_PREREQUISITES_MISSING:%', array_to_string(v_missing, ',')
        USING ERRCODE = '22023';
    END IF;
  END IF;

  v_old_status := v_venue.status;

  UPDATE public.venues
  SET
    status = v_next_status,
    hours_unknown_acknowledged = CASE
      WHEN v_next_status = 'published' AND coalesce(p_hours_unknown_ok, false) THEN true
      ELSE hours_unknown_acknowledged
    END
  WHERE id = p_venue_id
  RETURNING * INTO v_venue;

  PERFORM public.emit_venue_event(
    p_venue_id,
    'page',
    p_venue_id::text,
    CASE WHEN v_next_status = 'published' THEN 'published' ELSE 'unpublished' END
  );

  PERFORM public.write_audit_log(
    p_venue_id,
    CASE WHEN v_next_status = 'published' THEN 'venue_publish' ELSE 'venue_unpublish' END,
    'venues',
    p_venue_id::text,
    jsonb_build_object(
      'old_status', v_old_status,
      'status', v_venue.status,
      'hours_unknown_acknowledged', v_venue.hours_unknown_acknowledged
    )
  );

  RETURN jsonb_build_object(
    'venue_id', v_venue.id,
    'slug', v_venue.slug,
    'status', v_venue.status,
    'old_status', v_old_status,
    'hours_unknown_acknowledged', v_venue.hours_unknown_acknowledged
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_venue_status(uuid, text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_venue_status(uuid, text, boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_venue_status(uuid, text, boolean) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Public RPC: check_venue_public_status(slug)
--    - Returns ONLY { "state": "published" | "offline" | "not_found" }.
--    - Never returns venue id, name, address or any other field for draft/suspended.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_venue_public_status(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_status text;
BEGIN
  IF v_slug = '' THEN
    RETURN jsonb_build_object('state', 'not_found');
  END IF;

  SELECT v.status
  INTO v_status
  FROM public.venues v
  WHERE v.slug = v_slug
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('state', 'not_found');
  END IF;

  IF v_status = 'published' THEN
    RETURN jsonb_build_object('state', 'published');
  END IF;

  RETURN jsonb_build_object('state', 'offline');
END;
$$;

REVOKE ALL ON FUNCTION public.check_venue_public_status(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_venue_public_status(text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Customer RPC: my_bookings_and_orders(p_venue_slug?)
--    - Strictly scoped to auth.uid() (own customer_id rows only).
--    - Revoked from PUBLIC and anon; authenticated only.
--    - Preserves customer access to existing bookings and orders ("Mijn reservaties")
--      even when a venue is temporarily offline (status = 'draft').
--    - Never returns staff-only fields or other customers' contact details.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.my_bookings_and_orders(
  p_venue_slug text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_slug text := nullif(lower(btrim(coalesce(p_venue_slug, ''))), '');
  v_bookings jsonb := '[]'::jsonb;
  v_orders jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(jsonb_agg(row_json ORDER BY start_at DESC), '[]'::jsonb)
  INTO v_bookings
  FROM (
    SELECT
      b.start_at,
      jsonb_build_object(
        'id', b.id,
        'venue_id', v.id,
        'venue_slug', v.slug,
        'venue_name', v.name,
        'venue_status', v.status,
        'venue_address', CASE
          WHEN v.show_address THEN concat_ws(
            ', ',
            nullif(btrim(coalesce(v.address, '')), ''),
            nullif(btrim(concat_ws(' ', nullif(btrim(coalesce(v.postcode, '')), ''), nullif(btrim(coalesce(v.city, '')), ''))), '')
          )
          ELSE nullif(btrim(coalesce(v.city, '')), '')
        END,
        'free_cancel_hours', coalesce((public.get_effective_booking_settings(v.id) ->> 'free_cancel_hours')::integer, 24),
        'kind', b.kind,
        'start_at', b.start_at,
        'end_at', b.end_at,
        'party_size', b.party_size,
        'service_name', b.service_name,
        'status', b.status,
        'place_preference', b.place_preference,
        'notes', b.notes,
        'is_group_request', b.is_group_request,
        'created_at', b.created_at
      ) AS row_json
    FROM public.bookings b
    JOIN public.venues v ON v.id = b.venue_id
    WHERE b.customer_id = v_uid
      AND (v_slug IS NULL OR v.slug = v_slug)
    ORDER BY b.start_at DESC
    LIMIT 20
  ) sub;

  SELECT coalesce(jsonb_agg(row_json ORDER BY created_at DESC), '[]'::jsonb)
  INTO v_orders
  FROM (
    SELECT
      o.created_at,
      jsonb_build_object(
        'id', o.id,
        'venue_id', v.id,
        'venue_slug', v.slug,
        'venue_name', v.name,
        'venue_status', v.status,
        'venue_address', CASE
          WHEN v.show_address THEN concat_ws(
            ', ',
            nullif(btrim(coalesce(v.address, '')), ''),
            nullif(btrim(concat_ws(' ', nullif(btrim(coalesce(v.postcode, '')), ''), nullif(btrim(coalesce(v.city, '')), ''))), '')
          )
          ELSE nullif(btrim(coalesce(v.city, '')), '')
        END,
        'order_code', o.order_code,
        'fulfilment', o.fulfilment,
        'order_mode', o.order_mode,
        'slot_start', o.slot_start,
        'slot_end', o.slot_end,
        'arrive_at', o.arrive_at,
        'delivery_date', o.delivery_date,
        'total_cents', o.total_cents,
        'status', o.status,
        'rejected_reason', o.rejected_reason,
        'created_at', o.created_at,
        'items', coalesce((
          SELECT jsonb_agg(
            jsonb_build_object(
              'name', oi.product_name,
              'quantity', oi.quantity,
              'unit', oi.unit,
              'unit_price_cents', oi.unit_price_cents
            )
            ORDER BY oi.product_name
          )
          FROM public.order_items oi
          WHERE oi.order_id = o.id
        ), '[]'::jsonb)
      ) AS row_json
    FROM public.orders o
    JOIN public.venues v ON v.id = o.venue_id
    WHERE o.customer_id = v_uid
      AND (v_slug IS NULL OR v.slug = v_slug)
    ORDER BY o.created_at DESC
    LIMIT 20
  ) sub;

  RETURN jsonb_build_object(
    'bookings', v_bookings,
    'orders', v_orders
  );
END;
$$;

REVOKE ALL ON FUNCTION public.my_bookings_and_orders(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.my_bookings_and_orders(text) FROM anon;
GRANT EXECUTE ON FUNCTION public.my_bookings_and_orders(text) TO authenticated;
