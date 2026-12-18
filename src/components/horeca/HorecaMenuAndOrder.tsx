import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsDateTime, formatBrusselsTime } from '@/lib/datetime';
import {
  computeCartTotalCents,
  computeOrderAgeRequirement,
  formatPriceCents,
  mapBookingErrorToI18nKey,
  type ClosureRow,
  type OrderRow,
  type ProductRow,
  type ProductVariantRow,
  type VenueBookingSettings,
} from '@/lib/bookingCore';
import { findActiveClosureForDate } from '@/lib/openingHoursStatus';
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

interface PickupSlot {
  slot_start: string;
  slot_end: string;
}

interface PreorderSlot {
  arrive_at: string;
  remaining: number;
}

interface HorecaMenuAndOrderProps {
  venueId: string;
  settings: VenueBookingSettings;
  orderingSettings?: VenueOrderingSettings;
  products: ProductRow[];
  variants: ProductVariantRow[];
  closures?: ClosureRow[];
  myOrders: OrderRow[];
  userId: string | null;
  defaultCustomerName: string;
  onRequireLogin: () => void;
  onOrderCreated: () => void;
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

export function HorecaMenuAndOrder({
  venueId,
  settings,
  orderingSettings = defaultOrderingSettings(),
  products,
  variants,
  closures = [],
  myOrders,
  userId,
  defaultCustomerName,
  onRequireLogin,
  onOrderCreated,
}: HorecaMenuAndOrderProps) {
  const intl = useIntl();
  const { locale } = useLocale();

  const [orderMode, setOrderMode] = useState<'pickup' | 'counter'>('pickup');
  const [cart, setCart] = useState<Record<string, { product: ProductRow; variant: ProductVariantRow | null; quantity: number }>>({});
  const [selectedVariantByProduct, setSelectedVariantByProduct] = useState<Record<string, string>>({});
  const [pickupDate, setPickupDate] = useState(todayBrusselsYmd);
  const [pickupSlots, setPickupSlots] = useState<PickupSlot[]>([]);
  const [selectedPickupSlot, setSelectedPickupSlot] = useState<string>('');
  const [preorderSlots, setPreorderSlots] = useState<PreorderSlot[]>([]);
  const [selectedArriveAt, setSelectedArriveAt] = useState<string>('');
  const [activeOrderCode, setActiveOrderCode] = useState<CreatedOrderCode | null>(() => {
    const cached = loadCachedCustomerOrderCode(venueId);
    return cached && !isCodeExpired(cached.expires_at) ? cached : null;
  });
  const [ageConfirmed, setAgeConfirmed] = useState(false); // MUST start unticked (§9)
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [lastOrderCode, setLastOrderCode] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const preorderPaused = isPreorderPaused(orderingSettings);
  const effectiveOrderDate = orderMode === 'counter' ? todayBrusselsYmd() : pickupDate;
  const activeOrderClosure = useMemo(
    () => findActiveClosureForDate(closures, effectiveOrderDate),
    [closures, effectiveOrderDate],
  );

  const isDemoVenue = !isSupabaseConfigured || venueId.startsWith('demo-');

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
    if (orderMode === 'counter') void loadPreorderSlots();
  }, [orderMode, loadPreorderSlots]);

  const loadPickupSlots = useCallback(async () => {
    if (isDemoVenue || !settings.order_collect_enabled || !pickupDate) {
      setPickupSlots([]);
      return;
    }
    const { data, error: err } = await supabase.rpc('available_pickup_slots', {
      p_venue_id: venueId,
      p_date: pickupDate,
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
  }, [venueId, isDemoVenue, settings.order_collect_enabled, pickupDate]);

  useEffect(() => {
    void loadPickupSlots();
  }, [loadPickupSlots]);

  const groupedProducts = useMemo(() => {
    const map = new Map<string, ProductRow[]>();
    for (const p of products.filter((x) => x.active)) {
      const cat = p.category.trim() || intl.formatMessage({ id: 'horeca.menuTitle' });
      const list = map.get(cat) ?? [];
      list.push(p);
      map.set(cat, list);
    }
    return [...map.entries()];
  }, [products, intl]);

  const cartEntries = useMemo(() => Object.values(cart).filter((c) => c.quantity > 0), [cart]);

  const requiredAge = useMemo(
    () =>
      computeOrderAgeRequirement(
        cartEntries.map((c) => ({ age_restricted: c.product.age_restricted, quantity: c.quantity })),
      ),
    [cartEntries],
  );

  const totalCents = useMemo(
    () =>
      computeCartTotalCents(
        cartEntries.map((c) => ({
          unit_price_cents: Math.max(0, c.product.base_price_cents + (c.variant?.price_delta_cents ?? 0)),
          quantity: c.quantity,
        })),
      ),
    [cartEntries],
  );

  // Reset unticked age confirmation whenever cart empties or age tier escalates
  useEffect(() => {
    if (requiredAge === 'none') setAgeConfirmed(false);
  }, [requiredAge]);

  const updateCartQty = (product: ProductRow, delta: number) => {
    const prodVariants = variants.filter((v) => v.product_id === product.id && v.active);
    const chosenVarId = selectedVariantByProduct[product.id] ?? prodVariants[0]?.id ?? '';
    const variant = prodVariants.find((v) => v.id === chosenVarId) ?? null;
    const key = `${product.id}:${variant?.id ?? 'base'}`;

    setCart((prev) => {
      const cur = prev[key]?.quantity ?? 0;
      const next = Math.max(0, Math.min(99, cur + delta));
      if (next === 0) {
        const clone = { ...prev };
        delete clone[key];
        return clone;
      }
      return { ...prev, [key]: { product, variant, quantity: next } };
    });
  };

  const handlePlaceOrder = async (ev: FormEvent) => {
    ev.preventDefault();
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

    // Client-side guard matching server-side §9 enforcement
    if (requiredAge !== 'none' && !ageConfirmed) {
      setError(intl.formatMessage({ id: 'errors.ageRequired' }));
      return;
    }

    if (orderMode === 'counter' && isDemoVenue) {
      const demoCode: CreatedOrderCode = {
        order_id: `demo-ord-${Date.now()}`,
        order_code_id: `demo-code-${Date.now()}`,
        venue_id: venueId,
        token: `demo${Date.now().toString(16)}a1b2c3d4`,
        short_code: String(Math.floor(1000 + Math.random() * 9000)),
        expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
        arrive_at: selectedArriveAt || null,
        total_cents: totalCents,
        requires_age: requiredAge,
        items: cartEntries.map((c) => ({
          name: c.variant ? `${c.product.name} (${c.variant.name})` : c.product.name,
          quantity: c.quantity,
          unit: c.product.unit,
          unit_price_cents: Math.max(0, c.product.base_price_cents + (c.variant?.price_delta_cents ?? 0)),
        })),
      };
      saveCachedCustomerOrderCode(demoCode);
      setActiveOrderCode(demoCode);
      setCart({});
      setAgeConfirmed(false);
      return;
    }

    if (!userId) {
      onRequireLogin();
      return;
    }

    setError(null);
    setFeedback(null);
    setSubmitting(true);

    const payload = cartEntries.map((c) => ({
      product_id: c.product.id,
      variant_id: c.variant?.id ?? null,
      quantity: c.quantity,
    }));

    if (orderMode === 'counter') {
      const { data, error: rpcErr } = await supabase.rpc('create_order_code', {
        p_venue_id: venueId,
        p_items: payload,
        p_arrive_at: selectedArriveAt || null,
        p_age_confirmed: requiredAge === 'none' ? false : ageConfirmed,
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

    const { data, error: rpcErr } = await supabase.rpc('create_order', {
      p_venue_id: venueId,
      p_items: payload,
      p_slot_start: selectedPickupSlot || null,
      p_age_confirmed: requiredAge === 'none' ? false : ageConfirmed,
      p_customer_name: defaultCustomerName || null,
      p_notes: notes.trim() || null,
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
    setNotes('');
    setFeedback(intl.formatMessage({ id: 'shop.orderPlaced' }));
    onOrderCreated();
  };

  if (!settings.live_menu_enabled && !settings.order_collect_enabled) {
    return null;
  }

  return (
    <div className="primo-stack">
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

      {feedback && (
        <div className="primo-banner primo-banner--ok primo-stack" role="status">
          <span>{feedback}</span>
          {lastOrderCode && (
            <strong data-testid="order-code">
              <FormattedMessage id="horeca.orderCodeLabel" />: {lastOrderCode}
            </strong>
          )}
        </div>
      )}

      {error && (
        <div className="primo-banner primo-banner--err" role="alert">
          {error}
        </div>
      )}

      {groupedProducts.length === 0 ? (
        <p style={{ margin: 0 }}>
          <FormattedMessage id="shop.emptyCart" />
        </p>
      ) : (
        groupedProducts.map(([cat, list]) => (
          <div key={cat} className="primo-stack" style={{ gap: 8 }}>
            <h3 className="primo-group-heading">{cat}</h3>
            <ul className="primo-list">
              {list.map((prod) => {
                const prodVars = variants.filter((v) => v.product_id === prod.id && v.active);
                const activeVarId = selectedVariantByProduct[prod.id] ?? prodVars[0]?.id ?? '';
                const activeVar = prodVars.find((v) => v.id === activeVarId) ?? null;
                const key = `${prod.id}:${activeVar?.id ?? 'base'}`;
                const qty = cart[key]?.quantity ?? 0;
                const priceCents = Math.max(0, prod.base_price_cents + (activeVar?.price_delta_cents ?? 0));
                const outOfStock = prod.stock_mode === 'tracked' && prod.stock_qty <= 0;

                return (
                  <li
                    key={prod.id}
                    className="primo-list-item primo-stack"
                    data-testid="menu-row"
                    style={{ gap: 6 }}
                  >
                    <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                      <div className="primo-row" style={{ gap: 10, alignItems: 'center' }}>
                        {prod.image_url && (
                          <div className="primo-product-thumb">
                            <ResponsiveImage
                              src={prod.image_url}
                              alt={prod.name}
                              slot="product"
                              focalX={prod.focal_x}
                              focalY={prod.focal_y}
                            />
                          </div>
                        )}
                        <div className="primo-row" style={{ gap: 6 }}>
                          <strong>{prod.name}</strong>
                          {prod.age_restricted !== 'none' && (
                            <span className="primo-badge primo-badge--warn">
                              {prod.age_restricted}+
                            </span>
                          )}
                        </div>
                      </div>
                      <strong>{formatPriceCents(priceCents, locale)}</strong>
                    </div>

                    {prod.description && (
                      <p style={{ margin: 0, fontSize: 13 }}>{prod.description}</p>
                    )}

                    {settings.show_allergens && prod.allergens.length > 0 && (
                      <div className="primo-row" style={{ gap: 4 }}>
                        <span style={{ fontSize: 12, fontWeight: 700 }}>
                          <FormattedMessage id="shop.allergens" />:
                        </span>
                        {prod.allergens.map((alg) => (
                          <span key={alg} className="primo-badge">
                            {alg}
                          </span>
                        ))}
                      </div>
                    )}

                    {prodVars.length > 0 && (
                      <select
                        className="primo-select"
                        aria-label={intl.formatMessage({ id: 'shop.variant' })}
                        value={activeVarId}
                        onChange={(ev) =>
                          setSelectedVariantByProduct((prev) => ({
                            ...prev,
                            [prod.id]: ev.target.value,
                          }))
                        }
                      >
                        {prodVars.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} ({formatPriceCents(prod.base_price_cents + v.price_delta_cents, locale)})
                          </option>
                        ))}
                      </select>
                    )}

                    {settings.order_collect_enabled && (
                      <div className="primo-row" style={{ justifyContent: 'flex-end' }}>
                        {outOfStock ? (
                          <span className="primo-badge primo-badge--err">
                            <FormattedMessage id="shop.outOfStock" />
                          </span>
                        ) : (
                          <>
                            {qty > 0 && (
                              <button
                                type="button"
                                className="primo-btn primo-btn-secondary"
                                onClick={() => updateCartQty(prod, -1)}
                              >
                                −
                              </button>
                            )}
                            {qty > 0 && <strong>{qty}×</strong>}
                            <button
                              type="button"
                              className="primo-btn primo-btn-primary"
                              data-testid="menu-plus"
                              onClick={() => updateCartQty(prod, 1)}
                            >
                              + <FormattedMessage id="shop.addToCart" />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}

      {settings.order_collect_enabled && cartEntries.length > 0 && (
        <form onSubmit={handlePlaceOrder} className="primo-card primo-card--calm primo-stack">
          <h3 className="primo-heading" style={{ fontSize: 18 }}>
            <FormattedMessage id="shop.cart" /> · {formatPriceCents(totalCents, locale)}
          </h3>

          <ul className="primo-list">
            {cartEntries.map((c) => (
              <li
                key={`${c.product.id}:${c.variant?.id ?? 'base'}`}
                className="primo-row"
                style={{ justifyContent: 'space-between', fontSize: 14 }}
              >
                <span>
                  {c.quantity}× {c.product.name}
                  {c.variant ? ` (${c.variant.name})` : ''}
                </span>
                <strong>
                  {formatPriceCents(
                    (c.product.base_price_cents + (c.variant?.price_delta_cents ?? 0)) * c.quantity,
                    locale,
                  )}
                </strong>
              </li>
            ))}
          </ul>

          <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              data-testid="order-mode-counter"
              className={
                orderMode === 'counter'
                  ? 'primo-btn primo-btn-primary'
                  : 'primo-btn primo-btn-secondary'
              }
              onClick={() => setOrderMode('counter')}
            >
              <FormattedMessage id="orderCode.counterMode" />
            </button>
            <button
              type="button"
              data-testid="order-mode-pickup"
              className={
                orderMode === 'pickup'
                  ? 'primo-btn primo-btn-primary'
                  : 'primo-btn primo-btn-secondary'
              }
              onClick={() => setOrderMode('pickup')}
            >
              <FormattedMessage id="shop.pickup" />
            </button>
          </div>

          {orderMode === 'counter' ? (
            <div className="primo-stack" style={{ gap: 6 }}>
              {orderingSettings.preorder_enabled && (preorderPaused || (isSupabaseConfigured && preorderSlots.length === 0)) && (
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
          ) : (
          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="booking.chooseDate" />
              <input
                type="date"
                className="primo-input"
                value={pickupDate}
                onChange={(ev) => setPickupDate(ev.target.value)}
              />
            </label>

            <label className="primo-field">
              <FormattedMessage id="shop.choosePickup" />
              <select
                className="primo-select"
                data-testid="order-pickup-slot"
                value={selectedPickupSlot}
                onChange={(ev) => setSelectedPickupSlot(ev.target.value)}
              >
                {pickupSlots.length === 0 ? (
                  <option value="">{intl.formatMessage({ id: 'booking.noSlots' })}</option>
                ) : (
                  pickupSlots.map((slot) => (
                    <option key={slot.slot_start} value={slot.slot_start}>
                      {formatBrusselsTime(slot.slot_start, locale)}
                    </option>
                  ))
                )}
              </select>
            </label>
          </div>
          )}

          <label className="primo-field">
            <FormattedMessage id="common.notes" />
            <input
              type="text"
              className="primo-input"
              value={notes}
              onChange={(ev) => setNotes(ev.target.value)}
            />
          </label>

          {/* Mandatory Belgian alcohol age confirmation (§5.1, §9): starts unticked */}
          {requiredAge !== 'none' && (
            <div className="primo-banner primo-banner--warn primo-stack" style={{ gap: 8 }}>
              <span style={{ fontSize: 13 }}>
                <FormattedMessage id="legal.alcoholNotice" />
              </span>
              <label className="primo-checkbox-row">
                <input
                  type="checkbox"
                  data-testid="order-age-confirm"
                  checked={ageConfirmed}
                  onChange={(ev) => setAgeConfirmed(ev.target.checked)}
                />
                <span>
                  <FormattedMessage id={requiredAge === '18' ? 'shop.age18' : 'shop.age16'} />
                </span>
              </label>
              <span style={{ fontSize: 12 }}>
                <FormattedMessage id="shop.ageNotice" />
              </span>
            </div>
          )}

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

          <button
            type="submit"
            className="primo-btn primo-btn-primary"
            data-testid="order-submit"
            disabled={
              submitting ||
              Boolean(activeOrderClosure) ||
              (orderMode === 'pickup' && pickupSlots.length > 0 && !selectedPickupSlot)
            }
          >
            <FormattedMessage
              id={orderMode === 'counter' ? 'orderCode.show' : 'shop.placeOrder'}
            />
          </button>
        </form>
      )}

      {myOrders.length > 0 && (
        <div className="primo-stack" style={{ gap: 8 }}>
          <h3 className="primo-heading" style={{ fontSize: 18 }}>
            <FormattedMessage id="horeca.myOrdersTitle" />
          </h3>
          <ul className="primo-list">
            {myOrders.map((ord) => (
              <li key={ord.id} className="primo-list-item primo-stack" style={{ gap: 4 }}>
                <div className="primo-row" style={{ justifyContent: 'space-between' }}>
                  <strong>
                    #{ord.order_code} · {formatPriceCents(ord.total_cents, locale)}
                  </strong>
                  <span className="primo-badge primo-badge--ok">
                    <FormattedMessage id={`status.order.${ord.status}`} defaultMessage={ord.status} />
                  </span>
                </div>
                {ord.slot_start && (
                  <span style={{ fontSize: 13 }}>
                    <FormattedMessage id="shop.pickup" />:{' '}
                    {formatBrusselsDateTime(ord.slot_start, locale)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
