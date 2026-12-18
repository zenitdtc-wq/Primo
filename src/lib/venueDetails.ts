/**
 * Validation & trial reminder helpers for P13 (Zaakgegevens bij aanmaken).
 */

import { getLocalSeedCategories } from '@/lib/categories';

export const TRIAL_TOTAL_DAYS = 30;
export const TAGLINE_MAX_CHARS = 80;
export const KBO_REMINDER_MILESTONES = [21, 27, 30] as const;
export type KboReminderMilestone = (typeof KBO_REMINDER_MILESTONES)[number];

export interface VenueBusinessDetails {
  venue_id: string;
  tagline?: string | null;
  public_email: string | null;
  phone: string | null;
  whatsapp: string | null;
  address: string | null;
  postcode: string | null;
  city: string | null;
  kbo_number: string | null;
  kbo_status: 'unverified' | 'verified' | 'invalid' | string;
  pilot_status: string;
  plan: string;
  is_demo: boolean;
  created_at: string | null;
  can_view_billing: boolean;
  primo_email: string | null;
  billing_email: string | null;
  legal_name: string | null;
  billing_address: string | null;
}

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return SIMPLE_EMAIL_RE.test(trimmed);
}

/**
 * Validates optional Belgian phone/WhatsApp numbers.
 * Empty string is allowed (optional field).
 * Accepts local (04xx xx xx xx / 014 xx xx xx) or international (+32 / 0032).
 */
export function normalizeBelgianPhoneToLocal(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const cleaned = trimmed.replace(/[\s.\-/()]/g, '');

  let local: string;
  if (/^\+32\d+$/.test(cleaned)) {
    local = `0${cleaned.slice(3)}`;
  } else if (/^0032\d+$/.test(cleaned)) {
    local = `0${cleaned.slice(4)}`;
  } else if (/^0\d+$/.test(cleaned)) {
    local = cleaned;
  } else {
    return null;
  }

  // Mobile: 04xx xx xx xx (10 digits); Landline: 0x xxx xx xx (9 digits)
  if (/^04\d{8}$/.test(local) || /^0[1-9]\d{7}$/.test(local)) {
    return local;
  }
  return null;
}

export function isValidBelgianPhone(raw: string): boolean {
  if (!raw.trim()) return true;
  return normalizeBelgianPhoneToLocal(raw) !== null;
}

let cachedSeedPitchSet: ReadonlySet<string> | null = null;
function getSeedPitchSet(): ReadonlySet<string> {
  if (!cachedSeedPitchSet) {
    const set = new Set<string>();
    for (const cat of getLocalSeedCategories()) {
      const nl = cat.pitch_nl?.trim();
      const en = cat.pitch_en?.trim();
      if (nl) set.add(nl);
      if (en) set.add(en);
    }
    cachedSeedPitchSet = set;
  }
  return cachedSeedPitchSet;
}

/**
 * Strips ONLY literal category-registry B2B onboarding pitch texts from customer-facing taglines.
 * Owner-written taglines are ALWAYS preserved untouched.
 */
export function sanitizeCustomerTagline(
  raw: string | null | undefined,
  extraKnownPitches?: ReadonlyArray<string | null | undefined>,
): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (getSeedPitchSet().has(trimmed)) return '';
  if (extraKnownPitches) {
    for (const p of extraKnownPitches) {
      if (p && p.trim() === trimmed) return '';
    }
  }
  return trimmed;
}

export interface TrialKboReminderState {
  inTrial: boolean;
  trialDay: number;
  daysLeft: number;
  progressPct: number;
  kboMissing: boolean;
  reminderMilestone: KboReminderMilestone | null;
}

/**
 * Computes 30-day trial progress and combined KBO reminder milestone (days 21, 27, 30).
 * No pop-ups: used inline in the Studio trial banner when KBO is missing during the free trial.
 */
export function computeTrialKboReminder(params: {
  createdAt: string | null | undefined;
  kboNumber: string | null | undefined;
  pilotStatus?: string | null;
  isDemo?: boolean;
  now?: Date;
}): TrialKboReminderState {
  const isDemo = Boolean(params.isDemo);
  const pilotStatus = params.pilotStatus ?? 'pilot';
  const kboMissing = !params.kboNumber || params.kboNumber.trim().length === 0;
  const inTrial = !isDemo && pilotStatus === 'pilot';

  const nowMs = (params.now ?? new Date()).getTime();
  const createdMs = params.createdAt ? Date.parse(params.createdAt) : Number.NaN;
  const elapsedDays = Number.isFinite(createdMs)
    ? Math.max(0, Math.floor((nowMs - createdMs) / 86_400_000))
    : 0;

  // Day 1 starts on creation (elapsed 0 days -> day 1; elapsed 20 days -> day 21)
  const trialDay = elapsedDays + 1;
  const daysLeft = Math.max(0, TRIAL_TOTAL_DAYS - elapsedDays);
  const progressPct = Math.min(
    100,
    Math.max(0, Math.round(((TRIAL_TOTAL_DAYS - daysLeft) / TRIAL_TOTAL_DAYS) * 100)),
  );

  let reminderMilestone: KboReminderMilestone | null = null;
  if (inTrial && kboMissing) {
    if (trialDay >= 30) {
      reminderMilestone = 30;
    } else if (trialDay >= 27) {
      reminderMilestone = 27;
    } else if (trialDay >= 21) {
      reminderMilestone = 21;
    }
  }

  return {
    inTrial,
    trialDay,
    daysLeft,
    progressPct,
    kboMissing,
    reminderMilestone,
  };
}
