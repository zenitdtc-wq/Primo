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
  imageUrl?: string | null;
  focalX?: number;
  focalY?: number;
}

export interface HubInfoPart {
  label: string;
  value: string;
}

export interface LookHubRendererProps {
  venueName: string;
  categoryLabel: string;
  tagline: string;
  logoUrl?: string | null;
  coverUrl?: string | null;
  focalX?: number;
  focalY?: number;
  isDemo?: boolean;
  /** Header status line (2nd line under venue name inside [data-testid="header-status"]) */
  headerLeft?: ReactNode;
  headerRight?: ReactNode;
  /** Dedicated Over ons / Nu tab bar rendered directly below the header (demo .pswitch) */
  tabsSlot?: ReactNode;
  /** Persistent action rendered directly inside the venue hero identity header (e.g. Follow button) */
  headerActionSlot?: ReactNode;
  hideHeader?: boolean;
  pageView?: 'now' | 'about';
  primaryCtaLabel: string;
  secondaryCtaLabel?: string;
  onPrimaryCta?: () => void;
  onSecondaryCta?: () => void;
  primeur?: HubPrimeurSummary | null;
  listTitle?: string;
  listRows?: HubListRow[];
  onListRowClick?: (row: HubListRow) => void;
  infoParts?: HubInfoPart[];
  /** Custom About view (when provided, replaces the default compact About card on pageView="about") */
  customAbout?: ReactNode;
  /** Fallback About view data (§14.1b / TH7) */
  about?: {
    since?: string;
    address?: string;
    openToday?: string;
    story?: string;
    ownerName?: string;
    ownerRole?: string;
  };
  /** Interactive hub children rendered on the Nu view */
  children?: ReactNode;
  footerExtra?: ReactNode;
}

/**
 * Shared Look-driven hub renderer (PRIMO_SPEC.md §14.3 + P07b demo layout).
 * Uses ONLY --p-* custom properties set by LookProvider.
 */
export function LookHubRenderer({
  venueName,
  categoryLabel,
  tagline,
  logoUrl,
  coverUrl,
  focalX = 0.5,
  focalY = 0.5,
  isDemo = false,
  headerLeft,
  headerRight,
  tabsSlot,
  headerActionSlot,
  hideHeader = false,
  pageView = 'now',
  primaryCtaLabel,
  secondaryCtaLabel,
  onPrimaryCta,
  onSecondaryCta,
  primeur,
  listTitle,
  listRows = [],
  onListRowClick,
  infoParts = [],
  customAbout,
  about,
  children,
  footerExtra,
}: LookHubRendererProps) {
  const { look, showPrimeurs, showStarterBadge } = useLook();
  const ownerInitial = (about?.ownerName?.trim()[0] ?? venueName.trim()[0] ?? 'P').toUpperCase();
  const initials =
    venueName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('') || 'P';

  return (
    <div className="primo-hub-column">
      {!hideHeader && (
        <header className="primo-hub-header" data-testid="header">
          <div className="primo-hub-header-left">
            <span className="primo-hub-header-badge" aria-hidden="true">
              {logoUrl ? (
                <img src={logoUrl} alt="" className="primo-hub-header-badge-img" />
              ) : (
                initials
              )}
            </span>
            <div className="primo-hub-header-vn" data-testid="header-status">
              <strong className="primo-hub-header-name">{venueName}</strong>
              {headerLeft && <small className="primo-hub-header-status">{headerLeft}</small>}
            </div>
          </div>
          {headerRight && <div className="primo-hub-header-actions">{headerRight}</div>}
        </header>
      )}

      {tabsSlot && <div className="primo-hub-pswitch">{tabsSlot}</div>}

      {!(pageView === 'about' && customAbout) && (
        <LookCoverMotif
          look={look}
          venueName={venueName}
          coverUrl={coverUrl}
          focalX={focalX}
          focalY={focalY}
        />
      )}

      <main
        className="primo-hub-body"
        data-testid={pageView === 'now' ? 'page-now' : undefined}
      >
        {!(pageView === 'about' && customAbout) && (
          <>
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
              {headerActionSlot && (
                <div className="primo-hub-header-action-row">{headerActionSlot}</div>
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
          </>
        )}

        {pageView === 'about' ? (
          customAbout ?? (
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
          )
        ) : (
          <>
            {/* Interactive Nu panels (Bento tiles + Crowd gauge, Spotlight Reel, Loyalty Card) */}
            {children}

            {/* Fallback Primeur card (used by /v/sample-* & CategoryHubPreview) */}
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
                {listRows.map((row) =>
                  onListRowClick ? (
                    <button
                      key={row.id}
                      type="button"
                      className="primo-hub-row"
                      style={{
                        width: '100%',
                        background: 'transparent',
                        borderLeft: 0,
                        borderRight: 0,
                        borderBottom: 0,
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                      }}
                      onClick={() => onListRowClick(row)}
                    >
                      <div className="primo-hub-row-lead">
                        {row.imageUrl && (
                          <img
                            src={row.imageUrl}
                            alt=""
                            className="primo-hub-row-thumb"
                            style={{
                              objectPosition: `${Math.round((row.focalX ?? 0.5) * 100)}% ${Math.round((row.focalY ?? 0.5) * 100)}%`,
                            }}
                            loading="lazy"
                          />
                        )}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left' }}>
                          <div className="primo-hub-row-name">{row.name}</div>
                          {row.subtitle && <div className="primo-hub-row-sub">{row.subtitle}</div>}
                        </div>
                      </div>
                      {row.price && <div className="primo-hub-row-price">{row.price}</div>}
                    </button>
                  ) : (
                    <div key={row.id} className="primo-hub-row">
                      <div className="primo-hub-row-lead">
                        {row.imageUrl && (
                          <img
                            src={row.imageUrl}
                            alt=""
                            className="primo-hub-row-thumb"
                            style={{
                              objectPosition: `${Math.round((row.focalX ?? 0.5) * 100)}% ${Math.round((row.focalY ?? 0.5) * 100)}%`,
                            }}
                            loading="lazy"
                          />
                        )}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left' }}>
                          <div className="primo-hub-row-name">{row.name}</div>
                          {row.subtitle && <div className="primo-hub-row-sub">{row.subtitle}</div>}
                        </div>
                      </div>
                      {row.price && <div className="primo-hub-row-price">{row.price}</div>}
                    </div>
                  ),
                )}
              </section>
            )}
          </>
        )}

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
