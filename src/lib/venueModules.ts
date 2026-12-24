import { brusselsLocalToIso, PRIMO_TIMEZONE } from '@/lib/datetime';
import { getBrusselsDateYmd } from '@/lib/spotlightLive';

export type VenueModuleKey = 'today_deal' | 'week_deals' | 'posts_tips';
export type PostsTipsLabelKind = 'recipe' | 'tip';

export interface VenueModulesConfig {
  today_deal: boolean;
  week_deals: boolean;
  posts_tips: boolean;
  posts_tips_label: PostsTipsLabelKind;
  modules_initialized_at?: string | null;
  primeurs_allowed?: boolean;
}

export interface TipPostMeta {
  label_kind: PostsTipsLabelKind;
  ingredients: string[];
  linked_product_id: string | null;
  linked_post_id: string | null;
}

export interface ModulePostRow {
  id: string;
  type: 'update' | 'offer' | 'primeur' | 'spotlight' | 'live' | 'today_deal' | 'tip';
  title: string;
  body: string;
  image_url?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  stopped_at?: string | null;
  valid_until?: string | null;
  links?: unknown;
  send_push?: boolean;
  meta?: unknown;
  is_sample?: boolean;
  created_at: string;
}

export const TODAY_DEAL_TITLE_MAX = 80;
export const TODAY_DEAL_BODY_MAX = 280;
export const TIP_TITLE_MAX = 80;
export const TIP_BODY_MAX = 600;
export const TIP_MAX_INGREDIENTS = 30;
export const TIP_INGREDIENT_MAX = 120;

/**
 * Exact 1:1 parity with SQL public.default_modules_for_category(text) in migration 0041.
 * Any category slug not listed here (including trades/vakman, sober, regulated, unknown, NULL)
 * defaults to all modules OFF with posts_tips_label = 'tip'.
 */
const FOOD_RETAIL_SLUGS = new Set([
  'bakker',
  'patisserie-taartenmaker',
  'slager',
  'viswinkel',
  'kaaswinkel',
  'groente-en-fruit',
  'exotische-winkel',
  'delicatessen',
  'chocolatier',
  'bio-zero-waste-winkel',
  'theezaak',
  'koffiebranderij',
  'wijnhandel',
  'speciaalbierwinkel',
  'drankhandelaar',
  'hoevewinkel',
  'fruitteler',
  'hoeve-ijs',
  'zuivelboerderij',
  'groentepakket',
  'hoeveslagerij',
  'imker',
]);

const HORECA_SLUGS = new Set([
  'cafe',
  'bar-cocktailbar',
  'restaurant',
  'brasserie',
  'pizzeria',
  'snackbar-frituur',
  'broodjeszaak',
  'tearoom',
  'ijssalon',
  'sportcafe',
]);

const SHOP_RETAIL_SLUGS = new Set([
  'kledingwinkel',
  'schoenwinkel',
  'textielverkoper-stoffen',
  'bloemist',
  'boekhandel',
  'speelgoedwinkel',
  'hobby-wol-en-brei',
  'dierenwinkel',
  'tuincentrum-lokaal',
  'platenwinkel',
  'kringwinkel-tweedehands',
  'dagbladhandel',
  'algemene-winkel',
]);

const AUTO_TYRE_SLUGS = new Set([
  'bandenzaak',
  'garage-onderhoud',
  'car-detailing',
  'mobiele-car-detailing',
  'car-wash-handwas',
  'fietsenmaker',
]);

const HAIR_BEAUTY_SLUGS = new Set([
  'kapper',
  'barbier',
  'schoonheidssalon',
  'nagelstudio',
  'pedicure-manicure',
  'ontharing',
  'wenkbrauwen-en-wimpers',
  'visagie-make-up',
  'wellnessmassage',
  'zonnecentrum',
  'ambulante-kapper',
  'pedicure-aan-huis',
  'schoonheidsspecialist-aan-huis',
]);

export function getDefaultModulesForCategory(
  categorySlug: string | null | undefined,
): Omit<VenueModulesConfig, 'modules_initialized_at' | 'primeurs_allowed'> {
  const slug = (categorySlug ?? '').trim().toLowerCase();
  if (FOOD_RETAIL_SLUGS.has(slug)) {
    return { today_deal: true, week_deals: true, posts_tips: true, posts_tips_label: 'recipe' };
  }
  if (HORECA_SLUGS.has(slug)) {
    return { today_deal: true, week_deals: true, posts_tips: false, posts_tips_label: 'recipe' };
  }
  if (SHOP_RETAIL_SLUGS.has(slug)) {
    return { today_deal: true, week_deals: true, posts_tips: false, posts_tips_label: 'tip' };
  }
  if (AUTO_TYRE_SLUGS.has(slug)) {
    return { today_deal: false, week_deals: true, posts_tips: false, posts_tips_label: 'tip' };
  }
  if (HAIR_BEAUTY_SLUGS.has(slug)) {
    return { today_deal: true, week_deals: false, posts_tips: false, posts_tips_label: 'tip' };
  }
  return { today_deal: false, week_deals: false, posts_tips: false, posts_tips_label: 'tip' };
}

export function mergeVenueModules(
  raw: unknown,
  categorySlug?: string | null,
): VenueModulesConfig {
  const defaults = getDefaultModulesForCategory(categorySlug);
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const initializedAt =
    obj && typeof obj.modules_initialized_at === 'string' && obj.modules_initialized_at.trim()
      ? obj.modules_initialized_at.trim()
      : null;

  if (!obj || (!initializedAt && typeof obj.today_deal !== 'boolean' && typeof obj.week_deals !== 'boolean' && typeof obj.posts_tips !== 'boolean')) {
    return {
      ...defaults,
      modules_initialized_at: initializedAt,
    };
  }

  const rawLabel = obj.posts_tips_label;
  const posts_tips_label: PostsTipsLabelKind =
    rawLabel === 'recipe' || rawLabel === 'tip' ? rawLabel : defaults.posts_tips_label;

  return {
    today_deal: typeof obj.today_deal === 'boolean' ? obj.today_deal : defaults.today_deal,
    week_deals: typeof obj.week_deals === 'boolean' ? obj.week_deals : defaults.week_deals,
    posts_tips: typeof obj.posts_tips === 'boolean' ? obj.posts_tips : defaults.posts_tips,
    posts_tips_label,
    modules_initialized_at: initializedAt,
    primeurs_allowed: typeof obj.primeurs_allowed === 'boolean' ? obj.primeurs_allowed : undefined,
  };
}

/**
 * Resolves a HH:MM end time on TODAY's Europe/Brussels calendar date into an ISO timestamp.
 * Clamped to max 23:59 Europe/Brussels today.
 */
export function resolveTodayDealEndIso(endHm: string, now: Date = new Date()): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(endHm.trim());
  if (!match) {
    throw new Error('INVALID_TODAY_DEAL_TIME');
  }
  const todayYmd = getBrusselsDateYmd(now);
  return brusselsLocalToIso(todayYmd, `${match[1]}:${match[2]}`);
}

export function isTodayDealEndValid(endsAtIso: string, now: Date = new Date()): boolean {
  const endsMs = Date.parse(endsAtIso);
  if (Number.isNaN(endsMs) || endsMs <= now.getTime()) return false;
  return getBrusselsDateYmd(new Date(endsMs)) === getBrusselsDateYmd(now);
}

export function isTodayDealActiveNow(
  post: Pick<ModulePostRow, 'type' | 'stopped_at' | 'ends_at'> | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!post || post.type !== 'today_deal') return false;
  if (post.stopped_at) return false;
  if (!post.ends_at) return false;
  const endsMs = Date.parse(post.ends_at);
  return !Number.isNaN(endsMs) && endsMs > nowMs;
}

export interface TodayDealCountdown {
  expired: boolean;
  hours: number;
  minutes: number;
  seconds: number;
  /** Formatted hh:mm:ss for animated/live countdown. */
  hms: string;
  /** Ceiling whole hours (>= 1) for static reduced-motion display when >= 1 hour remains. */
  remainingHoursCeil: number;
  /** Ceiling whole minutes (>= 1) for static reduced-motion display when < 1 hour remains. */
  remainingMinutesCeil: number;
}

export function computeTodayDealCountdown(
  endsAtIso: string | null | undefined,
  nowMs: number = Date.now(),
): TodayDealCountdown {
  if (!endsAtIso) {
    return {
      expired: true,
      hours: 0,
      minutes: 0,
      seconds: 0,
      hms: '00:00:00',
      remainingHoursCeil: 0,
      remainingMinutesCeil: 0,
    };
  }
  const diffMs = Date.parse(endsAtIso) - nowMs;
  if (Number.isNaN(diffMs) || diffMs <= 0) {
    return {
      expired: true,
      hours: 0,
      minutes: 0,
      seconds: 0,
      hms: '00:00:00',
      remainingHoursCeil: 0,
      remainingMinutesCeil: 0,
    };
  }

  const totalSec = Math.ceil(diffMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');

  return {
    expired: false,
    hours,
    minutes,
    seconds,
    hms: `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`,
    remainingHoursCeil: Math.max(1, Math.ceil(diffMs / 3_600_000)),
    remainingMinutesCeil: Math.max(1, Math.ceil(diffMs / 60_000)),
  };
}

/**
 * Selects active Acties (`type === 'offer'`) for the "Deze week" horizontal strip:
 * - Returns [] if module is disabled OR fewer than 2 active offers exist.
 * - Excludes stopped or expired offers (`ends_at ?? valid_until <= nowMs`).
 * - Sorts by earliest end timestamp ascending (offers without end date come last, newest first).
 */
export function selectActiveWeekDeals<T extends Pick<ModulePostRow, 'id' | 'type' | 'stopped_at' | 'ends_at' | 'valid_until' | 'created_at'>>(
  posts: readonly T[],
  weekDealsEnabled: boolean,
  nowMs: number = Date.now(),
): T[] {
  if (!weekDealsEnabled) return [];

  const active = posts.filter((p) => {
    if (p.type !== 'offer') return false;
    if (p.stopped_at) return false;
    const endRaw = p.ends_at ?? p.valid_until ?? null;
    if (endRaw) {
      const endMs = Date.parse(endRaw);
      if (!Number.isNaN(endMs) && endMs <= nowMs) return false;
    }
    return true;
  });

  if (active.length < 2) return [];

  return [...active].sort((a, b) => {
    const aEndRaw = a.ends_at ?? a.valid_until ?? null;
    const bEndRaw = b.ends_at ?? b.valid_until ?? null;
    const aMs = aEndRaw ? Date.parse(aEndRaw) : Number.POSITIVE_INFINITY;
    const bMs = bEndRaw ? Date.parse(bEndRaw) : Number.POSITIVE_INFINITY;
    const aKey = Number.isNaN(aMs) ? Number.POSITIVE_INFINITY : aMs;
    const bKey = Number.isNaN(bMs) ? Number.POSITIVE_INFINITY : bMs;
    if (aKey !== bKey) return aKey - bKey;
    return Date.parse(b.created_at) - Date.parse(a.created_at);
  });
}

export function normalizeTipMeta(
  raw: unknown,
  fallbackLabel: PostsTipsLabelKind = 'tip',
): TipPostMeta {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const label_kind: PostsTipsLabelKind =
    obj?.label_kind === 'recipe' || obj?.label_kind === 'tip'
      ? obj.label_kind
      : fallbackLabel;

  const ingredients =
    label_kind === 'recipe' && Array.isArray(obj?.ingredients)
      ? obj.ingredients
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.trim().slice(0, TIP_INGREDIENT_MAX))
          .filter(Boolean)
          .slice(0, TIP_MAX_INGREDIENTS)
      : [];

  const linked_product_id =
    typeof obj?.linked_product_id === 'string' && obj.linked_product_id.trim()
      ? obj.linked_product_id.trim()
      : null;

  const linked_post_id =
    typeof obj?.linked_post_id === 'string' && obj.linked_post_id.trim()
      ? obj.linked_post_id.trim()
      : null;

  return {
    label_kind,
    ingredients,
    linked_product_id,
    linked_post_id,
  };
}

export function getDefaultTodayDealEndHm(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: PRIMO_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
  const hour = rawHour === 24 ? 0 : rawHour;
  if (hour < 18) return '18:00';
  if (hour < 21) return '21:00';
  return '23:59';
}
