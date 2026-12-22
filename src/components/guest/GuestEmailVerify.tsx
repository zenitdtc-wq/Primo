import { useCallback, useEffect, useRef, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useLocale } from '@/i18n/LocaleProvider';
import { TurnstileWidget } from '@/components/TurnstileWidget';
import { guestRpc, guestTurnstileRpc, isValidGuestEmail, mapGuestErrorToI18nKey } from '@/lib/guest';

interface GuestEmailVerifyProps {
  venueId: string;
  email: string;
  ticket: string | null;
  onTicket: (ticket: string | null) => void;
  disabled?: boolean;
}

const RESEND_SECONDS = 30;

/**
 * P14 — 6-digit e-mail code before a guest pre-order (no account is created).
 * request_guest_email_code → mail with code → verify_guest_email_code → one-time ticket (30 min).
 */
export function GuestEmailVerify({ venueId, email, ticket, onTicket, disabled = false }: GuestEmailVerifyProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const [step, setStep] = useState<'idle' | 'sent'>('idle');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const handleTurnstileToken = useCallback((t: string | null) => setTurnstileToken(t), []);
  const verifiedFor = useRef<string | null>(null);
  const sentTo = useRef<string | null>(null);

  // Changing the e-mail address after sending/verifying invalidates the code and ticket.
  useEffect(() => {
    const normalized = email.trim().toLowerCase();
    if (ticket && verifiedFor.current !== normalized) {
      onTicket(null);
    }
    if (step === 'sent' && sentTo.current !== normalized) {
      setStep('idle');
      setCode('');
    }
  }, [email, ticket, step, onTicket]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  const sendCode = async () => {
    if (!isValidGuestEmail(email)) {
      setError(intl.formatMessage({ id: 'guest.errors.emailInvalid' }));
      return;
    }
    if (!turnstileToken) {
      setError(intl.formatMessage({ id: 'turnstile.required' }));
      return;
    }
    setBusy(true);
    setError(null);
    const { error: err } = await guestTurnstileRpc('guest_email_code', turnstileToken, {
      p_venue_id: venueId,
      p_email: email.trim(),
      p_locale: locale === 'en' ? 'en' : 'nl-BE',
    });
    setTurnstileResetKey((k) => k + 1);
    setBusy(false);
    if (err) {
      setError(intl.formatMessage({ id: mapGuestErrorToI18nKey(err, 'order') }));
      return;
    }
    sentTo.current = email.trim().toLowerCase();
    setStep('sent');
    setCode('');
    setCooldown(RESEND_SECONDS);
  };

  const verify = async () => {
    const digits = code.replace(/\D/g, '');
    if (digits.length !== 6) {
      setError(intl.formatMessage({ id: 'guest.code.sixDigits' }));
      return;
    }
    setBusy(true);
    setError(null);
    const { data, error: err } = await guestRpc<{ ok: boolean; ticket?: string; reason?: string }>(
      'verify_guest_email_code',
      { p_venue_id: venueId, p_email: email.trim(), p_code: digits },
    );
    setBusy(false);
    if (err) {
      setError(intl.formatMessage({ id: mapGuestErrorToI18nKey(err, 'order') }));
      return;
    }
    if (!data?.ok || !data.ticket) {
      const reasonKey =
        data?.reason === 'expired'
          ? 'guest.code.expired'
          : data?.reason === 'too_many'
            ? 'guest.code.tooMany'
            : 'guest.code.invalid';
      setError(intl.formatMessage({ id: reasonKey }));
      return;
    }
    verifiedFor.current = email.trim().toLowerCase();
    onTicket(data.ticket);
  };

  if (ticket) {
    return (
      <div className="primo-banner primo-banner--ok" role="status" data-testid="guest-code-verified">
        <FormattedMessage id="guest.code.verified" values={{ email: email.trim() }} />
      </div>
    );
  }

  return (
    <div className="primo-stack" style={{ gap: 8 }} data-testid="guest-code-box">
      <span style={{ fontSize: 13 }}>
        <FormattedMessage id="guest.code.why" />
      </span>

      <TurnstileWidget
        required
        action="guest_email_code"
        onToken={handleTurnstileToken}
        resetKey={turnstileResetKey}
        testId="turnstile-guest-email-code"
      />

      {step === 'idle' ? (
        <button
          type="button"
          className="primo-btn primo-btn-accent"
          data-testid="guest-code-send"
          disabled={disabled || busy || !isValidGuestEmail(email) || !turnstileToken}
          onClick={() => void sendCode()}
        >
          <FormattedMessage id="guest.code.send" />
        </button>
      ) : (
        <div className="primo-stack" style={{ gap: 8 }}>
          <span style={{ fontSize: 13 }} role="status" data-testid="guest-code-sent">
            <FormattedMessage id="guest.code.sent" values={{ email: email.trim() }} />
          </span>
          <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <input
              type="text"
              className="primo-input primo-code-input"
              data-testid="guest-code-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              aria-label={intl.formatMessage({ id: 'guest.code.label' })}
              placeholder="123456"
              value={code}
              disabled={disabled || busy}
              onChange={(ev) => setCode(ev.target.value)}
              style={{ flex: '1 1 140px' }}
            />
            <button
              type="button"
              className="primo-btn primo-btn-primary"
              data-testid="guest-code-verify"
              disabled={disabled || busy}
              onClick={() => void verify()}
            >
              <FormattedMessage id="guest.code.verify" />
            </button>
          </div>
          <button
            type="button"
            className="primo-btn primo-btn-secondary"
            data-testid="guest-code-resend"
            disabled={disabled || busy || cooldown > 0 || !turnstileToken}
            onClick={() => void sendCode()}
          >
            {cooldown > 0 ? (
              <FormattedMessage id="guest.code.resendIn" values={{ seconds: cooldown }} />
            ) : (
              <FormattedMessage id="guest.code.resend" />
            )}
          </button>
        </div>
      )}

      {error && (
        <div className="primo-banner primo-banner--err" role="alert" data-testid="guest-code-error">
          {error}
        </div>
      )}
    </div>
  );
}
