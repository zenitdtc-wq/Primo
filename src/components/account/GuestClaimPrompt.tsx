import { useEffect, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useAuth } from '@/auth/AuthProvider';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export const GUEST_CLAIMED_EVENT = 'primo:guest-claimed';

const DISMISS_PREFIX = 'primo:guestClaim:dismissed:';

/**
 * P14 §4 — Gast → account. After a login with a verified e-mail address, offer to link guest bookings/orders
 * made with that same address. Linking happens only after an explicit tap (never automatically).
 */
export function GuestClaimPrompt() {
  const intl = useIntl();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const email = user?.email ?? '';
  const [counts, setCounts] = useState<{ bookings: number; orders: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ bookings: number; orders: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setCounts(null);
    setDone(null);
    if (!userId || !isSupabaseConfigured) return undefined;
    try {
      if (window.sessionStorage.getItem(`${DISMISS_PREFIX}${userId}`) === '1') return undefined;
    } catch {
      // storage unavailable: just ask
    }
    void (async () => {
      const { data, error: err } = await supabase.rpc('guest_records_to_claim');
      if (cancelled || err || !data) return;
      const d = data as { bookings?: number; orders?: number; email_verified?: boolean };
      if (!d.email_verified) return;
      const next = { bookings: Number(d.bookings ?? 0), orders: Number(d.orders ?? 0) };
      if (next.bookings + next.orders > 0) setCounts(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    if (!done) return undefined;
    const t = window.setTimeout(() => setDone(null), 5000);
    return () => window.clearTimeout(t);
  }, [done]);

  const dismiss = () => {
    try {
      if (userId) window.sessionStorage.setItem(`${DISMISS_PREFIX}${userId}`, '1');
    } catch {
      // ignore
    }
    setCounts(null);
  };

  const claim = async () => {
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.rpc('claim_guest_records');
    setBusy(false);
    if (err || !data) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    const d = data as { bookings?: number; orders?: number };
    setCounts(null);
    setDone({ bookings: Number(d.bookings ?? 0), orders: Number(d.orders ?? 0) });
    window.dispatchEvent(new CustomEvent(GUEST_CLAIMED_EVENT));
  };

  if (done) {
    return (
      <div className="primo-claim-prompt" role="status" data-testid="guest-claim-done">
        <section className="primo-card primo-card--calm">
          <FormattedMessage id="guest.claim.done" values={{ count: done.bookings + done.orders }} />
        </section>
      </div>
    );
  }

  if (!counts) return null;

  return (
    <div className="primo-claim-prompt" data-testid="guest-claim-prompt">
      <section className="primo-card primo-stack" style={{ gap: 10 }} role="dialog" aria-live="polite">
        <strong>
          <FormattedMessage id="guest.claim.title" />
        </strong>
        <span>
          <FormattedMessage id="guest.claim.body" values={{ count: counts.bookings + counts.orders, email }} />
        </span>
        {error && (
          <div className="primo-banner primo-banner--err" role="alert">
            {error}
          </div>
        )}
        <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="primo-btn primo-btn-primary"
            data-testid="guest-claim-accept"
            disabled={busy}
            onClick={() => void claim()}
          >
            <FormattedMessage id="guest.claim.accept" />
          </button>
          <button
            type="button"
            className="primo-btn primo-btn-secondary"
            data-testid="guest-claim-dismiss"
            disabled={busy}
            onClick={dismiss}
          >
            <FormattedMessage id="guest.claim.dismiss" />
          </button>
        </div>
      </section>
    </div>
  );
}
