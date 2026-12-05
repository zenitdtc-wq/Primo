import { FormattedMessage } from 'react-intl';
import type { PortfolioItemRow } from '@/lib/bookingCore';

interface PortfolioGalleryProps {
  items: PortfolioItemRow[];
}

export function PortfolioGallery({ items }: PortfolioGalleryProps) {
  const visible = items.filter((i) => i.active);
  if (visible.length === 0) return null;

  return (
    <section className="primo-card">
      <div className="primo-card-ribbon">
        <FormattedMessage id="afspraak.portfolioTitle" />
      </div>
      <div className="primo-portfolio-grid">
        {visible.map((item) => (
          <article key={item.id} className="primo-list-item primo-stack" style={{ gap: 8 }}>
            <div className="primo-row" style={{ justifyContent: 'space-between' }}>
              {item.title && <strong>{item.title}</strong>}
              {item.is_sample && (
                <span className="primo-badge">
                  <FormattedMessage id="mvp.demoBadge" />
                </span>
              )}
            </div>

            {item.before_image_url ? (
              <div className="primo-before-after">
                <div className="primo-photo-frame primo-gloss" style={{ padding: 0 }}>
                  <img src={item.before_image_url} alt={item.title || 'Voor'} loading="lazy" />
                  <span className="primo-photo-label">
                    <FormattedMessage id="afspraak.beforeLabel" />
                  </span>
                </div>
                <div className="primo-photo-frame primo-gloss" style={{ padding: 0 }}>
                  <img src={item.after_image_url} alt={item.title || 'Na'} loading="lazy" />
                  <span className="primo-photo-label">
                    <FormattedMessage id="afspraak.afterLabel" />
                  </span>
                </div>
              </div>
            ) : (
              <div className="primo-photo-frame primo-gloss" style={{ padding: 0 }}>
                <img src={item.after_image_url} alt={item.title || 'Portfolio'} loading="lazy" />
              </div>
            )}

            {item.caption && <p style={{ margin: 0, fontSize: 13 }}>{item.caption}</p>}
          </article>
        ))}
      </div>
    </section>
  );
}
