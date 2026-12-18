import { useCallback, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { turnstileSiteKey } from '@/lib/supabase';
import { sendEmailOtpCode, verifyEmailOtpCode } from '@/lib/authOtp';
import { isValidGuestEmail } from '@/lib/guest';
import { TurnstileWidget } from '@/components/TurnstileWidget';

interface AccountInviteProps {
  /** i18n id of the reward question, e.g. "Wil je deze stempel bewaren? …" */
  introId: string;
  introValues?: Record<string, string>;
  initialEmail?: string;
  /** Where the magic link in the mail should bring the customer back to. */
  returnPath: string;
  onSignedIn?: () => void;
  testIdPrefix?: string;
}

/**
 * P14 — account as a reward, never as a gate: e-mail → 6-digit code (no password), inline on the page.
 * Same Supabase OTP flow as /login (signInWithOtp + verifyOtp), so the session is created right here.
 */
export function AccountInvite({
  introId,
  introValues,
  initialEmail = '',
  returnPath,
  onSignedIn,
  testIdPrefix = 'account-invite',
}: AccountInviteProps) {
  const intl = useIntl();
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code' | 'done'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const handleCaptcha = useCallback((token: string | null) => setCaptchaToken(token), []);

  const send = async () => {
    if (!isValidGuestEmail(email)) {
      setError(intl.formatMessage({ id: 'guest.errors.emailInvalid' }));
      return;
    }
    if (turnstileSiteKey && !captchaToken) {
      setError(intl.formatMessage({ id: 'auth.turnstileRequired' }));
      return;
    }
    setBusy(true);
    setError(null);
    const safePath = returnPath.startsWith('/') && !returnPath.startsWith('//') ? returnPath : '/';
    const result = await sendEmailOtpCode(email, {
      redirectUrl: `${window.location.origin}/auth/callback?next=${encodeURIComponent(safePath)}`,
      captchaToken,
    });
    setBusy(false);
    if (!result.ok) {
      setError(intl.formatMessage({ id: result.serverError ? 'auth.otpServerError' : 'errors.generic' }));
      return;
    }
    setStep('code');
  };

  const verify = async () => {
    setBusy(true);
    setError(null);
    const result = await verifyEmailOtpCode(email, code);
    setBusy(false);
    if (!result.ok) {
      setError(intl.formatMessage({ id: 'auth.invalidCode' }));
      return;
    }
    setStep('done');
    onSignedIn?.();
  };

  if (step === 'done') {
    return (
      <div className="primo-banner primo-banner--ok" role="status" data-testid={`${testIdPrefix}-done`}>
        <FormattedMessage id="guest.account.signedIn" />
      </div>
    );
  }

  return (
    <div className="primo-guest-box primo-stack" style={{ gap: 8 }} data-testid={testIdPrefix}>
      <span style={{ fontSize: 14, fontWeight: 600 }}>
        <FormattedMessage id={introId} values={introValues} />
      </span>

      {step === 'email' ? (
        <>
          <label className="primo-field">
            <FormattedMessage id="guest.email" />
            <input
              type="email"
              className="primo-input"
              data-testid={`${testIdPrefix}-email`}
              autoComplete="email"
              inputMode="email"
              value={email}
              disabled={busy}
              onChange={(ev) => setEmail(ev.target.value)}
            />
          </label>
          {turnstileSiteKey && <TurnstileWidget onToken={handleCaptcha} />}
          <button
            type="button"
            className="primo-btn primo-btn-primary"
            data-testid={`${testIdPrefix}-send`}
            disabled={busy || !isValidGuestEmail(email)}
            onClick={() => void send()}
          >
            <FormattedMessage id="guest.account.sendCode" />
          </button>
        </>
      ) : (
        <>
          <span style={{ fontSize: 13 }} role="status">
            <FormattedMessage id="guest.account.codeSent" values={{ email: email.trim() }} />
          </span>
          <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <input
              type="text"
              className="primo-input primo-code-input"
              data-testid={`${testIdPrefix}-code`}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={10}
              aria-label={intl.formatMessage({ id: 'guest.code.label' })}
              value={code}
              disabled={busy}
              onChange={(ev) => setCode(ev.target.value)}
              style={{ flex: '1 1 140px' }}
            />
            <button
              type="button"
              className="primo-btn primo-btn-primary"
              data-testid={`${testIdPrefix}-verify`}
              disabled={busy}
              onClick={() => void verify()}
            >
              <FormattedMessage id="guest.code.verify" />
            </button>
          </div>
        </>
      )}

      {error && (
        <div className="primo-banner primo-banner--err" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
