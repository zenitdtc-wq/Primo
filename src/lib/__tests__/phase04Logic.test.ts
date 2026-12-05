import { describe, expect, it } from 'vitest';
import {
  buildBookingIcs,
  computeCartTotalCents,
  computeOrderAgeRequirement,
  defaultBookingSettings,
  groupSlotsByDayPart,
  isWithinFreeCancelWindow,
  mapBookingErrorToI18nKey,
  mergeBookingSettings,
  mergeExtraFieldSchemas,
  type SlotWithStatusRow,
} from '@/lib/bookingCore';

describe('Phase 04 pure domain logic (§5.0, §5.1, §5.2, §9)', () => {
  it('computes strictest Belgian alcohol age requirement across cart items (18 > 16 > none)', () => {
    expect(computeOrderAgeRequirement([{ age_restricted: 'none', quantity: 2 }])).toBe('none');
    expect(
      computeOrderAgeRequirement([
        { age_restricted: 'none', quantity: 1 },
        { age_restricted: '16', quantity: 2 },
      ]),
    ).toBe('16');
    expect(
      computeOrderAgeRequirement([
        { age_restricted: '16', quantity: 1 },
        { age_restricted: '18', quantity: 1 },
      ]),
    ).toBe('18');
    expect(computeOrderAgeRequirement([{ age_restricted: '18', quantity: 0 }])).toBe('none');
  });

  it('computes cart totals in integer cents without float rounding drift', () => {
    expect(
      computeCartTotalCents([
        { unit_price_cents: 360, quantity: 2 },
        { unit_price_cents: 1150, quantity: 1 },
      ]),
    ).toBe(1870);
  });

  it('groups slots by day part for Horeca (Lunch / Avond) and Afspraak (Voormiddag / Namiddag / Avond)', () => {
    const mkSlot = (
      hour: string,
      day_part: SlotWithStatusRow['day_part'],
      status: SlotWithStatusRow['slot_status'] = 'free',
    ): SlotWithStatusRow => ({
      slot_start: `2027-01-14T${hour}:00Z`,
      slot_end: `2027-01-14T${hour}:30Z`,
      slot_status: status,
      day_part,
      remaining_capacity: status === 'full' ? 0 : status === 'last' ? 1 : 3,
      available_staff_ids: [],
      recommended_staff_id: null,
      available_resource_ids: [],
      recommended_resource_id: null,
    });

    const horecaGroups = groupSlotsByDayPart(
      [mkSlot('18', 'evening', 'last'), mkSlot('11', 'lunch', 'free'), mkSlot('19', 'evening', 'full')],
      'horeca',
    );
    expect(horecaGroups.map((g) => g.dayPart)).toEqual(['lunch', 'evening']);
    expect(horecaGroups[1]!.slots).toHaveLength(2);

    const apptGroups = groupSlotsByDayPart(
      [mkSlot('14', 'afternoon'), mkSlot('09', 'morning'), mkSlot('18', 'evening')],
      'appointment',
    );
    expect(apptGroups.map((g) => g.dayPart)).toEqual(['morning', 'afternoon', 'evening']);
  });

  it('merges category and service extra_fields_schema purely from config (no category hard-coding)', () => {
    const merged = mergeExtraFieldSchemas(
      {
        fields: [
          {
            key: 'hair_length',
            type: 'select',
            label_nl: 'Haarlengte',
            label_en: 'Hair length',
            options_nl: ['Kort', 'Lang'],
            options_en: ['Short', 'Long'],
          },
        ],
      },
      {
        fields: [
          {
            key: 'allergy_note',
            type: 'text',
            label_nl: 'Allergie verf',
            label_en: 'Dye allergy',
            required: true,
          },
        ],
      },
    );
    expect(merged).toHaveLength(2);
    expect(merged.map((f) => f.key)).toEqual(['hair_length', 'allergy_note']);
    expect(merged[1]!.required).toBe(true);
  });

  it('maps every Phase 04 SQL error code to its exact i18n key', () => {
    expect(mapBookingErrorToI18nKey('AGE_CONFIRMATION_REQUIRED')).toBe('errors.ageRequired');
    expect(mapBookingErrorToI18nKey('RETURNING_ONLY')).toBe('booking.returningOnly');
    expect(mapBookingErrorToI18nKey('NO_SHOW_LIMIT')).toBe('errors.noShowLimit');
    expect(mapBookingErrorToI18nKey('OUTSIDE_GRID')).toBe('errors.outsideGrid');
    expect(mapBookingErrorToI18nKey('OUTSIDE_BOOKING_WINDOW')).toBe('errors.outsideWindow');
    expect(mapBookingErrorToI18nKey('OUTSIDE_SERVICE_AREA')).toBe('errors.outsideServiceArea');
    expect(mapBookingErrorToI18nKey('SERIES_EXHAUSTED')).toBe('errors.seriesExhausted');
    expect(mapBookingErrorToI18nKey('MAX_PARTY_EXCEEDED')).toBe('errors.maxPartyExceeded');
    expect(mapBookingErrorToI18nKey('ORDER_COLLECT_DISABLED')).toBe('errors.orderCollectDisabled');
    expect(mapBookingErrorToI18nKey('OUT_OF_STOCK')).toBe('errors.outOfStock');
  });

  it('generates valid RFC 5545 .ics calendar payload for Zet in mijn agenda', () => {
    const ics = buildBookingIcs({
      id: 'bk-123',
      venueName: 'Café De Linde',
      address: 'Grote Markt 12, 2300 Turnhout',
      summary: '4 personen',
      startAt: '2027-01-14T18:00:00.000Z',
      endAt: '2027-01-14T20:00:00.000Z',
      notes: 'Verjaardag',
    });
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('UID:bk-123@primoapp.org');
    expect(ics).toContain('DTSTART:20270114T180000Z');
    expect(ics).toContain('DTEND:20270114T200000Z');
    expect(ics).toContain('SUMMARY:Café De Linde — 4 personen');
    expect(ics).toContain('LOCATION:Grote Markt 12\\, 2300 Turnhout');
    expect(ics).toContain('END:VCALENDAR');
  });

  it('evaluates free cancellation window and enforces deposit_enabled = false', () => {
    expect(
      isWithinFreeCancelWindow('2027-01-15T18:00:00.000Z', 24, '2027-01-14T17:00:00.000Z'),
    ).toBe(true);
    expect(
      isWithinFreeCancelWindow('2027-01-15T18:00:00.000Z', 24, '2027-01-15T10:00:00.000Z'),
    ).toBe(false);

    const merged = mergeBookingSettings('horeca', {
      free_cancel_hours: 48,
      deposit_enabled: true,
    });
    expect(merged.free_cancel_hours).toBe(48);
    expect(merged.deposit_enabled).toBe(false);
    expect(defaultBookingSettings('appointment').allow_staff_choice).toBe(true);
  });
});
