import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useAuth } from '@/auth/AuthProvider';
import { supabase } from '@/lib/supabase';
import { generateQrSvg } from '@/lib/qr';

interface EnrolledFactor {
  id: string;
  friendly_name?: string;
  status: string;
}

/**
 * Enforces TOTP 2FA (aal2) in the UI for sensitive owner tools (customer card, exports, staff, billing).
 * The real security boundary is enforced in Postgres RLS & RPCs via auth.jwt()->>'aal' = 'aal2' (§3.8).
 */
export function MfaGate({ children }: { children: ReactNode }) {
  const intl = useIntl();
  const { aal, refreshAuth } = useAuth();
  const [factors, setFactors] = useState<EnrolledFactor[]>([]);
  const [enrolling, setEnrolling] = useState<{
    factorId: string;
    uri: string;
    secret: string;
  } | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadFactors = useCallback(async () => {
    const { data, error: listErr } = await supabase.auth.mfa.listFactors();
    if (!listErr && data) {
      setFactors(data.totp.filter((f) => f.status === 'verified'));
    }
  }, []);

  useEffect(() => {
    void loadFactors();
  }, [loadFactors]);

  const startEnrollment = async () => {
    setError(null);
    setBusy(true);
    const { data, error: enrollErr } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: `Primo ${factors.length + 1}`,
    });
    setBusy(false);

    if (enrollErr || !data) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }

    setEnrolling({
      factorId: data.id,
      uri: data.totp.uri,
      secret: data.totp.secret,
    });
  };

  const verifyEnrollment = async (e: FormEvent) => {
    e.preventDefault();
    if (!enrolling) return;
    setError(null);
    setBusy(true);

    const { error: verifyErr } = await supabase.auth.mfa.challengeAndVerify({
      factorId: enrolling.factorId,
      code: code.trim(),
    });
    setBusy(false);

    if (verifyErr) {
      setError(intl.formatMessage({ id: 'auth.invalidCode' }));
      return;
    }

    setEnrolling(null);
    setCode('');
    await loadFactors();
    await refreshAuth();
  };

  const verifyChallenge = async (e: FormEvent) => {
    e.preventDefault();
    const target = factors[0];
    if (!target) return;
    setError(null);
    setBusy(true);

    const { error: verifyErr } = await supabase.auth.mfa.challengeAndVerify({
      factorId: target.id,
      code: code.trim(),
    });
    setBusy(false);

    if (verifyErr) {
      setError(intl.formatMessage({ id: 'auth.invalidCode' }));
      return;
    }

    setCode('');
    await refreshAuth();
  };

  if (aal === 'aal2') {
    return (
      <div className="primo-stack">
        {factors.length < 2 && (
          <div className="primo-banner primo-banner--warn primo-row" style={{ justifyContent: 'space-between' }}>
            <span>
              <FormattedMessage id="auth.mfaBackupHint" />
            </span>
            {!enrolling && (
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                onClick={startEnrollment}
                disabled={busy}
              >
                <FormattedMessage id="auth.mfaAddBackup" />
              </button>
            )}
          </div>
        )}
        {enrolling && (
          <section className="primo-card primo-card--calm primo-stack">
            <h2 className="primo-heading">
              <FormattedMessage id="auth.mfaAddBackup" />
            </h2>
            <p style={{ margin: 0 }}>
              <FormattedMessage id="auth.mfaScanQr" />
            </p>
            <div
              style={{ maxWidth: 220, background: '#ffffff', padding: 8, borderRadius: 12, border: '2px solid #10142a' }}
              dangerouslySetInnerHTML={{ __html: generateQrSvg(enrolling.uri) }}
            />
            <p style={{ margin: 0, fontSize: 13, wordBreak: 'break-all' }}>
              <FormattedMessage id="auth.mfaSecretManual" values={{ secret: enrolling.secret }} />
            </p>
            <form onSubmit={verifyEnrollment} className="primo-stack">
              <label className="primo-field">
                <FormattedMessage id="auth.codeLabel" />
                <input
                  className="primo-input"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(ev) => setCode(ev.target.value)}
                  placeholder={intl.formatMessage({ id: 'auth.codePlaceholder' })}
                  required
                />
              </label>
              {error && <div className="primo-banner primo-banner--err">{error}</div>}
              <button type="submit" className="primo-btn primo-btn-primary" disabled={busy}>
                <FormattedMessage id="auth.mfaVerifyButton" />
              </button>
            </form>
          </section>
        )}
        {children}
      </div>
    );
  }

  // Not yet aal2: either enrol first TOTP factor or solve challenge for existing verified factor.
  return (
    <section className="primo-card primo-card--calm primo-stack">
      <h2 className="primo-heading">
        <FormattedMessage id={factors.length > 0 ? 'auth.mfaChallengeTitle' : 'auth.mfaTitle'} />
      </h2>
      <p style={{ margin: 0 }}>
        <FormattedMessage id={factors.length > 0 ? 'auth.mfaChallengeBody' : 'auth.mfaSubtitle'} />
      </p>

      {factors.length > 0 ? (
        <form onSubmit={verifyChallenge} className="primo-stack">
          <label className="primo-field">
            <FormattedMessage id="auth.codeLabel" />
            <input
              className="primo-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(ev) => setCode(ev.target.value)}
              placeholder={intl.formatMessage({ id: 'auth.codePlaceholder' })}
              required
            />
          </label>
          {error && <div className="primo-banner primo-banner--err">{error}</div>}
          <button type="submit" className="primo-btn primo-btn-primary" disabled={busy}>
            <FormattedMessage id="auth.verifyCode" />
          </button>
        </form>
      ) : enrolling ? (
        <form onSubmit={verifyEnrollment} className="primo-stack">
          <p style={{ margin: 0 }}>
            <FormattedMessage id="auth.mfaScanQr" />
          </p>
          <div
            style={{ maxWidth: 220, background: '#ffffff', padding: 8, borderRadius: 12, border: '2px solid #10142a' }}
            dangerouslySetInnerHTML={{ __html: generateQrSvg(enrolling.uri) }}
          />
          <p style={{ margin: 0, fontSize: 13, wordBreak: 'break-all' }}>
            <FormattedMessage id="auth.mfaSecretManual" values={{ secret: enrolling.secret }} />
          </p>
          <label className="primo-field">
            <FormattedMessage id="auth.codeLabel" />
            <input
              className="primo-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(ev) => setCode(ev.target.value)}
              placeholder={intl.formatMessage({ id: 'auth.codePlaceholder' })}
              required
            />
          </label>
          <p style={{ margin: 0, fontSize: 13 }}>
            <FormattedMessage id="auth.mfaBackupHint" />
          </p>
          {error && <div className="primo-banner primo-banner--err">{error}</div>}
          <button type="submit" className="primo-btn primo-btn-primary" disabled={busy}>
            <FormattedMessage id="auth.mfaVerifyButton" />
          </button>
        </form>
      ) : (
        <div className="primo-stack">
          {error && <div className="primo-banner primo-banner--err">{error}</div>}
          <button
            type="button"
            className="primo-btn primo-btn-primary"
            onClick={startEnrollment}
            disabled={busy}
          >
            <FormattedMessage id="auth.mfaVerifyButton" />
          </button>
        </div>
      )}
    </section>
  );
}
