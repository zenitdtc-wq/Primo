import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearCachedCustomerOrderCode,
  defaultOrderingSettings,
  dismissOfflineReviewItem,
  enqueueOfflineAcceptance,
  isCodeExpired,
  isPreorderPaused,
  loadCachedCustomerOrderCode,
  loadOfflineQueue,
  loadOfflineReviewItems,
  mapOrderCodeErrorToI18nKey,
  mergeOrderingSettings,
  remainingMinutes,
  saveCachedCustomerOrderCode,
  syncOfflineAcceptances,
  type CreatedOrderCode,
} from '@/lib/orderCode';

function installMemoryStorage() {
  const store = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: storage,
  });
}

describe('Phase 06b — orderCode domain helpers & offline counter queue', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('derives defaults from category preorder_default and clamps saved overrides', () => {
    expect(defaultOrderingSettings('on_timed').preorder_enabled).toBe(true);
    expect(defaultOrderingSettings('off').preorder_enabled).toBe(false);
    expect(defaultOrderingSettings(null).preorder_enabled).toBe(false);

    const merged = mergeOrderingSettings(
      {
        preorder_enabled: true,
        min_lead_min: 1,
        max_per_slot: 500,
        code_expiry_min: 99,
        pause_until: '2026-12-12T15:00:00.000Z',
      },
      'off',
    );
    expect(merged).toEqual({
      preorder_enabled: true,
      min_lead_min: 5,
      max_per_slot: 100,
      code_expiry_min: 60,
      pause_until: '2026-12-12T15:00:00.000Z',
      // P14 defaults: guests may pre-order after an e-mail code, max €50
      guest_preorder_enabled: true,
      guest_preorder_max_cents: 5000,
    });
  });

  it('detects active pause, remaining minutes, and expiry deterministically', () => {
    const now = Date.parse('2026-12-12T10:00:00.000Z');
    expect(
      isPreorderPaused(
        { ...defaultOrderingSettings('on_timed'), pause_until: '2026-12-12T10:30:00.000Z' },
        now,
      ),
    ).toBe(true);
    expect(
      isPreorderPaused(
        { ...defaultOrderingSettings('on_timed'), pause_until: '2026-12-12T09:59:00.000Z' },
        now,
      ),
    ).toBe(false);

    expect(remainingMinutes('2026-12-12T10:14:20.000Z', now)).toBe(15);
    expect(remainingMinutes('2026-12-12T09:50:00.000Z', now)).toBe(0);
    expect(isCodeExpired('2026-12-12T10:00:00.000Z', now)).toBe(true);
    expect(isCodeExpired('2026-12-12T10:00:01.000Z', now)).toBe(false);
  });

  it('maps Bestelcode RPC errors to the exact i18n keys', () => {
    expect(mapOrderCodeErrorToI18nKey({ message: 'CODE_EXPIRED' })).toBe('orderCode.expired');
    expect(mapOrderCodeErrorToI18nKey({ message: 'CODE_ALREADY_USED' })).toBe('orderCode.used');
    expect(mapOrderCodeErrorToI18nKey({ message: 'OTHER_VENUE' })).toBe('orderCode.otherVenue');
    expect(mapOrderCodeErrorToI18nKey({ message: 'PREORDER_PAUSED' })).toBe(
      'orderCode.preorderUnavailable',
    );
    expect(mapOrderCodeErrorToI18nKey({ message: 'PREORDER_SLOT_FULL' })).toBe(
      'orderCode.preorderUnavailable',
    );
    expect(mapOrderCodeErrorToI18nKey({ message: 'AGE_CONFIRMATION_REQUIRED' })).toBe(
      'errors.ageRequired',
    );
    expect(mapOrderCodeErrorToI18nKey({ message: 'OUT_OF_STOCK' })).toBe('errors.outOfStock');
    expect(mapOrderCodeErrorToI18nKey({ message: 'CODE_NOT_FOUND' })).toBe('qr.scan.expired');
    expect(mapOrderCodeErrorToI18nKey({ message: 'SOMETHING_ELSE' })).toBe('errors.generic');
  });

  it('persists and clears customer cached Bestelcode for offline display on phone', () => {
    const sample: CreatedOrderCode = {
      order_id: 'ord-1',
      order_code_id: 'oc-1',
      venue_id: 'venue-1',
      token: 'abcdef1234567890abcdef1234567890',
      short_code: '4829',
      expires_at: '2026-12-12T10:15:00.000Z',
      arrive_at: null,
      total_cents: 1350,
      requires_age: 'none',
      items: [{ name: 'Croque De Linde', quantity: 1, unit: 'piece', unit_price_cents: 1350 }],
    };

    saveCachedCustomerOrderCode(sample);
    expect(loadCachedCustomerOrderCode('venue-1')).toEqual(sample);
    expect(loadCachedCustomerOrderCode('venue-other')).toBeNull();

    clearCachedCustomerOrderCode('venue-1');
    expect(loadCachedCustomerOrderCode('venue-1')).toBeNull();
  });

  it('queues offline counter acceptances, retries on network error, and moves refused codes to "Te controleren"', async () => {
    const q1 = enqueueOfflineAcceptance('v1', '4829', '2026-12-12T10:01:00.000Z');
    expect(q1).toHaveLength(1);
    // Deduplicates identical 4-digit code
    expect(enqueueOfflineAcceptance('v1', '4829', '2026-12-12T10:02:00.000Z')).toHaveLength(1);
    // Ignores non-4-digit codes
    expect(enqueueOfflineAcceptance('v1', '12', '2026-12-12T10:02:00.000Z')).toHaveLength(1);

    enqueueOfflineAcceptance('v1', '7310', '2026-12-12T10:03:00.000Z');
    enqueueOfflineAcceptance('v1', '9054', '2026-12-12T10:04:00.000Z');
    expect(loadOfflineQueue('v1')).toHaveLength(3);

    const claimFn = vi.fn(async (item: { shortCode: string }) => {
      if (item.shortCode === '4829') return { error: null };
      if (item.shortCode === '7310') return { error: { message: 'Failed to fetch' } };
      return { error: { message: 'CODE_EXPIRED' } };
    });

    const res = await syncOfflineAcceptances('v1', claimFn);
    expect(res.syncedCount).toBe(1);
    expect(res.remainingQueue.map((i) => i.shortCode)).toEqual(['7310']);
    expect(res.reviewItems).toHaveLength(1);
    expect(res.reviewItems[0]!.shortCode).toBe('9054');
    expect(res.reviewItems[0]!.reasonKey).toBe('orderCode.expired');

    // Persisted in localStorage
    expect(loadOfflineQueue('v1')).toHaveLength(1);
    expect(loadOfflineReviewItems('v1')).toHaveLength(1);

    // Dismissing from "Te controleren" clears it
    const afterDismiss = dismissOfflineReviewItem('v1', res.reviewItems[0]!.id);
    expect(afterDismiss).toHaveLength(0);
    expect(loadOfflineReviewItems('v1')).toHaveLength(0);
  });
});
