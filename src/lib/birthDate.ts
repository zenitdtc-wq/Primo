export const DEFAULT_MIN_BIRTH_AGE = 13;
export const MIN_BIRTH_YEAR = 1920;

export const MONTH_I18N_KEYS = [
  'months.jan',
  'months.feb',
  'months.mar',
  'months.apr',
  'months.may',
  'months.jun',
  'months.jul',
  'months.aug',
  'months.sep',
  'months.oct',
  'months.nov',
  'months.dec',
] as const;

export interface BirthDateParts {
  day: string;
  month: string;
  year: string;
}

export const EMPTY_BIRTH_DATE_PARTS: BirthDateParts = {
  day: '',
  month: '',
  year: '',
};

export interface BirthDateOptions {
  minAge?: number;
  minYear?: number;
  referenceYear?: number;
}

export type BirthDateErrorCode = 'required' | 'incomplete' | 'invalid';

export type BirthDateValidationResult =
  | { valid: true; iso: string | null }
  | { valid: false; error: BirthDateErrorCode };

export function isLeapYear(year: number): boolean {
  if (!Number.isInteger(year)) return false;
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Returns the number of calendar days in a given 1-based month (1..12).
 * - If month is null/unset: 31.
 * - If month is February (2) and year is null/unset: 29 (so a leap-day user can pick 29 before year).
 * - If month is February (2) and year is set: 29 for leap years, 28 otherwise.
 */
export function daysInMonth(month: number | null, year: number | null): number {
  if (month === null || !Number.isInteger(month) || month < 1 || month > 12) {
    return 31;
  }
  if (month === 2) {
    if (year === null || !Number.isInteger(year)) return 29;
    return isLeapYear(year) ? 29 : 28;
  }
  if (month === 4 || month === 6 || month === 9 || month === 11) {
    return 30;
  }
  return 31;
}

export function getMaxBirthYear(options: BirthDateOptions = {}): number {
  const minAge = options.minAge ?? DEFAULT_MIN_BIRTH_AGE;
  const referenceYear = options.referenceYear ?? new Date().getFullYear();
  return referenceYear - minAge;
}

/**
 * Returns birth years in descending order from (referenceYear - minAge) down to minYear (default 1920).
 */
export function getBirthYears(options: BirthDateOptions = {}): number[] {
  const maxYear = getMaxBirthYear(options);
  const minYear = options.minYear ?? MIN_BIRTH_YEAR;
  if (maxYear < minYear) return [];
  const years: number[] = [];
  for (let y = maxYear; y >= minYear; y -= 1) {
    years.push(y);
  }
  return years;
}

export function hasAnyBirthDatePart(parts: BirthDateParts): boolean {
  return parts.day !== '' || parts.month !== '' || parts.year !== '';
}

export function parseBirthDateIso(iso: string | null | undefined): BirthDateParts {
  if (!iso) return { ...EMPTY_BIRTH_DATE_PARTS };
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return { ...EMPTY_BIRTH_DATE_PARTS };

  const yearNum = Number(match[1]);
  const monthNum = Number(match[2]);
  const dayNum = Number(match[3]);
  if (monthNum < 1 || monthNum > 12) return { ...EMPTY_BIRTH_DATE_PARTS };
  const maxDay = daysInMonth(monthNum, yearNum);
  if (dayNum < 1 || dayNum > maxDay) return { ...EMPTY_BIRTH_DATE_PARTS };

  return {
    day: String(dayNum),
    month: String(monthNum),
    year: String(yearNum),
  };
}

/**
 * Converts day/month/year parts into an ISO YYYY-MM-DD date string, or null if empty/partial/invalid.
 */
export function toIsoBirthDate(
  parts: BirthDateParts,
  options: BirthDateOptions = {},
): string | null {
  if (!parts.day || !parts.month || !parts.year) return null;

  const dayNum = Number(parts.day);
  const monthNum = Number(parts.month);
  const yearNum = Number(parts.year);

  if (
    !Number.isInteger(dayNum) ||
    !Number.isInteger(monthNum) ||
    !Number.isInteger(yearNum)
  ) {
    return null;
  }

  const minYear = options.minYear ?? MIN_BIRTH_YEAR;
  const maxYear = getMaxBirthYear(options);
  if (yearNum < minYear || yearNum > maxYear) return null;
  if (monthNum < 1 || monthNum > 12) return null;

  const maxDay = daysInMonth(monthNum, yearNum);
  if (dayNum < 1 || dayNum > maxDay) return null;

  const yyyy = String(yearNum).padStart(4, '0');
  const mm = String(monthNum).padStart(2, '0');
  const dd = String(dayNum).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export interface ValidateBirthDateOptions extends BirthDateOptions {
  required?: boolean;
}

/**
 * Validates day/month/year birth date parts.
 * - `required` defaults to `true` (empty => invalid: 'required').
 * - When `required` is `false`, completely empty parts are valid with `iso: null`,
 *   while partial input (1 or 2 fields set) returns `{ valid: false, error: 'incomplete' }`.
 */
export function validateBirthDate(
  parts: BirthDateParts,
  options: ValidateBirthDateOptions = {},
): BirthDateValidationResult {
  const required = options.required ?? true;
  const hasDay = parts.day.trim() !== '';
  const hasMonth = parts.month.trim() !== '';
  const hasYear = parts.year.trim() !== '';

  if (!hasDay && !hasMonth && !hasYear) {
    if (required) {
      return { valid: false, error: 'required' };
    }
    return { valid: true, iso: null };
  }

  if (!hasDay || !hasMonth || !hasYear) {
    return { valid: false, error: 'incomplete' };
  }

  const iso = toIsoBirthDate(parts, options);
  if (!iso) {
    return { valid: false, error: 'invalid' };
  }

  return { valid: true, iso };
}
