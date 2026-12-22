import { FormattedMessage, useIntl } from 'react-intl';
import { useLook } from '@/components/looks/LookProvider';
import { DemoShardsSvg } from '@/components/hub/DemoShardsSvg';
import { SectorMotifSticker } from '@/components/looks/SectorMotifSticker';
import { HostAvatar } from '@/components/host/HostAvatar';
import {
  hasVisibleHostAbout,
  isBareYearSince,
  resolveVisibleHostFeature,
  type VenueHostProfile,
} from '@/lib/hostProfile';

export interface HostAboutCardProps {
  host: VenueHostProfile | null | undefined;
  venueName: string;
  /** When true, omits `host.why` because the parent renders it in the dedicated Story section (one source per text). */
  omitWhy?: boolean;
  /** When true, omits the featured image because the parent renders it in its own Over ons card. */
  omitFeature?: boolean;
}

/**
 * Customer "Over ons" tab host card matching `hostAbout()` in public/demo/index.html.
 * Empty fields are omitted.
 */
export function HostAboutCard({
  host,
  venueName,
  omitWhy = false,
  omitFeature = false,
}: HostAboutCardProps) {
  const intl = useIntl();
  const { look } = useLook();
  const isCartoon = look.slug === 'cartoon';

  if (!host || !hasVisibleHostAbout(host)) {
    return null;
  }

  const nonEmptyFacts = host.facts.map((f) => f.trim()).filter(Boolean).slice(0, 3);
  const resolvedFeature = omitFeature ? null : resolveVisibleHostFeature(host);

  if (
    omitWhy &&
    !host.name.trim() &&
    !host.role.trim() &&
    !host.since.trim() &&
    !host.pick.trim() &&
    !host.note.trim() &&
    nonEmptyFacts.length === 0 &&
    !host.avatar_url &&
    !resolvedFeature
  ) {
    return null;
  }

  const sinceTrimmed = host.since.trim();

  return (
    <section
      className="primo-demo-card primo-aboutme"
      data-testid="host-about-card"
      data-edge-candidate="true"
    >
      <div className="primo-demo-rib primo-demo-rib--titled">
        <div className="primo-demo-rib-bg" aria-hidden="true">
          <DemoShardsSvg
            fill="var(--p-ribbon-host, #e8336d)"
            width={300}
            height={38}
            variant={isCartoon ? 'cartoon' : 'refined'}
          />
        </div>
        <h2 className="primo-demo-lbl primo-demo-lbl--in-rib">
          <FormattedMessage id="looks.aboutMeTitle" />
          {host.name ? ` · ${host.name}` : ''}
        </h2>
      </div>
      <SectorMotifSticker position="top-right" />
      <div className="primo-demo-body">
        <div className="primo-aboutme-head">
          <HostAvatar
            mode={host.avatar_mode}
            config={host.avatar_config}
            avatarUrl={host.avatar_url}
            name={host.name || venueName}
            mood={host.avatar_config.defaultMood || 'happy'}
            size={78}
            testId="host-about-avatar"
          />
          <div className="primo-aboutme-meta">
            {host.name && <strong className="primo-aboutme-name">{host.name}</strong>}
            {host.role && <span className="primo-aboutme-role">{host.role}</span>}
            {sinceTrimmed && (
              <small className="primo-aboutme-since" data-testid="host-about-since">
                {isBareYearSince(sinceTrimmed) ? (
                  <FormattedMessage id="host.sinceYear" values={{ year: sinceTrimmed }} />
                ) : (
                  sinceTrimmed
                )}
              </small>
            )}
          </div>
        </div>

        {!omitWhy && host.why && (
          <p className="primo-amwhy" data-testid="host-about-story">
            {host.why}
          </p>
        )}

        {resolvedFeature && (
          <figure
            className="primo-host-popart-grid"
            data-testid={
              resolvedFeature.layout === 'grid' ? 'host-popart-grid' : 'about-feature-figure'
            }
          >
            <img
              src={resolvedFeature.imageUrl}
              alt={
                resolvedFeature.caption ||
                intl.formatMessage(
                  { id: resolvedFeature.layout === 'grid' ? 'host.popartGridAlt' : 'host.featureAlt' },
                  { name: host.name || venueName },
                )
              }
              className="primo-host-popart-grid-img"
              data-testid="about-feature-img"
              loading="lazy"
            />
            {resolvedFeature.caption && (
              <figcaption className="primo-feature-caption" data-testid="about-feature-caption">
                {resolvedFeature.caption}
              </figcaption>
            )}
          </figure>
        )}

        {host.pick && (
          <p className="primo-ampick">
            <strong>
              <FormattedMessage id="host.myTipLabel" />:
            </strong>{' '}
            {host.pick}
            {host.pick_why ? ` — ${host.pick_why}` : ''}
          </p>
        )}

        {nonEmptyFacts.length > 0 && (
          <div className="primo-aboutme-facts">
            <h3 className="primo-aboutme-facts-title">
              <FormattedMessage id="host.factsHeading" values={{ name: venueName }} />
            </h3>
            <ul className="primo-hfacts">
              {nonEmptyFacts.map((fact, idx) => (
                <li key={idx}>{fact}</li>
              ))}
            </ul>
          </div>
        )}

        {host.note && (
          <aside className="primo-hnote" data-testid="host-about-note">
            <p className="primo-hnote-text">{host.note}</p>
            {host.name && <span className="primo-hnote-sig">– {host.name}</span>}
          </aside>
        )}
      </div>
    </section>
  );
}
