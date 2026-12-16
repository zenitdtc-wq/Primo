import type { OpeningHourRow } from '@/lib/bookingCore';

export interface OpeningStatusResult {
  hasHours: boolean;
  isOpen: boolean;
  /** Compact local time string for the active closing window (e.g. "23u" or "18u30" in nl-BE, "23:00" in en) */
  closesAt: string | null;
  /** Compact local time string for next opening today if currently closed before opening */
  opensAt: string | null;
  /** Today's JS weekday (0 = Sun .. 6 = Sat) in Europe/Brussels */
  todayWeekday: number;
}

export interface WeeklyHourDisplay {
  weekday: number;
  dayKey:
    | 'days.mon'
    | 'days.tue'
    | 'days.wed'
    | 'days.thu'
    | 'days.fri'
    | 'days.sat'
    | 'days.sun';
  isToday: boolean;
  slots: Array<{ opens: string; closes: string }>;
}

const WEEKDAY_ORDER_MON_FIRST: ReadonlyArray<{
  weekday: number;
  dayKey: WeeklyHourDisplay['dayKey'];
}> = [
  { weekday: 1, dayKey: 'days.mon' },
  { weekday: 2, dayKey: 'days.tue' },
  { weekday: 3, dayKey: 'days.wed' },
  { weekday: 4, dayKey: 'days.thu' },
  { weekday: 5, dayKey: 'days.fri' },
  { weekday: 6, dayKey: 'days.sat' },
  { weekday: 0, dayKey: 'days.sun' },
];

function parseTimeToMinutes(raw: string): number | null {
  const parts = raw.trim().split(':');
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

export function formatCompactHour(raw: string, locale: string): string {
  const parts = raw.trim().split(':');
  const h = Number(parts[0]);
  const m = Number(parts[1] ?? 0);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return raw;
  const displayH = h === 24 ? 0 : h;
  if (locale.startsWith('nl')) {
    return m === 0 ? `${displayH}u` : `${displayH}u${String(m).padStart(2, '0')}`;
  }
  return `${String(displayH).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function getBrusselsNow(now: Date): { weekday: number; minutesOfDay: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Brussels',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const wdStr = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');

  const wdMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return {
    weekday: wdMap[wdStr] ?? now.getDay(),
    minutesOfDay: (hour === 24 ? 0 : hour) * 60 + minute,
  };
}

/**
 * Computes the live opening status for a venue in Europe/Brussels timezone.
 */
export function computeOpeningStatus(
  hours: ReadonlyArray<Pick<OpeningHourRow, 'weekday' | 'opens' | 'closes'>>,
  locale: string,
  now: Date = new Date(),
): OpeningStatusResult {
  const { weekday: todayWeekday, minutesOfDay } = getBrusselsNow(now);

  if (hours.length === 0) {
    return {
      hasHours: false,
      isOpen: false,
      closesAt: null,
      opensAt: null,
      todayWeekday,
    };
  }

  const todaySlots = hours
    .filter((h) => h.weekday === todayWeekday)
    .map((h) => ({
      opensRaw: h.opens,
      closesRaw: h.closes,
      opensMin: parseTimeToMinutes(h.opens),
      closesMin: parseTimeToMinutes(h.closes),
    }))
    .filter((s) => s.opensMin !== null && s.closesMin !== null)
    .sort((a, b) => (a.opensMin ?? 0) - (b.opensMin ?? 0));

  for (const slot of todaySlots) {
    if (minutesOfDay >= slot.opensMin! && minutesOfDay < slot.closesMin!) {
      return {
        hasHours: true,
        isOpen: true,
        closesAt: formatCompactHour(slot.closesRaw, locale),
        opensAt: null,
        todayWeekday,
      };
    }
  }

  const upcomingToday = todaySlots.find((s) => s.opensMin! > minutesOfDay);
  if (upcomingToday) {
    return {
      hasHours: true,
      isOpen: false,
      closesAt: null,
      opensAt: formatCompactHour(upcomingToday.opensRaw, locale),
      todayWeekday,
    };
  }

  return {
    hasHours: true,
    isOpen: false,
    closesAt: null,
    opensAt: null,
    todayWeekday,
  };
}

/**
 * Formats Mon..Sun weekly opening hours for Over ons and the Practical sheet.
 */
export function buildWeeklyHoursDisplay(
  hours: ReadonlyArray<Pick<OpeningHourRow, 'weekday' | 'opens' | 'closes'>>,
  locale: string,
  now: Date = new Date(),
): WeeklyHourDisplay[] {
  const { weekday: todayWeekday } = getBrusselsNow(now);

  return WEEKDAY_ORDER_MON_FIRST.map(({ weekday, dayKey }) => {
    const slots = hours
      .filter((h) => h.weekday === weekday)
      .sort((a, b) => (parseTimeToMinutes(a.opens) ?? 0) - (parseTimeToMinutes(b.opens) ?? 0))
      .map((h) => ({
        opens: formatCompactHour(h.opens, locale),
        closes: formatCompactHour(h.closes, locale),
      }));
    return {
      weekday,
      dayKey,
      isToday: weekday === todayWeekday,
      slots,
    };
  });
}
