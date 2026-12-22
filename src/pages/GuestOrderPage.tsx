import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { PrimoHeader } from '@/components/PrimoHeader';
import { AccountInvite } from '@/components/account/AccountInvite';
import { useAuth } from '@/auth/AuthProvider';
import { useLocale } from '@/i18n/LocaleProvider';
import { isSupabaseConfigured } from '@/lib/supabase';
import { formatPriceCents } from '@/lib/bookingCore';
import { formatBrusselsDateTime } from '@/lib/datetime';
import {
  guestOrderPath,
  guestRpc,
  isGuestToken,
  mapGuestErrorToI18nKey,
  type GuestOrderView,
} from '@/lib/guest';

/**
 * P14 — /bestelling/:token: a guest follows or cancels one pre-order with the personal link from the mail.
 */
export function GuestOrderPage() {
  const { token = '' } = useParams();
  const intl = useIntl();
  const { locale } = useLocale();
  const { user } = useAuth();
  const [view, setView] = useState<GuestOrderView | null>(null);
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
    const { data } = await guestRpc<GuestOrderView | null>('guest_order_by_token', { p_token: token });
    setView(data && typeof data === 'object' && 'id' in data ? data : null);
    setLoading(false);
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const cancel = async () => {
    setBusy(true);
    setError(null);
    const { error: err } = await guestRpc('guest_cancel_order', { p_token: token });
    setBusy(false);
    setConfirmCancel(false);
    if (err) {
      setError(intl.formatMessage({ id: mapGuestErrorToI18nKey(err, 'order') }));
      return;
    }
    setFeedback(intl.formatMessage({ id: 'guest.manage.orderCancelled' }));
    await load();
  };

  const withdrawNews = async () => {
    setBusy(true);
    setError(null);
    const { error: err } = await guestRpc('guest_withdraw_news', { p_token: token });
    setBusy(false);
    if (err) {
      setError(intl.formatMessage({ id: mapGuestErrorToI18nKey(err, 'order') }));
      return;
    }
    setFeedback(intl.formatMessage({ id: 'guest.manage.newsWithdrawn' }));
    await load();
  };

  const when = view?.slot_start ?? view?.arrive_at ?? null;
  const skin = view?.venue.look_slug || 'bistro';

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
              <FormattedMessage id="guest.manage.orderTitle" />
            </h1>
            <div className="primo-banner primo-banner--warn" role="status">
              <FormattedMessage id="guest.manage.linkInvalid" />
            </div>
            <Link to="/" className="primo-btn primo-btn-primary">
              <FormattedMessage id="mvp.backHome" />
            </Link>
          </section>
        ) : (
          <section className="primo-card primo-card--with-ribbon primo-stack" data-testid="guest-manage-order">
            <div className="primo-card-ribbon">
              <FormattedMessage id="guest.manage.orderTitle" /> #{view.order_code}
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
                  ['cancelled', 'rejected', 'no_show'].includes(view.status)
                    ? 'primo-badge primo-badge--err'
                    : view.status === 'ready'
                      ? 'primo-badge primo-badge--ok'
                      : 'primo-badge primo-badge--warn'
                }
                data-testid="guest-manage-status"
                data-status={view.status}
              >
                <FormattedMessage id={`status.order.${view.status}`} defaultMessage={view.status} />
              </span>
              {when && (
                <strong data-testid="guest-manage-when">
                  <FormattedMessage id="guest.manage.pickupAt" values={{ when: formatBrusselsDateTime(when, locale) }} />
                </strong>
              )}
            </div>

            <ul className="primo-list" style={{ fontSize: 14 }}>
              {view.items.map((it, idx) => (
                <li key={`${it.name}-${idx}`} className="primo-row" style={{ justifyContent: 'space-between' }}>
                  <span>
                    {it.quantity}× {it.name}
                  </span>
                  <strong>{formatPriceCents(Math.round(it.unit_price_cents * it.quantity), locale)}</strong>
                </li>
              ))}
              <li className="primo-row" style={{ justifyContent: 'space-between' }}>
                <strong>
                  <FormattedMessage id="guest.manage.total" />
                </strong>
                <strong data-testid="guest-manage-total">{formatPriceCents(view.total_cents, locale)}</strong>
              </li>
            </ul>
            <span style={{ fontSize: 13 }}>
              <FormattedMessage id="guest.manage.payAtCounter" />
            </span>

            <Link
              to={`/login?next=${encodeURIComponent(`/v/${view.venue.slug}?chat=1&order=${view.id}`)}`}
              className="primo-btn primo-btn-secondary"
              data-testid="guest-ask-chat"
            >
              <FormattedMessage id="chat.guestAskAboutOrder" />
            </Link>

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

            {view.can_cancel &&
              (confirmCancel ? (
                <div className="primo-banner primo-banner--warn primo-stack" style={{ gap: 8 }}>
                  <span>
                    <FormattedMessage id="guest.manage.orderCancelConfirm" />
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
                  <FormattedMessage id="guest.manage.orderCancel" />
                </button>
              ))}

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
                introId="guest.account.keepOrders"
                returnPath={guestOrderPath(token)}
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

export default GuestOrderPage;
