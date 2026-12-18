import { FormattedMessage } from 'react-intl';

interface GuestContactActionsProps {
  email?: string | null;
  phone?: string | null;
  testIdPrefix?: string;
}

/**
 * P14 — tap-to-call / tap-to-mail for a guest booking (Studio agenda; venue members only, the data comes via RLS).
 * Clicks don't bubble to the selectable agenda row.
 */
export function GuestContactActions({ email, phone, testIdPrefix = 'booking-guest' }: GuestContactActionsProps) {
  if (!email && !phone) return null;
  return (
    <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center' }} data-testid={`${testIdPrefix}-contact`}>
      <span className="primo-badge" data-testid={`${testIdPrefix}-badge`}>
        <FormattedMessage id="guest.studio.badge" />
      </span>
      {phone && (
        <a
          href={`tel:${phone}`}
          className="primo-btn primo-btn-secondary"
          data-testid={`${testIdPrefix}-phone`}
          onClick={(ev) => ev.stopPropagation()}
        >
          <FormattedMessage id="guest.studio.call" values={{ phone }} />
        </a>
      )}
      {email && (
        <a
          href={`mailto:${email}`}
          className="primo-btn primo-btn-secondary"
          data-testid={`${testIdPrefix}-email`}
          onClick={(ev) => ev.stopPropagation()}
        >
          <FormattedMessage id="guest.studio.mail" values={{ email }} />
        </a>
      )}
    </div>
  );
}
