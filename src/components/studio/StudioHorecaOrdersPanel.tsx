import { useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsDateTime } from '@/lib/datetime';
import { formatPriceCents, type OrderRow, type OrderStatus } from '@/lib/bookingCore';

interface StudioHorecaOrdersPanelProps {
  orders: OrderRow[];
  onReload: () => Promise<void>;
}

export function StudioHorecaOrdersPanel({ orders, onReload }: StudioHorecaOrdersPanelProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const [verifiedAgeByOrder, setVerifiedAgeByOrder] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  const handleStatus = async (order: OrderRow, nextStatus: OrderStatus) => {
    setError(null);
    const { error: err } = await supabase.rpc('update_order_status', {
      p_order_id: order.id,
      p_status: nextStatus,
      p_age_verified_at_pickup:
        nextStatus === 'picked_up' && order.requires_age !== 'none'
          ? Boolean(verifiedAgeByOrder[order.id])
          : null,
    });
    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    await onReload();
  };

  return (
    <section className="primo-card primo-card--calm primo-stack">
      <h1 className="primo-heading">
        <FormattedMessage id="horeca.orderQueueTitle" />
      </h1>
      {error && (
        <div className="primo-banner primo-banner--err" role="alert">
          {error}
        </div>
      )}

      {orders.length === 0 ? (
        <p style={{ margin: 0 }}>
          <FormattedMessage id="horeca.emptyQueue" />
        </p>
      ) : (
        <ul className="primo-list">
          {orders.map((ord) => {
            const needsAgeCheck = ord.requires_age !== 'none';
            return (
              <li
                key={ord.id}
                className="primo-list-item primo-stack"
                data-testid="order-row"
                style={{ gap: 8 }}
              >
                <div className="primo-row" style={{ justifyContent: 'space-between' }}>
                  <div className="primo-row" style={{ gap: 6 }}>
                    <strong>#{ord.order_code}</strong>
                    {ord.customer_name && <span>· {ord.customer_name}</span>}
                    <strong>· {formatPriceCents(ord.total_cents, locale)}</strong>
                    {needsAgeCheck && (
                      <span className="primo-badge primo-badge--warn">
                        ID {ord.requires_age}+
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

                {ord.slot_start && (
                  <span style={{ fontSize: 13 }}>
                    <FormattedMessage id="shop.pickup" />:{' '}
                    {formatBrusselsDateTime(ord.slot_start, locale)}
                  </span>
                )}

                {ord.order_items && ord.order_items.length > 0 && (
                  <div style={{ fontSize: 13 }}>
                    {ord.order_items
                      .map((it) => `${it.quantity}× ${it.product_name}`)
                      .join(' · ')}
                  </div>
                )}

                {ord.notes && <div style={{ fontSize: 13 }}>{ord.notes}</div>}

                {needsAgeCheck && ord.status === 'ready' && (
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

                <div className="primo-row">
                  {ord.status === 'placed' && (
                    <>
                      <button
                        type="button"
                        className="primo-btn primo-btn-primary"
                        data-testid="order-accept"
                        onClick={() => void handleStatus(ord, 'accepted')}
                      >
                        <FormattedMessage id="horeca.orderActionAccept" />
                      </button>
                      <button
                        type="button"
                        className="primo-btn primo-btn-danger"
                        onClick={() => void handleStatus(ord, 'rejected')}
                      >
                        <FormattedMessage id="horeca.orderActionReject" />
                      </button>
                    </>
                  )}
                  {ord.status === 'accepted' && (
                    <button
                      type="button"
                      className="primo-btn primo-btn-primary"
                      onClick={() => void handleStatus(ord, 'preparing')}
                    >
                      <FormattedMessage id="horeca.orderActionPrepare" />
                    </button>
                  )}
                  {(ord.status === 'accepted' || ord.status === 'preparing') && (
                    <button
                      type="button"
                      className="primo-btn primo-btn-accent"
                      data-testid="order-ready"
                      onClick={() => void handleStatus(ord, 'ready')}
                    >
                      <FormattedMessage id="horeca.orderActionReady" />
                    </button>
                  )}
                  {ord.status === 'ready' && (
                    <button
                      type="button"
                      className="primo-btn primo-btn-primary"
                      onClick={() => void handleStatus(ord, 'picked_up')}
                    >
                      <FormattedMessage id="horeca.orderActionPickedUp" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
