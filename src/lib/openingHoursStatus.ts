import type { ClosureRow, OpeningHourRow } from '@/lib/bookingCore';

export interface ResolvedClosureOccurrence {
  closure: ClosureRow;
  dateFrom: string; // YYYY-MM-DD (resolved for the active occurrence year)
  dateTo: string; // YYYY-MM-DD
  reason: string;
}

export interface OpeningStatusResult {
  hasHours: boolean;
  isOpen: boolean;
  /** Compact local time string for the active closing window (e.g. "23u" or "18u30" in nl-BE, "23:00" in en) */
  closesAt: string | null;
  /** Compact local time string for next opening today if currently closed before opening */
  opensAt: string | null;
  /** Today's JS weekday (0 = Sun .. 6 = Sat) in Europe/Brussels */
  todayWeekday: number;
  /** Active full-day/multi-day vacation or closure covering today, if any */
  activeClosure: ResolvedClosureOccurrence | null;
  /** True when today's active windows come from a custom_hours override */
  isExceptionalHours: boolean;
  /** Formatted exceptional hours string for today (e.g. "10u–16u"), if any */
  exceptionalHoursText: string | null;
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

export interface ClosurePreset {
  id: 'christmas' | 'construction' | '1week' | '2weeks';
  labelId: string;
  dateFrom: string;
  dateTo: string;
  reason: string;
  repeatYearly: boolean;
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

export function parseTimeToMinutes(raw: string): number | null {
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

function parseYmdParts(ymd: string): [number, number, number] | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function formatYmdUtc(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addYmdDays(ymd: string, days: number): string {
  const p = parseYmdParts(ymd);
  if (!p) return ymd;
  return formatYmdUtc(new Date(Date.UTC(p[0], p[1] - 1, p[2] + days)));
}

function diffYmdDays(fromYmd: string, toYmd: string): number {
  const a = parseYmdParts(fromYmd);
  const b = parseYmdParts(toYmd);
  if (!a || !b) return -1;
  const msA = Date.UTC(a[0], a[1] - 1, a[2]);
  const msB = Date.UTC(b[0], b[1] - 1, b[2]);
  return Math.round((msB - msA) / 86_400_000);
}

function daysInMonthUtc(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

function makeClampedYmd(year: number, month1Based: number, day: number): string {
  const clampedDay = Math.min(day, daysInMonthUtc(year, month1Based));
  return `${String(year).padStart(4, '0')}-${String(month1Based).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

/**
 * Resolves whether a closure row (closed or custom_hours) applies on targetYmd (YYYY-MM-DD),
 * mirroring Postgres `effective_hours_for()` 1:1 — including repeat_yearly, year-boundary
 * spans (e.g. Kerstvakantie 24/12–2/1) and Feb 29 clamping to Feb 28 in non-leap years.
 */
export function resolveClosureOccurrenceForDate(
  closure: ClosureRow,
  targetYmd: string,
): ResolvedClosureOccurrence | null {
  const fromParts = parseYmdParts(closure.date_from);
  const toParts = parseYmdParts(closure.date_to);
  const targetParts = parseYmdParts(targetYmd);
  if (!fromParts || !toParts || !targetParts) return null;

  const span = diffYmdDays(closure.date_from, closure.date_to);
  if (span < 0) return null;

  if (!closure.repeat_yearly) {
    if (targetYmd >= closure.date_from && targetYmd <= closure.date_to) {
      return {
        closure,
        dateFrom: closure.date_from,
        dateTo: closure.date_to,
        reason: closure.reason ?? '',
      };
    }
    return null;
  }

  if (span >= 365) {
    if (targetYmd >= closure.date_from) {
      return {
        closure,
        dateFrom: closure.date_from,
        dateTo: closure.date_to,
        reason: closure.reason ?? '',
      };
    }
    return null;
  }

  const [startYear, startMonth, startDay] = fromParts;
  const [targetYear] = targetParts;

  // Check current target year and previous year (handles Dec 24 -> Jan 2 wrap-around)
  for (const candYear of [targetYear, targetYear - 1]) {
    if (candYear < startYear) continue;
    const occStart = makeClampedYmd(candYear, startMonth, startDay);
    if (occStart < closure.date_from) continue;
    const occEnd = addYmdDays(occStart, span);
    if (targetYmd >= occStart && targetYmd <= occEnd) {
      return {
        closure,
        dateFrom: occStart,
        dateTo: occEnd,
        reason: closure.reason ?? '',
      };
    }
  }

  return null;
}

export function closureAppliesOnDate(closure: ClosureRow, targetYmd: string): boolean {
  return resolveClosureOccurrenceForDate(closure, targetYmd) !== null;
}

export function findActiveClosureForDate(
  closures: ReadonlyArray<ClosureRow>,
  targetYmd: string,
): ResolvedClosureOccurrence | null {
  for (const c of closures) {
    if ((c.kind ?? 'closed') !== 'closed') continue;
    const occ = resolveClosureOccurrenceForDate(c, targetYmd);
    if (occ) return occ;
  }
  return null;
}

export function findCustomHoursForDate(
  closures: ReadonlyArray<ClosureRow>,
  targetYmd: string,
): Array<{ opens: string; closes: string; reason: string }> {
  const rows: Array<{ opens: string; closes: string; reason: string }> = [];
  for (const c of closures) {
    if (c.kind !== 'custom_hours' || !c.opens || !c.closes) continue;
    if (c.opens.slice(0, 5) === c.closes.slice(0, 5)) continue;
    if (closureAppliesOnDate(c, targetYmd)) {
      rows.push({ opens: c.opens, closes: c.closes, reason: c.reason ?? '' });
    }
  }
  return rows.sort((a, b) => (parseTimeToMinutes(a.opens) ?? 0) - (parseTimeToMinutes(b.opens) ?? 0));
}

export function findUpcomingClosures(
  closures: ReadonlyArray<ClosureRow>,
  todayYmd: string,
  horizonDays = 30,
): ResolvedClosureOccurrence[] {
  const seen = new Set<string>();
  const out: ResolvedClosureOccurrence[] = [];
  for (let i = 1; i <= horizonDays; i += 1) {
    const d = addYmdDays(todayYmd, i);
    for (const c of closures) {
      if ((c.kind ?? 'closed') !== 'closed') continue;
      const occ = resolveClosureOccurrenceForDate(c, d);
      if (occ && occ.dateFrom > todayYmd) {
        const key = `${c.id ?? ''}:${occ.dateFrom}:${occ.dateTo}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push(occ);
        }
      }
    }
  }
  return out.sort((a, b) => a.dateFrom.localeCompare(b.dateFrom));
}

export function getBrusselsNowParts(now: Date): {
  ymd: string;
  weekday: number;
  minutesOfDay: number;
} {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const wdStr = get('weekday') || 'Mon';
  const hour = Number(get('hour') || '12');
  const minute = Number(get('minute') || '0');
  const ymd = `${get('year')}-${get('month')}-${get('day')}`;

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
    ymd,
    weekday: wdMap[wdStr] ?? now.getDay(),
    minutesOfDay: (hour === 24 ? 0 : hour) * 60 + minute,
  };
}

function getEffectiveDaySlots(
  hours: ReadonlyArray<Pick<OpeningHourRow, 'weekday' | 'opens' | 'closes'>>,
  closures: ReadonlyArray<ClosureRow>,
  ymd: string,
  weekday: number,
): { closed: boolean; isCustom: boolean; slots: Array<{ opensRaw: string; closesRaw: string; opensMin: number; closesMin: number }> } {
  if (findActiveClosureForDate(closures, ymd)) {
    return { closed: true, isCustom: false, slots: [] };
  }

  const custom = findCustomHoursForDate(closures, ymd);
  if (custom.length > 0) {
    const mapped = custom
      .map((h) => ({
        opensRaw: h.opens,
        closesRaw: h.closes,
        opensMin: parseTimeToMinutes(h.opens),
        closesMin: parseTimeToMinutes(h.closes),
      }))
      .filter((s): s is { opensRaw: string; closesRaw: string; opensMin: number; closesMin: number } =>
        s.opensMin !== null && s.closesMin !== null && s.opensMin !== s.closesMin,
      )
      .sort((a, b) => a.opensMin - b.opensMin);
    return { closed: false, isCustom: true, slots: mapped };
  }

  const regular = hours
    .filter((h) => h.weekday === weekday)
    .map((h) => ({
      opensRaw: h.opens,
      closesRaw: h.closes,
      opensMin: parseTimeToMinutes(h.opens),
      closesMin: parseTimeToMinutes(h.closes),
    }))
    .filter((s): s is { opensRaw: string; closesRaw: string; opensMin: number; closesMin: number } =>
      s.opensMin !== null && s.closesMin !== null && s.opensMin !== s.closesMin,
    )
    .sort((a, b) => a.opensMin - b.opensMin);

  return { closed: false, isCustom: false, slots: regular };
}

/**
 * Computes the live opening status for a venue in Europe/Brussels timezone,
 * respecting closures (including repeat_yearly), custom_hours, and after-midnight closing.
 */
export function computeOpeningStatus(
  hours: ReadonlyArray<Pick<OpeningHourRow, 'weekday' | 'opens' | 'closes'>>,
  locale: string,
  now: Date = new Date(),
  closures: ReadonlyArray<ClosureRow> = [],
): OpeningStatusResult {
  const { ymd: todayYmd, weekday: todayWeekday, minutesOfDay } = getBrusselsNowParts(now);
  const yesterdayYmd = addYmdDays(todayYmd, -1);
  const yesterdayWeekday = (todayWeekday + 6) % 7;

  // Check if we are currently inside yesterday's overnight shift (closes < opens, e.g. 18:00–02:00 at 00:30)
  const yesterdayEff = getEffectiveDaySlots(hours, closures, yesterdayYmd, yesterdayWeekday);
  for (const slot of yesterdayEff.slots) {
    if (slot.closesMin < slot.opensMin && minutesOfDay < slot.closesMin) {
      return {
        hasHours: true,
        isOpen: true,
        closesAt: formatCompactHour(slot.closesRaw, locale),
        opensAt: null,
        todayWeekday,
        activeClosure: null,
        isExceptionalHours: yesterdayEff.isCustom,
        exceptionalHoursText: yesterdayEff.isCustom
          ? yesterdayEff.slots
              .map((s) => `${formatCompactHour(s.opensRaw, locale)}–${formatCompactHour(s.closesRaw, locale)}`)
              .join(', ')
          : null,
      };
    }
  }

  const activeClosure = findActiveClosureForDate(closures, todayYmd);
  if (activeClosure) {
    return {
      hasHours: hours.length > 0 || closures.some((c) => c.kind === 'custom_hours'),
      isOpen: false,
      closesAt: null,
      opensAt: null,
      todayWeekday,
      activeClosure,
      isExceptionalHours: false,
      exceptionalHoursText: null,
    };
  }

  const todayEff = getEffectiveDaySlots(hours, closures, todayYmd, todayWeekday);
  const hasAnyHours = hours.length > 0 || todayEff.isCustom;

  if (!hasAnyHours) {
    return {
      hasHours: false,
      isOpen: false,
      closesAt: null,
      opensAt: null,
      todayWeekday,
      activeClosure: null,
      isExceptionalHours: false,
      exceptionalHoursText: null,
    };
  }

  const exceptionalHoursText = todayEff.isCustom
    ? todayEff.slots
        .map((s) => `${formatCompactHour(s.opensRaw, locale)}–${formatCompactHour(s.closesRaw, locale)}`)
        .join(', ')
    : null;

  for (const slot of todayEff.slots) {
    const endMin = slot.closesMin < slot.opensMin ? slot.closesMin + 1440 : slot.closesMin;
    if (minutesOfDay >= slot.opensMin && minutesOfDay < endMin) {
      return {
        hasHours: true,
        isOpen: true,
        closesAt: formatCompactHour(slot.closesRaw, locale),
        opensAt: null,
        todayWeekday,
        activeClosure: null,
        isExceptionalHours: todayEff.isCustom,
        exceptionalHoursText,
      };
    }
  }

  const upcomingToday = todayEff.slots.find((s) => s.opensMin > minutesOfDay);
  if (upcomingToday) {
    return {
      hasHours: true,
      isOpen: false,
      closesAt: null,
      opensAt: formatCompactHour(upcomingToday.opensRaw, locale),
      todayWeekday,
      activeClosure: null,
      isExceptionalHours: todayEff.isCustom,
      exceptionalHoursText,
    };
  }

  return {
    hasHours: true,
    isOpen: false,
    closesAt: null,
    opensAt: null,
    todayWeekday,
    activeClosure: null,
    isExceptionalHours: todayEff.isCustom,
    exceptionalHoursText,
  };
}

/**
 * Builds editable quick presets for Studio "Vakantie & sluitingsdagen"
 * (Kerstvakantie, Bouwverlof, 1 week, 2 weken).
 */
export function buildClosurePresets(todayYmd: string, locale: 'nl-BE' | 'en' = 'nl-BE'): ClosurePreset[] {
  const parts = parseYmdParts(todayYmd) ?? [2026, 12, 18];
  const [year, month, day] = parts;

  // Kerstvakantie: 24 Dec -> 2 Jan (upcoming or current)
  const xmasYear = month === 1 && day <= 2 ? year - 1 : year;
  const xmasFrom = `${xmasYear}-12-24`;
  const xmasTo = `${xmasYear + 1}-01-02`;

  // Bouwverlof (Antwerp/Kempen summer break: 3 weeks starting 2nd Monday of July)
  const findBouwverlof = (y: number): { from: string; to: string } => {
    const july1 = new Date(Date.UTC(y, 6, 1));
    const wd = july1.getUTCDay(); // 0=Sun..6=Sat
    const firstMondayDay = wd === 1 ? 1 : wd === 0 ? 2 : 9 - wd;
    const secondMondayDay = firstMondayDay + 7;
    const from = `${y}-07-${String(secondMondayDay).padStart(2, '0')}`;
    const to = addYmdDays(from, 20); // 3 full weeks (Mon -> Sun)
    return { from, to };
  };
  let bouw = findBouwverlof(year);
  if (bouw.to < todayYmd) {
    bouw = findBouwverlof(year + 1);
  }

  // Next Monday for 1 week / 2 weeks
  const todayDt = new Date(Date.UTC(year, month - 1, day));
  const todayWd = todayDt.getUTCDay();
  const daysToMonday = todayWd === 1 ? 7 : todayWd === 0 ? 1 : 8 - todayWd;
  const nextMon = addYmdDays(todayYmd, daysToMonday);

  return [
    {
      id: 'christmas',
      labelId: 'studio.presetChristmas',
      dateFrom: xmasFrom,
      dateTo: xmasTo,
      reason: locale === 'en' ? 'Christmas holiday' : 'Kerstvakantie',
      repeatYearly: true,
    },
    {
      id: 'construction',
      labelId: 'studio.presetConstruction',
      dateFrom: bouw.from,
      dateTo: bouw.to,
      reason: locale === 'en' ? 'Summer break' : 'Bouwverlof',
      repeatYearly: false,
    },
    {
      id: '1week',
      labelId: 'studio.presetOneWeek',
      dateFrom: nextMon,
      dateTo: addYmdDays(nextMon, 6),
      reason: locale === 'en' ? 'Holiday' : 'Vakantie',
      repeatYearly: false,
    },
    {
      id: '2weeks',
      labelId: 'studio.presetTwoWeeks',
      dateFrom: nextMon,
      dateTo: addYmdDays(nextMon, 13),
      reason: locale === 'en' ? 'Holiday' : 'Vakantie',
      repeatYearly: false,
    },
  ];
}

/**
 * Formats Mon..Sun weekly opening hours for Over ons and the Practical sheet.
 */
export function buildWeeklyHoursDisplay(
  hours: ReadonlyArray<Pick<OpeningHourRow, 'weekday' | 'opens' | 'closes'>>,
  locale: string,
  now: Date = new Date(),
): WeeklyHourDisplay[] {
  const { weekday: todayWeekday } = getBrusselsNowParts(now);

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
