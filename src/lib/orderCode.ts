import type { AgeRestriction } from '@/lib/bookingCore';

/**
 * Phase 06b — Bestelcode (scan-to-order) & "Toog zonder internet" domain helpers
 * (PRIMO_SPEC.md §5.4.1, §16.7.18, §16.7.19).
 */

export interface VenueOrderingSettings {
  preorder_enabled: boolean;
  min_lead_min: number;
  max_per_slot: number;
  pause_until: string | null;
  code_expiry_min: number;
  /** P14: guests (no account) may pre-order after an e-mail code; owner can switch it off. Default true. */
  guest_preorder_enabled?: boolean;
  /** P14: max amount of one guest pre-order in cents (500–50000). Default 5000 (€50). */
  guest_preorder_max_cents?: number;
}

export interface OrderCodeFrozenItem {
  name: string;
  quantity: number;
  unit: string;
  unit_price_cents: number;
}

export interface CreatedOrderCode {
  order_id: string;
  order_code_id: string;
  venue_id: string;
  token: string;
  short_code: string;
  expires_at: string;
  arrive_at: string | null;
  total_cents: number;
  requires_age: AgeRestriction;
  items: OrderCodeFrozenItem[];
}

export interface OrderCodeTicketItem {
  id: string;
  product_id: string | null;
  variant_id: string | null;
  bundle_id: string | null;
  product_name: string;
  quantity: number;
  unit: string;
  unit_price_cents: number;
  age_restricted: AgeRestriction;
}

export interface OrderCodePriceDiff {
  item_id: string;
  product_name: string;
  frozen_cents: number;
  current_cents: number;
}

export interface OrderCodeStockWarning {
  item_id: string;
  product_name: string;
  requested: number;
  available: number;
}

export interface OrderCodeTicket {
  order_code_id: string;
  order_id: string;
  short_code: string;
  code_status: 'active' | 'claimed' | 'refused' | 'expired';
  already_claimed: boolean;
  order_status: string;
  expires_at: string;
  arrive_at: string | null;
  total_cents: number;
  requires_age: AgeRestriction;
  notes: string | null;
  customer_first_name: string;
  is_member: boolean;
  stamps: number;
  items: OrderCodeTicketItem[];
  price_changed: boolean;
  price_diffs: OrderCodePriceDiff[];
  stock_warnings: OrderCodeStockWarning[];
}

export interface OfflineOrderAcceptance {
  id: string;
  venueId: string;
  shortCode: string;
  queuedAt: string;
}

export interface OfflineReviewItem {
  id: string;
  venueId: string;
  shortCode: string;
  queuedAt: string;
  failedAt: string;
  reasonKey: string;
}

export function defaultOrderingSettings(preorderDefault?: string | null): VenueOrderingSettings {
  return {
    preorder_enabled: preorderDefault === 'on_timed',
    min_lead_min: 15,
    max_per_slot: 8,
    pause_until: null,
    code_expiry_min: 15,
    guest_preorder_enabled: true,
    guest_preorder_max_cents: 5000,
  };
}

export function mergeOrderingSettings(
  saved: Partial<VenueOrderingSettings> | null | undefined,
  preorderDefault?: string | null,
): VenueOrderingSettings {
  const base = defaultOrderingSettings(preorderDefault);
  if (!saved || typeof saved !== 'object') return base;
  return {
    preorder_enabled:
      typeof saved.preorder_enabled === 'boolean' ? saved.preorder_enabled : base.preorder_enabled,
    min_lead_min:
      typeof saved.min_lead_min === 'number' && Number.isFinite(saved.min_lead_min)
        ? Math.max(5, Math.min(240, Math.round(saved.min_lead_min)))
        : base.min_lead_min,
    max_per_slot:
      typeof saved.max_per_slot === 'number' && Number.isFinite(saved.max_per_slot)
        ? Math.max(1, Math.min(100, Math.round(saved.max_per_slot)))
        : base.max_per_slot,
    pause_until: typeof saved.pause_until === 'string' && saved.pause_until ? saved.pause_until : null,
    code_expiry_min:
      typeof saved.code_expiry_min === 'number' && Number.isFinite(saved.code_expiry_min)
        ? Math.max(5, Math.min(60, Math.round(saved.code_expiry_min)))
        : base.code_expiry_min,
    guest_preorder_enabled:
      typeof saved.guest_preorder_enabled === 'boolean' ? saved.guest_preorder_enabled : base.guest_preorder_enabled,
    guest_preorder_max_cents:
      typeof saved.guest_preorder_max_cents === 'number' && Number.isFinite(saved.guest_preorder_max_cents)
        ? Math.max(500, Math.min(50000, Math.round(saved.guest_preorder_max_cents)))
        : base.guest_preorder_max_cents,
  };
}

export function isPreorderPaused(settings: VenueOrderingSettings, nowMs = Date.now()): boolean {
  if (!settings.pause_until) return false;
  const ts = Date.parse(settings.pause_until);
  return !Number.isNaN(ts) && ts > nowMs;
}

export function remainingMinutes(expiresAtIso: string, nowMs = Date.now()): number {
  const ts = Date.parse(expiresAtIso);
  if (Number.isNaN(ts)) return 0;
  const diffMs = ts - nowMs;
  if (diffMs <= 0) return 0;
  return Math.max(1, Math.ceil(diffMs / 60_000));
}

export function isCodeExpired(expiresAtIso: string, nowMs = Date.now()): boolean {
  const ts = Date.parse(expiresAtIso);
  return Number.isNaN(ts) || ts <= nowMs;
}

export function mapOrderCodeErrorToI18nKey(
  err: { message?: string | null } | string | null | undefined,
): string {
  const raw = typeof err === 'string' ? err : (err?.message ?? '');
  const upper = raw.toUpperCase();
  if (upper.includes('CODE_EXPIRED')) return 'orderCode.expired';
  if (upper.includes('CODE_ALREADY_USED')) return 'orderCode.used';
  if (upper.includes('OTHER_VENUE')) return 'orderCode.otherVenue';
  if (
    upper.includes('PREORDER_PAUSED') ||
    upper.includes('PREORDER_SLOT_FULL') ||
    upper.includes('PREORDER_DISABLED') ||
    upper.includes('PREORDER_LEAD_TIME')
  ) {
    return 'orderCode.preorderUnavailable';
  }
  if (upper.includes('AGE_CONFIRMATION_REQUIRED')) return 'errors.ageRequired';
  if (upper.includes('OUT_OF_STOCK')) return 'errors.outOfStock';
  if (upper.includes('CODE_NOT_FOUND')) return 'qr.scan.expired';
  return 'errors.generic';
}

// ---------------------------------------------------------------------------
// Customer cached Bestelcode (persists on phone so full order stays visible offline)
// ---------------------------------------------------------------------------
const CUSTOMER_CACHE_PREFIX = 'primo:orderCode:customer:';

export function saveCachedCustomerOrderCode(code: CreatedOrderCode): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(`${CUSTOMER_CACHE_PREFIX}${code.venue_id}`, JSON.stringify(code));
  } catch {
    // Ignore quota / privacy mode failures
  }
}

export function loadCachedCustomerOrderCode(venueId: string): CreatedOrderCode | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(`${CUSTOMER_CACHE_PREFIX}${venueId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CreatedOrderCode;
    if (!parsed || typeof parsed.short_code !== 'string' || typeof parsed.token !== 'string') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearCachedCustomerOrderCode(venueId: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(`${CUSTOMER_CACHE_PREFIX}${venueId}`);
  } catch {
    // Ignore storage errors
  }
}

// ---------------------------------------------------------------------------
// Counter offline queue ("Toog zonder internet", PRIMO_SPEC.md §5.4.1)
// ---------------------------------------------------------------------------
const OFFLINE_QUEUE_PREFIX = 'primo:orderCode:offlineQueue:';
const OFFLINE_REVIEW_PREFIX = 'primo:orderCode:offlineReview:';

export function loadOfflineQueue(venueId: string): OfflineOrderAcceptance[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(`${OFFLINE_QUEUE_PREFIX}${venueId}`);
    if (!raw) return [];
    const list = JSON.parse(raw) as OfflineOrderAcceptance[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeOfflineQueue(venueId: string, list: OfflineOrderAcceptance[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(`${OFFLINE_QUEUE_PREFIX}${venueId}`, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

export function enqueueOfflineAcceptance(
  venueId: string,
  shortCode: string,
  queuedAt = new Date().toISOString(),
): OfflineOrderAcceptance[] {
  const clean = shortCode.replace(/\D/g, '').slice(0, 4);
  if (clean.length !== 4) return loadOfflineQueue(venueId);

  const cur = loadOfflineQueue(venueId);
  if (cur.some((item) => item.shortCode === clean)) {
    return cur;
  }
  const next: OfflineOrderAcceptance[] = [
    ...cur,
    {
      id: `${venueId}:${clean}:${Date.parse(queuedAt) || Date.now()}`,
      venueId,
      shortCode: clean,
      queuedAt,
    },
  ];
  writeOfflineQueue(venueId, next);
  return next;
}

export function loadOfflineReviewItems(venueId: string): OfflineReviewItem[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(`${OFFLINE_REVIEW_PREFIX}${venueId}`);
    if (!raw) return [];
    const list = JSON.parse(raw) as OfflineReviewItem[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeOfflineReviewItems(venueId: string, list: OfflineReviewItem[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(`${OFFLINE_REVIEW_PREFIX}${venueId}`, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

export function dismissOfflineReviewItem(venueId: string, id: string): OfflineReviewItem[] {
  const next = loadOfflineReviewItems(venueId).filter((r) => r.id !== id);
  writeOfflineReviewItems(venueId, next);
  return next;
}

export interface OfflineSyncResult {
  syncedCount: number;
  reviewCount: number;
  remainingQueue: OfflineOrderAcceptance[];
  reviewItems: OfflineReviewItem[];
}

/**
 * Replays every offline-accepted 4-digit code when the counter phone reconnects.
 * - Valid codes are claimed via RPC (`claimFn`) and removed from the queue.
 * - Network errors leave the item queued for the next retry.
 * - Domain refusals (expired, already used, invalid, other venue) move into
 *   "Te controleren" — never silently dropped (§5.4.1).
 */
export async function syncOfflineAcceptances(
  venueId: string,
  claimFn: (item: OfflineOrderAcceptance) => Promise<{ error: { message?: string } | null }>,
): Promise<OfflineSyncResult> {
  const queue = loadOfflineQueue(venueId);
  const existingReview = loadOfflineReviewItems(venueId);
  if (queue.length === 0) {
    return {
      syncedCount: 0,
      reviewCount: existingReview.length,
      remainingQueue: [],
      reviewItems: existingReview,
    };
  }

  const remaining: OfflineOrderAcceptance[] = [];
  const nextReview: OfflineReviewItem[] = [...existingReview];
  let syncedCount = 0;

  for (const item of queue) {
    try {
      const { error } = await claimFn(item);
      if (!error) {
        syncedCount += 1;
        continue;
      }
      const msg = (error.message ?? '').toLowerCase();
      if (msg.includes('failed to fetch') || msg.includes('network')) {
        remaining.push(item);
        continue;
      }
      nextReview.unshift({
        id: item.id,
        venueId: item.venueId,
        shortCode: item.shortCode,
        queuedAt: item.queuedAt,
        failedAt: new Date().toISOString(),
        reasonKey: mapOrderCodeErrorToI18nKey(error),
      });
    } catch {
      remaining.push(item);
    }
  }

  writeOfflineQueue(venueId, remaining);
  writeOfflineReviewItems(venueId, nextReview);

  return {
    syncedCount,
    reviewCount: nextReview.length,
    remainingQueue: remaining,
    reviewItems: nextReview,
  };
}
