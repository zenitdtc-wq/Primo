import { useRef, useState, type ReactNode } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useLook } from '@/components/looks/LookProvider';
import { LookCoverMotif } from '@/components/looks/LookCoverMotif';
import { DemoShardsSvg } from '@/components/hub/DemoShardsSvg';
import { HostAboutCard } from '@/components/hub/HostAboutCard';
import { CounterShelf } from '@/components/hub/CounterShelf';
import { resolveVisibleHostFeature, type VenueHostProfile } from '@/lib/hostProfile';
import type { HubListRow } from '@/components/looks/LookHubRenderer';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsDate } from '@/lib/datetime';
import type { ResolvedClosureOccurrence, WeeklyHourDisplay } from '@/lib/openingHoursStatus';
import type { PortfolioItemRow } from '@/lib/bookingCore';
import { PortfolioGallery } from '@/components/afspraak/PortfolioGallery';
import {
  getFeatureMessageId,
  isGalleryPhotoDisplayable,
  parseSinceFact,
  sanitizeVenueFeatureKeys,
  type VenueGalleryPhotoRow,
} from '@/lib/venueAbout';

export interface VenueAboutTabProps {
  venueName: string;
  categoryLabel: string;
  categorySlug?: string | null;
  businessType?: string | null;
  tagline: string;
  bannerSticker?: string | null;
  coverUrl?: string | null;
  focalX?: number;
  focalY?: number;
  isDemo?: boolean;
  headerActionSlot?: ReactNode;
  primaryCtaLabel?: string;
  secondaryCtaLabel?: string;
  onPrimaryCta?: () => void;
  onSecondaryCta?: () => void;
  host?: VenueHostProfile | null;
  features?: readonly string[] | null;
  galleryPhotos?: readonly VenueGalleryPhotoRow[];
  address: string;
  city: string;
  showAddress: boolean;
  phone: string | null;
  whatsapp: string | null;
  todayStatusLabel: string;
  weeklyHours: WeeklyHourDisplay[];
  activeClosure?: ResolvedClosureOccurrence | null;
  upcomingClosures?: ResolvedClosureOccurrence[];
  exceptionalHoursText?: string | null;
  offeringTitle?: string;
  offeringRows: HubListRow[];
  onSelectOffering?: () => void;
  onAskVenue?: (query: string) => void;
  showPortfolio?: boolean;
  portfolioItems?: PortfolioItemRow[];
  safeHomeUrl?: string;
}

/**
 * Full "Over ons" tab matching public/demo/index.html `about()` + `introBlock()` + `hostAbout()` + `.tb .shelf`.
 * Section order:
 *   1. Title banner + optional sticker burst + optional tagline (+ Follow)
 *   2. Intro ("Welkom bij …" + host greeting quote + facts strip + sector CTA row)
 *   3. Story card (reusing `host.why` — one source per text, omitted if empty)
 *   4. Host "Over mij" card (`HostAboutCard` with `omitWhy` + P07d2 Pop Art 4-vak)
 *   5. Photo gallery (all sectors, horizontal swipe snap, omitted if empty)
 *   6. Feature chips (validated i18n keys, omitted if empty)
 *   7. "En nog veel meer" searchable offerings + "Vraag het aan de zaak" (omitted if empty)
 *   8. Praktisch (full week hours with today highlighted, FIX1 closures/custom hours, contact)
 *   9. CounterShelf (Speels/Cartoon Look ONLY)
 */
export function VenueAboutTab({
  venueName,
  categoryLabel,
  categorySlug = null,
  businessType = null,
  tagline,
  bannerSticker = null,
  coverUrl = null,
  focalX = 0.5,
  focalY = 0.5,
  isDemo = false,
  headerActionSlot,
  primaryCtaLabel,
  secondaryCtaLabel,
  onPrimaryCta,
  onSecondaryCta,
  host,
  features = [],
  galleryPhotos = [],
  address,
  city,
  showAddress,
  phone,
  whatsapp,
  todayStatusLabel,
  weeklyHours,
  activeClosure = null,
  upcomingClosures = [],
  exceptionalHoursText = null,
  offeringRows,
  onSelectOffering,
  onAskVenue,
  showPortfolio = false,
  portfolioItems = [],
  safeHomeUrl,
}: VenueAboutTabProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const { look, showStarterBadge } = useLook();
  const isCartoon = look.slug === 'cartoon';
  const [query, setQuery] = useState('');
  const [highlightContact, setHighlightContact] = useState(false);
  const practicalRef = useRef<HTMLElement | null>(null);

  const fmtDate = (ymd: string) => {
    const dt = new Date(`${ymd}T12:00:00Z`);
    return Number.isNaN(dt.getTime()) ? ymd : formatBrusselsDate(dt, locale);
  };

  const cleanSticker = (bannerSticker ?? '').trim();
  const cleanTagline = tagline.trim();
  const hostHello = (host?.hello ?? '').trim();
  const hostName = (host?.name ?? '').trim();
  const storyText = (host?.why ?? '').trim();
  const sinceFact = parseSinceFact(cleanSticker, host?.since);

  const streetLine = showAddress && address.trim() ? address.split(',')[0]!.trim() : '';
  const displayAddress = streetLine || city.trim();
  const mapsUrl =
    showAddress && address.trim()
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address.trim())}`
      : null;

  const validFeatures = sanitizeVenueFeatureKeys(features);
  const visibleGallery = galleryPhotos.filter(isGalleryPhotoDisplayable);
  const featuredImage = resolveVisibleHostFeature(host);

  const trimmedQuery = query.trim().toLowerCase();
  const filteredRows = trimmedQuery
    ? offeringRows.filter(
        (r) =>
          r.name.toLowerCase().includes(trimmedQuery) ||
          (r.subtitle ?? '').toLowerCase().includes(trimmedQuery),
      )
    : offeringRows;

  const factCount = (sinceFact ? 1 : 0) + (displayAddress ? 1 : 0) + 1;

  const handleAskVenue = () => {
    if (onAskVenue) {
      onAskVenue(query.trim());
      return;
    }
    setHighlightContact(true);
    practicalRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => setHighlightContact(false), 2600);
  };

  return (
    <div className="primo-stack primo-about-root" data-testid="page-about">
      {/* 1. Title banner (.hero in demo): 4:3 framed cover + display venue name + sticker burst + tagline */}
      <div className="primo-about-hero-wrap" data-testid="about-hero-banner">
        <div className="primo-about-hero" data-edge-candidate="true">
          <div className="primo-about-hero-media">
            <LookCoverMotif
              look={look}
              venueName={venueName}
              coverUrl={coverUrl}
              focalX={focalX}
              focalY={focalY}
            />
          </div>
          <h1 className="primo-about-hero-title" data-testid="hub-name">
            {venueName}
          </h1>
          {cleanSticker && (
            <span
              className="primo-about-sticker-burst"
              data-testid="about-sticker-burst"
            >
              {cleanSticker}
            </span>
          )}
        </div>

        {(showStarterBadge || isDemo || categoryLabel) && (
          <div className="primo-about-badges">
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
              <span className="primo-hub-category" data-testid="hub-category-label">
                {categoryLabel}
              </span>
            )}
          </div>
        )}

        {cleanTagline && (
          <p className="primo-about-tagline" data-testid="hub-tagline">
            {cleanTagline}
          </p>
        )}

        {headerActionSlot && (
          <div className="primo-hub-header-action-row">{headerActionSlot}</div>
        )}
      </div>

      {/* 2. Intro block (introBlock() in demo): Welkom bij + host greeting quote + facts strip + CTA row */}
      <section className="primo-about-intro" data-testid="about-intro">
        <h2 className="primo-about-intro-title">
          <FormattedMessage id="looks.aboutWelcome" values={{ name: venueName }} />
        </h2>

        {hostHello && (
          <p className="primo-about-intro-quote" data-testid="about-host-quote">
            <em>“{hostHello}”</em>
            {hostName ? ` · ${hostName}` : ''}
          </p>
        )}

        <div
          className="primo-about-facts"
          data-testid="about-facts"
          data-cols={factCount}
        >
          {sinceFact && (
            <div className="primo-about-fact">
              <span className="primo-about-fact-val">{sinceFact.value}</span>
              {sinceFact.showSinceLabel && (
                <span className="primo-about-fact-label">
                  <FormattedMessage id="looks.since" />
                </span>
              )}
            </div>
          )}

          {displayAddress &&
            (mapsUrl ? (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="primo-about-fact primo-about-fact--link"
              >
                <span className="primo-about-fact-val">{displayAddress}</span>
                <span className="primo-about-fact-label">
                  <FormattedMessage id="about.addressRoute" />
                </span>
              </a>
            ) : (
              <div className="primo-about-fact">
                <span className="primo-about-fact-val">{displayAddress}</span>
                <span className="primo-about-fact-label">
                  <FormattedMessage id="hub.contact" />
                </span>
              </div>
            ))}

          <div className="primo-about-fact">
            <span className="primo-about-fact-val">{todayStatusLabel}</span>
            <span className="primo-about-fact-label">
              <FormattedMessage id="about.todayLabel" />
            </span>
          </div>
        </div>

        {primaryCtaLabel && onPrimaryCta && (
          <div className="primo-hub-ctas primo-about-intro-cta">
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
            {secondaryCtaLabel && onSecondaryCta && (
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
        )}
      </section>

      {/* 3. Owner's story section (single source: venue_hosts.why — never duplicated in HostAboutCard) */}
      {storyText && (
        <section
          className="primo-demo-card"
          data-testid="about-story-card"
          data-edge-candidate="true"
        >
          <h2 className="primo-demo-lbl">
            <FormattedMessage id="about.storyTitle" />
          </h2>
          <div className="primo-demo-rib" aria-hidden="true">
            <DemoShardsSvg
              fill="var(--p-ribbon-1)"
              width={300}
              height={30}
              variant={isCartoon ? 'cartoon' : 'refined'}
            />
          </div>
          <div className="primo-demo-body">
            <p className="primo-about-story-text" data-testid="host-about-story">
              {storyText}
            </p>
          </div>
        </section>
      )}

      {/* 3b. Featured image card (P07d2: separate image or 4-vak, with legacy fallback) */}
      {featuredImage && (
        <section
          className="primo-demo-card primo-feature-card"
          data-testid="about-feature-card"
          data-edge-candidate="true"
        >
          <div className="primo-demo-rib" aria-hidden="true">
            <DemoShardsSvg
              fill="var(--p-ribbon-host, #e8336d)"
              width={300}
              height={30}
              variant={isCartoon ? 'cartoon' : 'refined'}
            />
          </div>
          <div className="primo-demo-body">
            <figure
              className="primo-host-popart-grid"
              data-testid={
                featuredImage.layout === 'grid' ? 'host-popart-grid' : 'about-feature-figure'
              }
            >
              <img
                src={featuredImage.imageUrl}
                alt={
                  featuredImage.caption ||
                  intl.formatMessage(
                    {
                      id:
                        featuredImage.layout === 'grid' ? 'host.popartGridAlt' : 'host.featureAlt',
                    },
                    { name: hostName || venueName },
                  )
                }
                className="primo-host-popart-grid-img"
                data-testid="about-feature-img"
                loading="lazy"
              />
              {featuredImage.caption && (
                <figcaption className="primo-feature-caption" data-testid="about-feature-caption">
                  {featuredImage.caption}
                </figcaption>
              )}
            </figure>
          </div>
        </section>
      )}

      {/* 4. Host "Over mij" card (avatar, role, since, pick, facts, handwritten note) */}
      <HostAboutCard host={host} venueName={venueName} omitWhy omitFeature />

      {/* 5. Photo gallery for all sectors (horizontal swipe with snap) */}
      {visibleGallery.length > 0 && (
        <section className="primo-demo-card" data-testid="about-gallery-card">
          <h2 className="primo-demo-lbl">
            <FormattedMessage id="about.galleryTitle" />
          </h2>
          <div className="primo-demo-rib" aria-hidden="true">
            <DemoShardsSvg
              fill="var(--p-ribbon-3, #7b2cbf)"
              width={300}
              height={30}
              variant={isCartoon ? 'cartoon' : 'refined'}
            />
          </div>
          <div className="primo-demo-body">
            <div className="primo-about-gallery-strip" role="list">
              {visibleGallery.map((photo) => (
                <figure
                  key={photo.id}
                  className="primo-about-gallery-item"
                  data-testid="about-gallery-item"
                  role="listitem"
                >
                  <img
                    src={photo.image_url}
                    alt={
                      photo.caption.trim() ||
                      intl.formatMessage({ id: 'about.galleryPhotoAlt' }, { name: venueName })
                    }
                    className="primo-about-gallery-img"
                    loading="lazy"
                  />
                  {photo.caption.trim() && (
                    <figcaption className="primo-about-gallery-caption">
                      {photo.caption.trim()}
                    </figcaption>
                  )}
                </figure>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Appointment before/after portfolio gallery when enabled */}
      {showPortfolio && portfolioItems.length > 0 && <PortfolioGallery items={portfolioItems} />}

      {/* 6. Feature chips (validated sector keys via i18n) */}
      {validFeatures.length > 0 && (
        <section className="primo-demo-card" data-testid="about-features-card">
          <h2 className="primo-demo-lbl">
            <FormattedMessage id="about.featuresTitle" />
          </h2>
          <div className="primo-demo-rib" aria-hidden="true">
            <DemoShardsSvg
              fill="var(--p-ribbon-2)"
              width={300}
              height={30}
              variant={isCartoon ? 'cartoon' : 'refined'}
            />
          </div>
          <div className="primo-demo-body">
            <div className="primo-about-chips">
              {validFeatures.map((key) => (
                <span
                  key={key}
                  className="primo-about-chip"
                  data-testid="about-feature-chip"
                >
                  <FormattedMessage id={getFeatureMessageId(key)} />
                </span>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 7. "En nog veel meer" searchable offerings + "Vraag het aan de zaak" */}
      {offeringRows.length > 0 && (
        <section
          className="primo-demo-card primo-demo-card--tinted"
          data-testid="about-more-card"
        >
          <h2 className="primo-demo-lbl">
            <FormattedMessage id="about.moreTitle" />
          </h2>
          <div className="primo-demo-rib" aria-hidden="true">
            <DemoShardsSvg
              fill="var(--p-ribbon-1)"
              width={300}
              height={30}
              variant={isCartoon ? 'cartoon' : 'refined'}
            />
          </div>
          <div className="primo-demo-body">
            <input
              type="search"
              className="primo-input"
              data-testid="about-offering-search"
              value={query}
              onChange={(ev) => setQuery(ev.target.value)}
              placeholder={intl.formatMessage({ id: 'hub.searchOffering' })}
              aria-label={intl.formatMessage({ id: 'hub.searchOffering' })}
            />
            {filteredRows.length === 0 ? (
              <div className="primo-stack" style={{ gap: 8 }}>
                <p style={{ margin: 0, color: 'var(--p-muted)', fontSize: 13.5 }}>
                  <FormattedMessage id="about.notFoundInList" />
                </p>
                <button
                  type="button"
                  className="primo-hub-btn primo-hub-btn--outline-accent"
                  data-testid="about-ask-venue-btn"
                  onClick={handleAskVenue}
                >
                  <FormattedMessage id="about.askVenue" />
                </button>
              </div>
            ) : (
              <div>
                {filteredRows.map((row) => (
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
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <div className="primo-hub-row-name">{row.name}</div>
                        {row.subtitle && <div className="primo-hub-row-sub">{row.subtitle}</div>}
                      </div>
                    </div>
                    {row.price && <div className="primo-hub-row-price">{row.price}</div>}
                  </div>
                ))}
              </div>
            )}
            {onSelectOffering && filteredRows.length > 0 && (
              <button
                type="button"
                className="primo-hub-btn primo-hub-btn--outline-accent"
                onClick={onSelectOffering}
              >
                <FormattedMessage id="common.seeAll" />
              </button>
            )}
            <p className="primo-about-disclaimer">
              <FormattedMessage id="about.offeringDisclaimer" />
            </p>
          </div>
        </section>
      )}

      {/* 8. Praktisch: full weekly opening hours (today highlighted) + FIX1 closures + contact */}
      <section
        ref={practicalRef}
        id="about-practical"
        className={`primo-demo-card${highlightContact ? ' primo-about-practical--highlight' : ''}`}
        data-testid="about-practical-card"
      >
        <h2 className="primo-demo-lbl">
          <FormattedMessage id="hub.practical" />
        </h2>
        <div className="primo-demo-rib" aria-hidden="true">
          <DemoShardsSvg
            fill="var(--p-ribbon-2)"
            width={300}
            height={30}
            variant={isCartoon ? 'cartoon' : 'refined'}
          />
        </div>
        <div className="primo-demo-body">
          {highlightContact && (
            <div className="primo-banner" role="status">
              <FormattedMessage id="about.askVenueHint" />
            </div>
          )}

          {activeClosure && (
            <div className="primo-vacation-banner" role="status">
              {activeClosure.dateFrom === activeClosure.dateTo ? (
                <FormattedMessage
                  id="hub.vacationBannerSingle"
                  values={{ date: fmtDate(activeClosure.dateFrom) }}
                />
              ) : (
                <FormattedMessage
                  id="hub.vacationBanner"
                  values={{
                    from: fmtDate(activeClosure.dateFrom),
                    to: fmtDate(activeClosure.dateTo),
                  }}
                />
              )}
              {activeClosure.reason && (
                <span style={{ fontSize: 13, fontWeight: 600 }}>{activeClosure.reason}</span>
              )}
            </div>
          )}

          {exceptionalHoursText && !activeClosure && (
            <div className="primo-banner" role="status">
              <FormattedMessage
                id="hub.exceptionalHoursToday"
                values={{ hours: exceptionalHoursText }}
              />
            </div>
          )}

          {upcomingClosures.length > 0 && !activeClosure && (
            <div className="primo-banner" role="note">
              <FormattedMessage
                id="hub.upcomingVacation"
                values={{
                  from: fmtDate(upcomingClosures[0]!.dateFrom),
                  to: fmtDate(upcomingClosures[0]!.dateTo),
                }}
              />
              {upcomingClosures[0]!.reason ? ` · ${upcomingClosures[0]!.reason}` : ''}
            </div>
          )}

          {weeklyHours.some((d) => d.slots.length > 0) ? (
            <div className="primo-about-hours">
              {weeklyHours.map((day) => (
                <div
                  key={day.weekday}
                  className={`primo-hours-row${day.isToday ? ' primo-hours-row--today' : ''}`}
                >
                  <span style={{ textTransform: 'capitalize' }}>
                    <FormattedMessage id={day.dayKey} />
                  </span>
                  <span>
                    {day.slots.length > 0 ? (
                      day.slots.map((s) => `${s.opens}–${s.closes}`).join(', ')
                    ) : (
                      <FormattedMessage id="hub.closedDay" />
                    )}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p style={{ margin: 0, color: 'var(--p-muted)', fontSize: 13.5 }}>
              <FormattedMessage id="hub.hoursUnknown" />
            </p>
          )}

          {showAddress && address && (
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>{address}</div>
          )}

          {(mapsUrl || phone || whatsapp) && (
            <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {mapsUrl && (
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="primo-btn primo-btn-secondary"
                >
                  <FormattedMessage id="hub.route" />
                </a>
              )}
              {phone && (
                <a
                  href={`tel:${phone.replace(/\s+/g, '')}`}
                  className="primo-btn primo-btn-secondary"
                  data-testid="contact-phone"
                >
                  <FormattedMessage id="hub.call" />
                </a>
              )}
              {whatsapp && (
                <a
                  href={`https://wa.me/${whatsapp.replace(/[^\d]/g, '')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="primo-btn primo-btn-secondary"
                >
                  <FormattedMessage id="hub.whatsapp" />
                </a>
              )}
            </div>
          )}

          {safeHomeUrl && safeHomeUrl.trim().length > 0 && (
            <div
              className="primo-row"
              style={{
                justifyContent: 'space-between',
                paddingTop: 8,
                borderTop: '1px solid var(--p-line)',
              }}
            >
              <span style={{ fontSize: 13, fontWeight: 600 }}>
                <FormattedMessage id="horeca.safeHomeTitle" />
              </span>
              <a
                href={
                  /^https?:\/\//i.test(safeHomeUrl)
                    ? safeHomeUrl
                    : `tel:${safeHomeUrl.replace(/\s+/g, '')}`
                }
                target={/^https?:\/\//i.test(safeHomeUrl) ? '_blank' : undefined}
                rel="noopener noreferrer"
                className="primo-btn primo-btn-secondary"
              >
                <FormattedMessage id="horeca.safeHomeLink" />
              </a>
            </div>
          )}
        </div>
      </section>

      {/* 9. Counter shelf (.tb .shelf): Speels (Cartoon) Look ONLY */}
      <CounterShelf
        categorySlug={categorySlug}
        businessType={businessType}
        testId="about-counter-shelf"
      />
    </div>
  );
}
