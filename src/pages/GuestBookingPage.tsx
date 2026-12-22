import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { PrimoHeader } from '@/components/PrimoHeader';
import { AccountInvite } from '@/components/account/AccountInvite';
import { useAuth } from '@/auth/AuthProvider';
import { useLocale } from '@/i18n/LocaleProvider';
import { isSupabaseConfigured } from '@/lib/supabase';
import { buildBookingIcs } from '@/lib/bookingCore';
import { formatBrusselsDateTime } from '@/lib/datetime';
import {
  guestBookingPath,
  guestRpc,
  isGuestToken,
  mapGuestErrorToI18nKey,
  type GuestBookingView,
} from '@/lib/guest';

export interface GuestRescheduleState {
  guestRescheduleToken: string;
}

function downloadIcs(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function bookingStatusLabelId(kind: string, status: string): string {
  return kind === 'appointment' ? `status.appointment.${status}` : `status.table.${status}`;
}

/**
 * P14 — /reservatie/:token: a guest views, changes or cancels one booking with the personal link from the
 * confirmation mail. No login; the token (128-bit, stored hashed, expiring) is the only key.
 */
export function GuestBookingPage() {
  const { token = '' } = useParams();
  const intl = useIntl();
  const { locale } = useLocale();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [view, setView] = useState<GuestBookingView | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured || !isGuestToken(token)) {
      setView(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data } = await guestRpc<GuestBookingView | null>('guest_booking_by_token', { p_token: token });
    setView(data && typeof data === 'object' && 'id' in data ? data : null);
    setLoading(false);
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const cancel = async () => {
    setBusy(true);
    setError(null);
    const { error: err } = await guestRpc('guest_cancel_booking', { p_token: token });
    setBusy(false);
    setConfirmCancel(false);
    if (err) {
      setError(intl.formatMessage({ id: mapGuestErrorToI18nKey(err) }));
      return;
    }
    setFeedback(intl.formatMessage({ id: 'guest.manage.cancelled' }));
    await load();
  };

  const withdrawNews = async () => {
    setBusy(true);
    setError(null);
    const { error: err } = await guestRpc('guest_withdraw_news', { p_token: token });
    setBusy(false);
    if (err) {
      setError(intl.formatMessage({ id: mapGuestErrorToI18nKey(err) }));
      return;
    }
    setFeedback(intl.formatMessage({ id: 'guest.manage.newsWithdrawn' }));
    await load();
  };

  const skin = view?.venue.look_slug || (view?.venue.business_type === 'appointment' ? 'salon' : 'bistro');

  return (
    <div className="primo-stage" data-skin={skin}>
      <PrimoHeader />
      <main className="primo-shell">
        {loading ? (
          <section className="primo-card primo-card--calm">
            <FormattedMessage id="common.loading" />
          </section>
        ) : !view ? (
          <section className="primo-card primo-card--calm primo-stack" data-testid="guest-manage-invalid">
            <h1 className="primo-heading">
              <FormattedMessage id="guest.manage.bookingTitle" />
            </h1>
            <div className="primo-banner primo-banner--warn" role="status">
              <FormattedMessage id="guest.manage.linkInvalid" />
            </div>
            <Link to="/" className="primo-btn primo-btn-primary">
              <FormattedMessage id="mvp.backHome" />
            </Link>
          </section>
        ) : (
          <section className="primo-card primo-card--with-ribbon primo-stack" data-testid="guest-manage-booking">
            <div className="primo-card-ribbon">
              <FormattedMessage id="guest.manage.bookingTitle" />
            </div>
            <div className="primo-stack" style={{ gap: 4, marginTop: 8 }}>
              <h1 className="primo-heading">{view.venue.name}</h1>
              {view.venue.address && (
                <span style={{ fontSize: 14, color: 'var(--primo-ink-soft)' }}>{view.venue.address}</span>
              )}
            </div>

            <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span
                className={
                  view.status === 'cancelled' || view.status === 'no_show'
                    ? 'primo-badge primo-badge--err'
                    : view.status === 'requested'
                      ? 'primo-badge primo-badge--warn'
                      : 'primo-badge primo-badge--ok'
                }
                data-testid="guest-manage-status"
                data-status={view.status}
              >
                <FormattedMessage id={bookingStatusLabelId(view.kind, view.status)} defaultMessage={view.status} />
              </span>
              <strong data-testid="guest-manage-when">{formatBrusselsDateTime(view.start_at, locale)}</strong>
            </div>

            <ul className="primo-list" style={{ fontSize: 14 }}>
              <li>
                {view.service_name ? (
                  view.service_name
                ) : (
                  <FormattedMessage id="common.people" values={{ count: view.party_size }} />
                )}
                {view.place_preference ? ` · ${view.place_preference}` : ''}
              </li>
              <li>
                <FormattedMessage id="guest.manage.nameLine" values={{ name: view.customer_name }} />
              </li>
              {view.notes && <li>{view.notes}</li>}
            </ul>

            {feedback && (
              <div className="primo-banner primo-banner--ok" role="status" data-testid="guest-manage-feedback">
                {feedback}
              </div>
            )}
            {error && (
              <div className="primo-banner primo-banner--err" role="alert">
                {error}
              </div>
            )}

            {view.can_change && (
              <div className="primo-stack" style={{ gap: 8 }}>
                <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="primo-btn primo-btn-secondary"
                    data-testid="guest-manage-ics"
                    onClick={() =>
                      downloadIcs(
                        `primo-${view.venue.slug}.ics`,
                        buildBookingIcs({
                          id: view.id,
                          venueName: view.venue.name,
                          address: view.venue.address,
                          summary:
                            view.service_name ||
                            intl.formatMessage({ id: 'common.people' }, { count: view.party_size }),
                          startAt: view.start_at,
                          endAt: view.end_at,
                          notes: view.notes,
                        }),
                      )
                    }
                  >
                    <FormattedMessage id="booking.toCalendar" />
                  </button>
                  <button
                    type="button"
                    className="primo-btn primo-btn-primary"
                    data-testid="guest-manage-reschedule"
                    onClick={() =>
                      navigate(`/v/${view.venue.slug}`, {
                        state: { guestRescheduleToken: token } satisfies GuestRescheduleState,
                      })
                    }
                  >
                    <FormattedMessage id="guest.manage.reschedule" />
                  </button>
                </div>

                {confirmCancel ? (
                  <div className="primo-banner primo-banner--warn primo-stack" style={{ gap: 8 }}>
                    <span>
                      <FormattedMessage id="guest.manage.cancelConfirm" values={{ hours: view.free_cancel_hours }} />
                    </span>
                    <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="primo-btn primo-btn-primary"
                        data-testid="guest-manage-cancel-confirm"
                        disabled={busy}
                        onClick={() => void cancel()}
                      >
                        <FormattedMessage id="guest.manage.cancelYes" />
                      </button>
                      <button
                        type="button"
                        className="primo-btn primo-btn-secondary"
                        disabled={busy}
                        onClick={() => setConfirmCancel(false)}
                      >
                        <FormattedMessage id="guest.manage.cancelNo" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="primo-btn primo-btn-secondary"
                    data-testid="guest-manage-cancel"
                    onClick={() => setConfirmCancel(true)}
                  >
                    <FormattedMessage id="guest.manage.cancel" />
                  </button>
                )}
                <span style={{ fontSize: 13, color: 'var(--primo-ink-soft)' }}>
                  <FormattedMessage id="booking.cancelPolicy" values={{ hours: view.free_cancel_hours }} />
                </span>
              </div>
            )}

            <Link
              to={`/login?next=${encodeURIComponent(`/v/${view.venue.slug}?chat=1&booking=${view.id}`)}`}
              className="primo-btn primo-btn-secondary"
              data-testid="guest-ask-chat"
            >
              <FormattedMessage id="chat.guestAskAboutBooking" />
            </Link>

            {view.news_opt_in && (
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                data-testid="guest-manage-news-withdraw"
                disabled={busy}
                onClick={() => void withdrawNews()}
              >
                <FormattedMessage id="guest.manage.newsWithdraw" values={{ venue: view.venue.name }} />
              </button>
            )}

            {!user && !view.linked_to_account && (
              <AccountInvite
                introId="guest.account.keepBookings"
                returnPath={guestBookingPath(token)}
                testIdPrefix="guest-account-invite"
              />
            )}

            <span style={{ fontSize: 12, color: 'var(--primo-ink-soft)' }}>
              <FormattedMessage id="guest.manage.retention" values={{ venue: view.venue.name }} />
            </span>
            <Link to={`/v/${view.venue.slug}`} className="primo-btn primo-btn-secondary" data-testid="guest-manage-venue">
              <FormattedMessage id="guest.manage.toVenue" values={{ venue: view.venue.name }} />
            </Link>
          </section>
        )}
      </main>
    </div>
  );
}

export default GuestBookingPage;
