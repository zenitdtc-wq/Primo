import { describe, expect, it } from 'vitest';
import {
  BOOKING_WINDOW_SPEC_DEFAULTS,
  addDaysYmd,
  buildMonthGrid,
  getNextWeekendChips,
  isRangeBookingKind,
  isSlotWithinBookingWindow,
  mapBookingErrorToI18nKey,
  resolveBookingWindow,
  type BookingWindowKind,
  type VenueBookingWindowRow,
} from '@/lib/bookingCore';
import { brusselsLocalToIso } from '@/lib/datetime';

describe('Phase 04b — booking_window_for fallback order, lead time & DST edges', () => {
  it('follows exact fallback order: kind override > venue default > spec default', () => {
    const venueId = '11111111-1111-4111-8111-111111111101';

    // 1) No rows -> spec defaults for all 10 booking kinds (§5.0)
    const expectedSpec: Record<BookingWindowKind, number> = {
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
    for (const [kind, days] of Object.entries(expectedSpec)) {
      const res = resolveBookingWindow([], kind, 15);
      expect(res.max_days_ahead).toBe(days);
      expect(res.min_lead_minutes).toBe(15);
      expect(res.source).toBe('spec_default');
      expect(BOOKING_WINDOW_SPEC_DEFAULTS[kind as BookingWindowKind]).toBe(days);
    }

    // Dutch aliases map to the exact same spec defaults
    expect(resolveBookingWindow([], 'tafel').max_days_ahead).toBe(30);
    expect(resolveBookingWindow([], 'groep of feest').max_days_ahead).toBe(365);
    expect(resolveBookingWindow([], 'afspraak').max_days_ahead).toBe(60);
    expect(resolveBookingWindow([], 'aan huis').max_days_ahead).toBe(90);
    expect(resolveBookingWindow([], 'huren').max_days_ahead).toBe(180);
    expect(resolveBookingWindow([], 'meerdaags').max_days_ahead).toBe(365);
    expect(resolveBookingWindow([], 'offerte-bezoek').max_days_ahead).toBe(60);
    expect(resolveBookingWindow([], 'modelplek').max_days_ahead).toBe(60);

    // 2) Venue default row overrides spec default for any kind without its own override
    const withDefault: VenueBookingWindowRow[] = [
      { id: 'w-def', venue_id: venueId, kind: null, max_days_ahead: 90, min_lead_minutes: 60 },
    ];
    const tableFromDefault = resolveBookingWindow(withDefault, 'table');
    expect(tableFromDefault).toEqual({
      max_days_ahead: 90,
      min_lead_minutes: 60,
      source: 'venue_default',
    });

    // 3) Kind override takes precedence over venue default
    const withOverride: VenueBookingWindowRow[] = [
      ...withDefault,
      { id: 'w-grp', venue_id: venueId, kind: 'group', max_days_ahead: 365, min_lead_minutes: 1440 },
    ];
    const groupOverride = resolveBookingWindow(withOverride, 'group');
    expect(groupOverride).toEqual({
      max_days_ahead: 365,
      min_lead_minutes: 1440,
      source: 'kind_override',
    });
    // Non-overridden kind still falls back to venue default
    expect(resolveBookingWindow(withOverride, 'table').max_days_ahead).toBe(90);
  });

  it('enforces minimum lead time and max_days_ahead strictly', () => {
    const nowIso = brusselsLocalToIso('2026-06-10', '10:00');
    const slotAt1130 = brusselsLocalToIso('2026-06-10', '11:30');
    const slotAt1200 = brusselsLocalToIso('2026-06-10', '12:00');
    const day90Slot = brusselsLocalToIso(addDaysYmd('2026-06-10', 90), '19:00');
    const day91Slot = brusselsLocalToIso(addDaysYmd('2026-06-10', 91), '19:00');

    // 120 min lead time: 11:30 refused, 12:00 allowed
    expect(isSlotWithinBookingWindow(slotAt1130, nowIso, 90, 120)).toEqual({
      ok: false,
      reason: 'IN_PAST',
    });
    expect(isSlotWithinBookingWindow(slotAt1200, nowIso, 90, 120)).toEqual({ ok: true });

    // Window boundary: day 90 allowed, day 91 refused
    expect(isSlotWithinBookingWindow(day90Slot, nowIso, 90, 120)).toEqual({ ok: true });
    expect(isSlotWithinBookingWindow(day91Slot, nowIso, 90, 120)).toEqual({
      ok: false,
      reason: 'OUTSIDE_BOOKING_WINDOW',
    });
  });

  it('handles Europe/Brussels DST spring-forward edge (last Sunday of March: 2026-03-29)', () => {
    // 2026-03-29 01:30 CET (UTC+1) = 00:30 UTC; at 02:00 clocks spring forward to 03:00 CEST (UTC+2).
    // 120 minutes after 01:30 CET is 04:30 CEST (02:30 UTC), NOT 03:30 CEST (only 60 elapsed minutes)!
    const nowBeforeJump = brusselsLocalToIso('2026-03-29', '01:30'); // 00:30Z
    const slotAt0330Cest = brusselsLocalToIso('2026-03-29', '03:30'); // 01:30Z (60m elapsed)
    const slotAt0430Cest = brusselsLocalToIso('2026-03-29', '04:30'); // 02:30Z (120m elapsed)

    expect(isSlotWithinBookingWindow(slotAt0330Cest, nowBeforeJump, 30, 120)).toEqual({
      ok: false,
      reason: 'IN_PAST',
    });
    expect(isSlotWithinBookingWindow(slotAt0430Cest, nowBeforeJump, 30, 120)).toEqual({
      ok: true,
    });

    // Local Brussels midnight boundary after spring-forward (2026-03-29 + 14 days = 2026-04-12 in CEST)
    const day14Late = brusselsLocalToIso('2026-04-12', '23:30'); // 21:30Z (still Apr 12 in Brussels)
    const day15Early = brusselsLocalToIso('2026-04-13', '00:30'); // 22:30Z on Apr 12 UTC, but Apr 13 in Brussels!
    expect(isSlotWithinBookingWindow(day14Late, nowBeforeJump, 14, 0)).toEqual({ ok: true });
    expect(isSlotWithinBookingWindow(day15Early, nowBeforeJump, 14, 0)).toEqual({
      ok: false,
      reason: 'OUTSIDE_BOOKING_WINDOW',
    });
  });

  it('handles Europe/Brussels DST fall-back edge (last Sunday of October: 2026-10-25)', () => {
    // 2026-10-25 01:30 CEST (UTC+2) = 23:30Z on Oct 24.
    // Clocks fall back at 03:00 CEST -> 02:00 CET (UTC+1).
    // 180 real minutes after 23:30Z is 02:30Z = 03:30 CET; 03:00 CET (02:00Z) is 150 real minutes.
    const nowBeforeFallback = brusselsLocalToIso('2026-10-25', '01:30'); // 2026-10-24T23:30:00.000Z
    const slotAt0300Cet = brusselsLocalToIso('2026-10-25', '03:00'); // 2026-10-25T02:00:00.000Z (150m)
    const slotAt0330Cet = brusselsLocalToIso('2026-10-25', '03:30'); // 2026-10-25T02:30:00.000Z (180m)

    expect(isSlotWithinBookingWindow(slotAt0300Cet, nowBeforeFallback, 30, 180)).toEqual({
      ok: false,
      reason: 'IN_PAST',
    });
    expect(isSlotWithinBookingWindow(slotAt0330Cet, nowBeforeFallback, 30, 180)).toEqual({
      ok: true,
    });

    // Local Brussels date on Oct 25 + 30 days = 2026-11-24 (in CET)
    const day30 = brusselsLocalToIso('2026-11-24', '23:00');
    const day31 = brusselsLocalToIso('2026-11-25', '00:15');
    expect(isSlotWithinBookingWindow(day30, nowBeforeFallback, 30, 0)).toEqual({ ok: true });
    expect(isSlotWithinBookingWindow(day31, nowBeforeFallback, 30, 0)).toEqual({
      ok: false,
      reason: 'OUTSIDE_BOOKING_WINDOW',
    });
  });

  it('builds Monday-first month grids within the 42-day RPC cap and weekend chips', () => {
    // December 2026 starts on a Tuesday -> 1 leading Monday (2026-11-30)
    const dec = buildMonthGrid(2026, 12);
    expect(dec.from).toBe('2026-11-30');
    expect(dec.cells.length).toBeLessThanOrEqual(42);
    expect(dec.cells.length % 7).toBe(0);
    // First cell is always Monday (UTC day === 1)
    expect(new Date(`${dec.from}T12:00:00Z`).getUTCDay()).toBe(1);

    const chips = getNextWeekendChips('2026-12-21', '2027-01-10', 'nl-BE', 4);
    expect(chips.length).toBe(3); // Dec 26, Jan 2, Jan 9
    expect(chips[0]?.date).toBe('2026-12-26');
    expect(chips[0]?.label.toLowerCase()).toContain('26');

    expect(isRangeBookingKind('rental')).toBe(true);
    expect(isRangeBookingKind('multi_day')).toBe(true);
    expect(isRangeBookingKind('table')).toBe(false);
    expect(mapBookingErrorToI18nKey('OUTSIDE_BOOKING_WINDOW')).toBe('errors.outsideWindow');
  });
});
