import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useAuth } from '@/auth/AuthProvider';
import { PrimoHeader } from '@/components/PrimoHeader';
import { formatPrimoShortCode } from '@/qr/generate';
import { sanitizeCustomerTagline } from '@/lib/venueDetails';

interface ResolvedPrimoCodeActive {
  state: 'active';
  venue_id: string;
  slug: string;
  name: string;
  tagline: string;
  address: string | null;
  postcode: string | null;
  city: string | null;
  show_address: boolean;
  business_type: string;
  look_slug: string;
  accent_color: string;
  primo_code: string;
  is_demo: boolean;
  session_hours: number;
  checkin_via_code_paused: boolean;
  is_following: boolean;
}

type ResolvedPrimoCode =
  | ResolvedPrimoCodeActive
  | { state: 'inactive' }
  | { state: 'not_found' };

export function PrimoCodeResolvePage() {
  const { code = '' } = useParams();
  const [searchParams] = useSearchParams();
  const via = searchParams.get('via');
  const navigate = useNavigate();
  const intl = useIntl();
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;

  const [resolved, setResolved] = useState<ResolvedPrimoCode | null>(null);
  const [loading, setLoading] = useState(true);
  const [following, setFollowing] = useState(false);
  const [checkedInNotice, setCheckedInNotice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (!isSupabaseConfigured || !code) {
        setResolved({ state: 'not_found' });
        setLoading(false);
        return;
      }

      setLoading(true);
      const { data, error: rpcErr } = await supabase.rpc('resolve_primo_code', {
        p_code: code,
        p_via: via,
      });

      if (cancelled) return;

      if (rpcErr || !data || typeof data !== 'object') {
        setResolved({ state: 'not_found' });
      } else {
        const res = data as ResolvedPrimoCode;
        setResolved(res);
        if (res.state === 'active') {
          setFollowing(Boolean(res.is_following));
        }
      }
      setLoading(false);
    }

    if (!authLoading) {
      void load();
    }

    return () => {
      cancelled = true;
    };
  }, [code, via, authLoading, userId]);

  const handleAddToMyVenues = async () => {
    if (!resolved || resolved.state !== 'active') return;
    if (!userId) {
      navigate(`/login?next=${encodeURIComponent(`/q/${resolved.primo_code}${via ? `?via=${via}` : ''}`)}`);
      return;
    }

    setBusy(true);
    setError(null);
    const { error: followErr } = await supabase.rpc('follow_venue', {
      p_venue_id: resolved.venue_id,
    });
    setBusy(false);

    if (followErr) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }

    setFollowing(true);
    setFeedback(intl.formatMessage({ id: 'primoCode.addedToVenues' }, { venue: resolved.name }));
  };

  const handleCheckInChoice = async () => {
    if (!resolved || resolved.state !== 'active') return;
    if (!userId) {
      navigate(`/login?next=${encodeURIComponent(`/q/${resolved.primo_code}${via ? `?via=${via}` : ''}`)}`);
      return;
    }
    if (!following) {
      await handleAddToMyVenues();
    }
    setCheckedInNotice(true);
  };

  const skin =
    resolved && resolved.state === 'active'
      ? resolved.look_slug || (resolved.business_type === 'appointment' ? 'salon' : 'bistro')
      : 'bistro';

  return (
    <div className="primo-stage" data-skin={skin}>
      <PrimoHeader />
      <main className="primo-shell">
        {loading || authLoading ? (
          <section className="primo-card primo-card--calm">
            <FormattedMessage id="common.loading" />
          </section>
        ) : !resolved || resolved.state === 'not_found' ? (
          <section
            className="primo-card primo-card--calm primo-stack"
            data-testid="primo-code-not-found"
          >
            <h1 className="primo-heading">
              <FormattedMessage id="primoCode.title" />
            </h1>
            <div className="primo-banner primo-banner--err" role="alert">
              <FormattedMessage id="primoCode.notFound" />
            </div>
            <Link to="/" className="primo-btn primo-btn-primary">
              <FormattedMessage id="mvp.backHome" />
            </Link>
          </section>
        ) : resolved.state === 'inactive' ? (
          <section
            className="primo-card primo-card--calm primo-stack"
            data-testid="primo-code-inactive"
          >
            <h1 className="primo-heading">
              <FormattedMessage id="primoCode.title" />
            </h1>
            <div className="primo-banner primo-banner--warn" role="status">
              <FormattedMessage id="primoCode.inactive" />
            </div>
            <Link to="/" className="primo-btn primo-btn-primary">
              <FormattedMessage id="mvp.backHome" />
            </Link>
          </section>
        ) : (
          <section
            className="primo-card primo-card--with-ribbon primo-stack"
            data-testid="primo-code-choice-sheet"
          >
            <div className="primo-card-ribbon">
              {formatPrimoShortCode(resolved.primo_code)}
            </div>

            {resolved.is_demo && (
              <span className="primo-sticker" aria-label={intl.formatMessage({ id: 'common.demoLabel' })}>
                <FormattedMessage id="common.demoLabel" />
              </span>
            )}

            <div className="primo-stack" style={{ gap: 6, marginTop: 8 }}>
              <h1 className="primo-heading">{resolved.name}</h1>
              {sanitizeCustomerTagline(resolved.tagline) && (
                <p style={{ margin: 0 }}>{sanitizeCustomerTagline(resolved.tagline)}</p>
              )}
              {resolved.show_address && (resolved.address || resolved.city) && (
                <p style={{ margin: 0, fontSize: 14, color: 'var(--primo-ink-soft)' }}>
                  {[resolved.address, [resolved.postcode, resolved.city].filter(Boolean).join(' ')]
                    .filter(Boolean)
                    .join(', ')}
                </p>
              )}
            </div>

            {feedback && (
              <div className="primo-banner primo-banner--ok" role="status">
                {feedback}
              </div>
            )}
            {error && (
              <div className="primo-banner primo-banner--err" role="alert">
                {error}
              </div>
            )}

            {checkedInNotice && (
              <div className="primo-banner primo-banner--ok" role="status" data-testid="primo-code-checkin-ack">
                <FormattedMessage
                  id="primoCode.checkinChoiceReady"
                  values={{ venue: resolved.name, hours: resolved.session_hours }}
                />
              </div>
            )}

            {/* In-app logged-in user sees the §16.7.18 choice sheet; plain browser sees Add / Open page */}
            {userId ? (
              <div className="primo-stack" style={{ gap: 10 }}>
                {resolved.checkin_via_code_paused ? (
                  <div className="primo-banner primo-banner--warn" role="status">
                    <FormattedMessage id="primoCode.checkinPausedAtCounter" />
                  </div>
                ) : (
                  <button
                    type="button"
                    className="primo-btn primo-btn-primary"
                    data-testid="primo-code-checkin-btn"
                    disabled={busy}
                    onClick={() => void handleCheckInChoice()}
                  >
                    <FormattedMessage id="primoCode.choiceCheckIn" />
                  </button>
                )}

                {!following ? (
                  <button
                    type="button"
                    className="primo-btn primo-btn-secondary"
                    data-testid="primo-code-add-only-btn"
                    disabled={busy}
                    onClick={() => void handleAddToMyVenues()}
                  >
                    <FormattedMessage id="primoCode.choiceAddOnly" />
                  </button>
                ) : (
                  <p style={{ margin: 0, fontSize: 14, color: 'var(--primo-ink-soft)' }}>
                    <FormattedMessage id="myVenues.already" values={{ venue: resolved.name }} />
                  </p>
                )}

                <Link
                  to={`/v/${resolved.slug}`}
                  className="primo-btn primo-btn-accent"
                  data-testid="primo-code-open-venue"
                >
                  <FormattedMessage id="primoCode.choiceOpenPage" />
                </Link>
              </div>
            ) : (
              <div className="primo-stack" style={{ gap: 10 }}>
                <button
                  type="button"
                  className="primo-btn primo-btn-primary"
                  data-testid="primo-code-add-only-btn"
                  onClick={() => void handleAddToMyVenues()}
                >
                  <FormattedMessage id="myVenues.addFromPage" />
                </button>
                <Link
                  to={`/v/${resolved.slug}`}
                  className="primo-btn primo-btn-secondary"
                  data-testid="primo-code-open-venue"
                >
                  <FormattedMessage id="primoCode.choiceOpenPage" />
                </Link>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
