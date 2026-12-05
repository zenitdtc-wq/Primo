import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useAuth } from '@/auth/AuthProvider';
import { PrimoHeader } from '@/components/PrimoHeader';
import { QrCard } from '@/qr/QrCard';
import { buildMemberQrUrl } from '@/qr/generate';

interface MyCodeVenue {
  id: string;
  slug: string;
  name: string;
  look_slug: string | null;
  business_type: string;
  is_demo: boolean;
}

interface MemberCodeRow {
  id: string;
  venue_id: string;
  customer_id: string;
  token: string;
  short_code: string;
}

export function MyCodePage() {
  const { slug = '' } = useParams();
  const intl = useIntl();
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;

  const [venue, setVenue] = useState<MyCodeVenue | null>(null);
  const [memberCode, setMemberCode] = useState<MemberCodeRow | null>(null);
  const [stamps, setStamps] = useState<number>(0);
  const [stampsRequired, setStampsRequired] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (!isSupabaseConfigured || !slug) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);

      const { data: vData, error: vErr } = await supabase
        .from('venues')
        .select('id, slug, name, look_slug, business_type, is_demo')
        .eq('slug', slug)
        .maybeSingle();

      if (cancelled) return;

      if (vErr || !vData) {
        setVenue(null);
        setLoading(false);
        return;
      }

      const v = vData as MyCodeVenue;
      setVenue(v);

      if (!userId) {
        setMemberCode(null);
        setLoading(false);
        return;
      }

      const [codeRes, cardRes, progRes] = await Promise.all([
        supabase.rpc('get_or_create_my_member_code', { p_venue_id: v.id }),
        supabase
          .from('loyalty_cards')
          .select('stamps')
          .eq('venue_id', v.id)
          .eq('customer_id', userId)
          .maybeSingle(),
        supabase
          .from('loyalty_programs')
          .select('stamps_required')
          .eq('venue_id', v.id)
          .eq('active', true)
          .maybeSingle(),
      ]);

      if (cancelled) return;

      if (codeRes.error || !codeRes.data) {
        setError(intl.formatMessage({ id: 'errors.generic' }));
        setMemberCode(null);
      } else {
        setMemberCode(codeRes.data as MemberCodeRow);
      }

      setStamps(Number((cardRes.data as { stamps?: number } | null)?.stamps ?? 0));
      setStampsRequired(
        (progRes.data as { stamps_required?: number } | null)?.stamps_required ?? null,
      );
      setLoading(false);
    }

    if (!authLoading) {
      void load();
    }

    return () => {
      cancelled = true;
    };
  }, [slug, userId, authLoading, intl]);

  const skin =
    venue?.look_slug || (venue?.business_type === 'appointment' ? 'salon' : 'bistro');

  return (
    <div className="primo-stage" data-skin={skin}>
      <PrimoHeader />
      <main className="primo-shell">
        {loading || authLoading ? (
          <section className="primo-card primo-card--calm">
            <FormattedMessage id="common.loading" />
          </section>
        ) : !venue ? (
          <section className="primo-card primo-card--calm primo-stack">
            <div className="primo-banner primo-banner--err" role="alert">
              <FormattedMessage id="errors.notFound" />
            </div>
            <Link to="/" className="primo-btn primo-btn-primary">
              <FormattedMessage id="mvp.backHome" />
            </Link>
          </section>
        ) : (
          <section className="primo-card primo-card--with-ribbon primo-stack" data-testid="my-code-card">
            <div className="primo-card-ribbon">
              <FormattedMessage id="qr.myCode.title" />
            </div>

            {venue.is_demo && (
              <span className="primo-sticker" aria-label={intl.formatMessage({ id: 'common.demoLabel' })}>
                <FormattedMessage id="common.demoLabel" />
              </span>
            )}

            <div className="primo-stack" style={{ gap: 6, marginTop: 8 }}>
              <h1 className="primo-heading">{venue.name}</h1>
              <p style={{ margin: 0, fontSize: 15, color: 'var(--primo-ink)' }}>
                <FormattedMessage id="qr.myCode.intro" />
              </p>
            </div>

            {!userId ? (
              <div className="primo-stack" style={{ gap: 10 }}>
                <div className="primo-banner primo-banner--warn">
                  <FormattedMessage id="qr.myCode.loginNeeded" />
                </div>
                <Link
                  to={`/login?next=${encodeURIComponent(`/v/${venue.slug}/mijn-code`)}`}
                  className="primo-btn primo-btn-primary"
                >
                  <FormattedMessage id="auth.login" />
                </Link>
              </div>
            ) : error ? (
              <div className="primo-banner primo-banner--err" role="alert">
                {error}
              </div>
            ) : memberCode ? (
              <div className="primo-stack" style={{ alignItems: 'center', gap: 12 }}>
                <QrCard
                  url={buildMemberQrUrl(memberCode.token)}
                  shortCode={memberCode.short_code.trim()}
                  hint={intl.formatMessage({ id: 'qr.myCode.brighter' })}
                  size={220}
                  ariaLabel={`${intl.formatMessage({ id: 'qr.myCode.title' })} ${memberCode.short_code.trim()}`}
                  testId="my-member-qr-card"
                />

                {stampsRequired !== null && (
                  <div className="primo-badge" data-testid="my-code-stamps">
                    <FormattedMessage
                      id="qr.member.stampsCount"
                      values={{ stamps, required: stampsRequired }}
                    />
                  </div>
                )}

                <p
                  style={{
                    margin: 0,
                    fontSize: 13,
                    textAlign: 'center',
                    color: 'var(--primo-ink-soft)',
                  }}
                >
                  <FormattedMessage id="qr.myCode.privacy" values={{ venue: venue.name }} />
                </p>
              </div>
            ) : null}

            <div className="primo-row" style={{ justifyContent: 'space-between', marginTop: 8 }}>
              <Link to={`/v/${venue.slug}`} className="primo-btn primo-btn-secondary">
                <FormattedMessage id="common.back" />
              </Link>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
