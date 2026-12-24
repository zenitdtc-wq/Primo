import { FormattedMessage, useIntl } from 'react-intl';
import { useLook } from '@/components/looks/LookProvider';
import { usePrimoTheme } from '@/theme/PrimoThemeProvider';
import { DemoShardsSvg } from '@/components/hub/DemoShardsSvg';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsDate, formatBrusselsTime } from '@/lib/datetime';
import {
  formatPriceCents,
  type OrderRow,
  type StudioBookingMetaRow,
} from '@/lib/bookingCore';

export interface OwnerTodayCardProps {
  bookings: ReadonlyArray<StudioBookingMetaRow>;
  orders: ReadonlyArray<OrderRow>;
  onOpenBookings: () => void;
  onOpenOrders: () => void;
}

/**
 * Demo-matched "Vandaag" card (public/demo/index.html `ownerHome()` `.card`):
 * protruding display label + shard ribbon in Cartoon, Look surface card in serious Looks.
 * Shows up to 4 upcoming active bookings and 2 latest open orders; tap opens detail drawer.
 */
export function OwnerTodayCard({
  bookings,
  orders,
  onOpenBookings,
  onOpenOrders,
}: OwnerTodayCardProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const { look } = useLook();
  const { isPro } = usePrimoTheme();
  const isCartoon = look.slug === 'cartoon' && !isPro;

  const visibleBookings = bookings.slice(0, 4);
  const visibleOrders = orders.slice(0, 2);
  const isEmpty = visibleBookings.length === 0 && visibleOrders.length === 0;

  return (
    <section className="primo-owner-card" data-testid="owner-today-card">
      <div className="primo-owner-card-lbl">
        <FormattedMessage id="ownerApp.todayTitle" />
      </div>
      {isCartoon && (
        <div className="primo-owner-card-rib" aria-hidden="true">
          <DemoShardsSvg fill="#c2361f" width={300} height={30} variant="cartoon" />
        </div>
      )}
      <div className="primo-owner-card-body">
        {isEmpty ? (
          <p className="primo-owner-today-empty">
            <FormattedMessage id="ownerApp.todayEmpty" />
          </p>
        ) : (
          <div className="primo-owner-today-list">
            {visibleBookings.map((b) => {
              const timeStr = formatBrusselsTime(b.start_at, locale);
              const dateStr = formatBrusselsDate(b.start_at, locale);
              const pillTone =
                b.status === 'requested' ? 'primo-owner-pill--warn' : 'primo-owner-pill--ok';
              return (
                <button
                  key={b.id}
                  type="button"
                  className="primo-owner-row"
                  onClick={onOpenBookings}
                >
                  <span className="primo-owner-row-main">
                    {b.customer_display_name || b.service_name || intl.formatMessage({ id: 'studio.agenda' })}
                  </span>
                  <span className={`primo-owner-pill ${pillTone}`}>
                    {dateStr} {timeStr}
                    {b.party_size > 0
                      ? ` · ${intl.formatMessage({ id: 'ownerApp.todayPartySize' }, { count: b.party_size })}`
                      : ''}
                  </span>
                </button>
              );
            })}

            {visibleOrders.map((o) => {
              const codeLabel = o.order_code || o.id.slice(0, 4).toUpperCase();
              return (
                <button
                  key={o.id}
                  type="button"
                  className="primo-owner-row"
                  onClick={onOpenOrders}
                >
                  <span className="primo-owner-row-main">
                    <FormattedMessage
                      id="ownerApp.todayOrderRow"
                      values={{ code: codeLabel }}
                    />
                  </span>
                  <span className="primo-owner-pill primo-owner-pill--warn">
                    {formatPriceCents(o.total_cents, locale)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
