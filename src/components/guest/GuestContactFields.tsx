import { FormattedMessage, useIntl } from 'react-intl';
import { isValidGuestEmail, isValidGuestPhone, type GuestContact } from '@/lib/guest';

interface GuestContactFieldsProps {
  value: GuestContact;
  onChange: (next: GuestContact) => void;
  venueName: string;
  /** BookingFlow keeps its own `book-name` field; order flows render the name here. */
  showName?: boolean;
  /** Lock the e-mail field after a verified code (changing it would need a new code). */
  emailLocked?: boolean;
  disabled?: boolean;
}

/**
 * P14 — "Jouw gegevens" for customers without an account: e-mail required, phone optional,
 * separate news consent (default OFF). Data is only used for this booking/order.
 */
export function GuestContactFields({
  value,
  onChange,
  venueName,
  showName = false,
  emailLocked = false,
  disabled = false,
}: GuestContactFieldsProps) {
  const intl = useIntl();
  const emailInvalid = value.email.trim() !== '' && !isValidGuestEmail(value.email);
  const phoneInvalid = !isValidGuestPhone(value.phone);

  return (
    <div className="primo-guest-box primo-stack" data-testid="guest-contact" style={{ gap: 10 }}>
      <div className="primo-stack" style={{ gap: 2 }}>
        <strong style={{ fontSize: 15 }}>
          <FormattedMessage id="guest.contactTitle" />
        </strong>
        <span style={{ fontSize: 13, color: 'var(--primo-ink-soft)' }}>
          <FormattedMessage id="guest.noAccountNeeded" />
        </span>
      </div>

      {showName && (
        <label className="primo-field">
          <FormattedMessage id="guest.name" />
          <input
            type="text"
            className="primo-input"
            data-testid="guest-name"
            autoComplete="name"
            maxLength={80}
            required
            disabled={disabled}
            value={value.name}
            onChange={(ev) => onChange({ ...value, name: ev.target.value })}
          />
        </label>
      )}

      <label className="primo-field">
        <FormattedMessage id="guest.email" />
        <input
          type="email"
          className="primo-input"
          data-testid="guest-email"
          autoComplete="email"
          inputMode="email"
          maxLength={254}
          required
          disabled={disabled || emailLocked}
          aria-invalid={emailInvalid}
          value={value.email}
          onChange={(ev) => onChange({ ...value, email: ev.target.value })}
        />
        {emailInvalid && (
          <span className="primo-field-error" role="alert">
            <FormattedMessage id="guest.errors.emailInvalid" />
          </span>
        )}
      </label>

      <label className="primo-field">
        <FormattedMessage id="guest.phoneOptional" />
        <input
          type="tel"
          className="primo-input"
          data-testid="guest-phone"
          autoComplete="tel"
          inputMode="tel"
          maxLength={20}
          disabled={disabled}
          aria-invalid={phoneInvalid}
          placeholder={intl.formatMessage({ id: 'guest.phonePlaceholder' })}
          value={value.phone}
          onChange={(ev) => onChange({ ...value, phone: ev.target.value })}
        />
        {phoneInvalid && (
          <span className="primo-field-error" role="alert">
            <FormattedMessage id="guest.errors.phoneInvalid" />
          </span>
        )}
      </label>

      <label className="primo-checkbox-row">
        <input
          type="checkbox"
          data-testid="guest-news-optin"
          checked={value.newsOptIn}
          disabled={disabled}
          onChange={(ev) => onChange({ ...value, newsOptIn: ev.target.checked })}
        />
        <span>
          <FormattedMessage id="guest.newsOptIn" values={{ venue: venueName }} />
        </span>
      </label>

      <span style={{ fontSize: 12, color: 'var(--primo-ink-soft)' }} data-testid="guest-privacy-line">
        <FormattedMessage id="guest.privacyLine" values={{ venue: venueName }} />
      </span>
    </div>
  );
}
