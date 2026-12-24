import { FormattedMessage } from 'react-intl';
import { formatBrusselsDate } from '@/lib/datetime';
import type { SupportedLocale } from '@/i18n/messages';
import type { ModulePostRow } from '@/lib/venueModules';

export interface WeekDealsStripProps {
  deals: readonly ModulePostRow[];
  locale: SupportedLocale;
  onSelectDeal: (postId: string) => void;
}

/**
 * Horizontal "Deze week" strip on /v/:slug (P22 §4).
 * Strictly renders ONLY when >= 2 active Acties exist; returns null otherwise.
 * Expects deals pre-sorted by earliest end timestamp ascending.
 */
export function WeekDealsStrip({ deals, locale, onSelectDeal }: WeekDealsStripProps) {
  if (deals.length < 2) {
    return null;
  }

  return (
    <section className="primo-week-deals" data-testid="hub-week-deals">
      <div className="primo-week-deals-head">
        <h2 className="primo-hub-section-title" style={{ margin: 0 }}>
          <FormattedMessage id="weekDeals.title" />
        </h2>
        <span className="primo-week-deals-count">{deals.length}</span>
      </div>
      <div className="primo-week-deals-strip" role="list">
        {deals.map((deal) => {
          const endRaw = deal.ends_at ?? deal.valid_until ?? null;
          return (
            <button
              key={deal.id}
              type="button"
              role="listitem"
              className="primo-week-deal-card"
              data-testid="hub-week-deal-card"
              data-post-id={deal.id}
              onClick={() => onSelectDeal(deal.id)}
            >
              {deal.image_url && (
                <img
                  src={deal.image_url}
                  alt={deal.title}
                  className="primo-week-deal-img"
                  loading="lazy"
                />
              )}
              <div className="primo-week-deal-body">
                {endRaw && (
                  <span className="primo-week-deal-until">
                    <FormattedMessage
                      id="weekDeals.untilDate"
                      values={{ date: formatBrusselsDate(endRaw, locale) }}
                    />
                  </span>
                )}
                <strong className="primo-week-deal-title">{deal.title}</strong>
                {deal.body && <p className="primo-week-deal-desc">{deal.body}</p>}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
