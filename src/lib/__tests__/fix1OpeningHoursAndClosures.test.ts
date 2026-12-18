import { describe, expect, it } from 'vitest';
import {
  buildClosurePresets,
  closureAppliesOnDate,
  computeOpeningStatus,
  findActiveClosureForDate,
  findCustomHoursForDate,
  findUpcomingClosures,
  resolveClosureOccurrenceForDate,
} from '@/lib/openingHoursStatus';
import { computeAvailableSlots, type ClosureRow, type OpeningHourRow } from '@/lib/bookingCore';
import { sanitizeCustomerTagline } from '@/lib/venueDetails';

const REGULAR_HOURS: OpeningHourRow[] = [
  { id: 'h-1', venue_id: 'v1', weekday: 1, opens: '09:00', closes: '18:00' },
  { id: 'h-2', venue_id: 'v1', weekday: 2, opens: '09:00', closes: '18:00' },
  { id: 'h-3', venue_id: 'v1', weekday: 3, opens: '09:00', closes: '18:00' },
  { id: 'h-4', venue_id: 'v1', weekday: 4, opens: '09:00', closes: '18:00' },
  { id: 'h-5', venue_id: 'v1', weekday: 5, opens: '18:00', closes: '02:00' }, // after-midnight close
];

describe('FIX1 — Opening hours, year-boundary closures, repeat_yearly, custom_hours & tagline', () => {
  it('handles Kerstvakantie 24/12–2/1 spanning across a year boundary (single and repeat_yearly)', () => {
    const xmas: ClosureRow = {
      id: 'c-xmas',
      venue_id: 'v1',
      date_from: '2026-12-24',
      date_to: '2027-01-02',
      reason: 'Kerstvakantie',
      repeat_yearly: true,
      kind: 'closed',
    };

    // Original occurrence across Dec -> Jan
    expect(closureAppliesOnDate(xmas, '2026-12-23')).toBe(false);
    expect(closureAppliesOnDate(xmas, '2026-12-24')).toBe(true);
    expect(closureAppliesOnDate(xmas, '2026-12-31')).toBe(true);
    expect(closureAppliesOnDate(xmas, '2027-01-01')).toBe(true);
    expect(closureAppliesOnDate(xmas, '2027-01-02')).toBe(true);
    expect(closureAppliesOnDate(xmas, '2027-01-03')).toBe(false);

    // Repeated occurrence next winter (2027-12-24 -> 2028-01-02)
    const occ2028 = resolveClosureOccurrenceForDate(xmas, '2028-01-01');
    expect(occ2028).not.toBeNull();
    expect(occ2028?.dateFrom).toBe('2027-12-24');
    expect(occ2028?.dateTo).toBe('2028-01-02');

    // Never triggers BEFORE the initial start date
    expect(closureAppliesOnDate(xmas, '2025-12-25')).toBe(false);
  });

  it('handles repeat_yearly on Feb 29 (clamps to Feb 28 in non-leap years, exact Feb 29 in leap years)', () => {
    const leapClosure: ClosureRow = {
      id: 'c-leap',
      venue_id: 'v1',
      date_from: '2028-02-29',
      date_to: '2028-02-29',
      reason: 'Schrikkeldag',
      repeat_yearly: true,
      kind: 'closed',
    };

    expect(closureAppliesOnDate(leapClosure, '2028-02-29')).toBe(true);
    // 2029 is not a leap year -> clamps to 2029-02-28
    expect(closureAppliesOnDate(leapClosure, '2029-02-28')).toBe(true);
    expect(closureAppliesOnDate(leapClosure, '2029-03-01')).toBe(false);
    // 2032 is a leap year -> exact 2032-02-29
    expect(closureAppliesOnDate(leapClosure, '2032-02-28')).toBe(false);
    expect(closureAppliesOnDate(leapClosure, '2032-02-29')).toBe(true);
  });

  it('supports custom_hours including after-midnight closing (18:00–02:00) and overrides regular hours', () => {
    const customNewYears: ClosureRow = {
      id: 'c-custom',
      venue_id: 'v1',
      date_from: '2027-02-01', // Monday (regular 09:00-18:00)
      date_to: '2027-02-01',
      reason: 'Laat open',
      repeat_yearly: false,
      kind: 'custom_hours',
      opens: '18:00',
      closes: '02:00',
    };

    // Custom hours are NOT treated as a full-day closure
    expect(findActiveClosureForDate([customNewYears], '2027-02-01')).toBeNull();
    const customList = findCustomHoursForDate([customNewYears], '2027-02-01');
    expect(customList).toHaveLength(1);
    expect(customList[0]?.opens).toBe('18:00');
    expect(customList[0]?.closes).toBe('02:00');

    // Monday 10:00 Brussels (09:00 UTC) -> closed because custom hours start at 18:00
    const statusMorning = computeOpeningStatus(
      REGULAR_HOURS,
      'nl-BE',
      new Date('2027-02-01T09:00:00Z'),
      [customNewYears],
    );
    expect(statusMorning.isOpen).toBe(false);
    expect(statusMorning.opensAt).toBe('18u');

    // Tuesday 00:30 Brussels (2027-02-01T23:30:00Z) -> still open from Monday's 18:00–02:00 overnight shift!
    const statusAfterMidnight = computeOpeningStatus(
      REGULAR_HOURS,
      'nl-BE',
      new Date('2027-02-01T23:30:00Z'),
      [customNewYears],
    );
    expect(statusAfterMidnight.isOpen).toBe(true);
    expect(statusAfterMidnight.closesAt).toBe('2u');

    // Regular Friday overnight shift (18:00–02:00) checked at Saturday 01:00 Brussels (00:00 UTC)
    const statusFriNight = computeOpeningStatus(
      REGULAR_HOURS,
      'nl-BE',
      new Date('2027-02-06T00:00:00Z'),
      [],
    );
    expect(statusFriNight.isOpen).toBe(true);
    expect(statusFriNight.closesAt).toBe('2u');

    // computeAvailableSlots generates slots up to 02:00 on custom overnight date
    const slots = computeAvailableSlots({
      venueId: 'v1',
      businessType: 'horeca',
      dateFrom: '2027-02-01',
      dateTo: '2027-02-01',
      nowIso: '2027-02-01T08:00:00Z',
      partySize: 2,
      slotStepMin: 60,
      durationMin: 60,
      openingHours: REGULAR_HOURS,
      closures: [customNewYears],
      staff: [],
      staffAvailability: [],
      staffAbsences: [],
      resources: [
        {
          id: 'tbl-1',
          venue_id: 'v1',
          name: 'Tafel 1',
          kind: 'table',
          capacity: 4,
          rentable_to_starters: false,
          active: true,
          sort_order: 1,
        },
      ],
      bookings: [],
    });
    expect(slots.length).toBe(8); // 18, 19, 20, 21, 22, 23, 00, 01
    expect(slots[0]?.slot_start).toBe('2027-02-01T17:00:00.000Z'); // 18:00 Brussels (CET +1)
    expect(slots[slots.length - 1]?.slot_start).toBe('2027-02-02T00:00:00.000Z'); // 01:00 Brussels (CET +1)
  });

  it('finds upcoming closures within horizon and builds 4 editable quick presets', () => {
    const closures: ClosureRow[] = [
      {
        id: 'c-1',
        venue_id: 'v1',
        date_from: '2026-12-24',
        date_to: '2027-01-02',
        reason: 'Kerstvakantie',
        repeat_yearly: true,
        kind: 'closed',
      },
    ];
    const upcoming = findUpcomingClosures(closures, '2026-12-10', 30);
    expect(upcoming).toHaveLength(1);
    expect(upcoming[0]?.dateFrom).toBe('2026-12-24');
    expect(upcoming[0]?.dateTo).toBe('2027-01-02');

    const presets = buildClosurePresets('2026-12-18', 'nl-BE');
    expect(presets.map((p) => p.id)).toEqual(['christmas', 'construction', '1week', '2weeks']);
    const xmasPreset = presets.find((p) => p.id === 'christmas');
    expect(xmasPreset?.dateFrom).toBe('2026-12-24');
    expect(xmasPreset?.dateTo).toBe('2027-01-02');
    expect(xmasPreset?.repeatYearly).toBe(true);
  });

  it('tagline sanitization clears ONLY exact category pitches and preserves owner custom text', () => {
    const knownPitch = 'Tafel reserveren, dagmenu en stamgastenkaart — zonder commissie.';
    // Exact match -> hidden (empty string)
    expect(sanitizeCustomerTagline(knownPitch, [knownPitch])).toBe('');
    expect(sanitizeCustomerTagline(`  ${knownPitch}  `, [knownPitch])).toBe('');
    // Empty / whitespace -> empty string
    expect(sanitizeCustomerTagline('   ')).toBe('');
    // Owner custom text (even starting with "Jouw..." or similar wording) -> preserved!
    expect(
      sanitizeCustomerTagline('Jouw warme plek voor koffie en taart sinds 1987.', [knownPitch]),
    ).toBe('Jouw warme plek voor koffie en taart sinds 1987.');
    // Slightly edited pitch by owner -> preserved (strict literal match only!)
    expect(
      sanitizeCustomerTagline('Tafel reserveren, dagmenu en stamgastenkaart!', [knownPitch]),
    ).toBe('Tafel reserveren, dagmenu en stamgastenkaart!');
  });
});
