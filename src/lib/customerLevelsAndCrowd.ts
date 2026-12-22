import type { CategoryTone } from '@/lib/categories';
import type { CrowdLevel } from '@/logic/surfaces';

export type CustomerLevelKey = 'nieuwkomer' | 'vaste_klant' | 'stamgast' | 'huisvriend';
export type CrowdTextSector = 'horeca' | 'kapper' | 'bakker' | 'winkel' | 'sober';

export const CUSTOMER_LEVEL_THRESHOLDS = {
  vaste_klant: 5,
  stamgast: 15,
  huisvriend: 40,
} as const;

export interface CustomerLevelInfo {
  level: CustomerLevelKey;
  /** 0 = Nieuwkomer, 1 = Vaste klant, 2 = Stamgast, 3 = Huisvriend */
  tierIndex: 0 | 1 | 2 | 3;
  totalStamps: number;
  nextLevel: CustomerLevelKey | null;
  stampsToNext: number;
  /** 0..1 progress within the current level toward the next level */
  tierProgress: number;
  labelKey: `levels.${CustomerLevelKey}`;
  nextLabelKey: `levels.${CustomerLevelKey}` | null;
  messageKey: `levels.msg.${CustomerLevelKey}` | `levels.soberMsg.${CustomerLevelKey}`;
}

/**
 * Computes total stamps earned by the customer at a venue from their own loyalty_cards row
 * (current card stamps + redeemed full cards * stamps_required).
 */
export function computeTotalStamps(
  stamps: number,
  redeemedCount = 0,
  stampsRequired = 10,
): number {
  const safeStamps = Number.isFinite(stamps) ? Math.max(0, Math.floor(stamps)) : 0;
  const safeRedeemed = Number.isFinite(redeemedCount) ? Math.max(0, Math.floor(redeemedCount)) : 0;
  const safeRequired = Number.isFinite(stampsRequired) ? Math.max(1, Math.floor(stampsRequired)) : 10;
  return safeStamps + safeRedeemed * safeRequired;
}

/**
 * Resolves the customer's loyalty level using built-in P07f thresholds:
 *  - Nieuwkomer: < 5 stamps
 *  - Vaste klant: 5–14 stamps
 *  - Stamgast: 15–39 stamps
 *  - Huisvriend: 40+ stamps
 */
export function resolveCustomerLevel(
  totalStamps: number,
  tone: CategoryTone = 'normal',
): CustomerLevelInfo {
  const safe = Number.isFinite(totalStamps) ? Math.max(0, Math.floor(totalStamps)) : 0;
  const isSober = tone === 'sober';

  let level: CustomerLevelKey;
  let tierIndex: 0 | 1 | 2 | 3;
  let nextLevel: CustomerLevelKey | null;
  let stampsToNext: number;
  let tierProgress: number;

  if (safe >= CUSTOMER_LEVEL_THRESHOLDS.huisvriend) {
    level = 'huisvriend';
    tierIndex = 3;
    nextLevel = null;
    stampsToNext = 0;
    tierProgress = 1;
  } else if (safe >= CUSTOMER_LEVEL_THRESHOLDS.stamgast) {
    level = 'stamgast';
    tierIndex = 2;
    nextLevel = 'huisvriend';
    stampsToNext = CUSTOMER_LEVEL_THRESHOLDS.huisvriend - safe;
    tierProgress =
      (safe - CUSTOMER_LEVEL_THRESHOLDS.stamgast) /
      (CUSTOMER_LEVEL_THRESHOLDS.huisvriend - CUSTOMER_LEVEL_THRESHOLDS.stamgast);
  } else if (safe >= CUSTOMER_LEVEL_THRESHOLDS.vaste_klant) {
    level = 'vaste_klant';
    tierIndex = 1;
    nextLevel = 'stamgast';
    stampsToNext = CUSTOMER_LEVEL_THRESHOLDS.stamgast - safe;
    tierProgress =
      (safe - CUSTOMER_LEVEL_THRESHOLDS.vaste_klant) /
      (CUSTOMER_LEVEL_THRESHOLDS.stamgast - CUSTOMER_LEVEL_THRESHOLDS.vaste_klant);
  } else {
    level = 'nieuwkomer';
    tierIndex = 0;
    nextLevel = 'vaste_klant';
    stampsToNext = CUSTOMER_LEVEL_THRESHOLDS.vaste_klant - safe;
    tierProgress = safe / CUSTOMER_LEVEL_THRESHOLDS.vaste_klant;
  }

  return {
    level,
    tierIndex,
    totalStamps: safe,
    nextLevel,
    stampsToNext,
    tierProgress: Math.max(0, Math.min(1, tierProgress)),
    labelKey: `levels.${level}`,
    nextLabelKey: nextLevel ? `levels.${nextLevel}` : null,
    messageKey: isSober ? `levels.soberMsg.${level}` : `levels.msg.${level}`,
  };
}

/**
 * Extracts a clean first name from profile.display_name for optional template variables.
 */
export function extractFirstName(displayName?: string | null): string {
  const clean = (displayName ?? '').trim();
  if (!clean) return '';
  return clean.split(/\s+/)[0] ?? '';
}

const BAKKER_SLUGS = new Set([
  'bakker',
  'bakkerij',
  'patisserie',
  'broodjeszaak',
  'chocolatier',
  'ijssalon',
]);

const KAPPER_SLUGS = new Set([
  'kapper',
  'kapsalon',
  'barbier',
  'schoonheidssalon',
  'nagelstudio',
  'wellness',
  'wellnessmassage',
  'massage',
  'pedicure',
  'manicure',
]);

/**
 * Maps venue business_type, category slug, and tone to a crowd-meter text sector variant.
 * Sober venues always receive calm, neutral texts.
 */
export function resolveCrowdSector(
  businessType?: string | null,
  categorySlug?: string | null,
  tone: CategoryTone = 'normal',
): CrowdTextSector {
  if (tone === 'sober') return 'sober';

  const slug = (categorySlug ?? '').trim().toLowerCase();
  if (slug && BAKKER_SLUGS.has(slug)) return 'bakker';
  if (slug && KAPPER_SLUGS.has(slug)) return 'kapper';

  const type = (businessType ?? '').trim().toLowerCase();
  if (type === 'appointment') return 'kapper';
  if (type === 'shop') return 'winkel';
  return 'horeca';
}

/**
 * Returns the 2 i18n keys for the crowd-meter speech bubbles for a given sector and level.
 */
export function resolveCrowdBubbleKeys(
  level: CrowdLevel,
  sector: CrowdTextSector,
): readonly [string, string] {
  const clamped = Math.max(0, Math.min(3, Math.floor(level))) as CrowdLevel;
  return [
    `crowdTexts.${sector}.${clamped}.0`,
    `crowdTexts.${sector}.${clamped}.1`,
  ] as const;
}
