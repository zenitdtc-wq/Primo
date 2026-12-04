import { describe, expect, it } from 'vitest';
import { brusselsLocalToIso, formatBrusselsTime } from '@/lib/datetime';
import {
  computeAvailableSlots,
  mapBookingErrorToI18nKey,
  type ComputeAvailableSlotsInput,
  type ResourceRow,
  type ServiceRow,
} from '@/lib/bookingCore';
import { renderBookingNotificationTemplate } from '@/lib/notifications';

const VENUE_ID = '11111111-1111-4111-8111-111111111102';
const STAFF_ALICE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const STAFF_BOB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const CHAIR_1 = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const CHAIR_2 = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
const TABLE_2 = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
const TABLE_4 = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2';

// 2027-01-13 is a Wednesday (weekday = 3, CET UTC+1).
const WED_WINTER = '2027-01-13';
// 2027-07-14 is a Wednesday (weekday = 3, CEST UTC+2).
const WED_SUMMER = '2027-07-14';

const HAIRCUT_SERVICE: ServiceRow = {
  id: '66666666-6666-4666-8666-666666660201',
  venue_id: VENUE_ID,
  name: 'Knippen',
  description: '',
  duration_min: 30,
  buffer_min: 15,
  price_cents: 3500,
  price_from: false,
  staff_ids: [STAFF_ALICE],
  resource_type: 'chair',
  location_mode: 'at_venue',
  active: true,
  sort_order: 1,
  extra_fields_schema: {},
};

const CHAIR_RESOURCE: ResourceRow = {
  id: CHAIR_1,
  venue_id: VENUE_ID,
  kind: 'chair',
  name: 'Stoel 1',
  capacity: 1,
  active: true,
  rentable_to_starters: false,
  sort_order: 1,
};

function baseAppointmentInput(
  overrides: Partial<ComputeAvailableSlotsInput> = {},
): ComputeAvailableSlotsInput {
  return {
    venueId: VENUE_ID,
    businessType: 'appointment',
    dateFrom: WED_WINTER,
    dateTo: WED_WINTER,
    nowIso: brusselsLocalToIso(WED_WINTER, '08:00'),
    partySize: 1,
    service: HAIRCUT_SERVICE,
    slotStepMin: 15,
    openingHours: [{ venue_id: VENUE_ID, weekday: 3, opens: '09:00', closes: '12:00' }],
    closures: [],
    staff: [{ user_id: STAFF_ALICE, display_name: 'Alice', role: 'staff', active: true }],
    staffAvailability: [
      { venue_id: VENUE_ID, staff_id: STAFF_ALICE, weekday: 3, start_time: '09:00', end_time: '12:00' },
    ],
    staffAbsences: [],
    resources: [CHAIR_RESOURCE],
    bookings: [],
    ...overrides,
  };
}

function slotTimes(slots: Array<{ slot_start: string }>): string[] {
  return slots.map((s) => formatBrusselsTime(s.slot_start, 'nl-BE'));
}

describe('Phase 03 available_slots() engine rules', () => {
  it('excludes past times strictly while keeping future times on the same day', () => {
    const slots = computeAvailableSlots(
      baseAppointmentInput({
        nowIso: brusselsLocalToIso(WED_WINTER, '10:00'),
      }),
    );

    const times = slotTimes(slots);
    expect(times).not.toContain('09:00');
    expect(times).not.toContain('09:45');
    expect(times).not.toContain('10:00'); // strictly > now
    expect(times[0]).toBe('10:15');
    expect(times[times.length - 1]).toBe('11:30'); // 11:30 + 30m = 12:00
  });

  it('rejects slots outside opening hours, respects split shifts, and handles CET/CEST DST', () => {
    const splitWinter = computeAvailableSlots(
      baseAppointmentInput({
        openingHours: [
          { venue_id: VENUE_ID, weekday: 3, opens: '09:00', closes: '10:00' },
          { venue_id: VENUE_ID, weekday: 3, opens: '14:00', closes: '15:00' },
        ],
        staffAvailability: [
          { venue_id: VENUE_ID, staff_id: STAFF_ALICE, weekday: 3, start_time: '09:00', end_time: '18:00' },
        ],
      }),
    );
    expect(slotTimes(splitWinter)).toEqual(['09:00', '09:15', '09:30', '14:00', '14:15', '14:30']);

    // Closed weekday (Thursday = 4 has no opening_hours row)
    const closedDay = computeAvailableSlots(
      baseAppointmentInput({
        dateFrom: '2027-01-14',
        dateTo: '2027-01-14',
      }),
    );
    expect(closedDay).toEqual([]);

    // Summer CEST check: 09:00 Brussels = 07:00 UTC
    const summerSlots = computeAvailableSlots(
      baseAppointmentInput({
        dateFrom: WED_SUMMER,
        dateTo: WED_SUMMER,
        nowIso: brusselsLocalToIso(WED_SUMMER, '08:00'),
      }),
    );
    expect(summerSlots[0]?.slot_start).toBe('2027-07-14T07:00:00.000Z');
  });

  it('returns zero slots on single-day and multi-day venue closure dates', () => {
    const slots = computeAvailableSlots(
      baseAppointmentInput({
        closures: [
          {
            venue_id: VENUE_ID,
            date_from: '2027-01-12',
            date_to: '2027-01-14',
            reason: 'Jaarlijks verlof',
          },
        ],
      }),
    );

    expect(slots).toEqual([]);
  });

  it('blocks slots when staff is absent or outside staff hours, and falls back to second free staff', () => {
    // Partial absence 10:00-11:00 blocks any 30-min slot touching [10:00, 11:00)
    const absentSingle = computeAvailableSlots(
      baseAppointmentInput({
        staffAbsences: [
          {
            venue_id: VENUE_ID,
            staff_id: STAFF_ALICE,
            start_at: brusselsLocalToIso(WED_WINTER, '10:00'),
            end_at: brusselsLocalToIso(WED_WINTER, '11:00'),
            reason: 'Doktersbezoek',
          },
        ],
      }),
    );
    const times = slotTimes(absentSingle);
    expect(times).toContain('09:30'); // 09:30-10:00 ends right at 10:00
    expect(times).not.toContain('09:45'); // 09:45-10:15 overlaps absence
    expect(times).not.toContain('10:00');
    expect(times).not.toContain('10:45');
    expect(times).toContain('11:00');

    // Two staff members: Alice absent all day, Bob available 10:00-11:00
    const twoStaffService: ServiceRow = { ...HAIRCUT_SERVICE, staff_ids: [STAFF_ALICE, STAFF_BOB] };
    const fallbackSlots = computeAvailableSlots(
      baseAppointmentInput({
        service: twoStaffService,
        staff: [
          { user_id: STAFF_ALICE, display_name: 'Alice', role: 'staff', active: true },
          { user_id: STAFF_BOB, display_name: 'Bob', role: 'staff', active: true },
        ],
        staffAvailability: [
          { venue_id: VENUE_ID, staff_id: STAFF_ALICE, weekday: 3, start_time: '09:00', end_time: '12:00' },
          { venue_id: VENUE_ID, staff_id: STAFF_BOB, weekday: 3, start_time: '10:00', end_time: '11:00' },
        ],
        staffAbsences: [
          {
            venue_id: VENUE_ID,
            staff_id: STAFF_ALICE,
            start_at: brusselsLocalToIso(WED_WINTER, '00:00'),
            end_at: brusselsLocalToIso(WED_WINTER, '23:59'),
            reason: 'Ziek',
          },
        ],
      }),
    );
    expect(slotTimes(fallbackSlots)).toEqual(['10:00', '10:15', '10:30']);
    expect(fallbackSlots.every((s) => s.recommended_staff_id === STAFF_BOB)).toBe(true);
  });

  it('enforces service buffer both after an existing booking and before an existing booking', () => {
    // Existing booking: 10:00-10:30 + 15 min buffer -> blocks [10:00, 10:45).
    // Candidate service is also 30 min + 15 min buffer:
    // - 09:15 -> [09:15, 10:00) fits cleanly right before 10:00!
    // - 09:30 -> [09:30, 10:15) overlaps 10:00 -> blocked!
    // - 10:30 -> overlaps existing buffer until 10:45 -> blocked!
    // - 10:45 -> [10:45, 11:30) fits cleanly right after buffer!
    const slots = computeAvailableSlots(
      baseAppointmentInput({
        bookings: [
          {
            venue_id: VENUE_ID,
            staff_id: STAFF_ALICE,
            resource_id: CHAIR_1,
            start_at: brusselsLocalToIso(WED_WINTER, '10:00'),
            end_at: brusselsLocalToIso(WED_WINTER, '10:30'),
            buffer_min: 15,
            status: 'booked',
          },
        ],
      }),
    );

    const times = slotTimes(slots);
    expect(times).toContain('09:00');
    expect(times).toContain('09:15');
    expect(times).not.toContain('09:30');
    expect(times).not.toContain('09:45');
    expect(times).not.toContain('10:00');
    expect(times).not.toContain('10:15');
    expect(times).not.toContain('10:30');
    expect(times).toContain('10:45');
    expect(times).toContain('11:00');
  });

  it('prevents double booking on both staff and resources, picks best-fit table capacity, and frees cancelled bookings', () => {
    // Horeca venue with a 2-top and a 4-top:
    const horecaBase: ComputeAvailableSlotsInput = {
      venueId: VENUE_ID,
      businessType: 'horeca',
      dateFrom: WED_WINTER,
      dateTo: WED_WINTER,
      nowIso: brusselsLocalToIso(WED_WINTER, '12:00'),
      partySize: 4,
      slotStepMin: 30,
      durationMin: 60,
      openingHours: [{ venue_id: VENUE_ID, weekday: 3, opens: '18:00', closes: '21:00' }],
      closures: [],
      staff: [],
      staffAvailability: [],
      staffAbsences: [],
      resources: [
        { id: TABLE_2, venue_id: VENUE_ID, kind: 'table', name: 'Tafel 2p', capacity: 2, active: true, rentable_to_starters: false, sort_order: 1 },
        { id: TABLE_4, venue_id: VENUE_ID, kind: 'table', name: 'Tafel 4p', capacity: 4, active: true, rentable_to_starters: false, sort_order: 2 },
      ],
      bookings: [],
    };

    // Party of 2 gets best-fit 2-top recommended first
    const party2 = computeAvailableSlots({ ...horecaBase, partySize: 2 });
    expect(party2[0]?.recommended_resource_id).toBe(TABLE_2);
    expect(party2[0]?.remaining_capacity).toBe(2);

    // Party of 6 exceeds every table -> 0 slots
    expect(computeAvailableSlots({ ...horecaBase, partySize: 6 })).toEqual([]);

    // Double booking the only 4-seat table at 19:00-20:00 removes overlapping slots (18:30, 19:00, 19:30)
    const bookedTable4 = computeAvailableSlots({
      ...horecaBase,
      bookings: [
        {
          venue_id: VENUE_ID,
          staff_id: null,
          resource_id: TABLE_4,
          start_at: brusselsLocalToIso(WED_WINTER, '19:00'),
          end_at: brusselsLocalToIso(WED_WINTER, '20:00'),
          buffer_min: 0,
          status: 'confirmed',
        },
      ],
    });
    expect(slotTimes(bookedTable4)).toEqual(['18:00', '20:00']);

    // Cancelling that booking immediately frees 19:00 again
    const cancelledTable4 = computeAvailableSlots({
      ...horecaBase,
      bookings: [
        {
          venue_id: VENUE_ID,
          staff_id: null,
          resource_id: TABLE_4,
          start_at: brusselsLocalToIso(WED_WINTER, '19:00'),
          end_at: brusselsLocalToIso(WED_WINTER, '20:00'),
          buffer_min: 0,
          status: 'cancelled',
        },
      ],
    });
    expect(slotTimes(cancelledTable4)).toContain('19:00');

    // Appointment double booking on the sole chair even when a second staff member is free
    const twoStaffOneChair = computeAvailableSlots(
      baseAppointmentInput({
        service: { ...HAIRCUT_SERVICE, staff_ids: [STAFF_ALICE, STAFF_BOB] },
        staff: [
          { user_id: STAFF_ALICE, display_name: 'Alice', role: 'staff', active: true },
          { user_id: STAFF_BOB, display_name: 'Bob', role: 'staff', active: true },
        ],
        staffAvailability: [
          { venue_id: VENUE_ID, staff_id: STAFF_ALICE, weekday: 3, start_time: '09:00', end_time: '12:00' },
          { venue_id: VENUE_ID, staff_id: STAFF_BOB, weekday: 3, start_time: '09:00', end_time: '12:00' },
        ],
        resources: [CHAIR_RESOURCE], // only CHAIR_1
        bookings: [
          {
            venue_id: VENUE_ID,
            staff_id: STAFF_ALICE,
            resource_id: CHAIR_1,
            start_at: brusselsLocalToIso(WED_WINTER, '10:00'),
            end_at: brusselsLocalToIso(WED_WINTER, '10:30'),
            buffer_min: 15,
            status: 'booked',
          },
        ],
      }),
    );
    expect(slotTimes(twoStaffOneChair)).not.toContain('10:00');

    // Adding CHAIR_2 unlocks 10:00 for Bob!
    const twoStaffTwoChairs = computeAvailableSlots(
      baseAppointmentInput({
        service: { ...HAIRCUT_SERVICE, staff_ids: [STAFF_ALICE, STAFF_BOB] },
        staff: [
          { user_id: STAFF_ALICE, display_name: 'Alice', role: 'staff', active: true },
          { user_id: STAFF_BOB, display_name: 'Bob', role: 'staff', active: true },
        ],
        staffAvailability: [
          { venue_id: VENUE_ID, staff_id: STAFF_ALICE, weekday: 3, start_time: '09:00', end_time: '12:00' },
          { venue_id: VENUE_ID, staff_id: STAFF_BOB, weekday: 3, start_time: '09:00', end_time: '12:00' },
        ],
        resources: [
          CHAIR_RESOURCE,
          { ...CHAIR_RESOURCE, id: CHAIR_2, name: 'Stoel 2', sort_order: 2 },
        ],
        bookings: [
          {
            venue_id: VENUE_ID,
            staff_id: STAFF_ALICE,
            resource_id: CHAIR_1,
            start_at: brusselsLocalToIso(WED_WINTER, '10:00'),
            end_at: brusselsLocalToIso(WED_WINTER, '10:30'),
            buffer_min: 15,
            status: 'booked',
          },
        ],
      }),
    );
    const tenSlot = twoStaffTwoChairs.find((s) => formatBrusselsTime(s.slot_start) === '10:00');
    expect(tenSlot?.recommended_staff_id).toBe(STAFF_BOB);
    expect(tenSlot?.recommended_resource_id).toBe(CHAIR_2);
  });
});

describe('Phase 03 error mapping & localized notification templates (nl-BE / en)', () => {
  it('maps database booking errors to exact i18n keys', () => {
    expect(mapBookingErrorToI18nKey({ message: 'IN_PAST' })).toBe('errors.inPast');
    expect(mapBookingErrorToI18nKey({ message: 'CLOSURE_DAY' })).toBe('errors.closureDay');
    expect(mapBookingErrorToI18nKey({ message: 'OUTSIDE_HOURS' })).toBe('errors.outsideHours');
    expect(mapBookingErrorToI18nKey({ message: 'STAFF_ABSENT' })).toBe('errors.staffAbsent');
    expect(mapBookingErrorToI18nKey({ message: 'STAFF_SLOT_TAKEN', code: '23P01' })).toBe(
      'errors.slotTaken',
    );
    expect(mapBookingErrorToI18nKey({ message: 'RESOURCE_SLOT_TAKEN', code: '23P01' })).toBe(
      'errors.slotTaken',
    );
    expect(mapBookingErrorToI18nKey({ message: 'CAPACITY_FULL', code: '23P01' })).toBe(
      'errors.capacityFull',
    );
    expect(mapBookingErrorToI18nKey({ message: 'SERVICE_NOT_FOUND' })).toBe('errors.serviceNotFound');
  });

  it('renders booking status-change notification templates in both nl-BE and en', () => {
    const base = {
      venue_name: 'Café De Linde',
      date: '13/01/2027',
      time: '19:00',
      customer_name: 'Sanne',
      cancelled_reason: 'Ziekte',
    };

    const nlConf = renderBookingNotificationTemplate('booking.confirmed', 'nl-BE', base);
    expect(nlConf.subject).toBe('Bevestigd: Café De Linde, 13/01/2027 om 19:00');
    expect(nlConf.footer).toContain('namens Café De Linde');

    const enConf = renderBookingNotificationTemplate('booking.confirmed', 'en', base);
    expect(enConf.subject).toBe('Confirmed: Café De Linde, 13/01/2027 at 19:00');
    expect(enConf.footer).toContain('on behalf of Café De Linde');

    const nlCancel = renderBookingNotificationTemplate('booking.cancelled', 'nl-BE', base);
    expect(nlCancel.subject).toBe('Geannuleerd: Café De Linde, 13/01/2027');
    expect(nlCancel.body).toContain('Ziekte');

    const enCustCancel = renderBookingNotificationTemplate('booking.cancelled_by_customer', 'en', base);
    expect(enCustCancel.subject).toContain('Sanne');
    expect(enCustCancel.locale).toBe('en');

    const nlNew = renderBookingNotificationTemplate('booking.new_for_venue', 'nl-BE', base);
    expect(nlNew.subject).toBe('Nieuwe aanvraag van Sanne');
  });
});
