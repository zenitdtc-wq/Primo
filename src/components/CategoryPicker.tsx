import { useMemo, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useLocale } from '@/i18n/LocaleProvider';
import {
  filterCategories,
  groupCategoriesByLocale,
  resolveCategoryName,
  type CategoryRow,
  type CategoryStatus,
} from '@/lib/categories';

interface CategoryPickerProps {
  categories: CategoryRow[];
  selectedSlug?: string | null;
  onSelect: (category: CategoryRow) => void;
  includeExcludedInSearch?: boolean;
}

function statusBadgeId(status: CategoryStatus): string {
  switch (status) {
    case 'live':
      return 'sectors.statusLive';
    case 'coming_soon':
      return 'sectors.statusComingSoon';
    case 'later':
      return 'sectors.statusLater';
    case 'excluded':
      return 'sectors.statusExcluded';
  }
}

function statusBadgeClass(status: CategoryStatus): string {
  switch (status) {
    case 'live':
      return 'primo-badge primo-badge--ok';
    case 'coming_soon':
    case 'later':
      return 'primo-badge primo-badge--warn';
    case 'excluded':
      return 'primo-badge primo-badge--err';
  }
}

function statusIcon(status: CategoryStatus): string {
  switch (status) {
    case 'live':
      return '✓';
    case 'coming_soon':
      return '◷';
    case 'later':
      return '○';
    case 'excluded':
      return '✕';
  }
}

export function CategoryPicker({
  categories,
  selectedSlug,
  onSelect,
  includeExcludedInSearch = true,
}: CategoryPickerProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const [query, setQuery] = useState('');

  const visibleCategories = useMemo(() => {
    const trimmed = query.trim();
    const pool = includeExcludedInSearch
      ? trimmed
        ? categories
        : categories.filter((c) => c.status !== 'excluded')
      : categories.filter((c) => c.status !== 'excluded');
    return filterCategories(pool, trimmed);
  }, [categories, query, includeExcludedInSearch]);

  const groups = useMemo(
    () => groupCategoriesByLocale(visibleCategories, locale),
    [visibleCategories, locale],
  );

  return (
    <div className="primo-stack">
      <div className="primo-field">
        <label className="primo-label" htmlFor="signup-category-search">
          <FormattedMessage id="onboarding.chooseCategory" />
        </label>
        <div className="primo-row" style={{ flexWrap: 'nowrap' }}>
          <input
            id="signup-category-search"
            type="search"
            className="primo-input"
            data-testid="signup-category-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={intl.formatMessage({ id: 'onboarding.searchCategory' })}
          />
          {query && (
            <button
              type="button"
              className="primo-btn primo-btn-secondary"
              onClick={() => setQuery('')}
            >
              <FormattedMessage id="onboarding.clearSearch" />
            </button>
          )}
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="primo-banner primo-banner--warn" role="status">
          <FormattedMessage id="onboarding.noCategoriesMatch" />
        </div>
      ) : (
        <div className="primo-stack" style={{ gap: 18 }}>
          {groups.map((group) => (
            <section key={group.groupKey} className="primo-stack" style={{ gap: 8 }}>
              <h2 className="primo-group-heading">{group.groupLabel}</h2>
              <div className="primo-cat-grid">
                {group.items.map((cat) => {
                  const isExcluded = cat.status === 'excluded';
                  const isSelected = selectedSlug === cat.slug;
                  const label = resolveCategoryName(cat, locale);

                  if (isExcluded) {
                    return (
                      <div
                        key={cat.slug}
                        className="primo-cat-option primo-cat-option--excluded"
                        data-testid={`category-excluded-${cat.slug}`}
                        role="status"
                        aria-disabled="true"
                      >
                        <div className="primo-cat-option-top">
                          <span className="primo-cat-name">{label}</span>
                          <span className={statusBadgeClass(cat.status)}>
                            <span aria-hidden="true">{statusIcon(cat.status)}</span>{' '}
                            <FormattedMessage id={statusBadgeId(cat.status)} />
                          </span>
                        </div>
                        <p className="primo-cat-refusal">
                          <FormattedMessage id="onboarding.excluded" />
                        </p>
                      </div>
                    );
                  }

                  return (
                    <button
                      key={cat.slug}
                      type="button"
                      className={`primo-cat-option${isSelected ? ' primo-cat-option--selected' : ''}`}
                      data-testid={`category-option-${cat.slug}`}
                      aria-pressed={isSelected}
                      onClick={() => onSelect(cat)}
                    >
                      <div className="primo-cat-option-top">
                        <span
                          className="primo-cat-swatch"
                          style={{ backgroundColor: cat.accent_color }}
                          aria-hidden="true"
                        />
                        <span className="primo-cat-name">{label}</span>
                      </div>
                      <span className={statusBadgeClass(cat.status)}>
                        <span aria-hidden="true">{statusIcon(cat.status)}</span>{' '}
                        <FormattedMessage id={statusBadgeId(cat.status)} />
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
