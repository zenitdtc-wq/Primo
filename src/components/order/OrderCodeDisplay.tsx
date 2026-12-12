import { useEffect, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsTime } from '@/lib/datetime';
import { formatPriceCents } from '@/lib/bookingCore';
import { formatQuantityWithUnit } from '@/lib/shopCore';
import {
  isCodeExpired,
  remainingMinutes,
  type CreatedOrderCode,
} from '@/lib/orderCode';
import { buildOrderQrUrl } from '@/qr/generate';
import { QrCard } from '@/qr/QrCard';

export interface OrderCodeDisplayProps {
  orderCode: CreatedOrderCode;
  isDemo?: boolean;
  onRefresh?: () => void;
  onDismiss?: () => void;
}

/**
 * Customer "Toon bestelcode" card (§5.4.1, §16.7.19).
 * - QR encodes ONLY https://primoapp.org/c/{token} (never items or prices).
 * - Displays large 4-digit fallback code, countdown, brightness hint, and cached order
 *   summary so the counter can still accept offline ("Toog zonder internet").
 * - Opens ZERO realtime WebSocket connections on the customer side (uses push/inbox for "Klaar").
 */
export function OrderCodeDisplay({
  orderCode,
  isDemo = false,
  onRefresh,
  onDismiss,
}: OrderCodeDisplayProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const expired = isCodeExpired(orderCode.expires_at, nowMs);
  const minsLeft = remainingMinutes(orderCode.expires_at, nowMs);
  const qrUrl = buildOrderQrUrl(orderCode.token);

  return (
    <section
      className="primo-order-code-stage primo-stack"
      data-testid="order-code-display"
    >
      <div className="primo-shop-featured-ribbon">
        <FormattedMessage id="orderCode.show" />
      </div>

      <div className="primo-card primo-card--calm primo-stack" style={{ alignItems: 'center', textAlign: 'center' }}>
        {isDemo && (
          <span className="primo-badge">
            <FormattedMessage id="mvp.demoBadge" />
          </span>
        )}

        {expired ? (
          <div className="primo-banner primo-banner--err" role="alert" data-testid="order-code-expired">
            <FormattedMessage id="orderCode.expired" />
          </div>
        ) : (
          <span className="primo-badge primo-badge--ok" data-testid="order-code-countdown">
            <FormattedMessage id="orderCode.expiresIn" values={{ min: minsLeft }} />
          </span>
        )}

        {orderCode.arrive_at && (
          <div className="primo-badge" data-testid="order-code-arrive-at">
            <FormattedMessage
              id="orderCode.arriveAt"
              values={{ time: formatBrusselsTime(orderCode.arrive_at, locale) }}
            />
          </div>
        )}

        <QrCard
          url={qrUrl}
          shortCode={orderCode.short_code}
          size={220}
          label={intl.formatMessage({ id: 'qr.orderCode.show' })}
          hint={intl.formatMessage({ id: 'qr.myCode.brighter' })}
          ariaLabel={intl.formatMessage(
            { id: 'orderCode.codeLabel' },
            { code: orderCode.short_code },
          )}
          testId="order-code-qr"
        />

        <div style={{ fontSize: 15, fontWeight: 700 }} data-testid="order-code">
          <FormattedMessage
            id="orderCode.codeLabel"
            values={{ code: orderCode.short_code }}
          />
        </div>

        {orderCode.requires_age !== 'none' && (
          <div className="primo-badge primo-badge--warn">
            <FormattedMessage id="orderCode.ageCheck" /> · {orderCode.requires_age}+
          </div>
        )}

        {/* Locally cached item breakdown (stays readable offline for counter check) */}
        <div
          className="primo-list-item primo-stack"
          data-testid="order-code-cached-items"
          style={{ width: '100%', textAlign: 'left', gap: 6 }}
        >
          <strong style={{ fontSize: 13 }}>
            <FormattedMessage id="orderCode.cachedSummaryTitle" />
          </strong>
          <ul className="primo-list" style={{ gap: 4 }}>
            {orderCode.items.map((it, idx) => (
              <li
                key={`${it.name}-${idx}`}
                className="primo-row"
                style={{ justifyContent: 'space-between', fontSize: 13 }}
              >
                <span>
                  {formatQuantityWithUnit(Number(it.quantity), it.unit || 'piece', locale)} {it.name}
                </span>
                <strong>
                  {formatPriceCents(Math.round(it.unit_price_cents * Number(it.quantity)), locale)}
                </strong>
              </li>
            ))}
          </ul>
          <div
            className="primo-row"
            style={{
              justifyContent: 'space-between',
              fontWeight: 700,
              paddingTop: 6,
              borderTop: '1px solid #e2e8f0',
            }}
          >
            <span>
              <FormattedMessage id="shop.total" />
            </span>
            <span>{formatPriceCents(orderCode.total_cents, locale)}</span>
          </div>
        </div>

        <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
          {expired && onRefresh && (
            <button
              type="button"
              className="primo-btn primo-btn-primary"
              data-testid="order-code-refresh"
              onClick={onRefresh}
            >
              <FormattedMessage id="orderCode.refreshCode" />
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              className="primo-btn primo-btn-secondary"
              onClick={onDismiss}
            >
              <FormattedMessage id="common.close" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
