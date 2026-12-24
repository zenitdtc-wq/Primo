import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, turnstileSiteKey } from '@/lib/supabase';
import { sanitizeNextPath } from '@/lib/authRedirect';
import {
  clearPendingAuthEmail,
  isValidOtpCode,
  normalizeOtpCode,
  sendEmailOtpCode,
  useResendCooldown,
  verifyEmailOtpCode,
} from '@/lib/authOtp';
import { fetchMyVenues, resolvePostLoginPath } from '@/lib/myVenues';
import { useAuth } from '@/auth/AuthProvider';
import { OnePigeonTag } from '@/components/OnePigeonTag';
import { TurnstileWidget } from '@/components/TurnstileWidget';
import { PrimoChromeShell } from '@/components/chrome/PrimoChromeShell';
import { usePrimoTheme } from '@/theme/PrimoThemeProvider';

export function LoginPage() {
  const intl = useIntl();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, myVenues = [], myVenuesLoaded = true, refreshAuth } = useAuth();
  const { isPro } = usePrimoTheme();
  const rawNext = searchParams.get('next');
  const explicitNext = rawNext && rawNext.trim() !== '' ? sanitizeNextPath(rawNext, '/me') : null;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [showCodeInput, setShowCodeInput] = useState(false);
  const [mailSent, setMailSent] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cooldown = useResendCooldown(0);

  // Pause slowed pigeon video under prefers-reduced-motion (design/landing/login.html, §11.2.0)
  useEffect(() => {
    try {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches && videoRef.current) {
        videoRef.current.pause();
      }
    } catch {
      // Ignore matchMedia errors in headless environments.
    }
  }, []);

  useEffect(() => {
    if (user && (explicitNext || myVenuesLoaded)) {
      navigate(resolvePostLoginPath(rawNext, myVenues), { replace: true });
    }
  }, [user, navigate, rawNext, explicitNext, myVenues, myVenuesLoaded]);

  const handleCaptcha = useCallback((token: string | null) => {
    setCaptchaToken(token);
  }, []);

  const triggerSendOtp = async () => {
    setErrorMsg(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMsg(intl.formatMessage({ id: 'errors.invalidEmail' }));
      return;
    }

    if (!isSupabaseConfigured) {
      setErrorMsg(intl.formatMessage({ id: 'mvp.notConfigured' }));
      return;
    }

    if (turnstileSiteKey && !captchaToken) {
      setErrorMsg(intl.formatMessage({ id: 'auth.turnstileRequired' }));
      return;
    }

    setBusy(true);
    const redirectUrl = explicitNext
      ? `${window.location.origin}/auth/callback?next=${encodeURIComponent(explicitNext)}`
      : `${window.location.origin}/auth/callback`;

    const result = await sendEmailOtpCode(trimmedEmail, {
      redirectUrl,
      captchaToken,
    });
    setBusy(false);

    if (!result.ok) {
      setErrorMsg(
        intl.formatMessage({
          id: result.serverError ? 'auth.otpServerError' : 'errors.generic',
        }),
      );
      return;
    }

    setMailSent(true);
    setShowCodeInput(true);
    cooldown.start();
  };

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!showCodeInput) {
      await triggerSendOtp();
      return;
    }

    setErrorMsg(null);
    const trimmedEmail = email.trim().toLowerCase();
    const cleanedCode = normalizeOtpCode(code);
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMsg(intl.formatMessage({ id: 'errors.invalidEmail' }));
      return;
    }
    if (!isValidOtpCode(cleanedCode)) {
      setErrorMsg(intl.formatMessage({ id: 'auth.invalidCode' }));
      return;
    }

    setBusy(true);
    const result = await verifyEmailOtpCode(trimmedEmail, cleanedCode);
    setBusy(false);

    if (!result.ok) {
      setErrorMsg(intl.formatMessage({ id: 'auth.invalidCode' }));
      return;
    }

    clearPendingAuthEmail();
    await refreshAuth();
    const venues = explicitNext ? [] : await fetchMyVenues();
    navigate(resolvePostLoginPath(rawNext, venues), { replace: true });
  };

  const handleCodePaste = (ev: ClipboardEvent<HTMLInputElement>) => {
    ev.preventDefault();
    const pasted = ev.clipboardData.getData('text');
    setCode(normalizeOtpCode(pasted));
  };

  return (
    <PrimoChromeShell as="main" className="primo-login-stage" testId="login-root">
      {!isPro && (
        <>
          <video
            ref={videoRef}
            className="primo-login-video"
            src="/media/login_slow.mp4"
            poster="/media/login_poster.jpg"
            preload="metadata"
            autoPlay
            muted
            loop
            playsInline
            aria-hidden="true"
          />
          <div className="primo-login-wash" aria-hidden="true" />
        </>
      )}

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

        <h1 className="primo-heading" style={{ fontSize: 26 }}>
          <FormattedMessage id="landing.loginTitle" />
        </h1>
        <p className="primo-login-lead" style={{ margin: 0, fontSize: 15, color: isPro ? undefined : '#3A3833' }}>
          <FormattedMessage id="landing.loginBody" />
        </p>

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

        {errorMsg && (
          <div className="primo-banner primo-banner--err" role="alert" data-testid="auth-error-banner">
            {errorMsg}
          </div>
        )}

        <form onSubmit={(e) => void handleFormSubmit(e)} className="primo-stack" data-testid="auth-login-form">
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

          {showCodeInput && (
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
          )}

          <TurnstileWidget onToken={handleCaptcha} />

          {!showCodeInput ? (
            <>
              <button
                type="submit"
                className="primo-btn primo-btn-primary"
                data-testid="auth-send-code-btn"
                disabled={busy}
              >
                <FormattedMessage id="landing.sendCode" />
              </button>

              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                data-testid="auth-have-code-btn"
                onClick={() => {
                  setErrorMsg(null);
                  setShowCodeInput(true);
                }}
              >
                <FormattedMessage id="landing.haveCode" />
              </button>
            </>
          ) : (
            <>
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
                onClick={() => void triggerSendOtp()}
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
            </>
          )}
        </form>
      </section>

      <OnePigeonTag floatingLogin />
    </PrimoChromeShell>
  );
}
