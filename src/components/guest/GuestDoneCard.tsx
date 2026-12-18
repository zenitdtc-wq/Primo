import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FormattedMessage } from 'react-intl';
import { guestBookingPath, guestOrderPath } from '@/lib/guest';
import { AccountInvite } from '@/components/account/AccountInvite';

interface GuestDoneCardProps {
  kind: 'booking' | 'order';
  token: string;
  email: string;
  /** booking: 'confirmed' | 'requested' …; order: always "received" */
  confirmed?: boolean;
  onIcs?: () => void;
}

/**
 * P14 — after a guest booking/order: what happened, where the mail went, the personal link,
 * and (as a reward, not a gate) the offer to keep it in "Mijn zaken" with an e-mail code.
 */
export function GuestDoneCard({ kind, token, email, confirmed = true, onIcs }: GuestDoneCardProps) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const path = kind === 'booking' ? guestBookingPath(token) : guestOrderPath(token);
  const titleId =
    kind === 'order' ? 'guest.done.orderTitle' : confirmed ? 'guest.done.bookingTitle' : 'guest.done.requestTitle';

  return (
    <section
      className="primo-card primo-guest-done primo-stack"
      data-testid={kind === 'booking' ? 'guest-booking-done' : 'guest-order-done'}
      role="status"
      style={{ gap: 10 }}
    >
      <span className="primo-card-ribbon">
        <FormattedMessage id={titleId} />
      </span>
      <p style={{ margin: 0 }}>
        <FormattedMessage id="guest.done.mailSent" values={{ email: email.trim() }} />
      </p>
      <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Link
          to={path}
          className="primo-btn primo-btn-primary"
          data-testid={kind === 'booking' ? 'guest-booking-manage-link' : 'guest-order-manage-link'}
        >
          <FormattedMessage id={kind === 'booking' ? 'guest.done.manageBooking' : 'guest.done.manageOrder'} />
        </Link>
        {onIcs && (
          <button type="button" className="primo-btn primo-btn-secondary" data-testid="guest-done-ics" onClick={onIcs}>
            <FormattedMessage id="booking.toCalendar" />
          </button>
        )}
      </div>
      <span style={{ fontSize: 12, color: 'var(--primo-ink-soft)' }}>
        <FormattedMessage id="guest.done.linkPersonal" />
      </span>

      {inviteOpen ? (
        <AccountInvite
          introId={kind === 'booking' ? 'guest.account.keepBookings' : 'guest.account.keepOrders'}
          initialEmail={email}
          returnPath={path}
          testIdPrefix="guest-account-invite"
        />
      ) : (
        <button
          type="button"
          className="primo-btn primo-btn-secondary"
          data-testid="guest-account-invite-open"
          onClick={() => setInviteOpen(true)}
        >
          <FormattedMessage id="guest.account.keepCta" />
        </button>
      )}
    </section>
  );
}
