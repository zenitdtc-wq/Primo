import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { useLocale } from '@/i18n/LocaleProvider';
import {
  fetchAllCategories,
  filterCategories,
  groupCategoriesByLocale,
  resolveCategoryName,
  resolveCategoryPitch,
  type CategoryRow,
  type CategoryStatus,
} from '@/lib/categories';
import { PrimoHeader } from '@/components/PrimoHeader';

type StatusFilter = 'all' | 'live' | 'coming_soon' | 'later';

function statusInfo(status: CategoryStatus): { labelId: string; icon: string; badgeClass: string } {
  switch (status) {
    case 'live':
      return { labelId: 'sectors.statusLive', icon: '✓', badgeClass: 'primo-badge primo-badge--ok' };
    case 'coming_soon':
      return { labelId: 'sectors.statusComingSoon', icon: '◷', badgeClass: 'primo-badge primo-badge--warn' };
    case 'later':
      return { labelId: 'sectors.statusLater', icon: '○', badgeClass: 'primo-badge primo-badge--warn' };
    case 'excluded':
      return { labelId: 'sectors.statusExcluded', icon: '✕', badgeClass: 'primo-badge primo-badge--err' };
  }
}

export function SectorsPage() {
  const intl = useIntl();
  const { locale } = useLocale();
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const list = await fetchAllCategories();
        if (active) setCategories(list.filter((c) => c.status !== 'excluded'));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const byStatus = statusFilter === 'all' ? categories : categories.filter((c) => c.status === statusFilter);
    return filterCategories(byStatus, query);
  }, [categories, query, statusFilter]);

  const groups = useMemo(() => groupCategoriesByLocale(filtered, locale), [filtered, locale]);

  return (
    <div className="primo-stage" data-skin="bistro">
      <PrimoHeader />
      <main className="primo-shell primo-shell--wide">
        <section className="primo-card">
          <div className="primo-card-ribbon">
            <FormattedMessage id="sectors.navLabel" />
          </div>
          <div className="primo-stack">
            <h1 className="primo-display">
              <FormattedMessage id="sectors.title" />
            </h1>
            <p style={{ margin: 0, maxWidth: '64ch' }}>
              <FormattedMessage id="sectors.subtitle" />
            </p>
            <div className="primo-field">
              <label className="primo-label" htmlFor="sectors-search">
                <FormattedMessage id="onboarding.searchCategory" />
              </label>
              <input
                id="sectors-search"
                data-testid="sectors-search"
                type="search"
                className="primo-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={intl.formatMessage({ id: 'onboarding.searchCategory' })}
              />
            </div>
            <div className="primo-row" role="group" aria-label={intl.formatMessage({ id: 'common.status' })}>
              {(
                [
                  ['all', 'sectors.allStatuses'],
                  ['live', 'sectors.statusLive'],
                  ['coming_soon', 'sectors.statusComingSoon'],
                  ['later', 'sectors.statusLater'],
                ] as const
              ).map(([value, labelId]) => (
                <button
                  key={value}
                  type="button"
                  className={`primo-chip${statusFilter === value ? ' primo-chip--active' : ''}`}
                  aria-pressed={statusFilter === value}
                  onClick={() => setStatusFilter(value)}
                >
                  <FormattedMessage id={labelId} />
                </button>
              ))}
            </div>
            <div style={{ fontSize: 13, fontWeight: 700 }}>
              <FormattedMessage id="sectors.countLabel" values={{ count: filtered.length }} />
            </div>
          </div>
        </section>

        {loading ? (
          <section className="primo-card primo-card--calm">
            <FormattedMessage id="common.loading" />
          </section>
        ) : groups.length === 0 ? (
          <section className="primo-card primo-card--calm">
            <FormattedMessage id="onboarding.noCategoriesMatch" />
          </section>
        ) : (
          groups.map((group) => (
            <section key={group.groupKey} className="primo-card">
              <div className="primo-card-ribbon">{group.groupLabel}</div>
              <div className="primo-cat-grid">
                {group.items.map((cat) => {
                  const info = statusInfo(cat.status);
                  const pitch = resolveCategoryPitch(cat, locale);
                  return (
                    <Link
                      key={cat.slug}
                      to={`/sectoren/${cat.slug}`}
                      className="primo-cat-option"
                      data-testid={`sector-card-${cat.slug}`}
                    >
                      <div className="primo-cat-option-top">
                        <span
                          className="primo-cat-swatch"
                          style={{ backgroundColor: cat.accent_color }}
                          aria-hidden="true"
                        />
                        <span className="primo-cat-name">{resolveCategoryName(cat, locale)}</span>
                      </div>
                      {pitch && <p style={{ margin: 0, fontSize: 13 }}>{pitch}</p>}
                      <span className={info.badgeClass}>
                        <span aria-hidden="true">{info.icon}</span> <FormattedMessage id={info.labelId} />
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </main>
    </div>
  );
}
