import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { useLocale } from '@/i18n/LocaleProvider';
import {
  fetchCategoryBySlug,
  resolveCategoryGroup,
  resolveCategoryName,
  resolveCategoryPitch,
  resolveYourVenueLabel,
  type CategoryRow,
  type CategoryStatus,
} from '@/lib/categories';
import { PrimoHeader } from '@/components/PrimoHeader';
import { WaitlistForm } from '@/components/WaitlistForm';
import { CategoryHubPreview } from '@/components/looks/CategoryHubPreview';

function statusBadge(status: CategoryStatus): { labelId: string; icon: string; className: string } {
  switch (status) {
    case 'live':
      return { labelId: 'sectors.statusLive', icon: '✓', className: 'primo-badge primo-badge--ok' };
    case 'coming_soon':
      return { labelId: 'sectors.statusComingSoon', icon: '◷', className: 'primo-badge primo-badge--warn' };
    case 'later':
      return { labelId: 'sectors.statusLater', icon: '○', className: 'primo-badge primo-badge--warn' };
    case 'excluded':
      return { labelId: 'sectors.statusExcluded', icon: '✕', className: 'primo-badge primo-badge--err' };
  }
}

export function SectorDetailPage() {
  const { slug = '' } = useParams();
  const intl = useIntl();
  const { locale } = useLocale();
  const [category, setCategory] = useState<CategoryRow | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      try {
        const found = await fetchCategoryBySlug(slug);
        if (active) setCategory(found);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [slug]);

  const stageSkin = category ? category.look_slug : 'bistro';
  const stageTone = category ? category.tone : 'normal';
  const fallbackVenue = intl.formatMessage({ id: 'common.yourVenue' });

  return (
    <div className="primo-stage" data-skin={stageSkin} data-tone={stageTone}>
      <PrimoHeader />
      <main className="primo-shell">
        <div>
          <Link to="/sectoren" className="primo-btn primo-btn-secondary">
            ← <FormattedMessage id="sectors.backToAll" />
          </Link>
        </div>

        {loading ? (
          <section className="primo-card primo-card--calm">
            <FormattedMessage id="common.loading" />
          </section>
        ) : !category ? (
          <section className="primo-card primo-card--calm">
            <h1 className="primo-heading">
              <FormattedMessage id="sectors.notFound" />
            </h1>
          </section>
        ) : (
          <>
            <section className="primo-card" style={{ position: 'relative' }}>
              <div className="primo-card-ribbon">{resolveCategoryGroup(category, locale)}</div>
              {category.tone !== 'sober' && category.status === 'live' && (
                <span className="primo-sticker" style={{ top: 'auto', bottom: -14, right: 14 }}>
                  <FormattedMessage id="sectors.statusLive" />
                </span>
              )}
              <div className="primo-stack">
                <div className="primo-gloss primo-stack">
                  <h1 className={category.tone === 'sober' ? 'primo-heading' : 'primo-display'}>
                    {resolveCategoryName(category, locale)}
                  </h1>
                  <div className="primo-row">
                    {(() => {
                      const badge = statusBadge(category.status);
                      return (
                        <span className={badge.className}>
                          <span aria-hidden="true">{badge.icon}</span> <FormattedMessage id={badge.labelId} />
                        </span>
                      );
                    })()}
                    {category.starter_allowed && (
                      <span className="primo-badge">
                        <FormattedMessage id="sectors.starterAllowed" />
                      </span>
                    )}
                    {category.regulated && (
                      <span className="primo-badge primo-badge--warn">
                        <FormattedMessage id="sectors.regulatedBadge" />
                      </span>
                    )}
                  </div>
                  {resolveCategoryPitch(category, locale) && (
                    <p style={{ margin: 0 }}>{resolveCategoryPitch(category, locale)}</p>
                  )}
                </div>

                {category.status !== 'excluded' && (
                  <div className="primo-stack" style={{ gap: 12 }}>
                    <div className="primo-sector-preview">
                      <div className="primo-row" style={{ alignItems: 'center' }}>
                        <span
                          className="primo-cat-swatch"
                          style={{ backgroundColor: category.accent_color }}
                          aria-hidden="true"
                        />
                        <strong>{resolveYourVenueLabel(category, locale, fallbackVenue)}</strong>
                      </div>
                      <span style={{ fontSize: 13 }}>
                        <FormattedMessage id="sectors.previewLabel" /> · {category.look_slug}
                      </span>
                    </div>
                    <CategoryHubPreview category={category} testId="sector-phone-preview" />
                  </div>
                )}

                {category.slug === 'wellnessmassage' && (
                  <div className="primo-banner primo-banner--warn" role="note">
                    <FormattedMessage id="legal.massageNotice" />
                  </div>
                )}

                {category.regulated && (
                  <div className="primo-banner primo-banner--warn" role="note">
                    <FormattedMessage id="onboarding.regulated" />
                  </div>
                )}

                {category.tone === 'sober' && (
                  <div className="primo-banner" role="note">
                    <FormattedMessage id="sectors.soberNotice" />
                  </div>
                )}

                {category.status === 'live' && (
                  <div>
                    <Link
                      to={`/signup?category=${category.slug}`}
                      className="primo-btn primo-btn-primary"
                      data-testid="sector-cta-start"
                    >
                      <FormattedMessage id="sectors.ctaStart" />
                    </Link>
                  </div>
                )}

                {category.status === 'excluded' && (
                  <div className="primo-banner primo-banner--err" role="alert" data-testid="sector-excluded-notice">
                    <strong>
                      <FormattedMessage id="onboarding.excluded" />
                    </strong>
                  </div>
                )}
              </div>
            </section>

            {(category.status === 'coming_soon' || category.status === 'later') && (
              <section className="primo-card primo-card--calm">
                <WaitlistForm category={category} />
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
