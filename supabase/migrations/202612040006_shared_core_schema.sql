-- Phase 03 — Gedeelde kern: shared offerings, resources, availability, addresses,
-- generalized bookings (§3.4) with migration of existing reservations/appointments,
-- and transactional overlap constraints for staff and resources.
-- Spec references: PRIMO_SPEC.md §3.2, §3.3, §3.4, §3.6.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------------------------------------------------------------------------
-- Helper: convert local date + time in a named timezone (default Europe/Brussels)
-- into an exact timestamptz, supporting 24:00:00 closing time & CET/CEST DST.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.local_date_time_to_tz(
  p_date date,
  p_time time,
  p_tz text DEFAULT 'Europe/Brussels'
)
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_time = '24:00:00'::time
      THEN ((p_date + 1)::timestamp AT TIME ZONE coalesce(nullif(btrim(p_tz), ''), 'Europe/Brussels'))
    ELSE ((p_date::timestamp + p_time) AT TIME ZONE coalesce(nullif(btrim(p_tz), ''), 'Europe/Brussels'))
  END;
$$;

-- ---------------------------------------------------------------------------
-- 1. services (§3.2)
-- ---------------------------------------------------------------------------
CREATE TABLE public.services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  duration_min integer NOT NULL DEFAULT 30 CHECK (duration_min BETWEEN 5 AND 1440),
  buffer_min integer NOT NULL DEFAULT 0 CHECK (buffer_min BETWEEN 0 AND 480),
  price_cents integer NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  price_from boolean NOT NULL DEFAULT false,
  staff_ids uuid[],
  resource_type text CHECK (
    resource_type IS NULL
    OR resource_type IN ('table', 'chair', 'cabin', 'lane', 'room', 'vehicle', 'equipment')
  ),
  location_mode text NOT NULL DEFAULT 'at_venue' CHECK (
    location_mode IN ('at_venue', 'at_customer', 'both')
  ),
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  extra_fields_schema jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_services_venue_sort ON public.services (venue_id, active, sort_order, name);

-- ---------------------------------------------------------------------------
-- 2. resources (§3.3)
-- ---------------------------------------------------------------------------
CREATE TABLE public.resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (
    kind IN ('table', 'chair', 'cabin', 'lane', 'room', 'vehicle', 'equipment')
  ),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  capacity integer NOT NULL DEFAULT 1 CHECK (capacity BETWEEN 1 AND 500),
  active boolean NOT NULL DEFAULT true,
  rentable_to_starters boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_resources_venue_kind ON public.resources (venue_id, kind, active, capacity);

-- ---------------------------------------------------------------------------
-- 3. opening_hours (§3.3) — weekday 0 = Sunday .. 6 = Saturday (Postgres DOW)
-- Supports split shifts (multiple windows per weekday).
-- ---------------------------------------------------------------------------
CREATE TABLE public.opening_hours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  opens time NOT NULL,
  closes time NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_opening_hours_order CHECK (closes > opens)
);

CREATE INDEX idx_opening_hours_venue_day ON public.opening_hours (venue_id, weekday, opens);

-- ---------------------------------------------------------------------------
-- 4. closures (§3.3)
-- ---------------------------------------------------------------------------
CREATE TABLE public.closures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  date_from date NOT NULL,
  date_to date NOT NULL,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_closures_date_order CHECK (date_to >= date_from)
);

CREATE INDEX idx_closures_venue_dates ON public.closures (venue_id, date_from, date_to);

-- ---------------------------------------------------------------------------
-- 5. staff_availability (§3.3) — weekday 0 = Sunday .. 6 = Saturday
-- ---------------------------------------------------------------------------
CREATE TABLE public.staff_availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time time NOT NULL,
  end_time time NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_staff_availability_member
    FOREIGN KEY (venue_id, staff_id) REFERENCES public.venue_staff(venue_id, user_id) ON DELETE CASCADE,
  CONSTRAINT chk_staff_availability_order CHECK (end_time > start_time)
);

CREATE INDEX idx_staff_availability_venue_staff_day
  ON public.staff_availability (venue_id, staff_id, weekday, start_time);

-- ---------------------------------------------------------------------------
-- 6. staff_absences (§3.3)
-- ---------------------------------------------------------------------------
CREATE TABLE public.staff_absences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL,
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_staff_absences_member
    FOREIGN KEY (venue_id, staff_id) REFERENCES public.venue_staff(venue_id, user_id) ON DELETE CASCADE,
  CONSTRAINT chk_staff_absences_order CHECK (end_at > start_at)
);

CREATE INDEX idx_staff_absences_venue_staff_range
  ON public.staff_absences (venue_id, staff_id, start_at, end_at);

-- ---------------------------------------------------------------------------
-- 7. customer_addresses (§3.4)
-- ---------------------------------------------------------------------------
CREATE TABLE public.customer_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT '' CHECK (char_length(label) <= 60),
  street text NOT NULL CHECK (char_length(btrim(street)) BETWEEN 1 AND 120),
  number text NOT NULL CHECK (char_length(btrim(number)) BETWEEN 1 AND 24),
  postcode text NOT NULL CHECK (char_length(btrim(postcode)) BETWEEN 2 AND 16),
  city text NOT NULL CHECK (char_length(btrim(city)) BETWEEN 1 AND 120),
  lat double precision,
  lng double precision,
  access_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_customer_addresses_customer
  ON public.customer_addresses (customer_id, created_at DESC);

-- Shared updated_at trigger helper for Phase 03 mutable tables.
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_services_updated_at ON public.services;
CREATE TRIGGER trg_touch_services_updated_at
  BEFORE UPDATE ON public.services
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_touch_resources_updated_at ON public.resources;
CREATE TRIGGER trg_touch_resources_updated_at
  BEFORE UPDATE ON public.resources
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_touch_customer_addresses_updated_at ON public.customer_addresses;
CREATE TRIGGER trg_touch_customer_addresses_updated_at
  BEFORE UPDATE ON public.customer_addresses
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 8. Generalise public.bookings to §3.4 shape & migrate existing MVP rows
-- ---------------------------------------------------------------------------
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS service_id uuid REFERENCES public.services(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS staff_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS resource_id uuid REFERENCES public.resources(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS address_id uuid REFERENCES public.customer_addresses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS recurrence_id uuid,
  ADD COLUMN IF NOT EXISTS buffer_min integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS effective_end_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Backfill effective_end_at and link any existing appointment bookings to matching services.
UPDATE public.bookings b
SET
  service_id = coalesce(b.service_id, s.id),
  buffer_min = CASE WHEN b.buffer_min = 0 AND s.id IS NOT NULL THEN s.buffer_min ELSE b.buffer_min END
FROM public.services s
WHERE b.kind = 'appointment'
  AND b.service_id IS NULL
  AND b.service_name IS NOT NULL
  AND s.venue_id = b.venue_id
  AND lower(btrim(s.name)) = lower(btrim(b.service_name));

UPDATE public.bookings
SET effective_end_at = end_at + make_interval(mins => coalesce(buffer_min, 0))
WHERE effective_end_at IS NULL;

ALTER TABLE public.bookings
  ALTER COLUMN effective_end_at SET NOT NULL;

-- Drop legacy unnamed inline CHECK constraints on status and party_size before replacing with named checks.
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.bookings'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%status IN%'
        OR pg_get_constraintdef(oid) ILIKE '%party_size%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.bookings DROP CONSTRAINT %I', v_con.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.bookings
  ADD CONSTRAINT chk_bookings_party_size CHECK (party_size BETWEEN 1 AND 500),
  ADD CONSTRAINT chk_bookings_buffer_min CHECK (buffer_min BETWEEN 0 AND 480),
  ADD CONSTRAINT chk_bookings_effective_end CHECK (effective_end_at >= end_at),
  ADD CONSTRAINT chk_bookings_status CHECK (
    status IN (
      'requested', 'confirmed', 'seated', 'booked', 'reserved', 'proposed',
      'checked_in', 'on_the_way', 'picked_up', 'returned', 'settled',
      'done', 'no_show', 'skipped', 'cancelled'
    )
  );

-- Indexes for fast availability & overlap queries.
CREATE INDEX IF NOT EXISTS idx_bookings_venue_staff_time
  ON public.bookings (venue_id, staff_id, start_at, effective_end_at)
  WHERE staff_id IS NOT NULL AND status NOT IN ('cancelled', 'no_show', 'skipped');

CREATE INDEX IF NOT EXISTS idx_bookings_venue_resource_time
  ON public.bookings (venue_id, resource_id, start_at, effective_end_at)
  WHERE resource_id IS NOT NULL AND status NOT IN ('cancelled', 'no_show', 'skipped');

CREATE INDEX IF NOT EXISTS idx_bookings_service
  ON public.bookings (service_id)
  WHERE service_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 9. Same-venue integrity + transactional overlap trigger on public.bookings
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_booking_integrity_and_overlap()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_res_capacity integer;
  v_booked_seats integer;
BEGIN
  NEW.updated_at := now();
  NEW.buffer_min := coalesce(NEW.buffer_min, 0);
  NEW.effective_end_at := NEW.end_at + make_interval(mins => NEW.buffer_min);

  IF NEW.end_at <= NEW.start_at THEN
    RAISE EXCEPTION 'End time must be after start time' USING ERRCODE = '22023';
  END IF;

  -- Multi-tenant referential guards: every optional FK must belong to the same venue / customer.
  IF NEW.service_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.services s
      WHERE s.id = NEW.service_id AND s.venue_id = NEW.venue_id
    ) THEN
      RAISE EXCEPTION 'SERVICE_NOT_FOUND' USING ERRCODE = '23503';
    END IF;
  END IF;

  IF NEW.resource_id IS NOT NULL THEN
    SELECT r.capacity INTO v_res_capacity
    FROM public.resources r
    WHERE r.id = NEW.resource_id AND r.venue_id = NEW.venue_id;

    IF v_res_capacity IS NULL THEN
      RAISE EXCEPTION 'RESOURCE_NOT_FOUND' USING ERRCODE = '23503';
    END IF;
  END IF;

  IF NEW.staff_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.venue_staff vs
      WHERE vs.venue_id = NEW.venue_id AND vs.user_id = NEW.staff_id
    ) THEN
      RAISE EXCEPTION 'STAFF_NOT_FOUND' USING ERRCODE = '23503';
    END IF;
  END IF;

  IF NEW.address_id IS NOT NULL AND NEW.customer_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.customer_addresses ca
      WHERE ca.id = NEW.address_id AND ca.customer_id = NEW.customer_id
    ) THEN
      RAISE EXCEPTION 'ADDRESS_NOT_FOUND' USING ERRCODE = '23503';
    END IF;
  END IF;

  -- Inactive statuses release staff/resource capacity.
  IF NEW.status IN ('cancelled', 'no_show', 'skipped') THEN
    RETURN NEW;
  END IF;

  -- Acquire transaction-scoped advisory locks in deterministic order (staff -> resource)
  -- to serialize concurrent inserts/updates within a transaction without deadlocks.
  IF NEW.staff_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(
      hashtextextended('booking:staff:' || NEW.venue_id::text || ':' || NEW.staff_id::text, 0)
    );

    IF EXISTS (
      SELECT 1
      FROM public.bookings b
      WHERE b.venue_id = NEW.venue_id
        AND b.staff_id = NEW.staff_id
        AND b.id <> NEW.id
        AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
        AND tstzrange(b.start_at, b.effective_end_at, '[)')
            && tstzrange(NEW.start_at, NEW.effective_end_at, '[)')
    ) THEN
      RAISE EXCEPTION 'STAFF_SLOT_TAKEN' USING ERRCODE = '23P01';
    END IF;
  END IF;

  IF NEW.resource_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(
      hashtextextended('booking:resource:' || NEW.venue_id::text || ':' || NEW.resource_id::text, 0)
    );

    IF NEW.kind = 'session' THEN
      SELECT coalesce(sum(b.party_size), 0)::integer
      INTO v_booked_seats
      FROM public.bookings b
      WHERE b.venue_id = NEW.venue_id
        AND b.resource_id = NEW.resource_id
        AND b.id <> NEW.id
        AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
        AND tstzrange(b.start_at, b.effective_end_at, '[)')
            && tstzrange(NEW.start_at, NEW.effective_end_at, '[)');

      IF v_booked_seats + NEW.party_size > v_res_capacity THEN
        RAISE EXCEPTION 'CAPACITY_FULL' USING ERRCODE = '23P01';
      END IF;
    ELSE
      IF NEW.party_size > v_res_capacity THEN
        RAISE EXCEPTION 'CAPACITY_FULL' USING ERRCODE = '23P01';
      END IF;

      IF EXISTS (
        SELECT 1
        FROM public.bookings b
        WHERE b.venue_id = NEW.venue_id
          AND b.resource_id = NEW.resource_id
          AND b.id <> NEW.id
          AND b.status NOT IN ('cancelled', 'no_show', 'skipped')
          AND tstzrange(b.start_at, b.effective_end_at, '[)')
              && tstzrange(NEW.start_at, NEW.effective_end_at, '[)')
      ) THEN
        RAISE EXCEPTION 'RESOURCE_SLOT_TAKEN' USING ERRCODE = '23P01';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bookings_guard_and_overlap ON public.bookings;
CREATE TRIGGER trg_bookings_guard_and_overlap
  BEFORE INSERT OR UPDATE OF start_at, end_at, buffer_min, staff_id, resource_id, service_id, address_id, party_size, status, kind
  ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.guard_booking_integrity_and_overlap();

-- Belt-and-suspenders DB-level GiST exclusion constraints for staff & exclusive resources.
ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS excl_bookings_staff_overlap,
  DROP CONSTRAINT IF EXISTS excl_bookings_resource_overlap;

ALTER TABLE public.bookings
  ADD CONSTRAINT excl_bookings_staff_overlap
  EXCLUDE USING gist (
    venue_id WITH =,
    staff_id WITH =,
    tstzrange(start_at, effective_end_at, '[)') WITH &&
  )
  WHERE (staff_id IS NOT NULL AND status NOT IN ('cancelled', 'no_show', 'skipped'));

ALTER TABLE public.bookings
  ADD CONSTRAINT excl_bookings_resource_overlap
  EXCLUDE USING gist (
    venue_id WITH =,
    resource_id WITH =,
    tstzrange(start_at, effective_end_at, '[)') WITH &&
  )
  WHERE (resource_id IS NOT NULL AND kind <> 'session' AND status NOT IN ('cancelled', 'no_show', 'skipped'));
