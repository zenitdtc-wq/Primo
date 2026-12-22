import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsDateTime } from '@/lib/datetime';
import {
  buildBookingIcs,
  formatPriceCents,
  INACTIVE_BOOKING_STATUSES,
  isWithinFreeCancelWindow,
  type BookingStatus,
} from '@/lib/bookingCore';
import type { CustomerBookingRecord, CustomerOrderRecord } from '@/lib/venuePublish';

export interface CustomerRecordsCardProps {
  bookings: CustomerBookingRecord[];
  orders: CustomerOrderRecord[];
  testId?: string;
  onChanged: () => Promise<void>;
}

function downloadIcsFile(filename: string, ics: string): void {
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Customer-owned bookings & orders ("Mijn reservaties") loaded via my_bookings_and_orders().
 * Keeps existing bookings and orders accessible and cancellable even when a venue is offline.
 */
export function CustomerRecordsCard({
  bookings,
  orders,
  testId = 'me-my-bookings',
  onChanged,
}: CustomerRecordsCardProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (bookings.length === 0 && orders.length === 0) {
    return null;
  }

  const cancelBooking = async (bookingId: string) => {
    setBusyId(bookingId);
    setError(null);
    setFeedback(null);
    const { error: err } = await supabase.rpc('update_booking_status', {
      p_booking_id: bookingId,
      p_status: 'cancelled',
      p_reason: 'Geannuleerd door klant',
    });
    setBusyId(null);
    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    setFeedback(intl.formatMessage({ id: 'guest.manage.cancelled' }));
    await onChanged();
  };

  const cancelOrder = async (orderId: string) => {
    setBusyId(orderId);
    setError(null);
    setFeedback(null);
    const { error: err } = await supabase.rpc('update_order_status', {
      p_order_id: orderId,
      p_status: 'cancelled',
      p_reason: 'Geannuleerd door klant',
    });
    setBusyId(null);
    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    setFeedback(intl.formatMessage({ id: 'guest.manage.orderCancelled' }));
    await onChanged();
  };

  return (
    <section className="primo-card primo-card--calm primo-stack" data-testid={testId}>
      <h2 className="primo-heading" style={{ margin: 0 }}>
        <FormattedMessage id="booking.mine" />
      </h2>

      {feedback && (
        <div className="primo-banner primo-banner--ok" role="status">
          {feedback}
        </div>
      )}
      {error && (
        <div className="primo-banner primo-banner--err" role="alert">
          {error}
        </div>
      )}

      {bookings.length > 0 && (
        <ul className="primo-list">
          {bookings.map((b) => {
            const isMutable =
              !INACTIVE_BOOKING_STATUSES.has(b.status as BookingStatus) && b.status !== 'done';
            const freeCancel = isWithinFreeCancelWindow(b.start_at, b.free_cancel_hours);
            const detailLine = [b.place_preference, b.notes].filter(Boolean).join(' · ');

            return (
              <li
                key={b.id}
                className="primo-list-item primo-stack"
                style={{ gap: 8 }}
                data-testid="booking-row"
              >
                <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                  <div className="primo-row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    {b.venue_status === 'published' ? (
                      <Link to={`/v/${b.venue_slug}`} style={{ fontWeight: 800 }}>
                        {b.venue_name}
                      </Link>
                    ) : (
                      <strong>{b.venue_name}</strong>
                    )}
                    {b.venue_status !== 'published' && (
                      <span className="primo-badge primo-badge--warn">
                        <FormattedMessage id="publish.offlineBadgeShort" />
                      </span>
                    )}
                  </div>
                  <span
                    className={
                      b.status === 'confirmed' || b.status === 'booked'
                        ? 'primo-badge primo-badge--ok'
                        : b.status === 'requested'
                          ? 'primo-badge primo-badge--warn'
                          : 'primo-badge'
                    }
                  >
                    <FormattedMessage id={`status.${b.kind}.${b.status}`} defaultMessage={b.status} />
                  </span>
                </div>

                <div style={{ fontSize: 14 }}>
                  <strong>{formatBrusselsDateTime(b.start_at, locale)}</strong>
                  {' · '}
                  {b.service_name || (
                    <FormattedMessage id="common.people" values={{ count: b.party_size }} />
                  )}
                  {detailLine ? ` · ${detailLine}` : ''}
                </div>

                {isMutable && !freeCancel && (
                  <span style={{ fontSize: 12, color: 'var(--warn-ink)', fontWeight: 600 }}>
                    <FormattedMessage
                      id="booking.cancelWindowNotice"
                      values={{ hours: b.free_cancel_hours }}
                    />
                  </span>
                )}

                {isMutable && (
                  <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    {b.venue_status === 'published' && (
                      <Link
                        to={`/v/${b.venue_slug}?chat=1&booking=${encodeURIComponent(b.id)}`}
                        className="primo-btn primo-btn-secondary"
                        data-testid="booking-ask-chat"
                      >
                        <FormattedMessage id="chat.askAboutBooking" />
                      </Link>
                    )}
                    <button
                      type="button"
                      className="primo-btn primo-btn-secondary"
                      data-testid="booking-cancel"
                      disabled={busyId === b.id}
                      onClick={() => void cancelBooking(b.id)}
                    >
                      <FormattedMessage id="booking.cancel" />
                    </button>
                    <button
                      type="button"
                      className="primo-btn primo-btn-accent"
                      onClick={() =>
                        downloadIcsFile(
                          `primo-${b.venue_slug}.ics`,
                          buildBookingIcs({
                            id: b.id,
                            venueName: b.venue_name,
                            address: b.venue_address ?? '',
                            summary:
                              b.service_name ||
                              intl.formatMessage({ id: 'common.people' }, { count: b.party_size }),
                            startAt: b.start_at,
                            endAt: b.end_at,
                            notes: b.notes,
                          }),
                        )
                      }
                    >
                      <FormattedMessage id="booking.toCalendar" />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {orders.length > 0 && (
        <div className="primo-stack" style={{ gap: 8 }}>
          <h3 className="primo-heading" style={{ fontSize: 16, margin: 0 }}>
            <FormattedMessage id="nav.myOrders" />
          </h3>
          <ul className="primo-list">
            {orders.map((o) => {
              const when = o.slot_start ?? o.arrive_at ?? null;
              const canCancel = o.status === 'draft' || o.status === 'placed';
              return (
                <li
                  key={o.id}
                  className="primo-list-item primo-stack"
                  style={{ gap: 6 }}
                  data-testid="order-row"
                >
                  <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                    <div className="primo-row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <strong>
                        {o.venue_name} · #{o.order_code}
                      </strong>
                      {o.venue_status !== 'published' && (
                        <span className="primo-badge primo-badge--warn">
                          <FormattedMessage id="publish.offlineBadgeShort" />
                        </span>
                      )}
                    </div>
                    <span
                      className={
                        o.status === 'ready' || o.status === 'completed' || o.status === 'picked_up'
                          ? 'primo-badge primo-badge--ok'
                          : ['cancelled', 'rejected', 'no_show'].includes(o.status)
                            ? 'primo-badge primo-badge--err'
                            : 'primo-badge primo-badge--warn'
                      }
                    >
                      <FormattedMessage id={`status.order.${o.status}`} defaultMessage={o.status} />
                    </span>
                  </div>
                  <div style={{ fontSize: 14 }}>
                    {when ? `${formatBrusselsDateTime(when, locale)} · ` : ''}
                    {formatPriceCents(o.total_cents, locale)}
                  </div>
                  <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    {o.venue_status === 'published' && (
                      <Link
                        to={`/v/${o.venue_slug}?chat=1&order=${encodeURIComponent(o.id)}`}
                        className="primo-btn primo-btn-secondary"
                        data-testid="order-ask-chat"
                      >
                        <FormattedMessage id="chat.askAboutOrder" />
                      </Link>
                    )}
                    {canCancel && (
                      <button
                        type="button"
                        className="primo-btn primo-btn-secondary"
                        disabled={busyId === o.id}
                        onClick={() => void cancelOrder(o.id)}
                      >
                        <FormattedMessage id="guest.manage.orderCancel" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
