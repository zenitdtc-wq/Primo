import { brusselsLocalToIso } from '@/lib/datetime';

export type ResourceKind =
  | 'table'
  | 'chair'
  | 'cabin'
  | 'lane'
  | 'room'
  | 'vehicle'
  | 'equipment';

export type LocationMode = 'at_venue' | 'at_customer' | 'both';

export type BookingKind =
  | 'table'
  | 'appointment'
  | 'session'
  | 'visit'
  | 'ride'
  | 'rental'
  | 'model_slot';

export type BookingStatus =
  | 'requested'
  | 'confirmed'
  | 'seated'
  | 'booked'
  | 'reserved'
  | 'proposed'
  | 'checked_in'
  | 'on_the_way'
  | 'picked_up'
  | 'returned'
  | 'settled'
  | 'done'
  | 'no_show'
  | 'skipped'
  | 'cancelled';

export const INACTIVE_BOOKING_STATUSES: ReadonlySet<BookingStatus> = new Set([
  'cancelled',
  'no_show',
  'skipped',
]);

export interface ServiceRow {
  id: string;
  venue_id: string;
  name: string;
  description: string;
  duration_min: number;
  buffer_min: number;
  price_cents: number;
  price_from: boolean;
  staff_ids: string[] | null;
  resource_type: ResourceKind | null;
  location_mode: LocationMode;
  active: boolean;
  sort_order: number;
  extra_fields_schema: Record<string, unknown>;
}

export interface ResourceRow {
  id: string;
  venue_id: string;
  kind: ResourceKind;
  name: string;
  capacity: number;
  active: boolean;
  rentable_to_starters: boolean;
  sort_order: number;
}

export interface OpeningHourRow {
  id?: string;
  venue_id: string;
  /** 0 = Sunday .. 6 = Saturday (matches Postgres EXTRACT(DOW) and JS Date.getDay()). */
  weekday: number;
  /** Local HH:MM or HH:MM:SS (supports 24:00 for midnight closing). */
  opens: string;
  closes: string;
}

export interface ClosureRow {
  id?: string;
  venue_id: string;
  date_from: string; // YYYY-MM-DD
  date_to: string; // YYYY-MM-DD
  reason: string;
}

export interface StaffMemberRow {
  user_id: string;
  display_name: string;
  role: 'owner' | 'staff' | 'viewer';
  active: boolean;
}

export interface StaffAvailabilityRow {
  id?: string;
  venue_id: string;
  staff_id: string;
  weekday: number;
  start_time: string;
  end_time: string;
}

export interface StaffAbsenceRow {
  id?: string;
  venue_id: string;
  staff_id: string;
  start_at: string; // ISO timestamptz
  end_at: string; // ISO timestamptz
  reason: string;
}

export interface CustomerAddressRow {
  id: string;
  customer_id: string;
  label: string;
  street: string;
  number: string;
  postcode: string;
  city: string;
  lat: number | null;
  lng: number | null;
  access_notes: string;
}

export interface BookingRow {
  id: string;
  venue_id: string;
  customer_id: string | null;
  kind: BookingKind;
  service_id: string | null;
  staff_id: string | null;
  resource_id: string | null;
  address_id: string | null;
  recurrence_id: string | null;
  start_at: string;
  end_at: string;
  buffer_min: number;
  effective_end_at: string;
  party_size: number;
  service_name: string | null;
  source: 'hub' | 'invite' | 'staff' | 'waitlist';
  notes: string | null;
  extra_fields: Record<string, unknown>;
  price_cents: number;
  status: BookingStatus;
  cancelled_reason: string | null;
}

export interface AvailableSlotRow {
  slot_start: string;
  slot_end: string;
  available_staff_ids: string[];
  recommended_staff_id: string | null;
  available_resource_ids: string[];
  recommended_resource_id: string | null;
  remaining_capacity: number;
}

/**
 * Maps PostgreSQL / RPC booking error messages and SQLSTATE codes to exact i18n keys.
 */
export function mapBookingErrorToI18nKey(
  error: { message?: string | null; code?: string | null } | string | null | undefined,
): string {
  const msg = typeof error === 'string' ? error : (error?.message ?? '');
  const code = typeof error === 'string' ? '' : (error?.code ?? '');
  const upper = msg.toUpperCase();

  if (upper.includes('IN_PAST') || upper.includes('MUST BE IN THE FUTURE')) {
    return 'errors.inPast';
  }
  if (upper.includes('CLOSURE_DAY')) {
    return 'errors.closureDay';
  }
  if (upper.includes('OUTSIDE_HOURS')) {
    return 'errors.outsideHours';
  }
  if (upper.includes('STAFF_ABSENT')) {
    return 'errors.staffAbsent';
  }
  if (upper.includes('CAPACITY_FULL')) {
    return 'errors.capacityFull';
  }
  if (
    upper.includes('STAFF_SLOT_TAKEN') ||
    upper.includes('RESOURCE_SLOT_TAKEN') ||
    upper.includes('EXCL_BOOKINGS_') ||
    code === '23P01'
  ) {
    return 'errors.slotTaken';
  }
  if (upper.includes('SERVICE_NOT_FOUND')) {
    return 'errors.serviceNotFound';
  }
  if (upper.includes('FORBIDDEN') || code === '42501') {
    return 'errors.forbidden';
  }
  return 'errors.generic';
}

/**
 * Formats integer cents in EUR according to nl-BE or en locale (Spec §1 principle 6).
 */
export function formatPriceCents(cents: number, locale: 'nl-BE' | 'en' = 'nl-BE'): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'EUR',
  }).format(cents / 100);
}

/**
 * Converts a local Brussels YYYY-MM-DD + HH:MM (including 24:00) into UTC epoch ms.
 */
function localDateTimeToMs(dateStr: string, timeStr: string): number {
  const trimmed = timeStr.trim();
  if (trimmed === '24:00' || trimmed === '24:00:00') {
    const nextDay = addCalendarDays(dateStr, 1);
    return new Date(brusselsLocalToIso(nextDay, '00:00')).getTime();
  }
  const hhmm = trimmed.slice(0, 5);
  return new Date(brusselsLocalToIso(dateStr, hhmm)).getTime();
}

function addCalendarDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days));
  return dt.toISOString().slice(0, 10);
}

function weekdayOfDate(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
}

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export interface ComputeAvailableSlotsInput {
  venueId: string;
  businessType: string;
  dateFrom: string; // YYYY-MM-DD (Europe/Brussels)
  dateTo: string; // YYYY-MM-DD (Europe/Brussels)
  nowIso: string;
  partySize?: number;
  service?: ServiceRow | null;
  staffId?: string | null;
  location?: 'at_venue' | 'at_customer' | null;
  slotStepMin?: number;
  durationMin?: number;
  openingHours: OpeningHourRow[];
  closures: ClosureRow[];
  staff: StaffMemberRow[];
  staffAvailability: StaffAvailabilityRow[];
  staffAbsences: StaffAbsenceRow[];
  resources: ResourceRow[];
  bookings: Array<
    Pick<
      BookingRow,
      'venue_id' | 'staff_id' | 'resource_id' | 'start_at' | 'end_at' | 'buffer_min' | 'status'
    > & { effective_end_at?: string }
  >;
}

/**
 * Pure TypeScript reference evaluator mirroring `public.available_slots_at()` 1:1.
 * Used for deterministic Vitest verification of every slot rule (past time, opening hours,
 * closures, staff hours, staff absences, buffers, resource capacity, double booking).
 * Live screens always query PostgreSQL `supabase.rpc('available_slots', ...)` as single engine.
 */
export function computeAvailableSlots(input: ComputeAvailableSlotsInput): AvailableSlotRow[] {
  const {
    venueId,
    businessType,
    dateFrom,
    dateTo,
    nowIso,
    service = null,
    staffId = null,
    location = null,
    openingHours,
    closures,
    staff,
    staffAvailability,
    staffAbsences,
    resources,
    bookings,
  } = input;

  if (dateTo < dateFrom) return [];

  const partySize = Math.max(1, input.partySize ?? 1);
  const nowMs = new Date(nowIso).getTime();

  if (service) {
    if (!service.active || service.venue_id !== venueId) return [];
    if (location && service.location_mode !== 'both' && service.location_mode !== location) {
      return [];
    }
  }

  const durationMin = service
    ? (input.durationMin ?? service.duration_min)
    : Math.max(5, Math.min(1440, input.durationMin ?? 60));
  const bufferMin = service ? service.buffer_min : 0;
  const stepMin = Math.max(
    5,
    Math.min(120, input.slotStepMin ?? (service ? 15 : 30)),
  );
  const resourceType: ResourceKind | null = service
    ? service.resource_type
    : businessType === 'horeca'
      ? 'table'
      : null;
  const serviceStaffIds = service?.staff_ids ?? null;

  const venueHours = openingHours.filter((oh) => oh.venue_id === venueId);
  const venueClosures = closures.filter((c) => c.venue_id === venueId);
  const venueStaffAvail = staffAvailability.filter((sa) => sa.venue_id === venueId);
  const venueStaffAbsences = staffAbsences.filter((ab) => ab.venue_id === venueId);
  const venueResources = resources.filter((r) => r.venue_id === venueId);
  const activeBookings = bookings
    .filter((b) => b.venue_id === venueId && !INACTIVE_BOOKING_STATUSES.has(b.status))
    .map((b) => {
      const startMs = new Date(b.start_at).getTime();
      const endMs = new Date(b.end_at).getTime();
      const effEndMs = b.effective_end_at
        ? new Date(b.effective_end_at).getTime()
        : endMs + (b.buffer_min ?? 0) * 60_000;
      return { ...b, startMs, effEndMs };
    });

  const useStaff =
    Boolean(staffId) ||
    ((Boolean(service) || businessType === 'appointment') &&
      ((serviceStaffIds !== null && serviceStaffIds.length > 0) ||
        venueStaffAvail.length > 0 ||
        venueStaffAbsences.length > 0));

  const useResources = service
    ? resourceType !== null
    : resourceType !== null && venueResources.some((r) => r.kind === resourceType);

  const slots: AvailableSlotRow[] = [];

  for (let dayOffset = 0; dayOffset <= 90; dayOffset += 1) {
    const dayStr = addCalendarDays(dateFrom, dayOffset);
    if (dayStr > dateTo) break;

    if (venueClosures.some((c) => dayStr >= c.date_from && dayStr <= c.date_to)) {
      continue;
    }

    const dow = weekdayOfDate(dayStr);
    const dayWindows = venueHours
      .filter((oh) => oh.weekday === dow)
      .sort((a, b) => a.opens.localeCompare(b.opens));

    for (const win of dayWindows) {
      const winStartMs = localDateTimeToMs(dayStr, win.opens);
      const winEndMs = localDateTimeToMs(dayStr, win.closes);
      const durationMs = durationMin * 60_000;
      const bufferMs = bufferMin * 60_000;
      const stepMs = stepMin * 60_000;

      for (let cursor = winStartMs; cursor + durationMs <= winEndMs; cursor += stepMs) {
        if (cursor <= nowMs) continue;

        const candEnd = cursor + durationMs;
        const candEffEnd = candEnd + bufferMs;

        let freeStaffIds: string[] = [];
        if (useStaff) {
          freeStaffIds = staff
            .filter((member) => {
              if (!member.active || (member.role !== 'owner' && member.role !== 'staff')) {
                return false;
              }
              if (staffId && member.user_id !== staffId) return false;
              if (
                serviceStaffIds &&
                serviceStaffIds.length > 0 &&
                !serviceStaffIds.includes(member.user_id)
              ) {
                return false;
              }

              const memberAvail = venueStaffAvail.filter((sa) => sa.staff_id === member.user_id);
              if (memberAvail.length > 0) {
                const fitsShift = memberAvail.some((sa) => {
                  if (sa.weekday !== dow) return false;
                  const sMs = localDateTimeToMs(dayStr, sa.start_time);
                  const eMs = localDateTimeToMs(dayStr, sa.end_time);
                  return sMs <= cursor && eMs >= candEnd;
                });
                if (!fitsShift) return false;
              }

              const hasAbsence = venueStaffAbsences.some(
                (ab) =>
                  ab.staff_id === member.user_id &&
                  rangesOverlap(
                    new Date(ab.start_at).getTime(),
                    new Date(ab.end_at).getTime(),
                    cursor,
                    candEnd,
                  ),
              );
              if (hasAbsence) return false;

              const hasBookingConflict = activeBookings.some(
                (b) =>
                  b.staff_id === member.user_id &&
                  rangesOverlap(b.startMs, b.effEndMs, cursor, candEffEnd),
              );
              return !hasBookingConflict;
            })
            .sort(
              (a, b) =>
                a.display_name.localeCompare(b.display_name) ||
                a.user_id.localeCompare(b.user_id),
            )
            .map((m) => m.user_id);

          if (freeStaffIds.length === 0) continue;
        }

        let freeResourceIds: string[] = [];
        if (useResources) {
          freeResourceIds = venueResources
            .filter((r) => {
              if (!r.active || r.kind !== resourceType || r.capacity < partySize) return false;
              const hasConflict = activeBookings.some(
                (b) =>
                  b.resource_id === r.id &&
                  rangesOverlap(b.startMs, b.effEndMs, cursor, candEffEnd),
              );
              return !hasConflict;
            })
            .sort(
              (a, b) =>
                a.capacity - b.capacity ||
                a.sort_order - b.sort_order ||
                a.name.localeCompare(b.name),
            )
            .map((r) => r.id);

          if (freeResourceIds.length === 0) continue;
        }

        const remainingCapacity =
          useStaff && useResources
            ? Math.min(freeStaffIds.length, freeResourceIds.length)
            : useResources
              ? freeResourceIds.length
              : useStaff
                ? freeStaffIds.length
                : 1;

        slots.push({
          slot_start: new Date(cursor).toISOString(),
          slot_end: new Date(candEnd).toISOString(),
          available_staff_ids: freeStaffIds,
          recommended_staff_id: freeStaffIds[0] ?? null,
          available_resource_ids: freeResourceIds,
          recommended_resource_id: freeResourceIds[0] ?? null,
          remaining_capacity: remainingCapacity,
        });
      }
    }
  }

  return slots;
}
