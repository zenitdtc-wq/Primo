import { brusselsLocalToIso } from '@/lib/datetime';
import { findActiveClosureForDate, findCustomHoursForDate } from '@/lib/openingHoursStatus';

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

export type ClosureKind = 'closed' | 'custom_hours';

export interface ClosureRow {
  id?: string;
  venue_id: string;
  date_from: string; // YYYY-MM-DD
  date_to: string; // YYYY-MM-DD
  reason: string;
  repeat_yearly?: boolean;
  kind?: ClosureKind;
  opens?: string | null; // HH:MM or HH:MM:SS when kind === 'custom_hours'
  closes?: string | null; // HH:MM or HH:MM:SS when kind === 'custom_hours'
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
  if (upper.includes('AGE_CONFIRMATION_REQUIRED')) {
    return 'errors.ageRequired';
  }
  if (upper.includes('RETURNING_ONLY')) {
    return 'booking.returningOnly';
  }
  if (upper.includes('NO_SHOW_LIMIT')) {
    return 'errors.noShowLimit';
  }
  if (upper.includes('OUTSIDE_GRID')) {
    return 'errors.outsideGrid';
  }
  if (upper.includes('OUTSIDE_BOOKING_WINDOW') || upper.includes('RANGE_TOO_LARGE')) {
    return 'errors.outsideWindow';
  }
  if (upper.includes('OUTSIDE_SERVICE_AREA')) {
    return 'errors.outsideServiceArea';
  }
  if (upper.includes('SERIES_EXHAUSTED')) {
    return 'errors.seriesExhausted';
  }
  if (upper.includes('MAX_PARTY_EXCEEDED')) {
    return 'errors.maxPartyExceeded';
  }
  if (upper.includes('ORDER_COLLECT_DISABLED')) {
    return 'errors.orderCollectDisabled';
  }
  if (upper.includes('OUT_OF_STOCK')) {
    return 'errors.outOfStock';
  }
  if (upper.includes('BELOW_DELIVERY_MINIMUM')) {
    return 'errors.belowDeliveryMinimum';
  }
  if (upper.includes('POSTCODE_NOT_IN_AREA')) {
    return 'errors.postcodeNotInArea';
  }
  if (upper.includes('MIN_QTY_NOT_MET')) {
    return 'errors.minQtyNotMet';
  }
  if (upper.includes('SUPPLEMENT_FORBIDDEN_WORD')) {
    return 'errors.supplementForbiddenWord';
  }
  if (upper.includes('DELIVERY_DISABLED')) {
    return 'errors.deliveryDisabled';
  }
  if (upper.includes('INVALID_DELIVERY_DAY')) {
    return 'errors.invalidDeliveryDay';
  }
  if (upper.includes('HOLD_NOT_ALLOWED')) {
    return 'errors.holdNotAllowed';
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

    if (findActiveClosureForDate(venueClosures, dayStr)) {
      continue;
    }

    const dow = weekdayOfDate(dayStr);
    const customWindows = findCustomHoursForDate(venueClosures, dayStr);
    const dayWindows =
      customWindows.length > 0
        ? customWindows
        : venueHours
            .filter((oh) => oh.weekday === dow && oh.opens.slice(0, 5) !== oh.closes.slice(0, 5))
            .sort((a, b) => a.opens.localeCompare(b.opens));

    for (const win of dayWindows) {
      const winStartMs = localDateTimeToMs(dayStr, win.opens);
      const rawEndMs = localDateTimeToMs(dayStr, win.closes);
      const winEndMs =
        rawEndMs < winStartMs
          ? localDateTimeToMs(addCalendarDays(dayStr, 1), win.closes)
          : rawEndMs;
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

// ---------------------------------------------------------------------------
// Phase 04 — Horeca + Afspraak types & pure domain helpers (§5.0, §5.1, §5.2, §9)
// ---------------------------------------------------------------------------

export type AgeRestriction = 'none' | '16' | '18';

export type OrderStatus =
  | 'draft'
  | 'placed'
  | 'accepted'
  | 'making'
  | 'preparing'
  | 'ready'
  | 'out_for_delivery'
  | 'picked_up'
  | 'completed'
  | 'rejected'
  | 'cancelled'
  /** P14: not picked up (owner action); for guest pre-orders it blocks that e-mail for 90 days. */
  | 'no_show';

export type BookingKindOption = 'table' | 'group' | 'appointment';

export interface SlotLengthRule {
  max_party: number;
  duration_min: number;
}

export interface VenueBookingSettings {
  enabled_kinds: BookingKindOption[];
  booking_window_days: number;
  lead_time_min: number;
  free_cancel_hours: number;
  auto_confirm: boolean;
  max_per_slot: number | null;
  waitlist_enabled: boolean;
  reminder_24h_enabled: boolean;
  no_show_block_threshold: number;
  // Horeca (§5.1)
  table_reservations_enabled: boolean;
  max_party_size: number;
  slot_step_min: number;
  slot_length_by_party: SlotLengthRule[];
  deposit_enabled: boolean;
  order_collect_enabled: boolean;
  pickup_lead_time_min: number;
  pickup_slot_step_min: number;
  live_menu_enabled: boolean;
  show_allergens: boolean;
  age_confirm_enabled: boolean;
  safe_home_partner_url: string;
  // Afspraak (§5.2)
  allow_staff_choice: boolean;
  series_enabled: boolean;
  extra_fields_enabled: boolean;
  portfolio_enabled: boolean;
  returning_customers_only: boolean;
  allow_duo_booking: boolean;
  allow_recurrence: boolean;
  home_service_postcodes: string[];
}

/**
 * Horeca categories where takeaway / preorder is primary and table reservations are off by default
 * unless the venue explicitly turns them on in Studio (P07c #5).
 */
export const TAKEAWAY_FIRST_HORECA_CATEGORIES: ReadonlySet<string> = new Set([
  'broodjeszaak',
  'snackbar-frituur',
  'pizzeria',
  'ijssalon',
]);

export function isTakeawayFirstHoreca(categorySlug?: string | null): boolean {
  const slug = (categorySlug ?? '').trim().toLowerCase();
  return Boolean(slug && TAKEAWAY_FIRST_HORECA_CATEGORIES.has(slug));
}

export function defaultBookingSettings(
  businessType: string,
  categorySlug?: string | null,
): VenueBookingSettings {
  if (businessType === 'appointment') {
    return {
      enabled_kinds: ['appointment'],
      booking_window_days: 60,
      lead_time_min: 60,
      free_cancel_hours: 24,
      auto_confirm: true,
      max_per_slot: null,
      waitlist_enabled: true,
      reminder_24h_enabled: true,
      no_show_block_threshold: 2,
      table_reservations_enabled: false,
      max_party_size: 2,
      slot_step_min: 15,
      slot_length_by_party: [],
      deposit_enabled: false,
      order_collect_enabled: false,
      pickup_lead_time_min: 20,
      pickup_slot_step_min: 15,
      live_menu_enabled: false,
      show_allergens: false,
      age_confirm_enabled: false,
      safe_home_partner_url: '',
      allow_staff_choice: true,
      series_enabled: true,
      extra_fields_enabled: true,
      portfolio_enabled: true,
      returning_customers_only: false,
      allow_duo_booking: false,
      allow_recurrence: true,
      home_service_postcodes: [],
    };
  }
  const takeawayFirst = isTakeawayFirstHoreca(categorySlug);
  return {
    enabled_kinds: ['table', 'group'],
    booking_window_days: 30,
    lead_time_min: 30,
    free_cancel_hours: 24,
    auto_confirm: true,
    max_per_slot: null,
    waitlist_enabled: true,
    reminder_24h_enabled: true,
    no_show_block_threshold: 2,
    table_reservations_enabled: !takeawayFirst,
    max_party_size: 8,
    slot_step_min: 30,
    slot_length_by_party: [
      { max_party: 2, duration_min: 90 },
      { max_party: 4, duration_min: 120 },
      { max_party: 8, duration_min: 150 },
    ],
    deposit_enabled: false,
    order_collect_enabled: true,
    pickup_lead_time_min: 20,
    pickup_slot_step_min: 15,
    live_menu_enabled: true,
    show_allergens: true,
    age_confirm_enabled: true,
    safe_home_partner_url: '',
    allow_staff_choice: false,
    series_enabled: false,
    extra_fields_enabled: false,
    portfolio_enabled: false,
    returning_customers_only: false,
    allow_duo_booking: false,
    allow_recurrence: false,
    home_service_postcodes: [],
  };
}

export function mergeBookingSettings(
  businessType: string,
  saved: Partial<VenueBookingSettings> | null | undefined,
  categorySlug?: string | null,
): VenueBookingSettings {
  const base = defaultBookingSettings(businessType, categorySlug);
  if (!saved || typeof saved !== 'object') return base;
  return {
    ...base,
    ...saved,
    enabled_kinds:
      Array.isArray(saved.enabled_kinds) && saved.enabled_kinds.length > 0
        ? saved.enabled_kinds
        : base.enabled_kinds,
    slot_length_by_party: Array.isArray(saved.slot_length_by_party)
      ? saved.slot_length_by_party
      : base.slot_length_by_party,
    home_service_postcodes: Array.isArray(saved.home_service_postcodes)
      ? saved.home_service_postcodes
      : base.home_service_postcodes,
    deposit_enabled: false, // Honest UI: deposits require online payments (later phase)
  };
}

export type AvailabilityTier = 'closed' | 'full' | 'almost_full' | 'busy' | 'plenty';

export interface DayAvailabilityRow {
  day: string; // YYYY-MM-DD
  is_closed: boolean;
  total_slots: number;
  free_slots: number;
  availability_tier: AvailabilityTier;
}

export type SlotStatus = 'free' | 'last' | 'full' | 'unavailable' | 'past';
export type DayPart = 'morning' | 'lunch' | 'afternoon' | 'evening';

export interface SlotWithStatusRow {
  slot_start: string;
  slot_end: string;
  slot_status: SlotStatus;
  day_part: DayPart;
  remaining_capacity: number;
  available_staff_ids: string[];
  recommended_staff_id: string | null;
  available_resource_ids: string[];
  recommended_resource_id: string | null;
}

export interface ProductRow {
  id: string;
  venue_id: string;
  name: string;
  description: string;
  image_url: string | null;
  focal_x?: number | null;
  focal_y?: number | null;
  category: string;
  base_price_cents: number;
  unit: 'piece' | 'kg' | 'l' | 'pack';
  stock_mode: 'none' | 'tracked';
  stock_qty: number;
  allergens: string[];
  age_restricted: AgeRestriction;
  allow_prerequest: boolean;
  active: boolean;
  sort_order: number;
  product_kind?: 'general' | 'verzorging' | 'voeding' | 'supplement';
  supplement_claim_code?: string | null;
  featured?: boolean;
  made_to_order?: boolean;
  lead_time_days?: number;
  min_order_qty?: number;
  qty_step?: number;
  low_stock_threshold?: number;
  is_sample?: boolean;
}

export interface ProductVariantRow {
  id: string;
  product_id: string;
  venue_id: string;
  name: string;
  price_delta_cents: number;
  stock_qty: number;
  active: boolean;
  sort_order: number;
}

export interface BundleRow {
  id: string;
  venue_id: string;
  name: string;
  description: string;
  image_url?: string | null;
  price_cents: number;
  valid_days: number | null;
  active: boolean;
  sort_order?: number;
  is_sample?: boolean;
  bundle_items?: Array<{
    id: string;
    product_id?: string | null;
    variant_id?: string | null;
    service_id: string | null;
    quantity: number;
  }>;
}

export interface CustomerSeriesRow {
  id: string;
  venue_id: string;
  customer_id: string;
  bundle_id: string;
  service_id: string | null;
  total_sessions: number;
  remaining_sessions: number;
  expires_at: string | null;
  status: 'active' | 'exhausted' | 'expired' | 'cancelled';
  bundle_name?: string;
}

export interface OrderItemRow {
  id: string;
  order_id: string;
  product_id: string | null;
  variant_id: string | null;
  bundle_id?: string | null;
  product_name: string;
  quantity: number;
  unit?: string;
  unit_price_cents: number;
  age_restricted: AgeRestriction;
}

export interface OrderRow {
  id: string;
  venue_id: string;
  customer_id: string | null;
  customer_name: string;
  /** P14: guest contact (only for orders without account; the venue sees it for its own orders). */
  guest_email?: string | null;
  guest_phone?: string | null;
  order_code: string;
  fulfilment: 'pickup' | 'delivery';
  order_mode?: 'counter' | 'pickup' | 'delivery' | 'venue';
  arrive_at?: string | null;
  slot_start: string | null;
  slot_end: string | null;
  delivery_date?: string | null;
  address_id?: string | null;
  delivery_postcode?: string | null;
  delivery_address_snapshot?: string | null;
  subtotal_cents?: number;
  delivery_fee_cents?: number;
  total_cents: number;
  requires_age: AgeRestriction;
  age_confirmed: boolean;
  age_verified_at_pickup: boolean;
  status: OrderStatus;
  notes: string | null;
  gift_message?: string | null;
  linked_booking_id?: string | null;
  rejected_reason: string | null;
  created_at: string;
  order_items?: OrderItemRow[];
}

export interface BookingWaitlistRow {
  id: string;
  venue_id: string;
  customer_id: string;
  customer_name: string;
  kind: BookingKind;
  service_id: string | null;
  staff_id: string | null;
  preferred_date: string;
  preferred_slot_start: string | null;
  party_size: number;
  notes: string | null;
  status: 'waiting' | 'offered' | 'booked' | 'cancelled' | 'expired';
  created_at: string;
}

export interface PortfolioItemRow {
  id: string;
  venue_id: string;
  service_id: string | null;
  title: string;
  caption: string;
  before_image_url: string | null;
  after_image_url: string;
  before_focal_x?: number | null;
  before_focal_y?: number | null;
  after_focal_x?: number | null;
  after_focal_y?: number | null;
  consent_confirmed: boolean;
  is_sample: boolean;
  sort_order: number;
  active: boolean;
}

export interface BookableStaffRow {
  staff_id: string;
  display_name: string;
}

export interface StudioBookingMetaRow {
  id: string;
  venue_id: string;
  customer_id: string | null;
  customer_display_name: string;
  customer_no_show_count: number;
  kind: BookingKind;
  service_id: string | null;
  service_name: string | null;
  staff_id: string | null;
  staff_name: string | null;
  resource_id: string | null;
  resource_name: string | null;
  series_id: string | null;
  series_remaining: number | null;
  start_at: string;
  end_at: string;
  party_size: number;
  status: BookingStatus;
  notes: string | null;
  place_preference: string | null;
  wishes: string[];
  is_group_request: boolean;
  duo_booking: boolean;
  recurrence_rule: string | null;
  extra_fields: Record<string, unknown>;
  /** P14: contact of a guest booking (no account); loaded via bookings RLS = venue members only. */
  guest_email?: string | null;
  guest_phone?: string | null;
}

export interface ExtraFieldDef {
  key: string;
  type: 'text' | 'select';
  label_nl: string;
  label_en: string;
  required?: boolean;
  placeholder_nl?: string;
  placeholder_en?: string;
  options_nl?: string[];
  options_en?: string[];
}

/**
 * Merges category-level and service-level extra_fields_schema JSONB into a flat ordered list.
 * Zero sector `if` statements in code (Spec §1 Principle 2).
 */
export function mergeExtraFieldSchemas(
  categorySchema: Record<string, unknown> | null | undefined,
  serviceSchema: Record<string, unknown> | null | undefined,
): ExtraFieldDef[] {
  const map = new Map<string, ExtraFieldDef>();
  for (const schema of [categorySchema, serviceSchema]) {
    if (!schema || typeof schema !== 'object') continue;
    const rawFields = (schema as { fields?: unknown }).fields;
    if (!Array.isArray(rawFields)) continue;
    for (const item of rawFields) {
      if (!item || typeof item !== 'object') continue;
      const f = item as Partial<ExtraFieldDef>;
      if (!f.key || typeof f.key !== 'string') continue;
      map.set(f.key, {
        key: f.key,
        type: f.type === 'select' ? 'select' : 'text',
        label_nl: typeof f.label_nl === 'string' ? f.label_nl : f.key,
        label_en: typeof f.label_en === 'string' ? f.label_en : f.key,
        required: Boolean(f.required),
        placeholder_nl: typeof f.placeholder_nl === 'string' ? f.placeholder_nl : undefined,
        placeholder_en: typeof f.placeholder_en === 'string' ? f.placeholder_en : undefined,
        options_nl: Array.isArray(f.options_nl) ? f.options_nl.map(String) : undefined,
        options_en: Array.isArray(f.options_en) ? f.options_en.map(String) : undefined,
      });
    }
  }
  return [...map.values()];
}

export interface SlotGroup {
  dayPart: DayPart;
  labelKey: string;
  slots: SlotWithStatusRow[];
}

const DAY_PART_LABEL_KEY: Record<DayPart, string> = {
  morning: 'booking.dayPartMorning',
  lunch: 'booking.dayPartLunch',
  afternoon: 'booking.dayPartAfternoon',
  evening: 'booking.dayPartEvening',
};

const HORECA_GROUP_ORDER: DayPart[] = ['lunch', 'evening'];
const APPOINTMENT_GROUP_ORDER: DayPart[] = ['morning', 'afternoon', 'evening'];

export function groupSlotsByDayPart(
  slots: SlotWithStatusRow[],
  businessType: string,
): SlotGroup[] {
  const order = businessType === 'horeca' ? HORECA_GROUP_ORDER : APPOINTMENT_GROUP_ORDER;
  const buckets = new Map<DayPart, SlotWithStatusRow[]>();
  for (const slot of slots) {
    const list = buckets.get(slot.day_part) ?? [];
    list.push(slot);
    buckets.set(slot.day_part, list);
  }
  const result: SlotGroup[] = [];
  for (const part of order) {
    const list = buckets.get(part);
    if (list && list.length > 0) {
      result.push({ dayPart: part, labelKey: DAY_PART_LABEL_KEY[part], slots: list });
    }
  }
  for (const [part, list] of buckets.entries()) {
    if (!order.includes(part) && list.length > 0) {
      result.push({ dayPart: part, labelKey: DAY_PART_LABEL_KEY[part], slots: list });
    }
  }
  return result;
}

/**
 * Computes the strictest alcohol age requirement across cart items (Spec §9).
 * 18+ dominates 16+, which dominates none.
 */
export function computeOrderAgeRequirement(
  items: Array<{ age_restricted: AgeRestriction; quantity: number }>,
): AgeRestriction {
  let req: AgeRestriction = 'none';
  for (const item of items) {
    if (item.quantity <= 0) continue;
    if (item.age_restricted === '18') return '18';
    if (item.age_restricted === '16') req = '16';
  }
  return req;
}

export function computeCartTotalCents(
  items: Array<{ unit_price_cents: number; quantity: number }>,
): number {
  return items.reduce((sum, item) => sum + Math.max(0, item.unit_price_cents) * Math.max(0, item.quantity), 0);
}

export function isWithinFreeCancelWindow(
  startAtIso: string,
  freeCancelHours: number,
  nowIso: string = new Date().toISOString(),
): boolean {
  const startMs = new Date(startAtIso).getTime();
  const nowMs = new Date(nowIso).getTime();
  return startMs - nowMs >= Math.max(0, freeCancelHours) * 3_600_000;
}

function toIcsUtc(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    d.getUTCFullYear() +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) +
    'T' +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds()) +
    'Z'
  );
}

function escapeIcsText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

/**
 * Generates an RFC 5545 .ics calendar invite for "Zet in mijn agenda" (Spec §5.0).
 */
export function buildBookingIcs(input: {
  id: string;
  venueName: string;
  address?: string | null;
  summary: string;
  startAt: string;
  endAt: string;
  notes?: string | null;
}): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Primo//Booking//NL',
    'BEGIN:VEVENT',
    `UID:${input.id}@primoapp.org`,
    `DTSTAMP:${toIcsUtc(new Date().toISOString())}`,
    `DTSTART:${toIcsUtc(input.startAt)}`,
    `DTEND:${toIcsUtc(input.endAt)}`,
    `SUMMARY:${escapeIcsText(`${input.venueName} — ${input.summary}`)}`,
  ];
  if (input.address) {
    lines.push(`LOCATION:${escapeIcsText(input.address)}`);
  }
  if (input.notes) {
    lines.push(`DESCRIPTION:${escapeIcsText(input.notes)}`);
  }
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n');
}

// ===========================================================================
// Phase 04b — Booking Window per kind (14–365 days) & "Kies een datum" (§5.0)
// ===========================================================================

export type BookingWindowKind =
  | 'table'
  | 'group'
  | 'event'
  | 'appointment'
  | 'session'
  | 'home'
  | 'rental'
  | 'multi_day'
  | 'quote_visit'
  | 'model_slot';

export const BOOKING_WINDOW_CHOICES = [14, 30, 90, 180, 365] as const;
export type BookingWindowChoice = (typeof BOOKING_WINDOW_CHOICES)[number];

export const BOOKING_WINDOW_SPEC_DEFAULTS: Readonly<Record<BookingWindowKind, number>> = {
  table: 30,
  group: 365,
  event: 180,
  appointment: 60,
  session: 90,
  home: 90,
  rental: 180,
  multi_day: 365,
  quote_visit: 60,
  model_slot: 60,
};

export interface VenueBookingWindowRow {
  id: string;
  venue_id: string;
  kind: BookingWindowKind | null;
  max_days_ahead: number;
  min_lead_minutes: number;
}

export interface EffectiveBookingWindow {
  max_days_ahead: number;
  min_lead_minutes: number;
  source: 'kind_override' | 'venue_default' | 'spec_default';
}

export type MonthDayAvailabilityStatus =
  | 'closed'
  | 'full'
  | 'busy'
  | 'plenty'
  | 'outside_window';

export interface MonthDayAvailabilityRow {
  date: string; // YYYY-MM-DD
  status: MonthDayAvailabilityStatus;
  total_slots?: number;
  free_slots?: number;
}

export function normalizeBookingWindowKind(kind: string | null | undefined): BookingWindowKind | null {
  const k = (kind ?? '').trim().toLowerCase();
  switch (k) {
    case 'table':
    case 'tafel':
      return 'table';
    case 'group':
    case 'groep':
    case 'groep_feest':
    case 'groep of feest':
    case 'feest':
      return 'group';
    case 'event':
    case 'evenement':
      return 'event';
    case 'appointment':
    case 'afspraak':
      return 'appointment';
    case 'session':
    case 'sessie':
    case 'les':
      return 'session';
    case 'home':
    case 'aan_huis':
    case 'aan huis':
      return 'home';
    case 'rental':
    case 'huren':
      return 'rental';
    case 'multi_day':
    case 'meerdaags':
    case 'meerdere dagen':
      return 'multi_day';
    case 'quote_visit':
    case 'visit':
    case 'offerte-bezoek':
    case 'offerte_bezoek':
    case 'offerte':
      return 'quote_visit';
    case 'model_slot':
    case 'modelplek':
      return 'model_slot';
    default:
      return null;
  }
}

export function isRangeBookingKind(kind: string | null | undefined): boolean {
  const norm = normalizeBookingWindowKind(kind);
  return norm === 'rental' || norm === 'multi_day';
}

/**
 * Resolves the effective booking window using the exact §5.0 fallback order:
 * 1) kind override row in venue_booking_windows
 * 2) venue default row (kind === null) in venue_booking_windows
 * 3) spec default per kind
 */
export function resolveBookingWindow(
  windows: ReadonlyArray<Pick<VenueBookingWindowRow, 'kind' | 'max_days_ahead' | 'min_lead_minutes'>>,
  kind: string | null | undefined,
  fallbackLeadMinutes = 0,
): EffectiveBookingWindow {
  const norm = normalizeBookingWindowKind(kind);

  if (norm) {
    const override = windows.find((w) => normalizeBookingWindowKind(w.kind) === norm);
    if (override) {
      return {
        max_days_ahead: override.max_days_ahead,
        min_lead_minutes: Math.max(0, override.min_lead_minutes),
        source: 'kind_override',
      };
    }
  }

  const venueDefault = windows.find((w) => w.kind === null);
  if (venueDefault) {
    return {
      max_days_ahead: venueDefault.max_days_ahead,
      min_lead_minutes: Math.max(0, venueDefault.min_lead_minutes),
      source: 'venue_default',
    };
  }

  return {
    max_days_ahead: norm ? BOOKING_WINDOW_SPEC_DEFAULTS[norm] : 30,
    min_lead_minutes: Math.max(0, fallbackLeadMinutes),
    source: 'spec_default',
  };
}

export function brusselsYmdFromDate(date: Date = new Date(), timeZone = 'Europe/Brussels'): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDaysYmd(baseYmd: string, offset: number): string {
  const [y, m, d] = baseYmd.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + offset));
  return dt.toISOString().slice(0, 10);
}

/**
 * DST-safe check (Europe/Brussels) for whether a candidate slot timestamp is allowed
 * given min_lead_minutes and max_days_ahead.
 */
export function isSlotWithinBookingWindow(
  slotStartIso: string,
  nowIso: string,
  maxDaysAhead: number,
  minLeadMinutes: number,
  timeZone = 'Europe/Brussels',
): { ok: boolean; reason?: 'IN_PAST' | 'OUTSIDE_BOOKING_WINDOW' } {
  const slotDate = new Date(slotStartIso);
  const nowDate = new Date(nowIso);
  const leadMs = Math.max(0, minLeadMinutes) * 60_000;

  if (slotDate.getTime() < nowDate.getTime() + leadMs || slotDate.getTime() <= nowDate.getTime()) {
    return { ok: false, reason: 'IN_PAST' };
  }

  const todayYmd = brusselsYmdFromDate(nowDate, timeZone);
  const slotYmd = brusselsYmdFromDate(slotDate, timeZone);
  const maxYmd = addDaysYmd(todayYmd, Math.max(1, maxDaysAhead));

  if (slotYmd > maxYmd) {
    return { ok: false, reason: 'OUTSIDE_BOOKING_WINDOW' };
  }

  return { ok: true };
}

export interface MonthCalendarCell {
  date: string; // YYYY-MM-DD
  dayNumber: number;
  inCurrentMonth: boolean;
}

export interface MonthGrid {
  year: number;
  month: number; // 1..12
  from: string;
  to: string;
  cells: MonthCalendarCell[];
}

/**
 * Builds a Monday-first calendar grid for (year, month 1..12).
 * Always spans at most 42 days (matching day_availability's 42-day limit).
 */
export function buildMonthGrid(year: number, month1Based: number): MonthGrid {
  const firstOfMonth = new Date(Date.UTC(year, month1Based - 1, 1));
  const lastOfMonth = new Date(Date.UTC(year, month1Based, 0));
  // Convert JS getUTCDay() (0=Sun..6=Sat) to Monday-first offset (0=Mon..6=Sun)
  const leading = (firstOfMonth.getUTCDay() + 6) % 7;
  const daysInMonth = lastOfMonth.getUTCDate();
  const totalVisible = Math.ceil((leading + daysInMonth) / 7) * 7;
  const cellCount = Math.min(42, totalVisible);

  const firstYmd = `${String(year).padStart(4, '0')}-${String(month1Based).padStart(2, '0')}-01`;
  const startYmd = addDaysYmd(firstYmd, -leading);

  const cells: MonthCalendarCell[] = [];
  for (let i = 0; i < cellCount; i += 1) {
    const ymd = addDaysYmd(startYmd, i);
    const cellMonth = Number(ymd.slice(5, 7));
    const cellYear = Number(ymd.slice(0, 4));
    cells.push({
      date: ymd,
      dayNumber: Number(ymd.slice(8, 10)),
      inCurrentMonth: cellYear === year && cellMonth === month1Based,
    });
  }

  return {
    year,
    month: month1Based,
    from: cells[0]!.date,
    to: cells[cells.length - 1]!.date,
    cells,
  };
}

export interface WeekendChip {
  date: string; // YYYY-MM-DD
  label: string; // e.g. "Za 27 dec"
}

/**
 * Returns quick-pick chips for upcoming Saturdays within [todayYmd, maxDateYmd].
 */
export function getNextWeekendChips(
  todayYmd: string,
  maxDateYmd: string,
  locale: 'nl-BE' | 'en' = 'nl-BE',
  count = 4,
): WeekendChip[] {
  const chips: WeekendChip[] = [];
  const base = new Date(`${todayYmd}T12:00:00Z`);
  // 6 = Saturday
  const dow = base.getUTCDay();
  let offset = (6 - dow + 7) % 7;
  if (offset === 0) {
    // Today is Saturday; include today if in window
    offset = 0;
  }

  for (let i = 0; i < count; i += 1) {
    const ymd = addDaysYmd(todayYmd, offset + i * 7);
    if (ymd > maxDateYmd) break;
    const dt = new Date(`${ymd}T12:00:00Z`);
    const parts = new Intl.DateTimeFormat(locale, {
      timeZone: 'Europe/Brussels',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).formatToParts(dt);
    const wd = (parts.find((p) => p.type === 'weekday')?.value ?? '').replace(/\.$/, '');
    const day = parts.find((p) => p.type === 'day')?.value ?? '';
    const mon = (parts.find((p) => p.type === 'month')?.value ?? '').replace(/\.$/, '');
    const capWd = wd ? wd.charAt(0).toUpperCase() + wd.slice(1) : '';
    chips.push({
      date: ymd,
      label: `${capWd} ${day} ${mon}`.trim(),
    });
  }

  return chips;
}
