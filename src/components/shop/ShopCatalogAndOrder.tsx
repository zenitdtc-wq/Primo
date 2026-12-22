import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsDateTime, formatBrusselsTime } from '@/lib/datetime';
import {
  formatPriceCents,
  mapBookingErrorToI18nKey,
  type AgeRestriction,
  type AvailableSlotRow,
  type BundleRow,
  type ClosureRow,
  type CustomerAddressRow,
  type OrderRow,
  type ProductRow,
  type ProductVariantRow,
  type ServiceRow,
} from '@/lib/bookingCore';
import {
  computeEffectiveStock,
  computeShopCartTotals,
  FALLBACK_EU_HEALTH_CLAIMS,
  formatQuantityWithUnit,
  isPostcodeInDeliveryArea,
  resolveEuHealthClaimText,
  type EuHealthClaimRow,
  type ProductHoldRow,
  type ShopCartEntry,
  type ShopSettings,
} from '@/lib/shopCore';
import {
  clearCachedCustomerOrderCode,
  defaultOrderingSettings,
  isCodeExpired,
  isPreorderPaused,
  loadCachedCustomerOrderCode,
  mapOrderCodeErrorToI18nKey,
  saveCachedCustomerOrderCode,
  type CreatedOrderCode,
  type VenueOrderingSettings,
} from '@/lib/orderCode';
import { OrderCodeDisplay } from '@/components/order/OrderCodeDisplay';
import { ResponsiveImage } from '@/components/ResponsiveImage';
import { findActiveClosureForDate } from '@/lib/openingHoursStatus';
import { GuestContactFields } from '@/components/guest/GuestContactFields';
import { GuestEmailVerify } from '@/components/guest/GuestEmailVerify';
import { GuestDoneCard } from '@/components/guest/GuestDoneCard';
import { TurnstileWidget } from '@/components/TurnstileWidget';
import {
  EMPTY_GUEST_CONTACT,
  guestPreorderSettings,
  guestTurnstileRpc,
  isGuestContactComplete,
  mapGuestErrorToI18nKey,
  type GuestContact,
} from '@/lib/guest';

interface PickupSlot {
  slot_start: string;
  slot_end: string;
}

interface PreorderSlot {
  arrive_at: string;
  remaining: number;
}

interface DeliveryDayRow {
  delivery_day: string;
  weekday: number;
}

interface ShopCatalogAndOrderProps {
  venueId: string;
  shopSettings: ShopSettings;
  orderingSettings?: VenueOrderingSettings;
  products: ProductRow[];
  variants: ProductVariantRow[];
  bundles: BundleRow[];
  euClaims: EuHealthClaimRow[];
  services: ServiceRow[];
  closures?: ClosureRow[];
  hasSecondaryAppointment: boolean;
  myOrders: OrderRow[];
  myHolds: ProductHoldRow[];
  myAddresses: CustomerAddressRow[];
  userId: string | null;
  defaultCustomerName: string;
  filterHoldOnly?: boolean;
  /** P14: shown in the guest news consent. */
  venueName?: string;
  onRequireLogin: () => void;
  onOrderCreated: () => void;
}

function todayBrusselsYmd(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function formatYmdShort(ymd: string, locale: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'nl-BE', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(d);
}

export function ShopCatalogAndOrder({
  venueId,
  shopSettings,
  orderingSettings = defaultOrderingSettings(),
  products,
  variants,
  bundles,
  euClaims,
  services,
  closures = [],
  hasSecondaryAppointment,
  myOrders,
  myHolds,
  myAddresses,
  userId,
  defaultCustomerName,
  filterHoldOnly = false,
  venueName = '',
  onRequireLogin,
  onOrderCreated,
}: ShopCatalogAndOrderProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const claimsList = euClaims.length > 0 ? euClaims : FALLBACK_EU_HEALTH_CLAIMS;

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('__all__');
  const [selectedVariantByProduct, setSelectedVariantByProduct] = useState<Record<string, string>>({});
  const [qtyInputByProduct, setQtyInputByProduct] = useState<Record<string, string>>({});
  const [cart, setCart] = useState<Record<string, ShopCartEntry>>({});

  // Fulfilment & delivery state (supports counter Bestelcode, pickup, and delivery)
  const defaultFulfilment: 'counter' | 'pickup' | 'delivery' =
    shopSettings.pickup_enabled ? 'pickup' : 'delivery';
  const [fulfilment, setFulfilment] = useState<'counter' | 'pickup' | 'delivery'>(defaultFulfilment);
  const [preorderSlots, setPreorderSlots] = useState<PreorderSlot[]>([]);
  const [selectedArriveAt, setSelectedArriveAt] = useState('');
  const [activeOrderCode, setActiveOrderCode] = useState<CreatedOrderCode | null>(() => {
    const cached = loadCachedCustomerOrderCode(venueId);
    return cached && !isCodeExpired(cached.expires_at) ? cached : null;
  });
  const preorderPaused = isPreorderPaused(orderingSettings);
  const [pickupDate, setPickupDate] = useState(todayBrusselsYmd);
  const [pickupSlots, setPickupSlots] = useState<PickupSlot[]>([]);
  const [selectedPickupSlot, setSelectedPickupSlot] = useState('');

  const [selectedAddressId, setSelectedAddressId] = useState<string>(myAddresses[0]?.id ?? '');
  const [postcodeDraft, setPostcodeDraft] = useState<string>(myAddresses[0]?.postcode ?? '');
  const [showAddAddress, setShowAddAddress] = useState(false);
  const [addrStreet, setAddrStreet] = useState('');
  const [addrNumber, setAddrNumber] = useState('');
  const [addrPostcode, setAddrPostcode] = useState('');
  const [addrCity, setAddrCity] = useState('');
  const [addrAccess, setAddrAccess] = useState('');
  const [savingAddr, setSavingAddr] = useState(false);

  const [deliveryDays, setDeliveryDays] = useState<DeliveryDayRow[]>([]);
  const [selectedDeliveryDay, setSelectedDeliveryDay] = useState('');

  const effectiveOrderDate =
    fulfilment === 'counter'
      ? todayBrusselsYmd()
      : fulfilment === 'pickup'
        ? pickupDate
        : selectedDeliveryDay || todayBrusselsYmd();
  const activeOrderClosure = useMemo(
    () => findActiveClosureForDate(closures, effectiveOrderDate),
    [closures, effectiveOrderDate],
  );

  // Secondary appointment state (e.g. bandenzaak tyres + fitting)
  const [addAppointment, setAddAppointment] = useState(false);
  const [selectedServiceId, setSelectedServiceId] = useState<string>(services[0]?.id ?? '');
  const [apptDate, setApptDate] = useState(todayBrusselsYmd);
  const [apptSlots, setApptSlots] = useState<AvailableSlotRow[]>([]);
  const [selectedApptSlot, setSelectedApptSlot] = useState('');

  // Checkout options
  const [giftMessage, setGiftMessage] = useState('');
  const [notes, setNotes] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false); // MUST start unticked (§5.4 & §9)
  const [submitting, setSubmitting] = useState(false);
  const [holdingProductId, setHoldingProductId] = useState<string | null>(null);
  const [lastOrderCode, setLastOrderCode] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedAddressId && myAddresses[0]?.id) {
      setSelectedAddressId(myAddresses[0].id);
      setPostcodeDraft(myAddresses[0].postcode);
    }
  }, [myAddresses, selectedAddressId]);

  useEffect(() => {
    if (!selectedServiceId && services[0]?.id) {
      setSelectedServiceId(services[0].id);
    }
  }, [services, selectedServiceId]);

  const activeProducts = useMemo(() => products.filter((p) => p.active), [products]);
  const featuredProducts = useMemo(
    () => activeProducts.filter((p) => p.featured).slice(0, 5),
    [activeProducts],
  );
  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of activeProducts) {
      if (p.category.trim()) set.add(p.category.trim());
    }
    return [...set];
  }, [activeProducts]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeProducts.filter((p) => {
      if (filterHoldOnly && !p.allow_prerequest) return false;
      if (selectedCategory !== '__all__' && p.category.trim() !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.allergens ?? []).some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [activeProducts, search, selectedCategory, filterHoldOnly]);

  const cartEntries = useMemo(() => Object.values(cart).filter((e) => e.quantity > 0), [cart]);
  const cartSummary = useMemo(
    () =>
      computeShopCartTotals(
        cartEntries,
        fulfilment === 'delivery' ? 'delivery' : 'pickup',
        shopSettings,
      ),
    [cartEntries, fulfilment, shopSettings],
  );

  const isDemoVenue = !isSupabaseConfigured || venueId.startsWith('demo-');

  // P14: guests order without an account. Counter Bestelcode needs nothing; a pre-order (pickup or arrival
  // time) needs name + e-mail confirmed with a 6-digit code; delivery and "hou opzij" stay account-only.
  const guestMode = !userId && !isDemoVenue;
  const guestRules = guestPreorderSettings(orderingSettings);
  const [guestContact, setGuestContact] = useState<GuestContact>(EMPTY_GUEST_CONTACT);
  const [guestTicket, setGuestTicket] = useState<string | null>(null);
  const [guestDone, setGuestDone] = useState<{ token: string; email: string } | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const handleTurnstileToken = useCallback((token: string | null) => setTurnstileToken(token), []);
  const guestNeedsVerification =
    guestMode && (fulfilment === 'pickup' || (fulfilment === 'counter' && Boolean(selectedArriveAt)));
  const isCounterNoArrive = guestMode && fulfilment === 'counter' && !selectedArriveAt;
  const guestOverMax = guestNeedsVerification && cartSummary.subtotal_cents > guestRules.maxCents;
  const guestBlocksSubmit =
    (guestMode && fulfilment === 'delivery') ||
    (guestMode && fulfilment !== 'delivery' && !turnstileToken) ||
    (guestNeedsVerification &&
      (!guestRules.enabled || !guestTicket || guestOverMax || !isGuestContactComplete(guestContact)));

  const loadPreorderSlots = useCallback(async () => {
    if (isDemoVenue || !orderingSettings.preorder_enabled || preorderPaused) {
      setPreorderSlots([]);
      setSelectedArriveAt('');
      return;
    }
    const { data, error: err } = await supabase.rpc('available_preorder_slots', {
      p_venue_id: venueId,
    });
    if (err || !Array.isArray(data)) {
      setPreorderSlots([]);
      return;
    }
    setPreorderSlots(data as PreorderSlot[]);
  }, [venueId, isDemoVenue, orderingSettings.preorder_enabled, preorderPaused]);

  useEffect(() => {
    if (fulfilment === 'counter') void loadPreorderSlots();
  }, [fulfilment, loadPreorderSlots]);

  // Reset unticked age confirmation whenever cart drops age requirement (§9)
  useEffect(() => {
    if (cartSummary.required_age === 'none') setAgeConfirmed(false);
  }, [cartSummary.required_age]);

  const selectedAddress = useMemo(
    () => myAddresses.find((a) => a.id === selectedAddressId) ?? null,
    [myAddresses, selectedAddressId],
  );
  const effectivePostcode = selectedAddress?.postcode ?? postcodeDraft;
  const postcodeAllowed = isPostcodeInDeliveryArea(effectivePostcode, shopSettings);

  // Load pickup slots
  const loadPickupSlots = useCallback(async () => {
    if (isDemoVenue || !shopSettings.pickup_enabled || !pickupDate) {
      setPickupSlots([]);
      return;
    }
    const { data, error: err } = await supabase.rpc('available_shop_pickup_slots', {
      p_venue_id: venueId,
      p_date: pickupDate,
      p_extra_lead_days: cartSummary.max_lead_days,
    });
    if (err || !Array.isArray(data)) {
      setPickupSlots([]);
      return;
    }
    const rows = data as PickupSlot[];
    setPickupSlots(rows);
    setSelectedPickupSlot((prev) =>
      prev && rows.some((r) => r.slot_start === prev) ? prev : (rows[0]?.slot_start ?? ''),
    );
  }, [venueId, isDemoVenue, shopSettings.pickup_enabled, pickupDate, cartSummary.max_lead_days]);

  useEffect(() => {
    if (fulfilment === 'pickup') void loadPickupSlots();
  }, [fulfilment, loadPickupSlots]);

  // Load delivery days for active postcode
  const loadDeliveryDays = useCallback(async () => {
    if (isDemoVenue || !shopSettings.delivery_enabled || !effectivePostcode.trim()) {
      setDeliveryDays([]);
      return;
    }
    const { data, error: err } = await supabase.rpc('available_shop_delivery_days', {
      p_venue_id: venueId,
      p_postcode: effectivePostcode.trim(),
      p_extra_lead_days: cartSummary.max_lead_days,
    });
    if (err || !Array.isArray(data)) {
      setDeliveryDays([]);
      return;
    }
    const rows = data as DeliveryDayRow[];
    setDeliveryDays(rows);
    setSelectedDeliveryDay((prev) =>
      prev && rows.some((r) => r.delivery_day === prev) ? prev : (rows[0]?.delivery_day ?? ''),
    );
  }, [venueId, isDemoVenue, shopSettings.delivery_enabled, effectivePostcode, cartSummary.max_lead_days]);

  useEffect(() => {
    if (fulfilment === 'delivery') void loadDeliveryDays();
  }, [fulfilment, loadDeliveryDays]);

  // Load secondary appointment slots when toggled on (e.g. bandenzaak)
  const loadAppointmentSlots = useCallback(async () => {
    if (isDemoVenue || !hasSecondaryAppointment || !addAppointment || !selectedServiceId || !apptDate) {
      setApptSlots([]);
      return;
    }
    const { data, error: err } = await supabase.rpc('available_slots', {
      p_venue_id: venueId,
      p_service_id: selectedServiceId,
      p_date_from: apptDate,
      p_date_to: apptDate,
      p_party_size: 1,
    });
    if (err || !Array.isArray(data)) {
      setApptSlots([]);
      return;
    }
    const rows = data as AvailableSlotRow[];
    setApptSlots(rows);
    setSelectedApptSlot((prev) =>
      prev && rows.some((r) => r.slot_start === prev) ? prev : (rows[0]?.slot_start ?? ''),
    );
  }, [venueId, isDemoVenue, hasSecondaryAppointment, addAppointment, selectedServiceId, apptDate]);

  useEffect(() => {
    void loadAppointmentSlots();
  }, [loadAppointmentSlots]);

  const resolveVariantForProduct = (product: ProductRow): ProductVariantRow | null => {
    const prodVars = variants.filter((v) => v.product_id === product.id && v.active);
    if (prodVars.length === 0) return null;
    const chosenId = selectedVariantByProduct[product.id];
    const found = prodVars.find((v) => v.id === chosenId);
    if (found) return found;
    // Prefer first in-stock variant when stock is tracked
    if (product.stock_mode === 'tracked') {
      const inStock = prodVars.find((v) => v.stock_qty > 0);
      if (inStock) return inStock;
    }
    return prodVars[0] ?? null;
  };

  const addProductToCart = (product: ProductRow, explicitQty?: number) => {
    setError(null);
    const variant = resolveVariantForProduct(product);
    const stock = computeEffectiveStock(product, variant);
    if (stock !== null && stock <= 0) {
      setError(intl.formatMessage({ id: 'errors.outOfStock' }));
      return;
    }

    const minQty = product.min_order_qty ?? 1;
    const rawQty =
      explicitQty ??
      Number((qtyInputByProduct[product.id] ?? String(minQty)).replace(',', '.'));
    const addQty = Number.isFinite(rawQty) && rawQty > 0 ? rawQty : minQty;

    const key = `p:${product.id}:${variant?.id ?? 'base'}`;
    const unitPrice = Math.max(0, product.base_price_cents + (variant?.price_delta_cents ?? 0));

    setCart((prev) => {
      const existing = prev[key];
      const nextQty = existing ? Math.round((existing.quantity + addQty) * 1000) / 1000 : addQty;
      if (stock !== null && nextQty > stock) {
        setError(intl.formatMessage({ id: 'errors.outOfStock' }));
        return prev;
      }
      return {
        ...prev,
        [key]: {
          key,
          kind: 'product',
          product,
          variant,
          quantity: nextQty,
          unit_price_cents: unitPrice,
          unit: product.unit,
          age_restricted: product.age_restricted,
          lead_time_days: product.made_to_order ? (product.lead_time_days ?? 0) : 0,
          min_order_qty: minQty,
        },
      };
    });
  };

  const addBundleToCart = (bundle: BundleRow) => {
    setError(null);
    const key = `b:${bundle.id}`;
    // Compute max age restriction & lead days across bundle items
    let age: AgeRestriction = 'none';
    let maxLead = 0;
    for (const bi of bundle.bundle_items ?? []) {
      const prod = products.find((p) => p.id === bi.product_id);
      if (!prod) continue;
      if (prod.age_restricted === '18') age = '18';
      else if (prod.age_restricted === '16' && age !== '18') age = '16';
      if (prod.made_to_order && (prod.lead_time_days ?? 0) > maxLead) {
        maxLead = prod.lead_time_days ?? 0;
      }
    }
    setCart((prev) => {
      const cur = prev[key]?.quantity ?? 0;
      return {
        ...prev,
        [key]: {
          key,
          kind: 'bundle',
          bundle,
          quantity: cur + 1,
          unit_price_cents: bundle.price_cents,
          unit: 'bundle',
          age_restricted: age,
          lead_time_days: maxLead,
          min_order_qty: 1,
        },
      };
    });
  };

  const setCartItemQty = (key: string, nextQty: number) => {
    setCart((prev) => {
      const cur = prev[key];
      if (!cur) return prev;
      if (nextQty <= 0) {
        const clone = { ...prev };
        delete clone[key];
        return clone;
      }
      if (cur.kind === 'product' && cur.product) {
        const stock = computeEffectiveStock(cur.product, cur.variant);
        if (stock !== null && nextQty > stock) return prev;
      }
      return { ...prev, [key]: { ...cur, quantity: Math.round(nextQty * 1000) / 1000 } };
    });
  };

  const handleRequestHold = async (product: ProductRow) => {
    setError(null);
    setFeedback(null);
    if (!userId) {
      onRequireLogin();
      return;
    }
    const variant = resolveVariantForProduct(product);
    const stock = computeEffectiveStock(product, variant);
    if (stock !== null && stock <= 0) {
      setError(intl.formatMessage({ id: 'errors.outOfStock' }));
      return;
    }

    setHoldingProductId(product.id);
    const { error: err } = await supabase.rpc('create_product_hold', {
      p_venue_id: venueId,
      p_product_id: product.id,
      p_variant_id: variant?.id ?? null,
      p_quantity: 1,
      p_customer_name: defaultCustomerName || null,
    });
    setHoldingProductId(null);

    if (err) {
      setError(intl.formatMessage({ id: mapBookingErrorToI18nKey(err) }));
      return;
    }

    setFeedback(intl.formatMessage({ id: 'shop.holdPlaced' }, { product: product.name }));
    onOrderCreated();
  };

  const handleSaveAddress = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!userId) {
      onRequireLogin();
      return;
    }
    setSavingAddr(true);
    setError(null);
    const { data, error: err } = await supabase.rpc('save_customer_address', {
      p_street: addrStreet.trim(),
      p_number: addrNumber.trim(),
      p_postcode: addrPostcode.trim(),
      p_city: addrCity.trim(),
      p_access_notes: addrAccess.trim(),
    });
    setSavingAddr(false);
    if (err) {
      setError(intl.formatMessage({ id: mapBookingErrorToI18nKey(err) }));
      return;
    }
    const saved = data as CustomerAddressRow | null;
    if (saved?.id) {
      setSelectedAddressId(saved.id);
      setPostcodeDraft(saved.postcode);
    }
    setShowAddAddress(false);
    setAddrStreet('');
    setAddrNumber('');
    setAddrPostcode('');
    setAddrCity('');
    setAddrAccess('');
    onOrderCreated();
  };

  const handleReorder = (order: OrderRow) => {
    setError(null);
    setFeedback(null);
    const nextCart: Record<string, ShopCartEntry> = {};
    let skipped = 0;

    for (const item of order.order_items ?? []) {
      if (item.bundle_id) {
        const bundle = bundles.find((b) => b.id === item.bundle_id && b.active);
        if (!bundle) {
          skipped += 1;
          continue;
        }
        const key = `b:${bundle.id}`;
        nextCart[key] = {
          key,
          kind: 'bundle',
          bundle,
          quantity: Number(item.quantity) || 1,
          unit_price_cents: bundle.price_cents,
          unit: 'bundle',
          age_restricted: item.age_restricted,
          lead_time_days: 0,
          min_order_qty: 1,
        };
      } else if (item.product_id) {
        const prod = activeProducts.find((p) => p.id === item.product_id);
        if (!prod) {
          skipped += 1;
          continue;
        }
        const variant = item.variant_id
          ? variants.find((v) => v.id === item.variant_id && v.active) ?? null
          : null;
        if (item.variant_id && !variant) {
          skipped += 1;
          continue;
        }
        const stock = computeEffectiveStock(prod, variant);
        const qty = Number(item.quantity) || 1;
        if (stock !== null && stock < qty) {
          skipped += 1;
          continue;
        }
        const key = `p:${prod.id}:${variant?.id ?? 'base'}`;
        nextCart[key] = {
          key,
          kind: 'product',
          product: prod,
          variant,
          quantity: qty,
          unit_price_cents: Math.max(0, prod.base_price_cents + (variant?.price_delta_cents ?? 0)),
          unit: prod.unit,
          age_restricted: prod.age_restricted,
          lead_time_days: prod.made_to_order ? (prod.lead_time_days ?? 0) : 0,
          min_order_qty: prod.min_order_qty ?? 1,
        };
      }
    }

    setCart(nextCart);
    setFeedback(
      intl.formatMessage({
        id: skipped > 0 ? 'shop.reorderedPartialNotice' : 'shop.reorderedNotice',
      }),
    );
  };

  const handlePlaceOrder = async (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);
    setFeedback(null);

    if (cartEntries.length === 0) return;

    if (activeOrderClosure) {
      setError(
        intl.formatMessage(
          { id: 'order.closureBlocked' },
          {
            from: formatYmdShort(activeOrderClosure.dateFrom, locale),
            to: formatYmdShort(activeOrderClosure.dateTo, locale),
          },
        ),
      );
      return;
    }

    if (cartSummary.min_qty_violations.length > 0) {
      setError(intl.formatMessage({ id: 'errors.minQtyNotMet' }));
      return;
    }

    if (cartSummary.required_age !== 'none' && !ageConfirmed) {
      setError(intl.formatMessage({ id: 'errors.ageRequired' }));
      return;
    }

    if (fulfilment === 'counter' && isDemoVenue) {
      const demoCode: CreatedOrderCode = {
        order_id: `demo-shop-ord-${Date.now()}`,
        order_code_id: `demo-shop-code-${Date.now()}`,
        venue_id: venueId,
        token: `shop${Date.now().toString(16)}f1e2d3c4`,
        short_code: String(Math.floor(1000 + Math.random() * 9000)),
        expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
        arrive_at: selectedArriveAt || null,
        total_cents: cartSummary.subtotal_cents,
        requires_age: cartSummary.required_age,
        items: cartEntries.map((entry) => ({
          name:
            entry.kind === 'bundle'
              ? entry.bundle!.name
              : entry.variant
                ? `${entry.product!.name} (${entry.variant.name})`
                : entry.product!.name,
          quantity: entry.quantity,
          unit: entry.unit,
          unit_price_cents: entry.unit_price_cents,
        })),
      };
      saveCachedCustomerOrderCode(demoCode);
      setActiveOrderCode(demoCode);
      setCart({});
      setAgeConfirmed(false);
      return;
    }

    if (guestMode) {
      if (fulfilment === 'delivery') {
        onRequireLogin();
        return;
      }
      if (!turnstileToken) {
        setError(intl.formatMessage({ id: 'turnstile.required' }));
        return;
      }
      if (guestBlocksSubmit) return;
      const guestItems = cartEntries.map((entry) =>
        entry.kind === 'bundle'
          ? { bundle_id: entry.bundle!.id, quantity: entry.quantity }
          : {
              product_id: entry.product!.id,
              variant_id: entry.variant?.id ?? null,
              quantity: entry.quantity,
            },
      );
      const guestArgs = {
        p_guest_email: guestContact.email.trim(),
        p_guest_phone: guestContact.phone.trim() || null,
        p_ticket: guestTicket,
        p_news_opt_in: guestContact.newsOptIn,
        p_locale: locale === 'en' ? 'en' : 'nl-BE',
      };
      setSubmitting(true);
      if (fulfilment === 'counter') {
        const { data, error: err } = await guestTurnstileRpc<CreatedOrderCode & { guest_token?: string }>(
          'guest_order_code',
          turnstileToken,
          selectedArriveAt
            ? {
                p_venue_id: venueId,
                p_items: guestItems,
                p_arrive_at: selectedArriveAt,
                p_age_confirmed: ageConfirmed,
                p_customer_name: guestContact.name.trim(),
                p_notes: notes.trim() || null,
                ...guestArgs,
              }
            : {
                p_venue_id: venueId,
                p_items: guestItems,
                p_arrive_at: null,
                p_age_confirmed: ageConfirmed,
                p_customer_name: guestContact.name.trim() || null,
                p_notes: notes.trim() || null,
              },
        );
        setTurnstileResetKey((k) => k + 1);
        setSubmitting(false);
        if (err || !data) {
          if ((err?.message ?? '').includes('GUEST_VERIFICATION_REQUIRED')) setGuestTicket(null);
          setError(intl.formatMessage({ id: mapGuestErrorToI18nKey(err, 'order') }));
          return;
        }
        saveCachedCustomerOrderCode(data);
        setActiveOrderCode(data);
        if (data.guest_token) {
          setGuestDone({ token: data.guest_token, email: guestContact.email.trim() });
          setGuestTicket(null);
        }
        setCart({});
        setAgeConfirmed(false);
        setNotes('');
        setSelectedArriveAt('');
        onOrderCreated();
        return;
      }

      const { data, error: err } = await guestTurnstileRpc<{ order: { order_code: string }; token: string }>(
        'guest_order',
        turnstileToken,
        {
          p_venue_id: venueId,
          p_items: guestItems,
          p_slot_start: selectedPickupSlot || null,
          p_guest_name: guestContact.name.trim(),
          p_age_confirmed: ageConfirmed,
          p_notes: notes.trim() || null,
          ...guestArgs,
        },
      );
      setTurnstileResetKey((k) => k + 1);
      setSubmitting(false);
      if (err || !data) {
        if ((err?.message ?? '').includes('GUEST_VERIFICATION_REQUIRED')) setGuestTicket(null);
        setError(intl.formatMessage({ id: mapGuestErrorToI18nKey(err, 'booking') }));
        return;
      }
      setLastOrderCode(data.order.order_code);
      setGuestDone({ token: data.token, email: guestContact.email.trim() });
      setGuestTicket(null);
      setCart({});
      setAgeConfirmed(false);
      setNotes('');
      setFeedback(intl.formatMessage({ id: 'shop.orderPlaced' }));
      onOrderCreated();
      return;
    }

    if (!userId) {
      onRequireLogin();
      return;
    }

    const itemsPayload = cartEntries.map((entry) =>
      entry.kind === 'bundle'
        ? { bundle_id: entry.bundle!.id, quantity: entry.quantity }
        : {
            product_id: entry.product!.id,
            variant_id: entry.variant?.id ?? null,
            quantity: entry.quantity,
          },
    );

    if (fulfilment === 'counter') {
      setSubmitting(true);
      const { data, error: rpcErr } = await supabase.rpc('create_order_code', {
        p_venue_id: venueId,
        p_items: itemsPayload,
        p_arrive_at: selectedArriveAt || null,
        p_age_confirmed: ageConfirmed,
        p_customer_name: defaultCustomerName || null,
        p_notes: notes.trim() || null,
      });
      setSubmitting(false);

      if (rpcErr || !data) {
        setError(intl.formatMessage({ id: mapOrderCodeErrorToI18nKey(rpcErr) }));
        return;
      }

      const createdCode = data as CreatedOrderCode;
      saveCachedCustomerOrderCode(createdCode);
      setActiveOrderCode(createdCode);
      setCart({});
      setAgeConfirmed(false);
      setNotes('');
      setSelectedArriveAt('');
      onOrderCreated();
      return;
    }

    if (fulfilment === 'delivery') {
      if (!postcodeAllowed) {
        setError(
          intl.formatMessage({ id: 'shop.notInArea' }, { postcode: effectivePostcode || '—' }),
        );
        return;
      }
      if (!cartSummary.meets_delivery_minimum) {
        setError(intl.formatMessage({ id: 'errors.belowDeliveryMinimum' }));
        return;
      }
      if (!selectedAddressId) {
        setError(intl.formatMessage({ id: 'shop.chooseAddress' }));
        return;
      }
    }

    setSubmitting(true);

    const bookingPayload =
      hasSecondaryAppointment && addAppointment && selectedApptSlot
        ? {
            service_id: selectedServiceId || null,
            start_at: selectedApptSlot,
          }
        : null;

    const { data, error: rpcErr } = await supabase.rpc('create_order', {
      p_venue_id: venueId,
      p_items: itemsPayload,
      p_slot_start: fulfilment === 'pickup' ? (selectedPickupSlot || null) : null,
      p_age_confirmed: ageConfirmed,
      p_customer_name: defaultCustomerName || null,
      p_notes: notes.trim() || null,
      p_fulfilment: fulfilment,
      p_delivery_date: fulfilment === 'delivery' ? (selectedDeliveryDay || null) : null,
      p_address_id: fulfilment === 'delivery' ? (selectedAddressId || null) : null,
      p_gift_message: shopSettings.gift_message_enabled ? (giftMessage.trim() || null) : null,
      p_booking_payload: bookingPayload,
    });
    setSubmitting(false);

    if (rpcErr) {
      setError(intl.formatMessage({ id: mapBookingErrorToI18nKey(rpcErr) }));
      return;
    }

    const created = data as OrderRow | null;
    setLastOrderCode(created?.order_code ?? null);
    setCart({});
    setAgeConfirmed(false);
    setGiftMessage('');
    setNotes('');
    setAddAppointment(false);
    setFeedback(intl.formatMessage({ id: 'shop.orderPlaced' }));
    onOrderCreated();
  };

  return (
    <div className="primo-stack" data-testid="shop-catalog-root">
      {activeOrderCode && (
        <OrderCodeDisplay
          orderCode={activeOrderCode}
          isDemo={isDemoVenue}
          onDismiss={() => {
            clearCachedCustomerOrderCode(venueId);
            setActiveOrderCode(null);
          }}
        />
      )}

      {/* Protruding flat-cartoon Featured Products strip ("In de kijker", §5.4 & DESIGN_STANDARD) */}
      {featuredProducts.length > 0 && !filterHoldOnly && (
        <section className="primo-shop-featured" data-testid="shop-featured-strip">
          <div className="primo-shop-featured-ribbon">
            <FormattedMessage id="shop.featuredTitle" />
          </div>
          <div className="primo-shop-featured-grid">
            {featuredProducts.map((fp) => (
              <article key={fp.id} className="primo-shop-featured-card">
                <span className="primo-sticker primo-shop-sticker">
                  <FormattedMessage id={fp.is_sample ? 'mvp.demoBadge' : 'shop.featuredBadge'} />
                </span>
                {fp.image_url && (
                  <div className="primo-shop-photo-gloss">
                    <ResponsiveImage
                      src={fp.image_url}
                      alt={fp.name}
                      slot="product"
                      focalX={fp.focal_x}
                      focalY={fp.focal_y}
                    />
                  </div>
                )}
                <strong>{fp.name}</strong>
                <div style={{ fontSize: 13, fontWeight: 700 }}>
                  {formatPriceCents(fp.base_price_cents, locale)}
                  {fp.unit !== 'piece' ? ` / ${fp.unit}` : ''}
                </div>
                <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="primo-btn primo-btn-primary"
                    style={{ padding: '6px 10px', fontSize: 13 }}
                    onClick={() => addProductToCart(fp)}
                  >
                    + <FormattedMessage id="shop.addToCart" />
                  </button>
                  {shopSettings.hold_enabled && fp.allow_prerequest && (
                    <button
                      type="button"
                      className="primo-btn primo-btn-secondary"
                      style={{ padding: '6px 10px', fontSize: 12 }}
                      onClick={() => void handleRequestHold(fp)}
                    >
                      <FormattedMessage id="shop.holdAction" />
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Search + Category filters */}
      <div className="primo-stack" style={{ gap: 8 }}>
        <input
          type="search"
          className="primo-input"
          data-testid="shop-search"
          placeholder={intl.formatMessage({ id: 'shop.searchPlaceholder' })}
          value={search}
          onChange={(ev) => setSearch(ev.target.value)}
        />
        {categories.length > 1 && (
          <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={
                selectedCategory === '__all__'
                  ? 'primo-btn primo-btn-primary'
                  : 'primo-btn primo-btn-secondary'
              }
              data-testid="shop-category-chip"
              onClick={() => setSelectedCategory('__all__')}
            >
              <FormattedMessage id="shop.allCategories" />
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={
                  selectedCategory === cat
                    ? 'primo-btn primo-btn-primary'
                    : 'primo-btn primo-btn-secondary'
                }
                data-testid="shop-category-chip"
                onClick={() => setSelectedCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {guestDone && <GuestDoneCard kind="order" token={guestDone.token} email={guestDone.email} />}

      {feedback && (
        <div className="primo-banner primo-banner--ok" role="status">
          {feedback}
          {lastOrderCode && (
            <strong data-testid="order-code" style={{ marginLeft: 8 }}>
              #{lastOrderCode}
            </strong>
          )}
        </div>
      )}
      {error && (
        <div className="primo-banner primo-banner--err" role="alert">
          {error}
        </div>
      )}

      {/* Product catalog cards */}
      {filteredProducts.length === 0 ? (
        <p style={{ margin: 0 }}>
          <FormattedMessage id="shop.catalogEmpty" />
        </p>
      ) : (
        <ul className="primo-list">
          {filteredProducts.map((prod) => {
            const prodVars = variants.filter((v) => v.product_id === prod.id && v.active);
            const selectedVar = resolveVariantForProduct(prod);
            const effectiveStock = computeEffectiveStock(prod, selectedVar);
            const isOutOfStock = effectiveStock !== null && effectiveStock <= 0;
            const unitPrice = Math.max(
              0,
              prod.base_price_cents + (selectedVar?.price_delta_cents ?? 0),
            );
            const minQty = prod.min_order_qty ?? 1;
            const step = prod.qty_step ?? 1;
            const currentQtyStr = qtyInputByProduct[prod.id] ?? String(minQty);
            const claimText =
              prod.product_kind === 'supplement'
                ? resolveEuHealthClaimText(prod.supplement_claim_code, claimsList, locale)
                : null;

            return (
              <li
                key={prod.id}
                className="primo-list-item primo-stack"
                data-testid="shop-product-card"
                style={{ gap: 8 }}
              >
                <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <div className="primo-row" style={{ gap: 10, alignItems: 'flex-start' }}>
                    {prod.image_url && (
                      <div className="primo-product-thumb primo-shop-photo-gloss">
                        <ResponsiveImage
                          src={prod.image_url}
                          alt={prod.name}
                          slot="product"
                          focalX={prod.focal_x}
                          focalY={prod.focal_y}
                        />
                      </div>
                    )}
                    <div className="primo-stack" style={{ gap: 4 }}>
                      <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <strong>{prod.name}</strong>
                        {prod.is_sample && (
                          <span className="primo-badge">
                            <FormattedMessage id="mvp.demoBadge" />
                          </span>
                        )}
                        {prod.product_kind && prod.product_kind !== 'general' && (
                          <span className="primo-badge">
                            <FormattedMessage id={`shop.kind.${prod.product_kind}`} />
                          </span>
                        )}
                        {prod.age_restricted !== 'none' && (
                          <span className="primo-badge primo-badge--warn">
                            {prod.age_restricted}+
                          </span>
                        )}
                        {prod.made_to_order && (
                          <span className="primo-badge">
                            <FormattedMessage
                              id="shop.madeToOrderBadge"
                              values={{ days: prod.lead_time_days ?? 0 }}
                            />
                          </span>
                        )}
                      </div>

                      {prod.description && <div style={{ fontSize: 13 }}>{prod.description}</div>}

                      {prod.allergens && prod.allergens.length > 0 && (
                        <div style={{ fontSize: 12 }}>
                          <strong>
                            <FormattedMessage id="shop.allergens" />:
                          </strong>{' '}
                          {prod.allergens.join(', ')}
                        </div>
                      )}

                      {/* §9 Supplement EU claim & fixed mandatory disclaimer */}
                      {prod.product_kind === 'supplement' && (
                        <div className="primo-stack" style={{ gap: 3 }}>
                          {claimText && (
                            <div
                              data-testid="shop-supplement-claim-badge"
                              style={{ fontSize: 12, fontWeight: 600 }}
                            >
                              {claimText}
                            </div>
                          )}
                          <div
                            data-testid="shop-supplement-disclaimer"
                            style={{ fontSize: 12, fontStyle: 'italic' }}
                          >
                            <FormattedMessage id="shop.supplementDisclaimer" />
                          </div>
                        </div>
                      )}

                      {/* Stock or minimum quantity notice */}
                      <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
                        {effectiveStock !== null && (
                          <span className={isOutOfStock ? 'primo-badge primo-badge--warn' : 'primo-badge'}>
                            {isOutOfStock ? (
                              <FormattedMessage id="shop.outOfStock" />
                            ) : (
                              <FormattedMessage id="shop.stockLeft" values={{ count: effectiveStock }} />
                            )}
                          </span>
                        )}
                        {prod.unit === 'l' && minQty > 1 && (
                          <span className="primo-badge">
                            <FormattedMessage id="shop.litresMin" values={{ count: minQty }} />
                          </span>
                        )}
                        {prod.unit !== 'l' && minQty > 1 && (
                          <span className="primo-badge">
                            <FormattedMessage
                              id="shop.minQtyNotice"
                              values={{ min: minQty, unit: prod.unit }}
                            />
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <strong style={{ whiteSpace: 'nowrap' }}>
                    {formatPriceCents(unitPrice, locale)}
                    {prod.unit !== 'piece' ? ` / ${prod.unit}` : ''}
                  </strong>
                </div>

                {/* Variant picker: out-of-stock variants disabled when tracked (§5.4 Acceptance) */}
                {prodVars.length > 0 && (
                  <label className="primo-field">
                    <FormattedMessage id="shop.variant" />
                    <select
                      className="primo-select"
                      data-testid="shop-variant-select"
                      value={selectedVar?.id ?? ''}
                      onChange={(ev) =>
                        setSelectedVariantByProduct((prev) => ({
                          ...prev,
                          [prod.id]: ev.target.value,
                        }))
                      }
                    >
                      {prodVars.map((v) => {
                        const varSoldOut = prod.stock_mode === 'tracked' && v.stock_qty <= 0;
                        return (
                          <option key={v.id} value={v.id} disabled={varSoldOut}>
                            {v.name} —{' '}
                            {formatPriceCents(
                              Math.max(0, prod.base_price_cents + v.price_delta_cents),
                              locale,
                            )}
                            {varSoldOut
                              ? ` (${intl.formatMessage({ id: 'shop.outOfStock' })})`
                              : prod.stock_mode === 'tracked'
                                ? ` (${v.stock_qty})`
                                : ''}
                          </option>
                        );
                      })}
                    </select>
                  </label>
                )}

                {/* Quantity & action buttons */}
                <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  {(prod.unit === 'l' || prod.unit === 'kg' || minQty > 1) && (
                    <input
                      type="number"
                      step={step}
                      min={minQty}
                      aria-label={prod.name}
                      className="primo-input"
                      data-testid="shop-qty-input"
                      style={{ width: 110 }}
                      value={currentQtyStr}
                      onChange={(ev) =>
                        setQtyInputByProduct((prev) => ({ ...prev, [prod.id]: ev.target.value }))
                      }
                    />
                  )}
                  {prod.unit === 'l' && minQty >= 100 && (
                    <div className="primo-row" style={{ gap: 4 }}>
                      {[minQty, minQty * 2, minQty * 4].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          className="primo-btn primo-btn-secondary"
                          style={{ padding: '4px 8px', fontSize: 12 }}
                          onClick={() =>
                            setQtyInputByProduct((prev) => ({
                              ...prev,
                              [prod.id]: String(preset),
                            }))
                          }
                        >
                          {preset} l
                        </button>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    className="primo-btn primo-btn-primary"
                    data-testid="shop-add-to-cart"
                    disabled={isOutOfStock}
                    onClick={() => addProductToCart(prod)}
                  >
                    {isOutOfStock ? (
                      <FormattedMessage id="shop.outOfStock" />
                    ) : (
                      <FormattedMessage id="shop.addToCart" />
                    )}
                  </button>

                  {shopSettings.hold_enabled && prod.allow_prerequest && (
                    <button
                      type="button"
                      className="primo-btn primo-btn-secondary"
                      data-testid="shop-hold-btn"
                      disabled={isOutOfStock || holdingProductId === prod.id}
                      onClick={() => void handleRequestHold(prod)}
                    >
                      <FormattedMessage id="shop.holdAction" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Product bundles / gift baskets */}
      {bundles.filter((b) => b.active && (b.bundle_items ?? []).some((bi) => bi.product_id)).length > 0 && (
        <section className="primo-stack" style={{ gap: 8 }}>
          <h3 className="primo-heading" style={{ margin: 0, fontSize: 17 }}>
            <FormattedMessage id="shop.bundlesTitle" />
          </h3>
          <ul className="primo-list">
            {bundles
              .filter((b) => b.active && (b.bundle_items ?? []).some((bi) => bi.product_id))
              .map((bundle) => (
                <li
                  key={bundle.id}
                  className="primo-list-item primo-row"
                  data-testid="shop-bundle-card"
                  style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}
                >
                  <div>
                    <strong>{bundle.name}</strong> · {formatPriceCents(bundle.price_cents, locale)}
                    {bundle.description && <div style={{ fontSize: 13 }}>{bundle.description}</div>}
                  </div>
                  <button
                    type="button"
                    className="primo-btn primo-btn-primary"
                    data-testid="shop-bundle-add"
                    onClick={() => addBundleToCart(bundle)}
                  >
                    <FormattedMessage id="shop.addToCart" />
                  </button>
                </li>
              ))}
          </ul>
        </section>
      )}

      {/* Customer's active holds ("Opzij gehouden voor jou") */}
      {myHolds.length > 0 && (
        <section className="primo-list-item primo-stack" style={{ gap: 6 }}>
          <strong style={{ fontSize: 15 }}>
            <FormattedMessage id="shop.holdMyTitle" />
          </strong>
          <ul className="primo-list">
            {myHolds.map((h) => (
              <li
                key={h.id}
                className="primo-list-item primo-row"
                data-testid="shop-hold-status"
                style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}
              >
                <span>
                  {h.status === 'ready' ? (
                    <strong>
                      <FormattedMessage
                        id="shop.holdReadyMessage"
                        values={{ product: h.product_name }}
                      />
                    </strong>
                  ) : (
                    <>
                      {h.quantity}× {h.product_name}
                    </>
                  )}
                </span>
                <span className="primo-badge primo-badge--ok">
                  <FormattedMessage id={`shop.holdStatus.${h.status}`} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Cart & Checkout */}
      <form onSubmit={handlePlaceOrder} className="primo-list-item primo-stack" data-testid="shop-cart">
        <h3 className="primo-heading" style={{ margin: 0, fontSize: 18 }}>
          <FormattedMessage id="shop.cart" />
        </h3>

        {cartEntries.length === 0 ? (
          <p style={{ margin: 0, fontSize: 14 }}>
            <FormattedMessage id="shop.emptyCart" />
          </p>
        ) : (
          <>
            <ul className="primo-list">
              {cartEntries.map((entry) => {
                const label =
                  entry.kind === 'bundle'
                    ? entry.bundle!.name
                    : entry.variant
                      ? `${entry.product!.name} (${entry.variant.name})`
                      : entry.product!.name;
                const lineCents = Math.round(entry.unit_price_cents * entry.quantity);
                const step = entry.product?.qty_step ?? 1;
                return (
                  <li
                    key={entry.key}
                    className="primo-list-item primo-row"
                    style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}
                  >
                    <div>
                      <strong>{label}</strong>
                      <div style={{ fontSize: 12 }}>
                        {formatQuantityWithUnit(entry.quantity, entry.unit, locale)} ·{' '}
                        {formatPriceCents(lineCents, locale)}
                      </div>
                    </div>
                    <div className="primo-row" style={{ gap: 4 }}>
                      <button
                        type="button"
                        className="primo-btn primo-btn-secondary"
                        style={{ padding: '4px 10px' }}
                        onClick={() => setCartItemQty(entry.key, entry.quantity - step)}
                      >
                        −
                      </button>
                      <button
                        type="button"
                        className="primo-btn primo-btn-secondary"
                        style={{ padding: '4px 10px' }}
                        onClick={() => setCartItemQty(entry.key, entry.quantity + step)}
                      >
                        +
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* Fulfilment mode switcher */}
            <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={
                  fulfilment === 'counter'
                    ? 'primo-btn primo-btn-primary'
                    : 'primo-btn primo-btn-secondary'
                }
                data-testid="order-mode-counter"
                onClick={() => setFulfilment('counter')}
              >
                <FormattedMessage id="orderCode.counterMode" />
              </button>
              {shopSettings.pickup_enabled && (
                <button
                  type="button"
                  className={
                    fulfilment === 'pickup'
                      ? 'primo-btn primo-btn-primary'
                      : 'primo-btn primo-btn-secondary'
                  }
                  data-testid="shop-fulfilment-pickup"
                  onClick={() => setFulfilment('pickup')}
                >
                  <FormattedMessage id="shop.pickup" />
                </button>
              )}
              {shopSettings.delivery_enabled && (
                <button
                  type="button"
                  className={
                    fulfilment === 'delivery'
                      ? 'primo-btn primo-btn-primary'
                      : 'primo-btn primo-btn-secondary'
                  }
                  data-testid="shop-fulfilment-delivery"
                  onClick={() => setFulfilment('delivery')}
                >
                  <FormattedMessage id="shop.delivery" />
                </button>
              )}
            </div>

            {fulfilment === 'counter' && (
              <div className="primo-stack" style={{ gap: 6 }}>
                {orderingSettings.preorder_enabled &&
                  (preorderPaused || (isSupabaseConfigured && preorderSlots.length === 0)) && (
                    <div className="primo-banner primo-banner--warn" data-testid="preorder-unavailable-banner">
                      <FormattedMessage id="orderCode.preorderUnavailable" />
                    </div>
                  )}
                {orderingSettings.preorder_enabled && !preorderPaused && preorderSlots.length > 0 && (
                  <div className="primo-stack" style={{ gap: 6 }}>
                    <strong style={{ fontSize: 13 }}>
                      <FormattedMessage id="orderCode.arriveOptional" />
                    </strong>
                    <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className={
                          selectedArriveAt === ''
                            ? 'primo-btn primo-btn-primary'
                            : 'primo-btn primo-btn-secondary'
                        }
                        style={{ padding: '6px 10px', fontSize: 13 }}
                        onClick={() => setSelectedArriveAt('')}
                      >
                        <FormattedMessage id="orderCode.arriveNow" />
                      </button>
                      {preorderSlots.slice(0, 8).map((slot) => (
                        <button
                          key={slot.arrive_at}
                          type="button"
                          data-testid="order-arrive-slot"
                          className={
                            selectedArriveAt === slot.arrive_at
                              ? 'primo-btn primo-btn-primary'
                              : 'primo-btn primo-btn-secondary'
                          }
                          style={{ padding: '6px 10px', fontSize: 13 }}
                          onClick={() => setSelectedArriveAt(slot.arrive_at)}
                        >
                          <FormattedMessage
                            id="orderCode.arriveAt"
                            values={{ time: formatBrusselsTime(slot.arrive_at, locale) }}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {shopSettings.order_before_time && fulfilment === 'pickup' && (
              <p style={{ margin: 0, fontSize: 13 }}>
                <FormattedMessage
                  id="shop.orderBefore"
                  values={{
                    time: shopSettings.order_before_time,
                    day: intl.formatMessage({ id: 'common.tomorrow' }).toLowerCase(),
                  }}
                />
              </p>
            )}

            {/* Pickup slot picker */}
            {fulfilment === 'pickup' && (
              <div className="primo-stack" style={{ gap: 8 }}>
                <label className="primo-field">
                  <FormattedMessage id="shop.choosePickup" />
                  <input
                    type="date"
                    className="primo-input"
                    value={pickupDate}
                    min={todayBrusselsYmd()}
                    onChange={(ev) => setPickupDate(ev.target.value)}
                  />
                </label>
                {pickupSlots.length > 0 && (
                  <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {pickupSlots.slice(0, 12).map((s) => (
                      <button
                        key={s.slot_start}
                        type="button"
                        data-testid="shop-pickup-slot"
                        className={
                          selectedPickupSlot === s.slot_start
                            ? 'primo-btn primo-btn-primary'
                            : 'primo-btn primo-btn-secondary'
                        }
                        style={{ padding: '6px 10px', fontSize: 13 }}
                        onClick={() => setSelectedPickupSlot(s.slot_start)}
                      >
                        {formatBrusselsTime(s.slot_start, locale)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Delivery address, postcode check, minimum order & delivery days */}
            {fulfilment === 'delivery' && (
              <div className="primo-stack" style={{ gap: 8 }}>
                {shopSettings.delivery_min_order_cents > 0 && (
                  <div style={{ fontSize: 13 }}>
                    <FormattedMessage
                      id="shop.minOrder"
                      values={{ amount: formatPriceCents(shopSettings.delivery_min_order_cents, locale) }}
                    />
                    {!cartSummary.meets_delivery_minimum && (
                      <span style={{ display: 'block', fontWeight: 700 }}>
                        <FormattedMessage
                          id="shop.deliveryMinRemaining"
                          values={{
                            amount: formatPriceCents(cartSummary.delivery_shortfall_cents, locale),
                          }}
                        />
                      </span>
                    )}
                  </div>
                )}

                {myAddresses.length > 0 ? (
                  <label className="primo-field">
                    <FormattedMessage id="shop.chooseAddress" />
                    <select
                      className="primo-select"
                      value={selectedAddressId}
                      onChange={(ev) => {
                        setSelectedAddressId(ev.target.value);
                        const found = myAddresses.find((a) => a.id === ev.target.value);
                        if (found) setPostcodeDraft(found.postcode);
                      }}
                    >
                      {myAddresses.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.street} {a.number}, {a.postcode} {a.city}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label className="primo-field">
                    <FormattedMessage id="shop.addressPostcode" />
                    <input
                      className="primo-input"
                      data-testid="shop-address-postcode"
                      placeholder="2300"
                      value={postcodeDraft}
                      onChange={(ev) => setPostcodeDraft(ev.target.value)}
                    />
                  </label>
                )}

                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  style={{ alignSelf: 'flex-start', padding: '6px 10px', fontSize: 13 }}
                  onClick={() => setShowAddAddress((v) => !v)}
                >
                  + <FormattedMessage id="shop.addAddress" />
                </button>

                {showAddAddress && (
                  <div className="primo-list-item primo-stack" style={{ gap: 6 }}>
                    <div className="primo-grid-2">
                      <label className="primo-field">
                        <FormattedMessage id="shop.addressStreet" />
                        <input
                          className="primo-input"
                          value={addrStreet}
                          onChange={(ev) => setAddrStreet(ev.target.value)}
                        />
                      </label>
                      <label className="primo-field">
                        <FormattedMessage id="shop.addressNumber" />
                        <input
                          className="primo-input"
                          value={addrNumber}
                          onChange={(ev) => setAddrNumber(ev.target.value)}
                        />
                      </label>
                    </div>
                    <div className="primo-grid-2">
                      <label className="primo-field">
                        <FormattedMessage id="shop.addressPostcode" />
                        <input
                          className="primo-input"
                          data-testid="shop-address-postcode"
                          value={addrPostcode}
                          onChange={(ev) => setAddrPostcode(ev.target.value)}
                        />
                      </label>
                      <label className="primo-field">
                        <FormattedMessage id="shop.addressCity" />
                        <input
                          className="primo-input"
                          value={addrCity}
                          onChange={(ev) => setAddrCity(ev.target.value)}
                        />
                      </label>
                    </div>
                    <label className="primo-field">
                      <FormattedMessage id="shop.addressAccessNotes" />
                      <input
                        className="primo-input"
                        value={addrAccess}
                        onChange={(ev) => setAddrAccess(ev.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className="primo-btn primo-btn-primary"
                      disabled={savingAddr || !addrStreet.trim() || !addrPostcode.trim()}
                      onClick={(ev) => void handleSaveAddress(ev)}
                    >
                      <FormattedMessage id="shop.saveAddress" />
                    </button>
                  </div>
                )}

                {effectivePostcode.trim().length >= 2 && !postcodeAllowed && (
                  <div className="primo-banner primo-banner--err" role="alert">
                    <FormattedMessage
                      id="shop.notInArea"
                      values={{ postcode: effectivePostcode }}
                    />
                  </div>
                )}

                {postcodeAllowed && (
                  <div className="primo-stack" style={{ gap: 6 }}>
                    <strong style={{ fontSize: 13 }}>
                      <FormattedMessage id="shop.chooseDeliveryDay" />
                    </strong>
                    {deliveryDays.length === 0 ? (
                      <p style={{ margin: 0, fontSize: 13 }}>
                        <FormattedMessage id="shop.noDeliveryDays" />
                      </p>
                    ) : (
                      <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        {deliveryDays.slice(0, 8).map((d) => (
                          <button
                            key={d.delivery_day}
                            type="button"
                            data-testid="shop-delivery-day"
                            className={
                              selectedDeliveryDay === d.delivery_day
                                ? 'primo-btn primo-btn-primary'
                                : 'primo-btn primo-btn-secondary'
                            }
                            style={{ padding: '6px 10px', fontSize: 13 }}
                            onClick={() => setSelectedDeliveryDay(d.delivery_day)}
                          >
                            {d.delivery_day}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Optional secondary appointment (e.g. bandenzaak tyres + fitting in one flow) */}
            {hasSecondaryAppointment && services.length > 0 && (
              <div className="primo-list-item primo-stack" data-testid="shop-secondary-appointment" style={{ gap: 8 }}>
                <label className="primo-checkbox-row">
                  <input
                    type="checkbox"
                    checked={addAppointment}
                    onChange={(ev) => setAddAppointment(ev.target.checked)}
                  />
                  <strong>
                    <FormattedMessage id="shop.secondaryAppointmentTitle" />
                  </strong>
                </label>

                {addAppointment && (
                  <div className="primo-stack" style={{ gap: 8 }}>
                    <div className="primo-grid-2">
                      <select
                        className="primo-select"
                        value={selectedServiceId}
                        onChange={(ev) => setSelectedServiceId(ev.target.value)}
                      >
                        {services.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.duration_min} min)
                          </option>
                        ))}
                      </select>
                      <input
                        type="date"
                        className="primo-input"
                        value={apptDate}
                        min={todayBrusselsYmd()}
                        onChange={(ev) => setApptDate(ev.target.value)}
                      />
                    </div>
                    <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      {apptSlots.slice(0, 10).map((slot) => (
                        <button
                          key={slot.slot_start}
                          type="button"
                          className={
                            selectedApptSlot === slot.slot_start
                              ? 'primo-btn primo-btn-primary'
                              : 'primo-btn primo-btn-secondary'
                          }
                          style={{ padding: '6px 10px', fontSize: 13 }}
                          onClick={() => setSelectedApptSlot(slot.slot_start)}
                        >
                          {formatBrusselsTime(slot.slot_start, locale)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Gift message & notes */}
            {shopSettings.gift_message_enabled && (
              <label className="primo-field">
                <FormattedMessage id="shop.giftMessage" />
                <textarea
                  className="primo-textarea"
                  data-testid="shop-gift-message"
                  rows={2}
                  maxLength={300}
                  placeholder={intl.formatMessage({ id: 'shop.giftPlaceholder' })}
                  value={giftMessage}
                  onChange={(ev) => setGiftMessage(ev.target.value)}
                />
              </label>
            )}

            <label className="primo-field">
              <FormattedMessage id="shop.notesPlaceholder" />
              <input
                className="primo-input"
                value={notes}
                onChange={(ev) => setNotes(ev.target.value)}
              />
            </label>

            {/* Explicit unticked 16+/18+ alcohol age confirmation (§5.4 & §9) */}
            {cartSummary.required_age !== 'none' && (
              <div className="primo-list-item primo-stack" style={{ gap: 6 }}>
                <label className="primo-checkbox-row">
                  <input
                    type="checkbox"
                    data-testid="order-age-confirm"
                    checked={ageConfirmed}
                    onChange={(ev) => setAgeConfirmed(ev.target.checked)}
                  />
                  <strong>
                    <FormattedMessage
                      id={cartSummary.required_age === '18' ? 'shop.age18' : 'shop.age16'}
                    />
                  </strong>
                </label>
                <p style={{ margin: 0, fontSize: 12 }}>
                  <FormattedMessage id="shop.ageNotice" />
                </p>
              </div>
            )}

            {/* Price breakdown */}
            <div className="primo-stack" style={{ gap: 4, fontSize: 14 }}>
              <div className="primo-row" style={{ justifyContent: 'space-between' }}>
                <span>
                  <FormattedMessage id="shop.subtotal" />
                </span>
                <span>{formatPriceCents(cartSummary.subtotal_cents, locale)}</span>
              </div>
              {fulfilment === 'delivery' && (
                <div className="primo-row" style={{ justifyContent: 'space-between' }}>
                  <span>
                    <FormattedMessage
                      id="shop.deliveryFee"
                      values={{
                        amount: formatPriceCents(cartSummary.delivery_fee_cents, locale),
                      }}
                    />
                  </span>
                  <span>{formatPriceCents(cartSummary.delivery_fee_cents, locale)}</span>
                </div>
              )}
              <div className="primo-row" style={{ justifyContent: 'space-between', fontWeight: 700, fontSize: 16 }}>
                <span>
                  <FormattedMessage id="shop.total" />
                </span>
                <span>{formatPriceCents(cartSummary.total_cents, locale)}</span>
              </div>
            </div>

            {activeOrderClosure && (
              <div className="primo-vacation-banner" data-testid="order-closure-banner" role="status">
                <strong>
                  <FormattedMessage
                    id="order.closureBlocked"
                    values={{
                      from: formatYmdShort(activeOrderClosure.dateFrom, locale),
                      to: formatYmdShort(activeOrderClosure.dateTo, locale),
                    }}
                  />
                </strong>
                {activeOrderClosure.reason && <span>{activeOrderClosure.reason}</span>}
              </div>
            )}

            {guestMode && fulfilment === 'counter' && !selectedArriveAt && (
              <span style={{ fontSize: 13 }} data-testid="guest-counter-hint">
                <FormattedMessage id="guest.preorder.counterNoDetails" />
              </span>
            )}

            {guestMode && fulfilment === 'delivery' && (
              <div className="primo-banner primo-banner--warn primo-stack" style={{ gap: 8 }} data-testid="guest-delivery-account">
                <span>
                  <FormattedMessage id="guest.preorder.deliveryAccountOnly" />
                </span>
                <button type="button" className="primo-btn primo-btn-secondary" onClick={onRequireLogin}>
                  <FormattedMessage id="guest.preorder.signIn" />
                </button>
              </div>
            )}

            {guestNeedsVerification &&
              (guestRules.enabled ? (
                <div className="primo-stack" style={{ gap: 10 }} data-testid="guest-preorder">
                  <GuestContactFields
                    value={guestContact}
                    onChange={setGuestContact}
                    venueName={venueName}
                    showName
                    emailLocked={Boolean(guestTicket)}
                  />
                  <GuestEmailVerify
                    venueId={venueId}
                    email={guestContact.email}
                    ticket={guestTicket}
                    onTicket={setGuestTicket}
                  />
                  <span style={{ fontSize: 13 }}>
                    <FormattedMessage
                      id="guest.preorder.maxHint"
                      values={{ amount: formatPriceCents(guestRules.maxCents, locale) }}
                    />
                  </span>
                  {guestOverMax && (
                    <div className="primo-banner primo-banner--warn" role="status" data-testid="guest-preorder-over-max">
                      <FormattedMessage
                        id="guest.preorder.overMax"
                        values={{ amount: formatPriceCents(guestRules.maxCents, locale) }}
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="primo-banner primo-banner--warn primo-stack" style={{ gap: 8 }} data-testid="guest-preorder-off">
                  <span>
                    <FormattedMessage id="guest.preorder.accountOnly" />
                  </span>
                  <button type="button" className="primo-btn primo-btn-secondary" onClick={onRequireLogin}>
                    <FormattedMessage id="guest.preorder.signIn" />
                  </button>
                </div>
              ))}

            {guestMode && fulfilment !== 'delivery' && (
              <TurnstileWidget
                required
                action={fulfilment === 'counter' ? 'guest_order_code' : 'guest_order'}
                onToken={handleTurnstileToken}
                resetKey={turnstileResetKey}
                fallbackHintId={isCounterNoArrive ? 'turnstile.counterAskStaff' : undefined}
                testId="turnstile-guest-order"
              />
            )}

            <button
              type="submit"
              className="primo-btn primo-btn-primary"
              data-testid="order-submit"
              disabled={submitting || Boolean(activeOrderClosure) || guestBlocksSubmit}
            >
              <FormattedMessage
                id={fulfilment === 'counter' ? 'orderCode.show' : 'shop.placeOrder'}
              />
            </button>
          </>
        )}
      </form>

      {/* Past orders + one-tap Reorder (§5.4) */}
      {myOrders.length > 0 && (
        <section className="primo-list-item primo-stack" style={{ gap: 8 }}>
          <strong style={{ fontSize: 15 }}>
            <FormattedMessage id="shop.myOrdersTitle" />
          </strong>
          <ul className="primo-list">
            {myOrders.map((ord) => (
              <li
                key={ord.id}
                className="primo-list-item primo-stack"
                data-testid="order-row"
                style={{ gap: 6 }}
              >
                <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <strong>
                    #{ord.order_code} · {formatPriceCents(ord.total_cents, locale)}
                  </strong>
                  <span className="primo-badge primo-badge--ok">
                    <FormattedMessage id={`status.order.${ord.status}`} defaultMessage={ord.status} />
                  </span>
                </div>
                {ord.fulfilment === 'delivery' && ord.delivery_date && (
                  <div style={{ fontSize: 12 }}>
                    <FormattedMessage id="shop.delivery" />: {ord.delivery_date}
                  </div>
                )}
                {ord.fulfilment === 'pickup' && ord.slot_start && (
                  <div style={{ fontSize: 12 }}>
                    <FormattedMessage id="shop.pickup" />:{' '}
                    {formatBrusselsDateTime(ord.slot_start, locale)}
                  </div>
                )}
                {ord.order_items && ord.order_items.length > 0 && (
                  <div style={{ fontSize: 12 }}>
                    {ord.order_items
                      .map(
                        (it) =>
                          `${formatQuantityWithUnit(Number(it.quantity), it.unit ?? 'piece', locale)} ${it.product_name}`,
                      )
                      .join(' · ')}
                  </div>
                )}
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  data-testid="shop-reorder-btn"
                  style={{ alignSelf: 'flex-start', padding: '6px 12px', fontSize: 13 }}
                  onClick={() => handleReorder(ord)}
                >
                  <FormattedMessage id="shop.reorder" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
