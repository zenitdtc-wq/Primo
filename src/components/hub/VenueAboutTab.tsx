import { useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useLook } from '@/components/looks/LookProvider';
import { DemoShardsSvg } from '@/components/hub/DemoShardsSvg';
import { HostAboutCard } from '@/components/hub/HostAboutCard';
import type { VenueHostProfile } from '@/lib/hostProfile';
import type { HubListRow } from '@/components/looks/LookHubRenderer';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsDate } from '@/lib/datetime';
import type { ResolvedClosureOccurrence, WeeklyHourDisplay } from '@/lib/openingHoursStatus';
import type { PortfolioItemRow } from '@/lib/bookingCore';
import { PortfolioGallery } from '@/components/afspraak/PortfolioGallery';

export interface VenueAboutTabProps {
  venueName: string;
  categoryLabel: string;
  tagline: string;
  host?: VenueHostProfile | null;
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
  showPortfolio?: boolean;
  portfolioItems?: PortfolioItemRow[];
  safeHomeUrl?: string;
}

/**
 * Demo-matched "Over ons" tab (public/demo/index.html `about()` + `introBlock()`).
 * Uses colored-ribbon cards in Cartoon and Look-tinted surfaces in [data-th] Looks.
 * Zero cartoon characters (monogram only).
 */
export function VenueAboutTab({
  venueName,
  categoryLabel,
  tagline,
  host,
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
  offeringTitle,
  offeringRows,
  onSelectOffering,
  showPortfolio = false,
  portfolioItems = [],
  safeHomeUrl,
}: VenueAboutTabProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const { look } = useLook();
  const isCartoon = look.slug === 'cartoon';
  const [query, setQuery] = useState('');

  const fmtDate = (ymd: string) => {
    const dt = new Date(`${ymd}T12:00:00Z`);
    return Number.isNaN(dt.getTime()) ? ymd : formatBrusselsDate(dt, locale);
  };

  const ownerInitial = (venueName.trim()[0] ?? 'P').toUpperCase();
  const displayAddress = showAddress && address ? address : city || '—';
  const mapsUrl =
    showAddress && address
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
      : null;

  const trimmedQuery = query.trim().toLowerCase();
  const filteredRows = trimmedQuery
    ? offeringRows.filter(
        (r) =>
          r.name.toLowerCase().includes(trimmedQuery) ||
          (r.subtitle ?? '').toLowerCase().includes(trimmedQuery),
      )
    : offeringRows;

  return (
    <div className="primo-stack" data-testid="page-about" style={{ gap: 14 }}>
      {/* "De mens achter de zaak" (P07c) at the very top, BEFORE venue facts */}
      <HostAboutCard host={host} venueName={venueName} />

      {/* 3-fact quick strip (.facts3 from demo) */}
      <div className="primo-about-facts">
        <div className="primo-about-fact">
          <span className="primo-about-fact-label">
            <FormattedMessage id="hub.sectorLabel" />
          </span>
          <span className="primo-about-fact-val">{categoryLabel || '—'}</span>
        </div>
        {mapsUrl ? (
          <a
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="primo-about-fact"
            style={{ textDecoration: 'none' }}
          >
            <span className="primo-about-fact-label">
              <FormattedMessage id="hub.route" />
            </span>
            <span className="primo-about-fact-val">{displayAddress}</span>
          </a>
        ) : (
          <div className="primo-about-fact">
            <span className="primo-about-fact-label">
              <FormattedMessage id="hub.contact" />
            </span>
            <span className="primo-about-fact-val">{displayAddress}</span>
          </div>
        )}
        <div className="primo-about-fact">
          <span className="primo-about-fact-label">
            <FormattedMessage id="looks.openToday" />
          </span>
          <span className="primo-about-fact-val">{todayStatusLabel}</span>
        </div>
      </div>

      {/* Story / About card with colored header ribbon */}
      <section className="primo-demo-card" data-edge-candidate="true">
        <h2 className="primo-demo-lbl">
          <FormattedMessage id="hub.tabAbout" />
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
          <div className="primo-row" style={{ alignItems: 'center', gap: 12 }}>
            <span className="primo-monogram" aria-hidden="true">
              {ownerInitial}
            </span>
            <div className="primo-stack" style={{ gap: 2 }}>
              <strong>
                <FormattedMessage id="looks.aboutWelcome" values={{ name: venueName }} />
              </strong>
              {categoryLabel && (
                <span style={{ fontSize: 13, color: 'var(--p-muted)' }}>{categoryLabel}</span>
              )}
            </div>
          </div>
          {tagline && <blockquote className="primo-about-quote">{tagline}</blockquote>}
        </div>
      </section>

      {/* Searchable offerings preview card */}
      {offeringRows.length > 0 && (
        <section className="primo-demo-card primo-demo-card--tinted">
          <h2 className="primo-demo-lbl">
            {offeringTitle || <FormattedMessage id="cta.viewCatalog" />}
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
            {offeringRows.length > 3 && (
              <input
                type="search"
                className="primo-input"
                value={query}
                onChange={(ev) => setQuery(ev.target.value)}
                placeholder={intl.formatMessage({ id: 'hub.searchOffering' })}
                aria-label={intl.formatMessage({ id: 'hub.searchOffering' })}
              />
            )}
            {filteredRows.length === 0 ? (
              <p style={{ margin: 0, color: 'var(--p-muted)', fontSize: 13 }}>
                <FormattedMessage id="common.empty" />
              </p>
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
            {onSelectOffering && (
              <button
                type="button"
                className="primo-hub-btn primo-hub-btn--outline-accent"
                onClick={onSelectOffering}
              >
                <FormattedMessage id="common.seeAll" />
              </button>
            )}
          </div>
        </section>
      )}

      {/* Portfolio gallery (appointment venues only when enabled) */}
      {showPortfolio && portfolioItems.length > 0 && <PortfolioGallery items={portfolioItems} />}

      {/* Practical card: weekly opening hours + address + contact */}
      <section className="primo-demo-card">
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
            <div>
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
    </div>
  );
}
