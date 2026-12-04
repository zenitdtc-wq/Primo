import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import {
  fetchAllCategories,
  fetchPublishedCategoryCounts,
  fetchPublishedVenues,
  getLocalSeedCategories,
  normalizeSearch,
  type CategoryRow,
  type PublishedCategoryCount,
  type PublishedVenueSummary,
} from '@/lib/categories';
import { PrimoHeader } from '@/components/PrimoHeader';
import { OnePigeonTag } from '@/components/OnePigeonTag';
import { TipVenueForm } from '@/components/TipVenueForm';

const FALLBACK_DEMO_VENUES: PublishedVenueSummary[] = [
  {
    id: '11111111-1111-4111-8111-111111111101',
    slug: 'cafe-de-linde',
    name: 'Café De Linde',
    category_id: 'local-cafe',
    business_type: 'horeca',
    look_slug: 'bistro',
    accent_color: '#E07A5F',
    tagline: '',
    city: null,
    is_demo: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111102',
    slug: 'salon-velours',
    name: 'Salon Velours',
    category_id: 'local-kapper',
    business_type: 'appointment',
    look_slug: 'salon',
    accent_color: '#A35D6A',
    tagline: '',
    city: null,
    is_demo: true,
  },
];

function deriveOfflinePublishedCounts(cats: CategoryRow[]): PublishedCategoryCount[] {
  const demoCatIds = new Set(FALLBACK_DEMO_VENUES.map((v) => v.category_id));
  return cats
    .filter((c) => demoCatIds.has(c.id))
    .map((c) => ({
      category_id: c.id,
      slug: c.slug,
      name_nl: c.name_nl,
      name_en: c.name_en,
      group_nl: c.group_nl,
      group_en: c.group_en,
      look_slug: c.look_slug,
      accent_color: c.accent_color,
      venue_count: FALLBACK_DEMO_VENUES.filter((v) => v.category_id === c.id).length,
    }));
}

export function LandingPage() {
  const intl = useIntl();
  const { locale } = useLocale();

  const [allCategories, setAllCategories] = useState<CategoryRow[]>(() =>
    isSupabaseConfigured ? [] : getLocalSeedCategories(),
  );
  const [publishedCategories, setPublishedCategories] = useState<PublishedCategoryCount[]>(() =>
    isSupabaseConfigured ? [] : deriveOfflinePublishedCounts(getLocalSeedCategories()),
  );
  const [venues, setVenues] = useState<PublishedVenueSummary[]>(() =>
    isSupabaseConfigured ? [] : FALLBACK_DEMO_VENUES,
  );
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    void (async () => {
      try {
        const [cats, counts, published] = await Promise.all([
          fetchAllCategories(),
          fetchPublishedCategoryCounts(),
          fetchPublishedVenues({ limit: 20 }),
        ]);
        if (!active) return;
        setAllCategories(cats);
        setPublishedCategories(counts.filter((c) => c.venue_count >= 1));
        setVenues(published);
      } catch {
        // Keep page usable even if discovery request fails.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const visibleVenues = useMemo(() => {
    const q = normalizeSearch(searchQuery);
    const catById = new Map(allCategories.map((c) => [c.id, c]));

    return venues.filter((v) => {
      if (selectedCategoryId && v.category_id !== selectedCategoryId) {
        return false;
      }
      if (!q) return true;
      const cat = v.category_id ? catById.get(v.category_id) : undefined;
      const hay = normalizeSearch(
        [v.name, v.city ?? '', v.tagline, cat?.name_nl ?? '', cat?.name_en ?? '', cat?.slug ?? ''].join(' '),
      );
      return hay.includes(q);
    });
  }, [venues, selectedCategoryId, searchQuery, allCategories]);

  return (
    <div className="primo-stage" data-skin="bistro">
      <PrimoHeader />
      <main className="primo-shell primo-shell--wide">
        <section className="primo-card">
          <div className="primo-card-ribbon">
            <FormattedMessage id="landing.heroKicker" />
          </div>
          <div className="primo-stack">
            <div className="primo-gloss primo-stack">
              <h1 className="primo-display">
                <FormattedMessage id="landing.heroTitle" />
              </h1>
              <p style={{ margin: 0, maxWidth: '62ch' }}>
                <FormattedMessage id="landing.heroSubtitle" />
              </p>
              <div className="primo-row">
                <Link to="/signup" className="primo-btn primo-btn-primary">
                  <FormattedMessage id="landing.createHub" />
                </Link>
                <Link to="/sectoren" className="primo-btn primo-btn-secondary">
                  <FormattedMessage id="sectors.navLabel" />
                </Link>
                <Link to="/login" className="primo-btn primo-btn-secondary">
                  <FormattedMessage id="landing.login" />
                </Link>
              </div>
            </div>
          </div>
        </section>

        <section className="primo-card" id="ontdek" style={{ position: 'relative' }}>
          <div className="primo-card-ribbon">
            <FormattedMessage id="landing.findVenue" />
          </div>
          <div className="primo-stack">
            <p style={{ margin: 0 }}>
              <FormattedMessage id="landing.discoverIntro" />
            </p>

            <div className="primo-field">
              <label className="primo-label" htmlFor="landing-search-input">
                <FormattedMessage id="common.search" />
              </label>
              <input
                id="landing-search-input"
                data-testid="landing-search-input"
                type="search"
                className="primo-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={intl.formatMessage({ id: 'landing.searchPlaceholder' })}
              />
            </div>

            {publishedCategories.length > 0 && (
              <div className="primo-row" role="group" aria-label={intl.formatMessage({ id: 'sectors.navLabel' })}>
                <button
                  type="button"
                  className={`primo-chip${selectedCategoryId === null ? ' primo-chip--active' : ''}`}
                  data-testid="landing-category-filter-all"
                  aria-pressed={selectedCategoryId === null}
                  onClick={() => setSelectedCategoryId(null)}
                >
                  <FormattedMessage id="sectors.allStatuses" />
                </button>
                {publishedCategories.map((cat) => (
                  <button
                    key={cat.category_id}
                    type="button"
                    className={`primo-chip${selectedCategoryId === cat.category_id ? ' primo-chip--active' : ''}`}
                    data-testid={`landing-category-filter-${cat.slug}`}
                    aria-pressed={selectedCategoryId === cat.category_id}
                    onClick={() =>
                      setSelectedCategoryId((prev) => (prev === cat.category_id ? null : cat.category_id))
                    }
                  >
                    <span
                      className="primo-cat-swatch"
                      style={{ backgroundColor: cat.accent_color }}
                      aria-hidden="true"
                    />
                    {locale === 'en' && cat.name_en ? cat.name_en : cat.name_nl} ({cat.venue_count})
                  </button>
                ))}
              </div>
            )}

            {visibleVenues.length === 0 ? (
              <div className="primo-list-item primo-stack" data-testid="landing-empty-results">
                <p style={{ margin: 0, fontWeight: 700 }}>
                  <FormattedMessage id="landing.searchEmpty" />
                </p>
                <p style={{ margin: 0 }}>
                  <FormattedMessage id="landing.tipBody" />
                </p>
                <TipVenueForm categories={allCategories} initialBusinessName={searchQuery} compact />
              </div>
            ) : (
              <div className="primo-grid-2">
                {visibleVenues.map((venue) => (
                  <article
                    key={venue.slug}
                    className="primo-list-item primo-stack"
                    style={{ position: 'relative' }}
                    data-testid={`landing-venue-card-${venue.slug}`}
                  >
                    <h2 className="primo-heading">
                      {venue.name}
                      {venue.is_demo && (
                        <>
                          {' '}
                          · <FormattedMessage id="mvp.demoBadge" />
                        </>
                      )}
                    </h2>
                    {venue.tagline && <p style={{ margin: 0, fontSize: 14 }}>{venue.tagline}</p>}
                    <div>
                      <Link to={`/v/${venue.slug}`} className="primo-btn primo-btn-secondary">
                        <FormattedMessage id="mvp.openHub" />
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="primo-card">
          <div className="primo-card-ribbon">
            <FormattedMessage id="landing.benefitsTitle" />
          </div>
          <div className="primo-grid-2">
            <article className="primo-list-item primo-stack">
              <h2 className="primo-heading">
                <FormattedMessage id="landing.benefitStamgastTitle" />
              </h2>
              <p style={{ margin: 0 }}>
                <FormattedMessage id="landing.benefitStamgastBody" />
              </p>
            </article>
            <article className="primo-list-item primo-stack">
              <h2 className="primo-heading">
                <FormattedMessage id="landing.benefitPrimeurTitle" />
              </h2>
              <p style={{ margin: 0 }}>
                <FormattedMessage id="landing.benefitPrimeurBody" />
              </p>
            </article>
            <article className="primo-list-item primo-stack">
              <h2 className="primo-heading">
                <FormattedMessage id="landing.benefitOrderCodeTitle" />
              </h2>
              <p style={{ margin: 0 }}>
                <FormattedMessage id="landing.benefitOrderCodeBody" />
              </p>
            </article>
            <article className="primo-list-item primo-stack" style={{ position: 'relative' }}>
              <span className="primo-sticker" style={{ top: -12, right: 10 }}>
                <FormattedMessage id="mvp.demoBadge" />
              </span>
              <h2 className="primo-heading">
                <FormattedMessage id="landing.forVenues" />
              </h2>
              <div className="primo-row">
                {FALLBACK_DEMO_VENUES.map((v) => (
                  <Link key={v.slug} to={`/v/${v.slug}`} className="primo-btn primo-btn-secondary">
                    {v.name}
                  </Link>
                ))}
              </div>
            </article>
          </div>
        </section>

        <section className="primo-card primo-card--calm" id="tip-een-zaak">
          <TipVenueForm categories={allCategories} />
        </section>

        <footer className="primo-toonbank">
          <div className="primo-stack" style={{ gap: 4 }}>
            <strong>
              <FormattedMessage id="landing.tradeName" />
            </strong>
            <span style={{ fontSize: 13 }}>
              <FormattedMessage id="landing.motto" />
            </span>
          </div>
          <OnePigeonTag />
        </footer>
      </main>
    </div>
  );
}
