import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase, turnstileSiteKey } from '@/lib/supabase';
import { sanitizeNextPath } from '@/lib/authRedirect';
import {
  clearPendingAuthEmail,
  extractAuthUrlError,
  isValidOtpCode,
  logAuthError,
  normalizeOtpCode,
  readPendingAuthEmail,
  sendEmailOtpCode,
  stripAuthParamsFromUrl,
  useResendCooldown,
  verifyEmailOtpCode,
} from '@/lib/authOtp';
import { fetchMyVenues, resolvePostLoginPath } from '@/lib/myVenues';
import { useAuth } from '@/auth/AuthProvider';
import { OnePigeonTag } from '@/components/OnePigeonTag';
import { TurnstileWidget } from '@/components/TurnstileWidget';
import { PrimoChromeShell } from '@/components/chrome/PrimoChromeShell';
import { usePrimoTheme } from '@/theme/PrimoThemeProvider';

export function AuthCallbackPage() {
  const intl = useIntl();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { refreshAuth } = useAuth();
  const { isPro } = usePrimoTheme();

  const rawNextRef = useRef<string | null>(searchParams.get('next'));
  const rawNext = rawNextRef.current;
  const explicitNext = rawNext && rawNext.trim() !== '' ? sanitizeNextPath(rawNext, '/me') : null;

  const mountedRef = useRef(true);
  const processedRef = useRef(false);
  const [failed, setFailed] = useState(false);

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

  useEffect(() => {
    if (processedRef.current) return;
    processedRef.current = true;

    const codeParam = searchParams.get('code');
    const urlError = extractAuthUrlError(
      location.search || window.location.search,
      location.hash || window.location.hash,
    );

    const completeSignIn = async () => {
      try {
        if (urlError) {
          logAuthError('callback:url', {
            code: urlError.errorCode ?? urlError.error,
            message: urlError.errorDescription ?? urlError.error,
          });
          if (mountedRef.current) setFailed(true);
          return;
        }

        if (codeParam) {
          try {
            const { error } = await supabase.auth.exchangeCodeForSession(codeParam);
            if (error) {
              logAuthError('callback:exchangeCodeForSession', error);
              if (mountedRef.current) setFailed(true);
              return;
            }
          } catch (err) {
            logAuthError('callback:exchangeCodeForSession', err);
            if (mountedRef.current) setFailed(true);
            return;
          }
        }

        let hasSession = false;
        try {
          const { data, error: sessionErr } = await supabase.auth.getSession();
          if (sessionErr) {
            logAuthError('callback:getSession', sessionErr);
            if (mountedRef.current) setFailed(true);
            return;
          }
          hasSession = Boolean(data.session);
        } catch (err) {
          logAuthError('callback:getSession', err);
          if (mountedRef.current) setFailed(true);
          return;
        }

        if (!hasSession) {
          logAuthError('callback:noSession', {
            code: 'no_session',
            message: 'No active session after auth callback',
          });
          if (mountedRef.current) setFailed(true);
          return;
        }

        clearPendingAuthEmail();
        await refreshAuth();
        const venues = explicitNext ? [] : await fetchMyVenues();
        const destination = resolvePostLoginPath(rawNext, venues);
        if (mountedRef.current) {
          navigate(destination, { replace: true });
        }
      } finally {
        stripAuthParamsFromUrl();
      }
    };

    void completeSignIn();
  }, [explicitNext, location.hash, location.search, navigate, rawNext, refreshAuth, searchParams]);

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

    clearPendingAuthEmail();
    await refreshAuth();
    const venues = explicitNext ? [] : await fetchMyVenues();
    navigate(resolvePostLoginPath(rawNext, venues), { replace: true });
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
    const redirectUrl = explicitNext
      ? `${window.location.origin}/auth/callback?next=${encodeURIComponent(explicitNext)}`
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
            <div className="primo-banner primo-banner--err" role="alert" data-testid="auth-callback-error">
              <FormattedMessage id="auth.callbackFailed" />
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
              data-testid="auth-callback-code-form"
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
          <p style={{ margin: 0 }}>
            <FormattedMessage id="auth.callbackLoading" />
          </p>
        )}
      </section>

      <OnePigeonTag floatingLogin />
    </PrimoChromeShell>
  );
}
