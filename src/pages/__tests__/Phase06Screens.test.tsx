import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { MESSAGES } from '@/i18n/messages';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { StudioShopCatalogPanel } from '@/components/studio/StudioShopCatalogPanel';
import { StudioShopOrdersPanel } from '@/components/studio/StudioShopOrdersPanel';
import { ShopCatalogAndOrder } from '@/components/shop/ShopCatalogAndOrder';
import {
  buildAlgemeneWinkelDemoProducts,
  FALLBACK_EU_HEALTH_CLAIMS,
  mergeShopSettings,
} from '@/lib/shopCore';
import type { OrderRow, ProductRow, ProductVariantRow } from '@/lib/bookingCore';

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

describe('Phase 06 — Winkel (Shop) screens & acceptance criteria (§5.4, §9)', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockRpc.mockResolvedValue({ data: [], error: null });
  });

  it('StudioShopCatalogPanel refuses medical/disease words on supplements and allows EU claims', () => {
    const demoProducts = buildAlgemeneWinkelDemoProducts('v1');
    renderWithIntl(
      <StudioShopCatalogPanel
        venueId="v1"
        products={demoProducts}
        variants={[]}
        bundles={[]}
        euClaims={[...FALLBACK_EU_HEALTH_CLAIMS]}
        supportedProductKinds={['verzorging', 'voeding', 'supplement']}
        canSeedAlgemeneWinkelDemo
        onReload={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.change(screen.getByTestId('shop-product-kind'), {
      target: { value: 'supplement' },
    });
    fireEvent.change(screen.getByTestId('product-new-name'), {
      target: { value: 'Vitamine C geneest griep' },
    });

    expect(screen.getByRole('alert')).toHaveTextContent(/geneest/i);
    expect(screen.getByTestId('product-add')).toBeDisabled();

    fireEvent.change(screen.getByTestId('product-new-name'), {
      target: { value: 'Vitamine C 500mg' },
    });
    expect(screen.getByTestId('product-add')).not.toBeDisabled();
  });

  it('ShopCatalogAndOrder enforces out-of-stock variant disabling, 18+ unticked age confirmation, supplement disclaimer, and hold request', async () => {
    const products: ProductRow[] = [
      ...buildAlgemeneWinkelDemoProducts('v1'),
      {
        id: 'p-gin',
        venue_id: 'v1',
        name: 'Ambachtelijke Gin 500 ml',
        description: '42% vol',
        image_url: null,
        category: 'Dranken',
        base_price_cents: 3200,
        unit: 'piece',
        stock_mode: 'tracked',
        stock_qty: 4,
        allergens: [],
        age_restricted: '18',
        allow_prerequest: false,
        active: true,
        sort_order: 6,
        product_kind: 'voeding',
        featured: false,
        made_to_order: false,
        lead_time_days: 0,
        min_order_qty: 1,
        qty_step: 1,
        low_stock_threshold: 2,
      },
    ];

    const variants: ProductVariantRow[] = [
      {
        id: 'var-soldout',
        product_id: products[0]!.id,
        venue_id: 'v1',
        name: 'Groot stuk',
        price_delta_cents: 200,
        stock_qty: 0,
        active: true,
        sort_order: 1,
      },
      {
        id: 'var-ok',
        product_id: products[0]!.id,
        venue_id: 'v1',
        name: 'Klein stuk',
        price_delta_cents: 0,
        stock_qty: 5,
        active: true,
        sort_order: 2,
      },
    ];

    const shopSettings = mergeShopSettings({
      pickup_enabled: true,
      delivery_enabled: true,
      delivery_postcodes: ['2300'],
      delivery_min_order_cents: 2500,
      delivery_fee_cents: 350,
      hold_enabled: true,
    });

    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === 'create_product_hold') return { data: { id: 'h1' }, error: null };
      if (fn === 'create_order') return { data: { id: 'o1', order_code: '4821' }, error: null };
      return { data: [], error: null };
    });

    renderWithIntl(
      <ShopCatalogAndOrder
        venueId="v1"
        shopSettings={shopSettings}
        products={products}
        variants={variants}
        bundles={[]}
        euClaims={[...FALLBACK_EU_HEALTH_CLAIMS]}
        services={[]}
        hasSecondaryAppointment={false}
        myOrders={[]}
        myHolds={[
          {
            id: 'h-ready',
            venue_id: 'v1',
            product_id: products[2]!.id,
            variant_id: null,
            customer_id: 'u1',
            customer_name: 'Sam',
            product_name: 'Kastanjehoning, 450 g',
            quantity: 1,
            notes: null,
            status: 'ready',
            ready_at: '2026-12-12T10:00:00Z',
            created_at: '2026-12-12T09:00:00Z',
          },
        ]}
        myAddresses={[]}
        userId="u1"
        defaultCustomerName="Sam"
        onRequireLogin={vi.fn()}
        onOrderCreated={vi.fn()}
      />,
    );

    // 1. Supplement fixed line & EU claim rendered
    expect(screen.getByTestId('shop-supplement-disclaimer')).toHaveTextContent(
      'Een voedingssupplement vervangt geen gevarieerde voeding.',
    );
    expect(screen.getByTestId('shop-supplement-claim-badge')).toHaveTextContent('normale botten');

    // 2. Ready hold shows exact spec wording "Je {product} ligt klaar"
    expect(screen.getByTestId('shop-hold-status')).toHaveTextContent(
      'Je Kastanjehoning, 450 g ligt klaar',
    );

    // 3. Sold-out variant is disabled in selector
    const variantSelect = screen.getByTestId('shop-variant-select');
    const soldOutOption = variantSelect.querySelector('option[value="var-soldout"]') as HTMLOptionElement;
    expect(soldOutOption.disabled).toBe(true);

    // 4. Adding 18+ gin shows unticked age confirmation checkbox; submitting without ticking fails
    const addButtons = screen.getAllByTestId('shop-add-to-cart');
    fireEvent.click(addButtons[addButtons.length - 1]!);

    const ageCheckbox = screen.getByTestId('order-age-confirm') as HTMLInputElement;
    expect(ageCheckbox.checked).toBe(false);

    fireEvent.click(screen.getByTestId('order-submit'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(mockRpc).not.toHaveBeenCalledWith('create_order', expect.anything());

    // Ticking age box lets order submit cleanly
    fireEvent.click(ageCheckbox);
    fireEvent.click(screen.getByTestId('order-submit'));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith(
        'create_order',
        expect.objectContaining({ p_age_confirmed: true }),
      );
    });
  });

  it('StudioShopOrdersPanel renders packing list totals equal to order lines and delivery round grouped by postcode', async () => {
    const orders: OrderRow[] = [
      {
        id: 'o1',
        venue_id: 'v1',
        customer_id: 'c1',
        customer_name: 'An',
        order_code: '1234',
        fulfilment: 'delivery',
        slot_start: null,
        slot_end: null,
        delivery_date: '2026-12-15',
        delivery_postcode: '2340',
        delivery_address_snapshot: 'Dorp 2, 2340 Beerse',
        total_cents: 1900,
        requires_age: 'none',
        age_confirmed: false,
        age_verified_at_pickup: false,
        status: 'accepted',
        notes: null,
        rejected_reason: null,
        created_at: '2026-12-14T10:00:00Z',
        order_items: [
          {
            id: 'i1',
            order_id: 'o1',
            product_id: 'p1',
            variant_id: null,
            product_name: 'Kastanjehoning, 450 g',
            quantity: 2,
            unit: 'piece',
            unit_price_cents: 950,
            age_restricted: 'none',
          },
        ],
      },
      {
        id: 'o2',
        venue_id: 'v1',
        customer_id: 'c2',
        customer_name: 'Bart',
        order_code: '5678',
        fulfilment: 'delivery',
        slot_start: null,
        slot_end: null,
        delivery_date: '2026-12-15',
        delivery_postcode: '2300',
        delivery_address_snapshot: 'Markt 1, 2300 Turnhout',
        total_cents: 2850,
        requires_age: 'none',
        age_confirmed: false,
        age_verified_at_pickup: false,
        status: 'placed',
        notes: null,
        rejected_reason: null,
        created_at: '2026-12-14T11:00:00Z',
        order_items: [
          {
            id: 'i2',
            order_id: 'o2',
            product_id: 'p1',
            variant_id: null,
            product_name: 'Kastanjehoning, 450 g',
            quantity: 3,
            unit: 'piece',
            unit_price_cents: 950,
            age_restricted: 'none',
          },
        ],
      },
    ];

    mockRpc.mockResolvedValue({ data: null, error: { message: 'fallback' } });

    renderWithIntl(
      <StudioShopOrdersPanel
        venueId="v1"
        orders={orders}
        holds={[]}
        onReload={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.change(screen.getByTestId('shop-orders-day'), {
      target: { value: '2026-12-15' },
    });

    fireEvent.click(screen.getByTestId('shop-tab-packing'));
    const packingRow = await screen.findByTestId('shop-packing-row');
    expect(packingRow).toHaveTextContent('Kastanjehoning, 450 g');
    expect(packingRow).toHaveTextContent('5×');

    fireEvent.click(screen.getByTestId('shop-tab-delivery-round'));
    const groups = await screen.findAllByTestId('shop-delivery-group');
    expect(groups).toHaveLength(2);
    expect(groups[0]).toHaveTextContent('2300');
    expect(groups[1]).toHaveTextContent('2340');
  });
});
