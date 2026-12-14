import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase, turnstileSiteKey } from '@/lib/supabase';
import { sanitizeNextPath } from '@/lib/authRedirect';
import { fetchMyVenues, resolvePostLoginPath } from '@/lib/myVenues';
import { useAuth } from '@/auth/AuthProvider';
import { OnePigeonTag } from '@/components/OnePigeonTag';
import { TurnstileWidget } from '@/components/TurnstileWidget';

export function LoginPage() {
  const intl = useIntl();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, myVenues = [], myVenuesLoaded = true, refreshAuth } = useAuth();
  const rawNext = searchParams.get('next');
  const explicitNext = rawNext && rawNext.trim() !== '' ? sanitizeNextPath(rawNext, '/me') : null;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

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
    const { error } = await supabase.auth.signInWithOtp({
      email: trimmedEmail,
      options: {
        shouldCreateUser: true,
        emailRedirectTo: redirectUrl,
        ...(captchaToken ? { captchaToken } : {}),
      },
    });
    setBusy(false);

    if (error) {
      setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }

    setStep('code');
    setStatusMsg(intl.formatMessage({ id: 'auth.codeSent' }));
  };

  const handleVerifyCode = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedEmail = email.trim().toLowerCase();
    const cleanedCode = code.replace(/\s+/g, '');
    if (!trimmedEmail || cleanedCode.length !== 6) {
      setErrorMsg(intl.formatMessage({ id: 'auth.invalidCode' }));
      return;
    }

    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({
      email: trimmedEmail,
      token: cleanedCode,
      type: 'email',
    });
    setBusy(false);

    if (error) {
      setErrorMsg(intl.formatMessage({ id: 'auth.invalidCode' }));
      return;
    }

    await refreshAuth();
    const venues = explicitNext ? [] : await fetchMyVenues();
    navigate(resolvePostLoginPath(rawNext, venues), { replace: true });
  };

  return (
    <main className="primo-login-stage">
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
          primo<span style={{ color: '#C2551F' }}>.</span>
        </span>

        <h1 className="primo-heading" style={{ fontSize: 26 }}>
          <FormattedMessage id="landing.loginTitle" />
        </h1>
        <p style={{ margin: 0, fontSize: 15, color: '#3A3833' }}>
          <FormattedMessage id="landing.loginBody" />
        </p>

        {statusMsg && (
          <div className="primo-banner primo-banner--ok" role="status">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="primo-banner primo-banner--err" role="alert">
            {errorMsg}
          </div>
        )}

        {step === 'email' ? (
          <form onSubmit={handleSendOtp} className="primo-stack">
            <label className="primo-field">
              <FormattedMessage id="common.email" />
              <input
                type="email"
                autoComplete="email"
                className="primo-input"
                value={email}
                onChange={(ev) => setEmail(ev.target.value)}
                placeholder={intl.formatMessage({ id: 'auth.emailPlaceholder' })}
                required
              />
            </label>

            <TurnstileWidget onToken={handleCaptcha} />

            <button type="submit" className="primo-btn primo-btn-primary" disabled={busy}>
              <FormattedMessage id="landing.sendCode" />
            </button>

            <button
              type="button"
              className="primo-btn primo-btn-secondary"
              onClick={() => {
                setErrorMsg(null);
                setStep('code');
              }}
            >
              <FormattedMessage id="landing.haveCode" />
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyCode} className="primo-stack">
            <label className="primo-field">
              <FormattedMessage id="common.email" />
              <input
                type="email"
                autoComplete="email"
                className="primo-input"
                value={email}
                onChange={(ev) => setEmail(ev.target.value)}
                placeholder={intl.formatMessage({ id: 'auth.emailPlaceholder' })}
                required
              />
            </label>

            <label className="primo-field">
              <FormattedMessage id="auth.codeLabel" />
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                className="primo-input"
                value={code}
                onChange={(ev) => setCode(ev.target.value)}
                placeholder={intl.formatMessage({ id: 'auth.codePlaceholder' })}
                required
              />
            </label>

            <button type="submit" className="primo-btn primo-btn-primary" disabled={busy}>
              <FormattedMessage id="auth.verifyCode" />
            </button>

            <button
              type="button"
              className="primo-btn primo-btn-secondary"
              onClick={() => {
                setErrorMsg(null);
                setStep('email');
              }}
            >
              <FormattedMessage id="auth.resendCode" />
            </button>
          </form>
        )}
      </section>

      <OnePigeonTag floatingLogin />
    </main>
  );
}
