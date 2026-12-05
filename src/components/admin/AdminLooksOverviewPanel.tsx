import { useMemo, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useLocale } from '@/i18n/LocaleProvider';
import { filterCategories, resolveCategoryName, type CategoryRow } from '@/lib/categories';
import { ALL_LOOKS } from '@/lib/looks';
import { buildCategoryPreviewData } from '@/lib/categoryPreview';
import { CategoryHubPreview } from '@/components/looks/CategoryHubPreview';

export interface AdminLooksOverviewPanelProps {
  categories: CategoryRow[];
}

/**
 * Admin "Looks overzicht" grid (PRIMO_SPEC.md §14.5, prompts/05_looks.md Step E):
 * Visual review grid of every non-excluded category preview with Look filter & WCAG health badges.
 */
export function AdminLooksOverviewPanel({ categories }: AdminLooksOverviewPanelProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const [search, setSearch] = useState('');
  const [lookFilter, setLookFilter] = useState<string>('all');
  const [pageSize, setPageSize] = useState<number>(24);

  const fallbackYourVenue = intl.formatMessage({ id: 'common.yourVenue' });

  const nonExcluded = useMemo(
    () => categories.filter((c) => c.status !== 'excluded'),
    [categories],
  );

  const filtered = useMemo(() => {
    const bySearch = filterCategories(nonExcluded, search);
    if (lookFilter === 'all') return bySearch;
    return bySearch.filter((c) => c.look_slug.toLowerCase() === lookFilter);
  }, [nonExcluded, search, lookFilter]);

  const visible = filtered.slice(0, pageSize);

  return (
    <div className="primo-stack" data-testid="admin-looks-panel">
      <div className="primo-grid-2">
        <div className="primo-field">
          <label className="primo-label" htmlFor="admin-looks-search">
            <FormattedMessage id="common.search" />
          </label>
          <input
            id="admin-looks-search"
            type="search"
            className="primo-input"
            value={search}
            onChange={(ev) => setSearch(ev.target.value)}
            placeholder={intl.formatMessage({ id: 'admin.filterPlaceholder' })}
          />
        </div>

        <div className="primo-field">
          <label className="primo-label" htmlFor="admin-looks-filter">
            <FormattedMessage id="looks.adminFilterLook" />
          </label>
          <select
            id="admin-looks-filter"
            className="primo-select"
            value={lookFilter}
            onChange={(ev) => setLookFilter(ev.target.value)}
          >
            <option value="all">{intl.formatMessage({ id: 'sectors.allStatuses' })}</option>
            {ALL_LOOKS.map((l) => (
              <option key={l.slug} value={l.slug}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>
        <FormattedMessage id="looks.adminTotalPreviews" values={{ count: filtered.length }} />
      </p>

      <div className="primo-admin-looks-grid" data-testid="admin-looks-grid">
        {visible.map((cat) => {
          const preview = buildCategoryPreviewData(cat, locale, fallbackYourVenue);
          return (
            <article
              key={cat.id}
              className="primo-list-item primo-stack"
              style={{ gap: 10 }}
              data-testid={`admin-look-preview-${cat.slug}`}
            >
              <div className="primo-row" style={{ justifyContent: 'space-between', gap: 6 }}>
                <strong style={{ fontSize: 14 }}>{resolveCategoryName(cat, locale)}</strong>
                <div className="primo-row" style={{ gap: 4 }}>
                  <span className="primo-badge">{preview.look.name}</span>
                  <span
                    className={
                      preview.contrast.pass
                        ? 'primo-badge primo-badge--ok'
                        : 'primo-badge primo-badge--err'
                    }
                  >
                    <FormattedMessage id="looks.adminContrastPass" />
                  </span>
                </div>
              </div>
              <CategoryHubPreview category={cat} loadFonts={false} />
            </article>
          );
        })}
      </div>

      {visible.length < filtered.length && (
        <div className="primo-row" style={{ justifyContent: 'center' }}>
          <button
            type="button"
            className="primo-btn primo-btn-secondary"
            data-testid="admin-looks-show-more"
            onClick={() => setPageSize((n) => n + 40)}
          >
            <FormattedMessage id="common.seeAll" /> ({visible.length}/{filtered.length})
          </button>
        </div>
      )}
    </div>
  );
}
