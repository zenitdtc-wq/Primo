import rawDemoTemplates from '../../seed/demo_templates.json';
import {
  computeOrderAgeRequirement,
  type AgeRestriction,
  type BundleRow,
  type OrderRow,
  type ProductRow,
  type ProductVariantRow,
} from '@/lib/bookingCore';

export type ProductKind = 'general' | 'verzorging' | 'voeding' | 'supplement';
export type ProductUnit = 'piece' | 'kg' | 'l' | 'pack';
export type ProductHoldStatus = 'requested' | 'ready' | 'picked_up' | 'cancelled';

export interface EuHealthClaimRow {
  code: string;
  nutrient: string;
  claim_nl: string;
  claim_en: string;
  regulation_ref: string;
  sort_order: number;
}

export interface ShopSettings {
  pickup_enabled: boolean;
  pickup_lead_time_min: number;
  pickup_slot_step_min: number;
  order_before_time: string;
  order_before_next_day_offset: number;
  delivery_enabled: boolean;
  delivery_postcodes: string[];
  delivery_min_order_cents: number;
  delivery_fee_cents: number;
  /** Postgres DOW: 0 = Sunday .. 6 = Saturday */
  delivery_weekdays: number[];
  /** Optional map of weekday ("0".."6") -> postcodes array (e.g. Mazout Tuesday = Turnhout-Noord) */
  delivery_weekday_postcodes: Record<string, string[]>;
  delivery_lead_days: number;
  delivery_order_before_time: string;
  gift_message_enabled: boolean;
  hold_enabled: boolean;
  secondary_appointment_enabled: boolean;
}

export interface ProductHoldRow {
  id: string;
  venue_id: string;
  product_id: string;
  variant_id: string | null;
  customer_id: string;
  customer_name: string;
  product_name: string;
  quantity: number;
  notes: string | null;
  status: ProductHoldStatus;
  ready_at: string | null;
  created_at: string;
}

export interface ShopPackingListRow {
  product_id: string | null;
  variant_id: string | null;
  bundle_id: string | null;
  product_name: string;
  unit: string;
  total_quantity: number;
  orders_count: number;
}

export interface ShopDeliveryRoundRow {
  order_id: string;
  order_code: string;
  status: string;
  customer_name: string;
  postcode: string;
  address_snapshot: string;
  total_cents: number;
  requires_age: AgeRestriction;
  gift_message: string | null;
  notes: string | null;
  items: Array<{
    product_name: string;
    quantity: number;
    unit: string;
    unit_price_cents: number;
  }>;
}

export interface ShopCartEntry {
  key: string;
  kind: 'product' | 'bundle';
  product?: ProductRow;
  variant?: ProductVariantRow | null;
  bundle?: BundleRow;
  quantity: number;
  unit_price_cents: number;
  unit: ProductUnit | 'bundle';
  age_restricted: AgeRestriction;
  lead_time_days: number;
  min_order_qty: number;
}

export interface ShopCartSummary {
  subtotal_cents: number;
  delivery_fee_cents: number;
  total_cents: number;
  meets_delivery_minimum: boolean;
  delivery_shortfall_cents: number;
  required_age: AgeRestriction;
  max_lead_days: number;
  min_qty_violations: Array<{ key: string; name: string; min_qty: number; actual_qty: number; unit: string }>;
}

/**
 * Built-in fallback copy of EU Regulation 1924/2006 starter claims (matches migration 0021)
 * for offline demo preview and unit tests.
 */
export const FALLBACK_EU_HEALTH_CLAIMS: ReadonlyArray<EuHealthClaimRow> = [
  {
    code: 'vit_d_bones',
    nutrient: 'Vitamine D',
    claim_nl: 'Vitamine D draagt bij tot de instandhouding van normale botten.',
    claim_en: 'Vitamin D contributes to the maintenance of normal bones.',
    regulation_ref: 'EU 432/2012 (1924/2006)',
    sort_order: 1,
  },
  {
    code: 'vit_d_immune',
    nutrient: 'Vitamine D',
    claim_nl: 'Vitamine D draagt bij tot de normale werking van het immuunsysteem.',
    claim_en: 'Vitamin D contributes to the normal function of the immune system.',
    regulation_ref: 'EU 432/2012 (1924/2006)',
    sort_order: 2,
  },
  {
    code: 'vit_c_immune',
    nutrient: 'Vitamine C',
    claim_nl: 'Vitamine C draagt bij tot de normale werking van het immuunsysteem.',
    claim_en: 'Vitamin C contributes to the normal function of the immune system.',
    regulation_ref: 'EU 432/2012 (1924/2006)',
    sort_order: 3,
  },
  {
    code: 'magnesium_fatigue',
    nutrient: 'Magnesium',
    claim_nl: 'Magnesium draagt bij tot de vermindering van vermoeidheid en moeheid.',
    claim_en: 'Magnesium contributes to a reduction of tiredness and fatigue.',
    regulation_ref: 'EU 432/2012 (1924/2006)',
    sort_order: 4,
  },
  {
    code: 'iron_blood',
    nutrient: 'IJzer',
    claim_nl: 'IJzer draagt bij tot de normale vorming van rode bloedcellen en hemoglobine.',
    claim_en: 'Iron contributes to normal formation of red blood cells and haemoglobin.',
    regulation_ref: 'EU 432/2012 (1924/2006)',
    sort_order: 5,
  },
  {
    code: 'calcium_bones',
    nutrient: 'Calcium',
    claim_nl: 'Calcium is nodig voor de instandhouding van normale botten en tanden.',
    claim_en: 'Calcium is needed for the maintenance of normal bones and teeth.',
    regulation_ref: 'EU 432/2012 (1924/2006)',
    sort_order: 6,
  },
  {
    code: 'zinc_skin_immune',
    nutrient: 'Zink',
    claim_nl: 'Zink draagt bij tot de instandhouding van een normale huid en het immuunsysteem.',
    claim_en: 'Zinc contributes to the maintenance of normal skin and normal immune function.',
    regulation_ref: 'EU 432/2012 (1924/2006)',
    sort_order: 7,
  },
  {
    code: 'vit_b12_energy',
    nutrient: 'Vitamine B12',
    claim_nl: 'Vitamine B12 draagt bij tot een normaal energieleverend metabolisme.',
    claim_en: 'Vitamin B12 contributes to normal energy-yielding metabolism.',
    regulation_ref: 'EU 432/2012 (1924/2006)',
    sort_order: 8,
  },
];

/**
 * Refused medical / disease words on food supplements (§9 algemene winkel).
 * Mirrors SQL public.validate_supplement_text() word-for-word.
 */
export const FORBIDDEN_SUPPLEMENT_WORDS: ReadonlyArray<string> = [
  'geneest',
  'genezen',
  'voorkomt',
  'voorkomen',
  'behandelt',
  'behandelen',
  'ziekte',
  'ziektes',
  'ziekten',
  'kanker',
  'griep',
  'geneesmiddel',
  'geneesmiddelen',
  'medicijn',
  'medicijnen',
  'cure',
  'cures',
  'cured',
  'prevent',
  'prevents',
  'prevention',
  'treat',
  'treats',
  'treatment',
  'disease',
  'diseases',
  'cancer',
  'flu',
  'influenza',
  'medicine',
  'medicines',
];

const FORBIDDEN_SUPPLEMENT_RE = new RegExp(
  `\\b(${FORBIDDEN_SUPPLEMENT_WORDS.join('|')})\\b`,
  'gi',
);

export function findForbiddenSupplementWords(text: string): string[] {
  if (!text) return [];
  const hits = new Set<string>();
  for (const match of text.matchAll(FORBIDDEN_SUPPLEMENT_RE)) {
    if (match[1]) hits.add(match[1].toLowerCase());
  }
  return [...hits];
}

export function defaultShopSettings(extraCapabilities: ReadonlyArray<string> = []): ShopSettings {
  return {
    pickup_enabled: true,
    pickup_lead_time_min: 30,
    pickup_slot_step_min: 15,
    order_before_time: '',
    order_before_next_day_offset: 1,
    delivery_enabled: extraCapabilities.includes('delivery'),
    delivery_postcodes: [],
    delivery_min_order_cents: 0,
    delivery_fee_cents: 0,
    delivery_weekdays: [2, 4, 6],
    delivery_weekday_postcodes: {},
    delivery_lead_days: 1,
    delivery_order_before_time: '16:00',
    gift_message_enabled: true,
    hold_enabled: true,
    secondary_appointment_enabled: extraCapabilities.includes('appointment'),
  };
}

export function mergeShopSettings(
  saved: Partial<ShopSettings> | null | undefined,
  extraCapabilities: ReadonlyArray<string> = [],
): ShopSettings {
  const base = defaultShopSettings(extraCapabilities);
  if (!saved || typeof saved !== 'object') return base;
  return {
    ...base,
    ...saved,
    delivery_postcodes: Array.isArray(saved.delivery_postcodes)
      ? saved.delivery_postcodes.map((p) => normalizePostcode(p)).filter(Boolean)
      : base.delivery_postcodes,
    delivery_weekdays: Array.isArray(saved.delivery_weekdays)
      ? saved.delivery_weekdays.map((d) => Number(d)).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      : base.delivery_weekdays,
    delivery_weekday_postcodes:
      saved.delivery_weekday_postcodes && typeof saved.delivery_weekday_postcodes === 'object'
        ? saved.delivery_weekday_postcodes
        : base.delivery_weekday_postcodes,
  };
}

export function normalizePostcode(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

export function isPostcodeInDeliveryArea(postcode: string, settings: ShopSettings): boolean {
  const pc = normalizePostcode(postcode);
  if (!pc) return false;
  return settings.delivery_postcodes.some((allowed) => normalizePostcode(allowed) === pc);
}

/**
 * Returns remaining stock when tracked (variant stock if a variant is selected, else product stock).
 * Returns null when stock_mode === 'none' or made_to_order === true.
 */
export function computeEffectiveStock(
  product: Pick<ProductRow, 'stock_mode' | 'stock_qty' | 'made_to_order'>,
  variant?: Pick<ProductVariantRow, 'stock_qty'> | null,
): number | null {
  if (product.made_to_order || product.stock_mode !== 'tracked') return null;
  if (variant) return Math.max(0, variant.stock_qty);
  return Math.max(0, product.stock_qty);
}

export function isProductLowStock(
  product: ProductRow,
  variants: ReadonlyArray<ProductVariantRow>,
): boolean {
  if (product.made_to_order || product.stock_mode !== 'tracked') return false;
  const threshold = product.low_stock_threshold ?? 3;
  const prodVars = variants.filter((v) => v.product_id === product.id && v.active);
  if (prodVars.length > 0) {
    return prodVars.some((v) => v.stock_qty <= threshold);
  }
  return product.stock_qty <= threshold;
}

/**
 * Computes full shop cart totals, delivery minimum check, max made-to-order lead days,
 * minimum-quantity violations (e.g. mazout 500 l), and highest alcohol age tier.
 */
export function computeShopCartTotals(
  entries: ReadonlyArray<ShopCartEntry>,
  fulfilment: 'pickup' | 'delivery',
  settings: ShopSettings,
): ShopCartSummary {
  let subtotal = 0;
  let maxLeadDays = 0;
  const minQtyViolations: ShopCartSummary['min_qty_violations'] = [];

  for (const entry of entries) {
    if (entry.quantity <= 0) continue;
    subtotal += Math.round(entry.unit_price_cents * entry.quantity);
    if (entry.lead_time_days > maxLeadDays) maxLeadDays = entry.lead_time_days;
    if (entry.quantity < entry.min_order_qty) {
      minQtyViolations.push({
        key: entry.key,
        name: entry.product?.name ?? entry.bundle?.name ?? '',
        min_qty: entry.min_order_qty,
        actual_qty: entry.quantity,
        unit: entry.unit,
      });
    }
  }

  const requiredAge = computeOrderAgeRequirement(
    entries.map((e) => ({ age_restricted: e.age_restricted, quantity: e.quantity })),
  );

  const minCents = fulfilment === 'delivery' ? Math.max(0, settings.delivery_min_order_cents) : 0;
  const shortfall = Math.max(0, minCents - subtotal);
  const meetsMin = shortfall === 0;
  const deliveryFee =
    fulfilment === 'delivery' && entries.length > 0 ? Math.max(0, settings.delivery_fee_cents) : 0;

  return {
    subtotal_cents: subtotal,
    delivery_fee_cents: deliveryFee,
    total_cents: subtotal + deliveryFee,
    meets_delivery_minimum: meetsMin,
    delivery_shortfall_cents: shortfall,
    required_age: requiredAge,
    max_lead_days: maxLeadDays,
    min_qty_violations: minQtyViolations,
  };
}

/**
 * Pure packing-list aggregator matching SQL public.get_shop_packing_list().
 * Guarantees summed packing list quantities equal the sum of order lines (§5.4 Acceptance).
 */
export function computePackingListFromOrders(
  orders: ReadonlyArray<OrderRow>,
): ShopPackingListRow[] {
  const map = new Map<string, ShopPackingListRow & { orderIds: Set<string> }>();
  for (const ord of orders) {
    if (ord.status === 'rejected' || ord.status === 'cancelled') continue;
    for (const item of ord.order_items ?? []) {
      const unit = item.unit ?? 'piece';
      const key = `${item.product_id ?? ''}|${item.variant_id ?? ''}|${item.bundle_id ?? ''}|${item.product_name}|${unit}`;
      const existing = map.get(key);
      const qty = Number(item.quantity);
      if (existing) {
        existing.total_quantity = Math.round((existing.total_quantity + qty) * 1000) / 1000;
        existing.orderIds.add(ord.id);
        existing.orders_count = existing.orderIds.size;
      } else {
        map.set(key, {
          product_id: item.product_id,
          variant_id: item.variant_id,
          bundle_id: item.bundle_id ?? null,
          product_name: item.product_name,
          unit,
          total_quantity: Math.round(qty * 1000) / 1000,
          orders_count: 1,
          orderIds: new Set([ord.id]),
        });
      }
    }
  }
  return [...map.values()]
    .map(({ orderIds: _omit, ...rest }) => rest)
    .sort((a, b) => a.product_name.localeCompare(b.product_name, 'nl-BE'));
}

/**
 * Groups delivery round stops by postcode (ascending), preserving stop order inside each postcode.
 */
export function groupDeliveryStopsByPostcode(
  stops: ReadonlyArray<ShopDeliveryRoundRow>,
): Array<{ postcode: string; stops: ShopDeliveryRoundRow[] }> {
  const map = new Map<string, ShopDeliveryRoundRow[]>();
  for (const stop of stops) {
    const pc = normalizePostcode(stop.postcode || '') || '—';
    const list = map.get(pc) ?? [];
    list.push(stop);
    map.set(pc, list);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'nl-BE'))
    .map(([postcode, list]) => ({ postcode, stops: list }));
}

/**
 * Computes the earliest eligible date (YYYY-MM-DD) given current Brussels date/time,
 * an optional HH:MM cutoff (order_before_time), base lead days, and extra made-to-order days.
 */
export function computeEarliestOrderDate(
  todayYmd: string,
  nowHm: string,
  orderBeforeTime: string,
  baseLeadDays: number,
  extraLeadDays = 0,
): string {
  const [y, m, d] = todayYmd.split('-').map(Number);
  const base = new Date(Date.UTC(y!, (m! || 1) - 1, d! || 1));
  let offset = Math.max(0, baseLeadDays) + Math.max(0, extraLeadDays);
  const trimmed = orderBeforeTime.trim();
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)) {
    if (nowHm > trimmed) {
      offset += 1;
    }
  }
  base.setUTCDate(base.getUTCDate() + offset);
  return base.toISOString().slice(0, 10);
}

export function formatQuantityWithUnit(
  qty: number,
  unit: string,
  locale: 'nl-BE' | 'en' = 'nl-BE',
): string {
  const formattedQty = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 3,
  }).format(qty);
  switch (unit) {
    case 'l':
      return `${formattedQty} l`;
    case 'kg':
      return `${formattedQty} kg`;
    case 'pack':
      return locale === 'en' ? `${formattedQty} pack` : `${formattedQty} pak`;
    case 'bundle':
      return locale === 'en' ? `${formattedQty}× bundle` : `${formattedQty}× pakket`;
    default:
      return `${formattedQty}×`;
  }
}

export function resolveEuHealthClaimText(
  claimCode: string | null | undefined,
  claims: ReadonlyArray<EuHealthClaimRow>,
  locale: 'nl-BE' | 'en' = 'nl-BE',
): string | null {
  if (!claimCode) return null;
  const list = claims.length > 0 ? claims : FALLBACK_EU_HEALTH_CLAIMS;
  const found = list.find((c) => c.code === claimCode);
  if (!found) return null;
  return locale === 'en' ? found.claim_en : found.claim_nl;
}

/**
 * Builds the strictly "Voorbeeld"-labelled algemene-winkel demo products from seed/demo_templates.json.
 */
export function buildAlgemeneWinkelDemoProducts(venueId: string): ProductRow[] {
  const tpl = (
    rawDemoTemplates as unknown as {
      categories?: Record<string, { items?: Array<Array<string | number>>; inDeKijker?: string[] }>;
    }
  ).categories?.['algemene-winkel'];
  const items = tpl?.items ?? [];
  const featuredSet = new Set(tpl?.inDeKijker ?? []);

  return items.map((entry, idx) => {
    const name = String(entry[0] ?? '');
    const eur = Number(entry[1] ?? 0);
    const lower = name.toLowerCase();
    let productKind: ProductKind = 'verzorging';
    let category = 'Verzorging';
    let claimCode: string | null = null;
    let allergens: string[] = [];

    if (lower.includes('vitamine') || lower.includes('supplement')) {
      productKind = 'supplement';
      category = 'Supplementen';
      claimCode = 'vit_d_bones';
    } else if (lower.includes('honing') || lower.includes('thee')) {
      productKind = 'voeding';
      category = 'Voeding';
      if (lower.includes('honing')) allergens = ['honing'];
    }

    return {
      id: `demo-shop-p${idx + 1}`,
      venue_id: venueId,
      name,
      description: '',
      image_url: null,
      category,
      base_price_cents: Math.round(eur * 100),
      unit: 'piece',
      stock_mode: 'tracked',
      stock_qty: 10 - idx,
      allergens,
      age_restricted: 'none',
      allow_prerequest: true,
      active: true,
      sort_order: idx + 1,
      product_kind: productKind,
      supplement_claim_code: claimCode,
      featured: featuredSet.has(name),
      made_to_order: false,
      lead_time_days: 0,
      min_order_qty: 1,
      qty_step: 1,
      low_stock_threshold: 3,
      is_sample: true,
    };
  });
}
