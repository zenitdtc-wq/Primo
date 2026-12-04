import type { SupportedLocale } from '@/i18n/messages';

export const PRIMO_TIMEZONE = 'Europe/Brussels';

export function formatBrusselsDate(iso: string | Date, locale: SupportedLocale = 'nl-BE'): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(locale, {
    timeZone: PRIMO_TIMEZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(date);
}

export function formatBrusselsTime(iso: string | Date, locale: SupportedLocale = 'nl-BE'): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(locale, {
    timeZone: PRIMO_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatBrusselsDateTime(iso: string | Date, locale: SupportedLocale = 'nl-BE'): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(locale, {
    timeZone: PRIMO_TIMEZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/**
 * Converts a local Brussels calendar date ("YYYY-MM-DD") and clock time ("HH:MM")
 * into an exact UTC ISO-8601 timestamptz string, accurately handling CET (UTC+1)
 * and CEST (UTC+2) DST offsets without fake-UTC bugs.
 */
export function brusselsLocalToIso(dateStr: string, timeStr: string): string {
  const dateParts = dateStr.split('-').map(Number);
  const timeParts = timeStr.split(':').map(Number);
  const year = dateParts[0];
  const month = dateParts[1];
  const day = dateParts[2];
  const hour = timeParts[0];
  const minute = timeParts[1];

  if (
    !year ||
    !month ||
    !day ||
    hour === undefined ||
    minute === undefined ||
    Number.isNaN(year) ||
    Number.isNaN(month) ||
    Number.isNaN(day) ||
    Number.isNaN(hour) ||
    Number.isNaN(minute)
  ) {
    throw new Error('Invalid date or time format');
  }

  // Start with a UTC guess equal to wall-clock fields, then adjust by the Brussels offset at that instant.
  const utcGuess = new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0));
  const offsetMinutes = getBrusselsOffsetMinutes(utcGuess);
  const adjusted = new Date(utcGuess.getTime() - offsetMinutes * 60_000);

  // Re-check offset once in case the guess crossed a DST boundary.
  const refinedOffset = getBrusselsOffsetMinutes(adjusted);
  const finalDate =
    refinedOffset === offsetMinutes
      ? adjusted
      : new Date(utcGuess.getTime() - refinedOffset * 60_000);

  return finalDate.toISOString();
}

export function getBrusselsOffsetMinutes(date: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: PRIMO_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? '0');
  const hour = get('hour') === 24 ? 0 : get('hour');
  const asUtcMs = Date.UTC(get('year'), get('month') - 1, get('day'), hour, get('minute'), get('second'));
  return Math.round((asUtcMs - date.getTime()) / 60_000);
}
