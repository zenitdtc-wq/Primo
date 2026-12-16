import type { ReactNode } from 'react';
import { FormattedMessage } from 'react-intl';
import { useLook } from '@/components/looks/LookProvider';
import { LookCoverMotif } from '@/components/looks/LookCoverMotif';

export interface HubPrimeurSummary {
  kicker: string;
  title: string;
  meta: string;
  progressPct?: number | null;
  ctaLabel?: string;
  onCtaClick?: () => void;
}

export interface HubListRow {
  id: string;
  name: string;
  subtitle?: string;
  price?: string;
}

export interface HubInfoPart {
  label: string;
  value: string;
}

export interface LookHubRendererProps {
  venueName: string;
  categoryLabel: string;
  tagline: string;
  coverUrl?: string | null;
  focalX?: number;
  focalY?: number;
  isDemo?: boolean;
  /** Header bar slot (renders inside [data-testid="header"]) */
  headerLeft?: ReactNode;
  headerRight?: ReactNode;
  hideHeader?: boolean;
  pageView?: 'now' | 'about';
  primaryCtaLabel: string;
  secondaryCtaLabel?: string;
  onPrimaryCta?: () => void;
  onSecondaryCta?: () => void;
  primeur?: HubPrimeurSummary | null;
  listTitle?: string;
  listRows?: HubListRow[];
  infoParts?: HubInfoPart[];
  /** About view data (§14.1b / TH7) */
  about?: {
    since?: string;
    address?: string;
    openToday?: string;
    story?: string;
    ownerName?: string;
    ownerRole?: string;
  };
  /** Interactive hub children (booking flow, menu/order, stamp card, posts, banners) */
  children?: ReactNode;
  footerExtra?: ReactNode;
}

/**
 * Shared Look-driven hub renderer (PRIMO_SPEC.md §14.3).
 * Uses ONLY --p-* custom properties set by LookProvider.
 *
 * Section order (§14.3):
 *   cover -> (starter badge) -> category label -> name -> tagline
 *   -> primary + secondary CTA -> primeur card (hidden on Sereen/sober)
 *   -> main list / interactive sections -> info line -> "via Primo"
 */
export function LookHubRenderer({
  venueName,
  categoryLabel,
  tagline,
  coverUrl,
  focalX = 0.5,
  focalY = 0.5,
  isDemo = false,
  headerLeft,
  headerRight,
  hideHeader = false,
  pageView = 'now',
  primaryCtaLabel,
  secondaryCtaLabel,
  onPrimaryCta,
  onSecondaryCta,
  primeur,
  listTitle,
  listRows = [],
  infoParts = [],
  about,
  children,
  footerExtra,
}: LookHubRendererProps) {
  const { look, showPrimeurs, showStarterBadge } = useLook();
  const ownerInitial = (about?.ownerName?.trim()[0] ?? venueName.trim()[0] ?? 'P').toUpperCase();

  return (
    <div className="primo-hub-column">
      {!hideHeader && (
        <header className="primo-hub-header" data-testid="header">
          <div className="primo-hub-header-left">
            <span className="primo-hub-header-badge" aria-hidden="true">
              {venueName
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((w) => w[0]?.toUpperCase() ?? '')
                .join('') || 'P'}
            </span>
            <div className="primo-hub-header-status" data-testid="header-status">
              {headerLeft ?? venueName}
            </div>
          </div>
          {headerRight && <div className="primo-hub-header-actions">{headerRight}</div>}
        </header>
      )}

      <LookCoverMotif
        look={look}
        venueName={venueName}
        coverUrl={coverUrl}
        focalX={focalX}
        focalY={focalY}
      />

      <main className="primo-hub-body" data-testid="page-now">
        <div className="primo-hub-identity">
          {showStarterBadge && (
            <span className="primo-hub-starter-badge" data-testid="hub-starter-badge">
              <FormattedMessage id="starter.badge" />
            </span>
          )}
          {isDemo && (
            <span className="primo-sticker" data-testid="hub-demo-badge">
              <FormattedMessage id="mvp.demoBadge" />
            </span>
          )}
          {categoryLabel && (
            <div className="primo-hub-category" data-testid="hub-category-label">
              {categoryLabel}
            </div>
          )}
          <h1 className="primo-hub-title" data-testid="hub-name">
            {venueName}
          </h1>
          {tagline && (
            <p className="primo-hub-tagline" data-testid="hub-tagline">
              {tagline}
            </p>
          )}
        </div>

        <div className="primo-hub-ctas">
          <button
            type="button"
            className="primo-hub-btn primo-hub-btn--primary"
            data-testid="hub-cta-primary"
            data-edge-candidate="true"
            data-glare-target="true"
            onClick={onPrimaryCta}
          >
            {primaryCtaLabel}
          </button>
          {secondaryCtaLabel && (
            <button
              type="button"
              className="primo-hub-btn primo-hub-btn--secondary"
              data-testid="hub-cta-secondary"
              onClick={onSecondaryCta}
            >
              {secondaryCtaLabel}
            </button>
          )}
        </div>

        {pageView === 'about' && (
          <section
            className="primo-hub-card primo-stack"
            data-testid="page-about"
            data-edge-candidate="true"
          >
            <h2 className="primo-hub-section-title">
              <FormattedMessage id="looks.aboutWelcome" values={{ name: venueName }} />
            </h2>
            {tagline && <blockquote className="primo-about-quote">{tagline}</blockquote>}

            <div className="primo-about-facts">
              <div className="primo-about-fact">
                <span className="primo-about-fact-label">
                  <FormattedMessage id="looks.since" />
                </span>
                <span className="primo-about-fact-val">{about?.since || '—'}</span>
              </div>
              <div className="primo-about-fact">
                <span className="primo-about-fact-label">
                  <FormattedMessage id="hub.contact" />
                </span>
                <span className="primo-about-fact-val">{about?.address || '—'}</span>
              </div>
              <div className="primo-about-fact">
                <span className="primo-about-fact-label">
                  <FormattedMessage id="looks.openToday" />
                </span>
                <span className="primo-about-fact-val">{about?.openToday || '—'}</span>
              </div>
            </div>

            {about?.story && (
              <div className="primo-stack" style={{ gap: 4 }}>
                <h3 className="primo-hub-section-title" style={{ margin: 0 }}>
                  <FormattedMessage id="hub.tabAbout" />
                </h3>
                <p style={{ margin: 0 }}>{about.story}</p>
              </div>
            )}

            <div className="primo-row" style={{ alignItems: 'center', gap: 12 }}>
              <span className="primo-monogram" aria-hidden="true">
                {ownerInitial}
              </span>
              <div className="primo-stack" style={{ gap: 2 }}>
                <strong>
                  <FormattedMessage id="looks.aboutMeTitle" />
                  {about?.ownerName ? ` · ${about.ownerName}` : ''}
                </strong>
                {about?.ownerRole && (
                  <span style={{ fontSize: 13, color: 'var(--p-muted)' }}>{about.ownerRole}</span>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Primeur / Featured card — NEVER rendered on Sereen or sober categories (§14.3) */}
        {showPrimeurs && primeur && (
          <section
            className="primo-hub-card primo-hub-card--aligned"
            data-testid="hub-primeur-card"
            data-edge-candidate="true"
            data-glare-target="true"
          >
            <div className="primo-hub-kicker">{primeur.kicker}</div>
            <div className="primo-hub-section-title" style={{ margin: 0 }}>
              {primeur.title}
            </div>
            <div style={{ fontSize: 13, color: 'var(--p-muted)' }}>{primeur.meta}</div>
            {typeof primeur.progressPct === 'number' && (
              <div className="primo-hub-progress" aria-hidden="true">
                <span style={{ width: `${Math.min(100, Math.max(0, primeur.progressPct))}%` }} />
              </div>
            )}
            {primeur.ctaLabel && (
              <button
                type="button"
                className="primo-hub-btn primo-hub-btn--outline-accent"
                onClick={primeur.onCtaClick}
              >
                {primeur.ctaLabel}
              </button>
            )}
          </section>
        )}

        {/* Main summary list (§14.3) */}
        {listRows.length > 0 && (
          <section className="primo-hub-rows" data-testid="hub-main-list">
            {listTitle && <h2 className="primo-hub-section-title">{listTitle}</h2>}
            {listRows.map((row) => (
              <div key={row.id} className="primo-hub-row">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left' }}>
                  <div className="primo-hub-row-name">{row.name}</div>
                  {row.subtitle && <div className="primo-hub-row-sub">{row.subtitle}</div>}
                </div>
                {row.price && <div className="primo-hub-row-price">{row.price}</div>}
              </div>
            ))}
          </section>
        )}

        {/* Interactive hub panels (Booking, Horeca Order, Portfolio, Stamp Card, Posts) */}
        {children}

        {/* One concise info line (§14.3) */}
        {infoParts.length > 0 && (
          <div className="primo-hub-info-line" data-testid="hub-info-line">
            {infoParts.map((part, idx) => (
              <span key={`${part.label}-${idx}`}>
                {idx > 0 && (
                  <span className="primo-hub-info-sep" aria-hidden="true">
                    |
                  </span>
                )}
                <span className="primo-hub-info-label">{part.label}:</span>{' '}
                <strong style={{ fontWeight: 600 }}>{part.value}</strong>
              </span>
            ))}
          </div>
        )}

        <footer className="primo-hub-footer">
          <span>
            <FormattedMessage id="common.poweredBy" />
          </span>
          {footerExtra}
        </footer>
      </main>
    </div>
  );
}
