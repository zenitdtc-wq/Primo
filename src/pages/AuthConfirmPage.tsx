import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, turnstileSiteKey } from '@/lib/supabase';
import { resolveConfirmTargetPath } from '@/lib/authRedirect';
import {
  clearPendingAuthEmail,
  extractAuthUrlError,
  isValidOtpCode,
  logAuthError,
  normalizeOtpCode,
  readPendingAuthEmail,
  resolveConfirmOtpType,
  sendEmailOtpCode,
  stripAuthParamsFromUrl,
  useResendCooldown,
  verifyEmailOtpCode,
  verifyTokenHash,
  type ConfirmOtpType,
} from '@/lib/authOtp';
import { fetchMyVenues, resolvePostLoginPath } from '@/lib/myVenues';
import { useAuth } from '@/auth/AuthProvider';
import { OnePigeonTag } from '@/components/OnePigeonTag';
import { TurnstileWidget } from '@/components/TurnstileWidget';
import { PrimoChromeShell } from '@/components/chrome/PrimoChromeShell';
import { usePrimoTheme } from '@/theme/PrimoThemeProvider';

export function AuthConfirmPage() {
  const intl = useIntl();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { refreshAuth } = useAuth();
  const { isPro } = usePrimoTheme();

  // Capture query params once on mount so stripping the URL never loses them.
  const initialParamsRef = useRef<{
    tokenHash: string;
    otpType: ConfirmOtpType;
    explicitTarget: string | null;
    urlError: ReturnType<typeof extractAuthUrlError>;
  } | null>(null);

  if (initialParamsRef.current === null) {
    const tokenHash = searchParams.get('token_hash')?.trim() ?? '';
    const otpType = resolveConfirmOtpType(searchParams.get('type'));
    const explicitTarget = resolveConfirmTargetPath(
      searchParams.get('next'),
      searchParams.get('redirect_to'),
    );
    const urlError = extractAuthUrlError(
      location.search || window.location.search,
      location.hash || window.location.hash,
    );
    initialParamsRef.current = { tokenHash, otpType, explicitTarget, urlError };
  }

  const { tokenHash, otpType, explicitTarget, urlError } = initialParamsRef.current;

  const mountedRef = useRef(true);
  const verifyingRef = useRef(false);
  const [failed, setFailed] = useState<boolean>(() => Boolean(urlError) || !tokenHash);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [knownEmail] = useState<string>(() => readPendingAuthEmail());
  const [email, setEmail] = useState<string>(() => knownEmail);
  const [code, setCode] = useState('');
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [mailSent, setMailSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cooldown = useResendCooldown(0);

  const handleCaptcha = useCallback((token: string | null) => {
    setCaptchaToken(token);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Only handle immediate URL errors / missing token_hash on mount.
  // Never call verifyOtp automatically on load so mail scanners cannot consume the token.
  useEffect(() => {
    if (urlError) {
      logAuthError('confirm:url', {
        code: urlError.errorCode ?? urlError.error,
        message: urlError.errorDescription ?? urlError.error,
      });
      stripAuthParamsFromUrl();
    } else if (!tokenHash) {
      stripAuthParamsFromUrl();
    }
  }, [tokenHash, urlError]);

  const completeSignInRedirect = useCallback(async () => {
    clearPendingAuthEmail();
    await refreshAuth();
    const destination =
      explicitTarget !== null
        ? explicitTarget
        : resolvePostLoginPath(null, await fetchMyVenues());
    if (mountedRef.current) {
      navigate(destination, { replace: true });
    }
  }, [explicitTarget, navigate, refreshAuth]);

  const handleConfirmClick = async () => {
    if (verifyingRef.current || confirmBusy) return;
    verifyingRef.current = true;
    setConfirmBusy(true);

    const result = await verifyTokenHash(tokenHash, otpType);

    if (!result.ok) {
      stripAuthParamsFromUrl();
      if (mountedRef.current) {
        setConfirmBusy(false);
        setFailed(true);
      }
      verifyingRef.current = false;
      return;
    }

    // Remove the query string from the address bar before redirecting.
    try {
      if (window.location.search || window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname);
      }
    } catch {
      // Ignore history API errors in non-browser environments.
    }

    await completeSignInRedirect();
  };

  const handleVerifyFallback = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const targetEmail = (knownEmail || email).trim().toLowerCase();
    const cleanedCode = normalizeOtpCode(code);

    if (!targetEmail || !targetEmail.includes('@')) {
      setFormError(intl.formatMessage({ id: 'errors.invalidEmail' }));
      return;
    }
    if (!isValidOtpCode(cleanedCode)) {
      setFormError(intl.formatMessage({ id: 'auth.invalidCode' }));
      return;
    }

    setBusy(true);
    const result = await verifyEmailOtpCode(targetEmail, cleanedCode);
    setBusy(false);

    if (!result.ok) {
      setFormError(intl.formatMessage({ id: 'auth.invalidCode' }));
      return;
    }

    await completeSignInRedirect();
  };

  const handleResendCode = async () => {
    setFormError(null);

    const targetEmail = (knownEmail || email).trim().toLowerCase();
    if (!targetEmail || !targetEmail.includes('@')) {
      setFormError(intl.formatMessage({ id: 'errors.invalidEmail' }));
      return;
    }

    if (!isSupabaseConfigured) {
      setFormError(intl.formatMessage({ id: 'mvp.notConfigured' }));
      return;
    }

    if (turnstileSiteKey && !captchaToken) {
      setFormError(intl.formatMessage({ id: 'auth.turnstileRequired' }));
      return;
    }

    setBusy(true);
    const redirectUrl =
      explicitTarget && explicitTarget !== '/'
        ? `${window.location.origin}/auth/callback?next=${encodeURIComponent(explicitTarget)}`
        : `${window.location.origin}/auth/callback`;

    const result = await sendEmailOtpCode(targetEmail, {
      redirectUrl,
      captchaToken,
    });
    setBusy(false);

    if (!result.ok) {
      setFormError(
        intl.formatMessage({
          id: result.serverError ? 'auth.otpServerError' : 'errors.generic',
        }),
      );
      return;
    }

    setMailSent(true);
    cooldown.start();
  };

  const handleCodePaste = (ev: ClipboardEvent<HTMLInputElement>) => {
    ev.preventDefault();
    const pasted = ev.clipboardData.getData('text');
    setCode(normalizeOtpCode(pasted));
  };

  return (
    <PrimoChromeShell as="main" className="primo-login-stage">
      <section className="primo-login-card">
        <span
          style={{
            fontFamily: 'var(--font-heading)',
            fontWeight: 700,
            fontSize: 34,
            letterSpacing: '-0.03em',
            lineHeight: 1,
          }}
        >
          primo<span className="primo-login-logo-dot" style={{ color: isPro ? undefined : '#C2551F' }}>.</span>
        </span>

        {failed ? (
          <>
            <div className="primo-banner primo-banner--err" role="alert" data-testid="auth-confirm-error">
              <FormattedMessage id="auth.confirmFailed" />
            </div>

            {mailSent && (
              <div className="primo-banner primo-banner--ok" role="status" data-testid="auth-code-sent-banner">
                <div>
                  <FormattedMessage id="auth.codeSent" />
                </div>
                <p style={{ margin: '6px 0 0', fontSize: 13 }} data-testid="auth-spam-hint">
                  <FormattedMessage id="auth.checkSpamHint" />
                </p>
              </div>
            )}

            {formError && (
              <div className="primo-banner primo-banner--err" role="alert" data-testid="auth-error-banner">
                {formError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleVerifyFallback(e)}
              className="primo-stack"
              data-testid="auth-confirm-code-form"
            >
              {!knownEmail && (
                <label className="primo-field">
                  <FormattedMessage id="common.email" />
                  <input
                    type="email"
                    autoComplete="email"
                    className="primo-input"
                    data-testid="auth-email-input"
                    value={email}
                    onChange={(ev) => setEmail(ev.target.value)}
                    placeholder={intl.formatMessage({ id: 'auth.emailPlaceholder' })}
                    required
                  />
                </label>
              )}

              <label className="primo-field">
                <FormattedMessage id="auth.emailCodeLabel" />
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  className="primo-input"
                  data-testid="auth-code-input"
                  value={code}
                  onChange={(ev) => setCode(normalizeOtpCode(ev.target.value))}
                  onPaste={handleCodePaste}
                  placeholder={intl.formatMessage({ id: 'auth.emailCodePlaceholder' })}
                  required
                />
              </label>

              <TurnstileWidget onToken={handleCaptcha} />

              <button
                type="submit"
                className="primo-btn primo-btn-primary"
                data-testid="auth-verify-code-btn"
                disabled={busy}
              >
                <FormattedMessage id="auth.verifyCode" />
              </button>

              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                data-testid="auth-resend-code-btn"
                disabled={busy || cooldown.remaining > 0}
                onClick={() => void handleResendCode()}
              >
                {cooldown.remaining > 0 ? (
                  <FormattedMessage
                    id="auth.sendNewCodeCountdown"
                    values={{ seconds: cooldown.remaining }}
                  />
                ) : (
                  <FormattedMessage id="auth.sendNewCode" />
                )}
              </button>
            </form>
          </>
        ) : (
          <>
            <h1 className="primo-heading" style={{ fontSize: 26 }}>
              <FormattedMessage id="auth.confirmTitle" />
            </h1>
            <p className="primo-login-lead" style={{ margin: 0, fontSize: 15, color: isPro ? undefined : '#3A3833' }}>
              <FormattedMessage id="auth.confirmBody" />
            </p>
            <button
              type="button"
              className="primo-btn primo-btn-primary"
              style={{ minHeight: 56, fontSize: 18, width: '100%' }}
              data-testid="auth-confirm-btn"
              disabled={confirmBusy}
              onClick={() => void handleConfirmClick()}
            >
              {confirmBusy ? (
                <FormattedMessage id="auth.callbackLoading" />
              ) : (
                <FormattedMessage id="auth.confirmButton" />
              )}
            </button>
          </>
        )}
      </section>

      <OnePigeonTag floatingLogin />
    </PrimoChromeShell>
  );
}
