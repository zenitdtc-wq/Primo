import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { useLocale } from '@/i18n/LocaleProvider';
import {
  normalizeSearch,
  searchPublishedVenues,
  type VenueSearchResult,
} from '@/lib/categories';

export interface VenueSearchBoxProps {
  /** Optional local fallback venues used when offline (isSupabaseConfigured = false). */
  fallbackVenues?: VenueSearchResult[];
  /** Optional custom heading level or hide heading if parent renders it. */
  hideTitle?: boolean;
  /** Debounce delay in milliseconds (default 250ms). */
  debounceMs?: number;
}

const EMPTY_FALLBACK_VENUES: VenueSearchResult[] = [];

/**
 * Reusable "Zoek een zaak" search box (published venues only, name + town,
 * case/accent-insensitive, min 2 chars, max 20 results, debounced).
 */
export function VenueSearchBox({
  fallbackVenues = EMPTY_FALLBACK_VENUES,
  hideTitle = false,
  debounceMs = 250,
}: VenueSearchBoxProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<VenueSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const reqSeqRef = useRef(0);

  const trimmed = query.trim();

  useEffect(() => {
    const seq = ++reqSeqRef.current;

    if (trimmed.length < 2) {
      setResults((prev) => (prev.length === 0 ? prev : []));
      setSearching(false);
      setHasSearched(false);
      return;
    }

    setSearching(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        const rpcRows = await searchPublishedVenues({ query: trimmed, limit: 20 });
        if (seq !== reqSeqRef.current) return;

        if (rpcRows !== null) {
          setResults(rpcRows);
        } else {
          const norm = normalizeSearch(trimmed);
          const filtered = fallbackVenues
            .filter((v) => {
              const hay = normalizeSearch(`${v.name} ${v.city ?? ''}`);
              return hay.includes(norm);
            })
            .slice(0, 20);
          setResults(filtered);
        }
        setSearching(false);
        setHasSearched(true);
      })();
    }, debounceMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [trimmed, debounceMs, fallbackVenues]);

  return (
    <div className="primo-venue-search primo-stack" data-testid="venue-search-box">
      {!hideTitle && (
        <h3 className="primo-heading" style={{ fontSize: 17, margin: 0 }}>
          <FormattedMessage id="search.title" />
        </h3>
      )}

      <label className="primo-field" style={{ margin: 0 }}>
        <span className="primo-sr-only">
          <FormattedMessage id="search.title" />
        </span>
        <input
          type="search"
          className="primo-input"
          data-testid="venue-search-input"
          value={query}
          onChange={(ev) => setQuery(ev.target.value)}
          placeholder={intl.formatMessage({ id: 'search.placeholder' })}
          autoComplete="off"
        />
      </label>

      {trimmed.length === 1 && (
        <p className="primo-venue-search-hint" role="status">
          <FormattedMessage id="search.minChars" />
        </p>
      )}

      {searching && (
        <p className="primo-venue-search-hint" role="status">
          <FormattedMessage id="search.loading" />
        </p>
      )}

      {!searching && hasSearched && results.length === 0 && (
        <div className="primo-venue-search-empty" role="status" data-testid="venue-search-empty">
          <FormattedMessage id="search.empty" />
        </div>
      )}

      {!searching && results.length > 0 && (
        <div className="primo-venue-search-grid">
          {results.map((v) => {
            const catLabel =
              locale === 'en' && v.category_name_en?.trim()
                ? v.category_name_en
                : v.category_name_nl ?? '';
            return (
              <article
                key={v.slug}
                className="primo-venue-search-card"
                data-testid={`venue-search-card-${v.slug}`}
                style={{ borderLeftColor: v.accent_color || '#E07A5F' }}
              >
                <div className="primo-venue-search-card-body">
                  <div className="primo-venue-search-card-head">
                    <span
                      className="primo-cat-swatch"
                      style={{ backgroundColor: v.accent_color || '#E07A5F' }}
                      aria-hidden="true"
                    />
                    <strong className="primo-venue-search-card-name">{v.name}</strong>
                    {v.is_demo && (
                      <span className="primo-badge">
                        <FormattedMessage id="mvp.demoBadge" />
                      </span>
                    )}
                  </div>
                  {(catLabel || v.city) && (
                    <div className="primo-venue-search-card-meta">
                      {catLabel && <span>{catLabel}</span>}
                      {catLabel && v.city && <span aria-hidden="true">·</span>}
                      {v.city && <span>{v.city}</span>}
                    </div>
                  )}
                </div>
                <Link
                  to={`/v/${v.slug}`}
                  className="primo-btn primo-btn-primary primo-venue-search-open"
                  data-testid={`venue-search-open-${v.slug}`}
                >
                  <FormattedMessage id="search.viewVenue" />
                </Link>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
