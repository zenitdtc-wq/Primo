import type {
  StaffAbsenceRow,
  StaffAvailabilityRow,
  StaffMemberRow,
} from '@/lib/bookingCore';
import { getBrusselsNowParts } from '@/lib/openingHoursStatus';

const STORAGE_KEY = 'primo:zaak_v2';

/**
 * Checks whether the ?zaak=v2 feature flag is enabled for the current session.
 * - `?zaak=v2` enables and persists for the session.
 * - `?zaak=v1` clears the session flag.
 * - Direct navigation to `/zaak/:slug` always renders the owner app regardless of flag.
 */
export function isOwnerAppFlagEnabled(search: string = ''): boolean {
  const params = new URLSearchParams(search);
  const raw = params.get('zaak');
  if (raw === 'v2') {
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(STORAGE_KEY, '1');
      } catch {
        // ignore storage restrictions
      }
    }
    return true;
  }
  if (raw === 'v1') {
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore storage restrictions
      }
    }
    return false;
  }
  if (typeof window !== 'undefined') {
    try {
      return window.sessionStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }
  return false;
}

export function buildOwnerAppPath(slug: string, preserveFlag = true): string {
  return preserveFlag ? `/zaak/${slug}?zaak=v2` : `/zaak/${slug}`;
}

/**
 * Returns the i18n greeting key based on current Europe/Brussels hour
 * (matches public/demo/index.html hostHello(): <12 Goeiemorgen, <18 Dag, >=18 Goeienavond).
 */
export function getTimeOfDayGreetingKey(
  now: Date = new Date(),
): 'ownerApp.greetingMorning' | 'ownerApp.greetingAfternoon' | 'ownerApp.greetingEvening' {
  const { minutesOfDay } = getBrusselsNowParts(now);
  const hour = Math.floor(minutesOfDay / 60);
  if (hour < 12) return 'ownerApp.greetingMorning';
  if (hour < 18) return 'ownerApp.greetingAfternoon';
  return 'ownerApp.greetingEvening';
}

function parseHmMinutes(hm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(hm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min)) return null;
  return h * 60 + min;
}

export interface StaffOnShiftSummary {
  onShift: number;
  total: number;
}

/**
 * Computes real "Aan het werk" (x/y) counts from venue_staff + staff_availability + staff_absences.
 * Returns null if no staff_availability rows exist (tile MUST be hidden rather than inventing 5/7).
 */
export function computeStaffOnShiftSummary(
  staffList: ReadonlyArray<StaffMemberRow>,
  availability: ReadonlyArray<StaffAvailabilityRow>,
  absences: ReadonlyArray<StaffAbsenceRow>,
  now: Date = new Date(),
): StaffOnShiftSummary | null {
  if (availability.length === 0) {
    return null;
  }

  const activeStaff = staffList.filter((s) => s.active && s.role !== 'viewer');
  if (activeStaff.length === 0) {
    return null;
  }

  const { weekday, minutesOfDay } = getBrusselsNowParts(now);
  const nowMs = now.getTime();

  let onShift = 0;
  for (const member of activeStaff) {
    const hasShiftToday = availability.some((row) => {
      if (row.staff_id !== member.user_id || row.weekday !== weekday) return false;
      const start = parseHmMinutes(row.start_time);
      const end = parseHmMinutes(row.end_time);
      if (start === null || end === null) return false;
      return minutesOfDay >= start && minutesOfDay < end;
    });

    if (!hasShiftToday) continue;

    const isAbsentNow = absences.some((abs) => {
      if (abs.staff_id !== member.user_id) return false;
      const sMs = Date.parse(abs.start_at);
      const eMs = Date.parse(abs.end_at);
      if (Number.isNaN(sMs) || Number.isNaN(eMs)) return false;
      return nowMs >= sMs && nowMs <= eMs;
    });

    if (!isAbsentNow) {
      onShift += 1;
    }
  }

  return { onShift, total: activeStaff.length };
}

/**
 * Formats two-letter venue initials badge matching public/demo/index.html `.bdg`.
 */
export function getVenueInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (words.length === 0) return 'PR';
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ''}${words[1]![0] ?? ''}`.toUpperCase();
}
