import { useCallback, useEffect, useMemo, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsDateTime, formatBrusselsTime } from '@/lib/datetime';
import {
  formatPriceCents,
  mapBookingErrorToI18nKey,
  type OrderRow,
  type OrderStatus,
} from '@/lib/bookingCore';
import {
  computePackingListFromOrders,
  formatQuantityWithUnit,
  groupDeliveryStopsByPostcode,
  type ProductHoldRow,
  type ProductHoldStatus,
  type ShopDeliveryRoundRow,
  type ShopPackingListRow,
} from '@/lib/shopCore';
import { isGuestNoShowCandidate } from '@/lib/guest';

interface StudioShopOrdersPanelProps {
  venueId: string;
  orders: OrderRow[];
  holds: ProductHoldRow[];
  onReload: () => Promise<void>;
}

type ShopOrdersSubTab = 'orders' | 'packing' | 'delivery' | 'holds';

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

function orderDateBrussels(order: OrderRow): string {
  if (order.fulfilment === 'delivery' && order.delivery_date) return order.delivery_date;
  const iso = order.slot_start ?? order.created_at;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function StudioShopOrdersPanel({
  venueId,
  orders,
  holds,
  onReload,
}: StudioShopOrdersPanelProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const [subTab, setSubTab] = useState<ShopOrdersSubTab>('orders');
  const [selectedDay, setSelectedDay] = useState<string>('');
  const [fulfilmentFilter, setFulfilmentFilter] = useState<'all' | 'pickup' | 'delivery'>('all');
  const [verifiedAgeByOrder, setVerifiedAgeByOrder] = useState<Record<string, boolean>>({});
  const [packingRows, setPackingRows] = useState<ShopPackingListRow[] | null>(null);
  const [deliveryStops, setDeliveryStops] = useState<ShopDeliveryRoundRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const effectiveDay = selectedDay || todayBrusselsYmd();

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (fulfilmentFilter !== 'all' && o.fulfilment !== fulfilmentFilter) return false;
      if (selectedDay && orderDateBrussels(o) !== selectedDay) return false;
      return true;
    });
  }, [orders, fulfilmentFilter, selectedDay]);

  const loadPackingAndDelivery = useCallback(async () => {
    if (!isSupabaseConfigured || !venueId) return;
    const [packRes, roundRes] = await Promise.all([
      supabase.rpc('get_shop_packing_list', {
        p_venue_id: venueId,
        p_day: effectiveDay,
        p_fulfilment: fulfilmentFilter === 'all' ? null : fulfilmentFilter,
      }),
      supabase.rpc('get_shop_delivery_round', {
        p_venue_id: venueId,
        p_day: effectiveDay,
      }),
    ]);

    if (!packRes.error && Array.isArray(packRes.data)) {
      setPackingRows(
        (packRes.data as Array<Record<string, unknown>>).map((r) => ({
          product_id: (r.product_id as string | null) ?? null,
          variant_id: (r.variant_id as string | null) ?? null,
          bundle_id: (r.bundle_id as string | null) ?? null,
          product_name: String(r.product_name ?? ''),
          unit: String(r.unit ?? 'piece'),
          total_quantity: Number(r.total_quantity ?? 0),
          orders_count: Number(r.orders_count ?? 0),
        })),
      );
    } else {
      setPackingRows(null);
    }

    if (!roundRes.error && Array.isArray(roundRes.data)) {
      setDeliveryStops(
        (roundRes.data as Array<Record<string, unknown>>).map((r) => ({
          order_id: String(r.order_id ?? ''),
          order_code: String(r.order_code ?? ''),
          status: String(r.status ?? 'placed'),
          customer_name: String(r.customer_name ?? ''),
          postcode: String(r.postcode ?? ''),
          address_snapshot: String(r.address_snapshot ?? ''),
          total_cents: Number(r.total_cents ?? 0),
          requires_age: (r.requires_age as 'none' | '16' | '18') ?? 'none',
          gift_message: (r.gift_message as string | null) ?? null,
          notes: (r.notes as string | null) ?? null,
          items: Array.isArray(r.items)
            ? (r.items as ShopDeliveryRoundRow['items'])
            : [],
        })),
      );
    } else {
      setDeliveryStops(null);
    }
  }, [venueId, effectiveDay, fulfilmentFilter]);

  useEffect(() => {
    if (subTab === 'packing' || subTab === 'delivery') {
      void loadPackingAndDelivery();
    }
  }, [subTab, loadPackingAndDelivery, orders]);

  const effectivePackingRows = useMemo(() => {
    if (packingRows !== null) return packingRows;
    const dayOrders = orders.filter(
      (o) =>
        (fulfilmentFilter === 'all' || o.fulfilment === fulfilmentFilter) &&
        orderDateBrussels(o) === effectiveDay,
    );
    return computePackingListFromOrders(dayOrders);
  }, [packingRows, orders, fulfilmentFilter, effectiveDay]);

  const effectiveDeliveryGroups = useMemo(() => {
    const stops: ShopDeliveryRoundRow[] =
      deliveryStops !== null
        ? deliveryStops
        : orders
            .filter(
              (o) =>
                o.fulfilment === 'delivery' &&
                o.delivery_date === effectiveDay &&
                o.status !== 'rejected' &&
                o.status !== 'cancelled',
            )
            .map((o) => ({
              order_id: o.id,
              order_code: o.order_code,
              status: o.status,
              customer_name: o.customer_name,
              postcode: o.delivery_postcode ?? '',
              address_snapshot: o.delivery_address_snapshot ?? '',
              total_cents: o.total_cents,
              requires_age: o.requires_age,
              gift_message: o.gift_message ?? null,
              notes: o.notes,
              items: (o.order_items ?? []).map((it) => ({
                product_name: it.product_name,
                quantity: Number(it.quantity),
                unit: it.unit ?? 'piece',
                unit_price_cents: it.unit_price_cents,
              })),
            }));
    return groupDeliveryStopsByPostcode(stops);
  }, [deliveryStops, orders, effectiveDay]);

  const handleOrderStatus = async (order: OrderRow, nextStatus: OrderStatus) => {
    setError(null);
    const { error: err } = await supabase.rpc('update_order_status', {
      p_order_id: order.id,
      p_status: nextStatus,
      p_age_verified_at_pickup:
        (nextStatus === 'completed' || nextStatus === 'picked_up') && order.requires_age !== 'none'
          ? Boolean(verifiedAgeByOrder[order.id])
          : null,
    });
    if (err) {
      setError(intl.formatMessage({ id: mapBookingErrorToI18nKey(err) }));
      return;
    }
    await onReload();
  };

  const handleHoldStatus = async (holdId: string, nextStatus: ProductHoldStatus) => {
    setError(null);
    const { error: err } = await supabase.rpc('update_product_hold_status', {
      p_hold_id: holdId,
      p_status: nextStatus,
    });
    if (err) {
      setError(intl.formatMessage({ id: mapBookingErrorToI18nKey(err) }));
      return;
    }
    await onReload();
  };

  return (
    <section className="primo-card primo-card--calm primo-stack">
      <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <h1 className="primo-heading" style={{ margin: 0 }}>
          <FormattedMessage id="shop.ordersByDayTitle" />
        </h1>
        <div className="primo-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'orders'}
            className="primo-tab"
            data-testid="shop-tab-orders"
            onClick={() => setSubTab('orders')}
          >
            <FormattedMessage id="studio.orders" /> ({orders.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'packing'}
            className="primo-tab"
            data-testid="shop-tab-packing"
            onClick={() => setSubTab('packing')}
          >
            <FormattedMessage id="shop.packingList" />
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'delivery'}
            className="primo-tab"
            data-testid="shop-tab-delivery-round"
            onClick={() => setSubTab('delivery')}
          >
            <FormattedMessage id="shop.deliveryRound" />
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'holds'}
            className="primo-tab"
            data-testid="shop-tab-holds"
            onClick={() => setSubTab('holds')}
          >
            <FormattedMessage id="shop.holdTabTitle" /> ({holds.filter((h) => h.status === 'requested' || h.status === 'ready').length})
          </button>
        </div>
      </div>

      {subTab !== 'holds' && (
        <div className="primo-row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label className="primo-field" style={{ minWidth: 160 }}>
            <FormattedMessage id="shop.filterDay" />
            <input
              type="date"
              className="primo-input"
              data-testid="shop-orders-day"
              value={selectedDay}
              onChange={(ev) => setSelectedDay(ev.target.value)}
            />
          </label>
          {subTab !== 'delivery' && (
            <div className="primo-row" style={{ gap: 6 }}>
              {(['all', 'pickup', 'delivery'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={
                    fulfilmentFilter === mode
                      ? 'primo-btn primo-btn-primary'
                      : 'primo-btn primo-btn-secondary'
                  }
                  onClick={() => setFulfilmentFilter(mode)}
                >
                  <FormattedMessage
                    id={
                      mode === 'all'
                        ? 'shop.filterAll'
                        : mode === 'pickup'
                          ? 'shop.pickup'
                          : 'shop.delivery'
                    }
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="primo-banner primo-banner--err" role="alert">
          {error}
        </div>
      )}

      {/* 1. Orders by day */}
      {subTab === 'orders' && (
        filteredOrders.length === 0 ? (
          <p style={{ margin: 0 }}>
            <FormattedMessage id="horeca.emptyQueue" />
          </p>
        ) : (
          <ul className="primo-list">
            {filteredOrders.map((ord) => {
              const needsAgeCheck = ord.requires_age !== 'none';
              return (
                <li
                  key={ord.id}
                  className="primo-list-item primo-stack"
                  data-testid="order-row"
                  style={{ gap: 8 }}
                >
                  <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                    <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      <strong>#{ord.order_code}</strong>
                      {ord.customer_name && <span>· {ord.customer_name}</span>}
                      {!ord.customer_id && ord.guest_email && (
                        <span className="primo-badge" data-testid="order-guest-badge">
                          <FormattedMessage id="guest.studio.badge" />
                        </span>
                      )}
                      <strong>· {formatPriceCents(ord.total_cents, locale)}</strong>
                      <span className="primo-badge">
                        <FormattedMessage id={ord.fulfilment === 'delivery' ? 'shop.delivery' : 'shop.pickup'} />
                      </span>
                      {needsAgeCheck && (
                        <span className="primo-badge primo-badge--warn">
                          ID {ord.requires_age}+
                        </span>
                      )}
                      {ord.linked_booking_id && (
                        <span className="primo-badge primo-badge--ok">
                          <FormattedMessage id="shop.secondaryAppointmentLinked" />
                        </span>
                      )}
                    </div>
                    <span className="primo-badge primo-badge--ok">
                      <FormattedMessage
                        id={`status.order.${ord.status}`}
                        defaultMessage={ord.status}
                      />
                    </span>
                  </div>

                  {ord.fulfilment === 'pickup' && ord.slot_start && (
                    <div style={{ fontSize: 13 }}>
                      <FormattedMessage id="shop.pickup" />:{' '}
                      {formatBrusselsDateTime(ord.slot_start, locale)}
                    </div>
                  )}
                  {ord.arrive_at && (
                    <span className="primo-badge" style={{ width: 'fit-content' }}>
                      <FormattedMessage
                        id="orderCode.arriveAt"
                        values={{ time: formatBrusselsTime(ord.arrive_at, locale) }}
                      />
                    </span>
                  )}
                  {ord.fulfilment === 'delivery' && (
                    <div style={{ fontSize: 13 }}>
                      <FormattedMessage id="shop.delivery" />: {ord.delivery_date}
                      {ord.delivery_address_snapshot ? ` · ${ord.delivery_address_snapshot}` : ''}
                    </div>
                  )}

                  {ord.order_items && ord.order_items.length > 0 && (
                    <div style={{ fontSize: 13 }}>
                      {ord.order_items
                        .map(
                          (it) =>
                            `${formatQuantityWithUnit(Number(it.quantity), it.unit ?? 'piece', locale)} ${it.product_name}`,
                        )
                        .join(' · ')}
                    </div>
                  )}

                  {ord.gift_message && (
                    <div style={{ fontSize: 13 }}>
                      <strong>
                        <FormattedMessage id="shop.giftMessage" />:
                      </strong>{' '}
                      {ord.gift_message}
                    </div>
                  )}
                  {ord.notes && <div style={{ fontSize: 13 }}>{ord.notes}</div>}

                  {needsAgeCheck && (ord.status === 'ready' || ord.status === 'out_for_delivery') && (
                    <label className="primo-checkbox-row" style={{ fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={Boolean(verifiedAgeByOrder[ord.id])}
                        onChange={(ev) =>
                          setVerifiedAgeByOrder((prev) => ({
                            ...prev,
                            [ord.id]: ev.target.checked,
                          }))
                        }
                      />
                      <span>
                        <FormattedMessage id="horeca.ageVerifyPickup" /> ({ord.requires_age}+)
                      </span>
                    </label>
                  )}

                  <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {ord.status === 'placed' && (
                      <>
                        <button
                          type="button"
                          className="primo-btn primo-btn-primary"
                          data-testid="order-accept"
                          onClick={() => void handleOrderStatus(ord, 'accepted')}
                        >
                          <FormattedMessage id="horeca.orderActionAccept" />
                        </button>
                        <button
                          type="button"
                          className="primo-btn primo-btn-danger"
                          onClick={() => void handleOrderStatus(ord, 'rejected')}
                        >
                          <FormattedMessage id="horeca.orderActionReject" />
                        </button>
                      </>
                    )}
                    {(ord.status === 'accepted' || ord.status === 'making') && ord.fulfilment === 'pickup' && (
                      <button
                        type="button"
                        className="primo-btn primo-btn-accent"
                        data-testid="order-ready"
                        onClick={() => void handleOrderStatus(ord, 'ready')}
                      >
                        <FormattedMessage id="horeca.orderActionReady" />
                      </button>
                    )}
                    {ord.status === 'accepted' && ord.fulfilment === 'delivery' && (
                      <button
                        type="button"
                        className="primo-btn primo-btn-accent"
                        data-testid="order-out-for-delivery"
                        onClick={() => void handleOrderStatus(ord, 'out_for_delivery')}
                      >
                        <FormattedMessage id="shop.orderActionOutForDelivery" />
                      </button>
                    )}
                    {(ord.status === 'ready' || ord.status === 'out_for_delivery') && (
                      <button
                        type="button"
                        className="primo-btn primo-btn-primary"
                        data-testid="order-complete"
                        onClick={() => void handleOrderStatus(ord, 'completed')}
                      >
                        <FormattedMessage id="shop.orderActionComplete" />
                      </button>
                    )}
                    {isGuestNoShowCandidate(ord) && (
                      <button
                        type="button"
                        className="primo-btn primo-btn-secondary"
                        data-testid="order-no-show"
                        onClick={() => {
                          if (window.confirm(intl.formatMessage({ id: 'guest.studio.noShowConfirm' }))) {
                            void handleOrderStatus(ord, 'no_show');
                          }
                        }}
                      >
                        <FormattedMessage id="guest.studio.noShow" />
                      </button>
                    )}
                    {!ord.customer_id && ord.guest_phone && (
                      <a href={`tel:${ord.guest_phone}`} className="primo-btn primo-btn-secondary" data-testid="order-guest-phone">
                        <FormattedMessage id="guest.studio.call" values={{ phone: ord.guest_phone }} />
                      </a>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )
      )}

      {/* 2. Packing list totals per product for a day (§5.4) */}
      {subTab === 'packing' && (
        effectivePackingRows.length === 0 ? (
          <p style={{ margin: 0 }}>
            <FormattedMessage id="shop.packingListEmpty" />
          </p>
        ) : (
          <ul className="primo-list">
            {effectivePackingRows.map((row, idx) => (
              <li
                key={`${row.product_id ?? row.bundle_id ?? idx}-${row.variant_id ?? ''}`}
                className="primo-list-item primo-row"
                data-testid="shop-packing-row"
                style={{ justifyContent: 'space-between' }}
              >
                <div>
                  <strong>{row.product_name}</strong>
                  <div style={{ fontSize: 12 }}>
                    <FormattedMessage
                      id="shop.packingTotalOrders"
                      values={{ count: row.orders_count }}
                    />
                  </div>
                </div>
                <strong style={{ fontSize: 17 }}>
                  {formatQuantityWithUnit(row.total_quantity, row.unit, locale)}
                </strong>
              </li>
            ))}
          </ul>
        )
      )}

      {/* 3. Delivery round grouped by postcode (§5.4) */}
      {subTab === 'delivery' && (
        effectiveDeliveryGroups.length === 0 ? (
          <p style={{ margin: 0 }}>
            <FormattedMessage id="shop.deliveryRoundEmpty" />
          </p>
        ) : (
          <div className="primo-stack">
            {effectiveDeliveryGroups.map((group) => (
              <div
                key={group.postcode}
                className="primo-list-item primo-stack"
                data-testid="shop-delivery-group"
                style={{ gap: 8 }}
              >
                <div className="primo-row" style={{ justifyContent: 'space-between' }}>
                  <strong style={{ fontSize: 16 }}>
                    {group.postcode} ({group.stops.length})
                  </strong>
                </div>
                <ul className="primo-list">
                  {group.stops.map((stop) => (
                    <li key={stop.order_id} className="primo-list-item primo-stack" style={{ gap: 4 }}>
                      <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                        <strong>
                          #{stop.order_code} · {stop.customer_name || '—'}
                        </strong>
                        <span className="primo-badge">
                          <FormattedMessage id={`status.order.${stop.status}`} defaultMessage={stop.status} />
                        </span>
                      </div>
                      {stop.address_snapshot && (
                        <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                          <span style={{ fontSize: 13 }}>{stop.address_snapshot}</span>
                          <a
                            href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(stop.address_snapshot)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="primo-btn primo-btn-secondary"
                            style={{ padding: '4px 10px', fontSize: 12 }}
                          >
                            <FormattedMessage id="shop.openRouteMap" />
                          </a>
                        </div>
                      )}
                      {stop.items.length > 0 && (
                        <div style={{ fontSize: 12 }}>
                          {stop.items
                            .map((i) => `${formatQuantityWithUnit(i.quantity, i.unit, locale)} ${i.product_name}`)
                            .join(' · ')}
                        </div>
                      )}
                      {stop.gift_message && (
                        <div style={{ fontSize: 12 }}>
                          <FormattedMessage id="shop.giftMessage" />: {stop.gift_message}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )
      )}

      {/* 4. Hold requests ("Hou er een voor mij opzij") */}
      {subTab === 'holds' && (
        holds.length === 0 ? (
          <p style={{ margin: 0 }}>
            <FormattedMessage id="shop.holdEmpty" />
          </p>
        ) : (
          <ul className="primo-list">
            {holds.map((hold) => (
              <li
                key={hold.id}
                className="primo-list-item primo-stack"
                data-testid="shop-hold-row"
                style={{ gap: 8 }}
              >
                <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <div>
                    <strong>
                      {hold.quantity}× {hold.product_name}
                    </strong>
                    {hold.customer_name && <span> · {hold.customer_name}</span>}
                  </div>
                  <span className="primo-badge primo-badge--ok">
                    <FormattedMessage id={`shop.holdStatus.${hold.status}`} />
                  </span>
                </div>
                {hold.notes && <div style={{ fontSize: 13 }}>{hold.notes}</div>}
                <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {hold.status === 'requested' && (
                    <button
                      type="button"
                      className="primo-btn primo-btn-accent"
                      data-testid="shop-hold-ready"
                      onClick={() => void handleHoldStatus(hold.id, 'ready')}
                    >
                      <FormattedMessage id="shop.holdMarkReady" />
                    </button>
                  )}
                  {hold.status === 'ready' && (
                    <button
                      type="button"
                      className="primo-btn primo-btn-primary"
                      onClick={() => void handleHoldStatus(hold.id, 'picked_up')}
                    >
                      <FormattedMessage id="shop.holdMarkPickedUp" />
                    </button>
                  )}
                  {(hold.status === 'requested' || hold.status === 'ready') && (
                    <button
                      type="button"
                      className="primo-btn primo-btn-danger"
                      onClick={() => void handleHoldStatus(hold.id, 'cancelled')}
                    >
                      <FormattedMessage id="common.cancel" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )
      )}
    </section>
  );
}
