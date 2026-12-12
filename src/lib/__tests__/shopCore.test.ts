import { describe, expect, it } from 'vitest';
import type { OrderRow, ProductRow, ProductVariantRow } from '@/lib/bookingCore';
import {
  buildAlgemeneWinkelDemoProducts,
  computeEarliestOrderDate,
  computeEffectiveStock,
  computePackingListFromOrders,
  computeShopCartTotals,
  FALLBACK_EU_HEALTH_CLAIMS,
  findForbiddenSupplementWords,
  formatQuantityWithUnit,
  groupDeliveryStopsByPostcode,
  isPostcodeInDeliveryArea,
  isProductLowStock,
  mergeShopSettings,
  resolveEuHealthClaimText,
  type ShopCartEntry,
  type ShopDeliveryRoundRow,
} from '@/lib/shopCore';

function makeProduct(overrides: Partial<ProductRow> = {}): ProductRow {
  return {
    id: 'p1',
    venue_id: 'v1',
    name: 'Kastanjehoning, 450 g',
    description: '',
    image_url: null,
    category: 'Voeding',
    base_price_cents: 950,
    unit: 'piece',
    stock_mode: 'tracked',
    stock_qty: 6,
    allergens: ['honing'],
    age_restricted: 'none',
    allow_prerequest: true,
    active: true,
    sort_order: 1,
    product_kind: 'voeding',
    featured: true,
    made_to_order: false,
    lead_time_days: 0,
    min_order_qty: 1,
    qty_step: 1,
    low_stock_threshold: 3,
    ...overrides,
  };
}

describe('Phase 06 — shopCore domain rules (§5.4, §9)', () => {
  it('refuses forbidden medical/disease words on food supplements (NL & EN)', () => {
    expect(findForbiddenSupplementWords('Vitamine D3 voor sterke botten')).toEqual([]);
    expect(findForbiddenSupplementWords('Geneest griep en voorkomt kanker')).toEqual([
      'geneest',
      'griep',
      'voorkomt',
      'kanker',
    ]);
    expect(findForbiddenSupplementWords('Treats flu and cures disease')).toEqual([
      'treats',
      'flu',
      'cures',
      'disease',
    ]);
  });

  it('resolves EU-authorised health claims in nl-BE and en from controlled list only', () => {
    expect(resolveEuHealthClaimText('vit_d_bones', FALLBACK_EU_HEALTH_CLAIMS, 'nl-BE')).toContain(
      'normale botten',
    );
    expect(resolveEuHealthClaimText('vit_d_bones', FALLBACK_EU_HEALTH_CLAIMS, 'en')).toContain(
      'normal bones',
    );
    expect(resolveEuHealthClaimText('invented_free_claim', FALLBACK_EU_HEALTH_CLAIMS, 'nl-BE')).toBeNull();
  });

  it('enforces delivery minimum, delivery fee, postcode check, and 18+ age tier', () => {
    const settings = mergeShopSettings({
      delivery_enabled: true,
      delivery_postcodes: ['2300', '2340'],
      delivery_min_order_cents: 2500,
      delivery_fee_cents: 450,
    });

    expect(isPostcodeInDeliveryArea(' 2300 ', settings)).toBe(true);
    expect(isPostcodeInDeliveryArea('2000', settings)).toBe(false);

    const wine = makeProduct({
      id: 'wine',
      name: 'Rode wijn',
      base_price_cents: 1200,
      age_restricted: '18',
    });

    const underMin: ShopCartEntry[] = [
      {
        key: 'p:wine:base',
        kind: 'product',
        product: wine,
        variant: null,
        quantity: 2,
        unit_price_cents: 1200,
        unit: 'piece',
        age_restricted: '18',
        lead_time_days: 0,
        min_order_qty: 1,
      },
    ];
    const summaryUnder = computeShopCartTotals(underMin, 'delivery', settings);
    expect(summaryUnder.subtotal_cents).toBe(2400);
    expect(summaryUnder.meets_delivery_minimum).toBe(false);
    expect(summaryUnder.delivery_shortfall_cents).toBe(100);
    expect(summaryUnder.required_age).toBe('18');

    const atMin: ShopCartEntry[] = [{ ...underMin[0]!, quantity: 3 }];
    const summaryOk = computeShopCartTotals(atMin, 'delivery', settings);
    expect(summaryOk.subtotal_cents).toBe(3600);
    expect(summaryOk.delivery_fee_cents).toBe(450);
    expect(summaryOk.total_cents).toBe(4050);
    expect(summaryOk.meets_delivery_minimum).toBe(true);
  });

  it('supports mazout-style liter orders with a 500 l minimum and flags orders below minimum', () => {
    const settings = mergeShopSettings({
      delivery_enabled: true,
      delivery_postcodes: ['2300'],
      delivery_min_order_cents: 0,
      delivery_fee_cents: 0,
    });
    const mazout = makeProduct({
      id: 'mazout',
      name: 'Stookolie Extra',
      unit: 'l',
      base_price_cents: 92, // €0.92 / liter
      stock_mode: 'none',
      min_order_qty: 500,
      qty_step: 100,
    });

    const tooSmall = computeShopCartTotals(
      [
        {
          key: 'p:mazout:base',
          kind: 'product',
          product: mazout,
          quantity: 300,
          unit_price_cents: 92,
          unit: 'l',
          age_restricted: 'none',
          lead_time_days: 0,
          min_order_qty: 500,
        },
      ],
      'delivery',
      settings,
    );
    expect(tooSmall.min_qty_violations).toHaveLength(1);
    expect(tooSmall.min_qty_violations[0]!.min_qty).toBe(500);

    const validMazout = computeShopCartTotals(
      [
        {
          key: 'p:mazout:base',
          kind: 'product',
          product: mazout,
          quantity: 500,
          unit_price_cents: 92,
          unit: 'l',
          age_restricted: 'none',
          lead_time_days: 0,
          min_order_qty: 500,
        },
      ],
      'delivery',
      settings,
    );
    expect(validMazout.min_qty_violations).toHaveLength(0);
    expect(validMazout.total_cents).toBe(46000); // €460.00
    expect(formatQuantityWithUnit(500, 'l', 'nl-BE')).toBe('500 l');
  });

  it('tracks variant stock independently from base product stock and detects low stock', () => {
    const prod = makeProduct({ stock_mode: 'tracked', stock_qty: 10, low_stock_threshold: 3 });
    const soldOutVar: ProductVariantRow = {
      id: 'v-out',
      product_id: prod.id,
      venue_id: 'v1',
      name: 'Groot',
      price_delta_cents: 200,
      stock_qty: 0,
      active: true,
      sort_order: 1,
    };
    const inStockVar: ProductVariantRow = {
      ...soldOutVar,
      id: 'v-in',
      name: 'Klein',
      stock_qty: 5,
    };

    expect(computeEffectiveStock(prod, soldOutVar)).toBe(0);
    expect(computeEffectiveStock(prod, inStockVar)).toBe(5);
    expect(isProductLowStock(prod, [soldOutVar, inStockVar])).toBe(true);
    expect(isProductLowStock(prod, [inStockVar])).toBe(false);
  });

  it('aggregates packing list totals strictly equal to order line sums (§5.4 Acceptance)', () => {
    const orders: OrderRow[] = [
      {
        id: 'o1',
        venue_id: 'v1',
        customer_id: 'c1',
        customer_name: 'An',
        order_code: '1111',
        fulfilment: 'pickup',
        slot_start: '2026-12-15T10:00:00Z',
        slot_end: '2026-12-15T10:15:00Z',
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
        order_code: '2222',
        fulfilment: 'delivery',
        slot_start: null,
        slot_end: null,
        delivery_date: '2026-12-15',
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
      {
        id: 'o3',
        venue_id: 'v1',
        customer_id: 'c3',
        customer_name: 'Cancelled',
        order_code: '3333',
        fulfilment: 'pickup',
        slot_start: '2026-12-15T10:00:00Z',
        slot_end: '2026-12-15T10:15:00Z',
        total_cents: 950,
        requires_age: 'none',
        age_confirmed: false,
        age_verified_at_pickup: false,
        status: 'cancelled',
        notes: null,
        rejected_reason: null,
        created_at: '2026-12-14T12:00:00Z',
        order_items: [
          {
            id: 'i3',
            order_id: 'o3',
            product_id: 'p1',
            variant_id: null,
            product_name: 'Kastanjehoning, 450 g',
            quantity: 10,
            unit: 'piece',
            unit_price_cents: 950,
            age_restricted: 'none',
          },
        ],
      },
    ];

    const list = computePackingListFromOrders(orders);
    expect(list).toHaveLength(1);
    expect(list[0]!.total_quantity).toBe(5);
    expect(list[0]!.orders_count).toBe(2);
  });

  it('groups delivery stops by postcode ascending and computes order-before cutoff dates', () => {
    const stops: ShopDeliveryRoundRow[] = [
      {
        order_id: '1',
        order_code: '1001',
        status: 'accepted',
        customer_name: 'Karel',
        postcode: '2340',
        address_snapshot: 'Dorp 1, 2340 Beerse',
        total_cents: 3000,
        requires_age: 'none',
        gift_message: null,
        notes: null,
        items: [],
      },
      {
        order_id: '2',
        order_code: '1002',
        status: 'accepted',
        customer_name: 'Sofie',
        postcode: '2300',
        address_snapshot: 'Grote Markt 4, 2300 Turnhout',
        total_cents: 4500,
        requires_age: 'none',
        gift_message: null,
        notes: null,
        items: [],
      },
    ];

    const grouped = groupDeliveryStopsByPostcode(stops);
    expect(grouped.map((g) => g.postcode)).toEqual(['2300', '2340']);

    expect(computeEarliestOrderDate('2026-12-12', '15:30', '16:00', 1, 0)).toBe('2026-12-13');
    expect(computeEarliestOrderDate('2026-12-12', '16:30', '16:00', 1, 0)).toBe('2026-12-14');
    expect(computeEarliestOrderDate('2026-12-12', '10:00', '16:00', 1, 3)).toBe('2026-12-16');
  });

  it('builds 5 Voorbeeld-labelled algemene-winkel demo products from seed/demo_templates.json', () => {
    const demo = buildAlgemeneWinkelDemoProducts('demo-v1');
    expect(demo).toHaveLength(5);
    expect(demo.every((p) => p.is_sample === true)).toBe(true);
    expect(demo.filter((p) => p.featured).length).toBe(2);
    const vit = demo.find((p) => p.name.includes('Vitamine D3'));
    expect(vit?.product_kind).toBe('supplement');
    expect(vit?.supplement_claim_code).toBe('vit_d_bones');
  });
});
