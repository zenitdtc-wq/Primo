/**
 * Belgian KBO / enterprise number validator (PRIMO_SPEC.md §7.8).
 * Format: 10 digits starting with 0 or 1, displayed as 0xxx.xxx.xxx.
 * Check: last 2 digits = 97 - (first 8 digits mod 97).
 */
export function normalizeKboDigits(raw: string): string {
  return raw.trim().replace(/^BE/i, '').replace(/[.\s-]/g, '');
}

export function isValidKbo(raw: string): boolean {
  const digits = normalizeKboDigits(raw);
  if (!/^[01]\d{9}$/.test(digits)) {
    return false;
  }
  const prefix = Number(digits.slice(0, 8));
  const check = Number(digits.slice(8, 10));
  const expected = 97 - (prefix % 97);
  return check === expected;
}

export function formatKbo(raw: string): string {
  const digits = normalizeKboDigits(raw);
  if (digits.length !== 10) return raw.trim();
  return `${digits.slice(0, 4)}.${digits.slice(4, 7)}.${digits.slice(7, 10)}`;
}

export function formatKboWithBe(raw: string): string {
  const digits = normalizeKboDigits(raw);
  if (digits.length !== 10) return raw.trim();
  return `BE${digits.slice(0, 4)}.${digits.slice(4, 7)}.${digits.slice(7, 10)}`;
}
