import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { MESSAGES } from '@/i18n/messages';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { OrderCodeDisplay } from '@/components/order/OrderCodeDisplay';
import { StudioQrPanel } from '@/components/studio/StudioQrPanel';
import { StudioOrderCodeSettingsPanel } from '@/components/studio/StudioOrderCodeSettingsPanel';
import {
  defaultOrderingSettings,
  type CreatedOrderCode,
  type OrderCodeTicket,
} from '@/lib/orderCode';

const mockRpc = vi.fn();

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
  },
}));

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <LocaleProvider>
      <IntlProvider locale="nl-BE" messages={MESSAGES['nl-BE']}>
        {ui}
      </IntlProvider>
    </LocaleProvider>,
  );
}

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

describe('Phase 06b — Bestelcode customer, counter scanner & preorder screens', () => {
  beforeEach(() => {
    installMemoryStorage();
    mockRpc.mockReset();
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  it('OrderCodeDisplay renders opaque QR URL, 4-digit fallback, countdown, cached items, and expired refresh', () => {
    const onRefresh = vi.fn();
    const activeCode: CreatedOrderCode = {
      order_id: 'ord-1',
      order_code_id: 'oc-1',
      venue_id: 'v1',
      token: 'aa11bb22cc33dd44ee55ff6677889900',
      short_code: '4829',
      expires_at: new Date(Date.now() + 12 * 60_000).toISOString(),
      arrive_at: new Date(Date.now() + 30 * 60_000).toISOString(),
      total_cents: 1350,
      requires_age: '18',
      items: [
        { name: 'Ambachtelijke Gin', quantity: 1, unit: 'piece', unit_price_cents: 1350 },
      ],
    };

    const { rerender } = renderWithIntl(
      <OrderCodeDisplay orderCode={activeCode} onRefresh={onRefresh} />,
    );

    expect(screen.getByTestId('order-code-display')).toBeInTheDocument();
    expect(screen.getByTestId('order-code')).toHaveTextContent('4829');
    expect(screen.getByTestId('order-code-countdown')).toBeInTheDocument();
    expect(screen.getByTestId('order-code-arrive-at')).toBeInTheDocument();
    expect(screen.getByTestId('order-code-cached-items')).toHaveTextContent('Ambachtelijke Gin');
    expect(screen.getByTestId('order-code-display')).toHaveTextContent(/18\+/);

    // Expired state offers "Nieuwe bestelcode maken"
    rerender(
      <LocaleProvider>
        <IntlProvider locale="nl-BE" messages={MESSAGES['nl-BE']}>
          <OrderCodeDisplay
            orderCode={{
              ...activeCode,
              expires_at: new Date(Date.now() - 60_000).toISOString(),
            }}
            onRefresh={onRefresh}
          />
        </IntlProvider>
      </LocaleProvider>,
    );

    expect(screen.getByTestId('order-code-expired')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('order-code-refresh'));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('StudioQrPanel decodes typed 4-digit Bestelcode, shows price-change & 18+ alerts, and supports Aanpassen + Accepteren', async () => {
    const sampleTicket: OrderCodeTicket = {
      order_code_id: 'oc-1',
      order_id: 'ord-1',
      short_code: '4829',
      code_status: 'active',
      already_claimed: false,
      order_status: 'draft',
      expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      arrive_at: null,
      total_cents: 2000,
      requires_age: '18',
      notes: 'Zonder ijs',
      customer_first_name: 'Nora',
      is_member: true,
      stamps: 4,
      items: [
        {
          id: 'item-1',
          product_id: 'p1',
          variant_id: null,
          bundle_id: null,
          product_name: 'Croque De Linde',
          quantity: 1,
          unit: 'piece',
          unit_price_cents: 1350,
          age_restricted: 'none',
        },
        {
          id: 'item-2',
          product_id: 'p2',
          variant_id: null,
          bundle_id: null,
          product_name: 'Speculoos Sour',
          quantity: 1,
          unit: 'piece',
          unit_price_cents: 650,
          age_restricted: '18',
        },
      ],
      price_changed: true,
      price_diffs: [
        {
          item_id: 'item-1',
          product_name: 'Croque De Linde',
          frozen_cents: 1350,
          current_cents: 1450,
        },
      ],
      stock_warnings: [],
    };

    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === 'lookup_order_code') return { data: sampleTicket, error: null };
      if (fn === 'claim_order_code') return { data: { status: 'making' }, error: null };
      return { data: null, error: null };
    });

    const onOrderClaimed = vi.fn().mockResolvedValue(undefined);
    renderWithIntl(
      <StudioQrPanel
        venueId="v1"
        venueSlug="cafe-de-linde"
        venueName="Café De Linde"
        skinSlug="bistro"
        initialScannerOpen
        onOrderClaimed={onOrderClaimed}
      />,
    );

    const input = await screen.findByTestId('scan-typed-code');
    fireEvent.change(input, { target: { value: '4829' } });
    fireEvent.click(screen.getByTestId('scan-submit'));

    await waitFor(() => {
      expect(screen.getByTestId('order-code-ticket')).toBeInTheDocument();
    });

    expect(screen.getByTestId('ticket-stamgast-badge')).toHaveTextContent(/4/);
    expect(screen.getByTestId('ticket-age-badge')).toHaveTextContent(/18\+/);
    expect(screen.getByTestId('ticket-price-changed')).toBeInTheDocument();

    // Toggle "Aanpassen", remove second item, then click "Accepteren" -> invokes action='adjust'
    fireEvent.click(screen.getByTestId('ticket-adjust'));
    const checkboxes = screen.getAllByTestId('ticket-remove-item');
    expect(checkboxes).toHaveLength(2);
    fireEvent.click(checkboxes[1]!);
    fireEvent.click(screen.getByTestId('ticket-accept'));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith('claim_order_code', {
        p_venue_id: 'v1',
        p_token_or_code: '4829',
        p_action: 'adjust',
        p_removed_item_ids: ['item-2'],
        p_offline_queued_at: null,
      });
    });
    expect(onOrderClaimed).toHaveBeenCalledTimes(1);
  });

  it('StudioQrPanel supports "Toog zonder internet" offline accept and moves failed sync codes to "Te controleren"', async () => {
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    mockRpc.mockResolvedValue({ data: null, error: { message: 'CODE_EXPIRED' } });

    renderWithIntl(
      <StudioQrPanel
        venueId="v1"
        venueSlug="cafe-de-linde"
        venueName="Café De Linde"
        skinSlug="bistro"
      />,
    );

    expect(screen.getByTestId('offline-counter-mode')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('scan-typed-code'), { target: { value: '7742' } });
    fireEvent.click(screen.getByTestId('ticket-accept-offline'));

    expect(screen.getByTestId('offline-queue-banner')).toBeInTheDocument();

    // Simulate reconnect -> auto-sync runs and moves refused code to "Te controleren"
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
    window.dispatchEvent(new Event('online'));

    await waitFor(() => {
      expect(screen.getByTestId('offline-review-list')).toBeInTheDocument();
    });
    expect(screen.getByTestId('offline-review-item')).toHaveTextContent('#7742');

    // Dismiss item
    fireEvent.click(screen.getByTestId('offline-review-dismiss'));
    expect(screen.queryByTestId('offline-review-list')).not.toBeInTheDocument();
  });

  it('StudioOrderCodeSettingsPanel toggles preorder-on/off and activates Pauze', async () => {
    const pauseUntil = new Date(Date.now() + 30 * 60_000).toISOString();
    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === 'save_venue_ordering_settings') return { data: { ok: true }, error: null };
      if (fn === 'pause_venue_preorders') return { data: { pause_until: pauseUntil }, error: null };
      return { data: null, error: null };
    });

    const onSaved = vi.fn().mockResolvedValue(undefined);
    renderWithIntl(
      <StudioOrderCodeSettingsPanel
        venueId="v1"
        orderingSettings={defaultOrderingSettings('off')}
        onSaved={onSaved}
      />,
    );

    fireEvent.click(screen.getByTestId('preorder-on'));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith(
        'save_venue_ordering_settings',
        expect.objectContaining({
          p_venue_id: 'v1',
          p_ordering: expect.objectContaining({ preorder_enabled: true }),
        }),
      );
    });

    fireEvent.click(screen.getByTestId('preorder-pause-30'));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith('pause_venue_preorders', {
        p_venue_id: 'v1',
        p_mode: '30',
      });
    });
    expect(screen.getByTestId('preorder-pause-banner')).toBeInTheDocument();
  });
});
