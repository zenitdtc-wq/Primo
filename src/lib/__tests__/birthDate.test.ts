import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MIN_BIRTH_AGE,
  EMPTY_BIRTH_DATE_PARTS,
  MIN_BIRTH_YEAR,
  daysInMonth,
  getBirthYears,
  isLeapYear,
  parseBirthDateIso,
  toIsoBirthDate,
  validateBirthDate,
} from '@/lib/birthDate';

describe('birthDate helpers (P04)', () => {
  it('calculates leap years and daysInMonth accurately (feb 2024 = 29, feb 2025 = 28)', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2025)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(1900)).toBe(false);

    expect(daysInMonth(2, 2024)).toBe(29);
    expect(daysInMonth(2, 2025)).toBe(28);
    expect(daysInMonth(2, null)).toBe(29);
    expect(daysInMonth(null, null)).toBe(31);
    expect(daysInMonth(4, 2025)).toBe(30);
    expect(daysInMonth(6, 2025)).toBe(30);
    expect(daysInMonth(9, 2025)).toBe(30);
    expect(daysInMonth(11, 2025)).toBe(30);
    expect(daysInMonth(1, 2025)).toBe(31);
    expect(daysInMonth(3, 1987)).toBe(31);
  });

  it('builds descending years from (currentYear - 13) down to 1920 by default', () => {
    expect(DEFAULT_MIN_BIRTH_AGE).toBe(13);
    expect(MIN_BIRTH_YEAR).toBe(1920);

    const years = getBirthYears({ referenceYear: 2026 });
    expect(years[0]).toBe(2013);
    expect(years[years.length - 1]).toBe(1920);
    expect(years.length).toBe(2013 - 1920 + 1);
    for (let i = 1; i < years.length; i += 1) {
      expect(years[i]).toBe((years[i - 1] ?? 0) - 1);
    }
  });

  it('formats valid parts to ISO YYYY-MM-DD and round-trips via parseBirthDateIso', () => {
    expect(toIsoBirthDate({ day: '14', month: '3', year: '1987' }, { referenceYear: 2026 })).toBe(
      '1987-03-14',
    );
    expect(toIsoBirthDate({ day: '5', month: '11', year: '1999' }, { referenceYear: 2026 })).toBe(
      '1999-11-05',
    );
    expect(toIsoBirthDate({ day: '29', month: '2', year: '2004' }, { referenceYear: 2026 })).toBe(
      '2004-02-29',
    );

    expect(parseBirthDateIso('1987-03-14')).toEqual({ day: '14', month: '3', year: '1987' });
    expect(parseBirthDateIso('1999-11-05')).toEqual({ day: '5', month: '11', year: '1999' });
    expect(parseBirthDateIso(null)).toEqual(EMPTY_BIRTH_DATE_PARTS);
    expect(parseBirthDateIso('')).toEqual(EMPTY_BIRTH_DATE_PARTS);
    expect(parseBirthDateIso('2025-02-29')).toEqual(EMPTY_BIRTH_DATE_PARTS);
  });

  it('treats empty, partial, out-of-range, and invalid calendar dates as invalid when required', () => {
    // Empty = invalid (required by default)
    expect(toIsoBirthDate(EMPTY_BIRTH_DATE_PARTS, { referenceYear: 2026 })).toBeNull();
    expect(validateBirthDate(EMPTY_BIRTH_DATE_PARTS, { referenceYear: 2026 })).toEqual({
      valid: false,
      error: 'required',
    });

    // Empty = allowed when optional (required: false)
    expect(
      validateBirthDate(EMPTY_BIRTH_DATE_PARTS, { required: false, referenceYear: 2026 }),
    ).toEqual({
      valid: true,
      iso: null,
    });

    // Partial input is invalid even when optional
    expect(
      validateBirthDate({ day: '14', month: '3', year: '' }, { required: false, referenceYear: 2026 }),
    ).toEqual({
      valid: false,
      error: 'incomplete',
    });

    // Non-leap Feb 29 (e.g. 2005 or 2025) is invalid
    expect(
      validateBirthDate({ day: '29', month: '2', year: '2005' }, { referenceYear: 2026 }),
    ).toEqual({
      valid: false,
      error: 'invalid',
    });
    expect(
      toIsoBirthDate({ day: '29', month: '2', year: '2025' }, { minAge: 0, referenceYear: 2026 }),
    ).toBeNull();

    // Year above maxYear (younger than minAge) or below 1920 is invalid
    expect(
      validateBirthDate({ day: '1', month: '1', year: '2014' }, { referenceYear: 2026 }),
    ).toEqual({
      valid: false,
      error: 'invalid',
    });
    expect(
      validateBirthDate({ day: '1', month: '1', year: '1919' }, { referenceYear: 2026 }),
    ).toEqual({
      valid: false,
      error: 'invalid',
    });
  });
});
