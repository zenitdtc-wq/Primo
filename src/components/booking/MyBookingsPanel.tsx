import { FormattedMessage, useIntl } from 'react-intl';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsDateTime } from '@/lib/datetime';
import {
  buildBookingIcs,
  INACTIVE_BOOKING_STATUSES,
  isWithinFreeCancelWindow,
  type BookingWaitlistRow,
  type CustomerSeriesRow,
} from '@/lib/bookingCore';
import type { HubBookingSummary } from '@/components/booking/BookingFlow';

interface MyBookingsPanelProps {
  venueName: string;
  venueSlug: string;
  venueAddress: string;
  freeCancelHours: number;
  bookings: HubBookingSummary[];
  waitlist: BookingWaitlistRow[];
  series: CustomerSeriesRow[];
  onReschedule: (booking: HubBookingSummary) => void;
  onCancelBooking: (bookingId: string) => void;
  onCancelWaitlist: (waitlistId: string) => void;
  onAskAboutBooking?: (bookingId: string) => void;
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

export function MyBookingsPanel({
  venueName,
  venueSlug,
  venueAddress,
  freeCancelHours,
  bookings,
  waitlist,
  series,
  onReschedule,
  onCancelBooking,
  onCancelWaitlist,
  onAskAboutBooking,
}: MyBookingsPanelProps) {
  const intl = useIntl();
  const { locale } = useLocale();

  const activeSeries = series.filter((s) => s.status === 'active' && s.remaining_sessions > 0);
  const activeWaitlist = waitlist.filter((w) => w.status === 'waiting' || w.status === 'offered');

  if (bookings.length === 0 && activeWaitlist.length === 0 && activeSeries.length === 0) {
    return null;
  }

  return (
    <div className="primo-stack" style={{ marginTop: 18 }}>
      {activeSeries.length > 0 && (
        <div className="primo-stack" style={{ gap: 8 }}>
          <h3 className="primo-heading" style={{ fontSize: 17 }}>
            <FormattedMessage id="afspraak.seriesTitle" />
          </h3>
          <div className="primo-row">
            {activeSeries.map((cs) => (
              <span key={cs.id} className="primo-badge primo-badge--ok">
                {cs.bundle_name ? `${cs.bundle_name} · ` : ''}
                <FormattedMessage id="booking.series" values={{ count: cs.remaining_sessions }} />
              </span>
            ))}
          </div>
        </div>
      )}

      {bookings.length > 0 && (
        <div className="primo-stack" style={{ gap: 10 }}>
          <h2 className="primo-heading">
            <FormattedMessage id="booking.mine" />
          </h2>
          <ul className="primo-list">
            {bookings.map((b) => {
              const isMutable = !INACTIVE_BOOKING_STATUSES.has(b.status) && b.status !== 'done';
              const freeCancel = isWithinFreeCancelWindow(b.start_at, freeCancelHours);
              const detailLine = [b.place_preference, b.notes].filter(Boolean).join(' · ');

              return (
                <li key={b.id} className="primo-list-item primo-stack" style={{ gap: 8 }}>
                  <div className="primo-row" style={{ justifyContent: 'space-between' }}>
                    <strong>{formatBrusselsDateTime(b.start_at, locale)}</strong>
                    <span
                      className={
                        b.status === 'confirmed' || b.status === 'booked'
                          ? 'primo-badge primo-badge--ok'
                          : b.status === 'requested'
                            ? 'primo-badge primo-badge--warn'
                            : 'primo-badge'
                      }
                    >
                      <FormattedMessage
                        id={`status.${b.kind}.${b.status}`}
                        defaultMessage={b.status}
                      />
                    </span>
                  </div>

                  <div style={{ fontSize: 14 }}>
                    {b.service_name || (
                      <FormattedMessage id="common.people" values={{ count: b.party_size }} />
                    )}
                    {detailLine ? ` · ${detailLine}` : ''}
                  </div>

                  {isMutable && !freeCancel && (
                    <span style={{ fontSize: 12, color: 'var(--warn-ink)', fontWeight: 600 }}>
                      <FormattedMessage
                        id="booking.cancelWindowNotice"
                        values={{ hours: freeCancelHours }}
                      />
                    </span>
                  )}

                  {isMutable && (
                    <div className="primo-row" style={{ flexWrap: 'wrap', gap: 8 }}>
                      {onAskAboutBooking && (
                        <button
                          type="button"
                          className="primo-btn primo-btn-secondary"
                          data-testid="booking-ask-chat"
                          onClick={() => onAskAboutBooking(b.id)}
                        >
                          <FormattedMessage id="chat.askAboutBooking" />
                        </button>
                      )}
                      <button
                        type="button"
                        className="primo-btn primo-btn-secondary"
                        data-testid="booking-reschedule"
                        onClick={() => onReschedule(b)}
                      >
                        <FormattedMessage id="booking.move" />
                      </button>
                      <button
                        type="button"
                        className="primo-btn primo-btn-secondary"
                        data-testid="booking-cancel"
                        onClick={() => onCancelBooking(b.id)}
                      >
                        <FormattedMessage id="booking.cancel" />
                      </button>
                      <button
                        type="button"
                        className="primo-btn primo-btn-accent"
                        onClick={() =>
                          downloadIcsFile(
                            `primo-${venueSlug}.ics`,
                            buildBookingIcs({
                              id: b.id,
                              venueName,
                              address: venueAddress,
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
        </div>
      )}

      {activeWaitlist.length > 0 && (
        <div className="primo-stack" style={{ gap: 8 }}>
          <h3 className="primo-heading" style={{ fontSize: 17 }}>
            <FormattedMessage id="booking.waitlistTitle" />
          </h3>
          <ul className="primo-list">
            {activeWaitlist.map((w) => (
              <li
                key={w.id}
                className="primo-list-item primo-row"
                style={{ justifyContent: 'space-between' }}
              >
                <span>
                  {w.preferred_date} ·{' '}
                  <FormattedMessage id="common.people" values={{ count: w.party_size }} />
                  {w.status === 'offered' && (
                    <>
                      {' · '}
                      <strong>
                        <FormattedMessage id="booking.waitlistOffered" />
                      </strong>
                    </>
                  )}
                </span>
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  onClick={() => onCancelWaitlist(w.id)}
                >
                  <FormattedMessage id="booking.cancel" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
