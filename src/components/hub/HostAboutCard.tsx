import { FormattedMessage, useIntl } from 'react-intl';
import { useLook } from '@/components/looks/LookProvider';
import { DemoShardsSvg } from '@/components/hub/DemoShardsSvg';
import { SectorMotifSticker } from '@/components/looks/SectorMotifSticker';
import { HostAvatar } from '@/components/host/HostAvatar';
import { hasVisibleHostAbout, type VenueHostProfile } from '@/lib/hostProfile';

export interface HostAboutCardProps {
  host: VenueHostProfile | null | undefined;
  venueName: string;
  /** When true, omits `host.why` because the parent renders it in the dedicated Story section (one source per text). */
  omitWhy?: boolean;
}

/**
 * Customer "Over ons" tab host card matching `hostAbout()` in public/demo/index.html.
 * Empty fields are omitted.
 */
export function HostAboutCard({ host, venueName, omitWhy = false }: HostAboutCardProps) {
  const intl = useIntl();
  const { look } = useLook();
  const isCartoon = look.slug === 'cartoon';

  if (!host || !hasVisibleHostAbout(host)) {
    return null;
  }

  const nonEmptyFacts = host.facts.map((f) => f.trim()).filter(Boolean).slice(0, 3);
  const hasPopArtGrid =
    host.avatar_mode === 'photo_popart' &&
    Boolean(host.show_popart_grid) &&
    Boolean(host.avatar_popart_grid_url);

  if (
    omitWhy &&
    !host.name.trim() &&
    !host.role.trim() &&
    !host.since.trim() &&
    !host.pick.trim() &&
    !host.note.trim() &&
    nonEmptyFacts.length === 0 &&
    !host.avatar_url &&
    !hasPopArtGrid
  ) {
    return null;
  }

  return (
    <section
      className="primo-demo-card primo-aboutme"
      data-testid="host-about-card"
      data-edge-candidate="true"
    >
      <h2 className="primo-demo-lbl">
        <FormattedMessage id="looks.aboutMeTitle" />
        {host.name ? ` · ${host.name}` : ''}
      </h2>
      <div className="primo-demo-rib" aria-hidden="true">
        <DemoShardsSvg
          fill="var(--p-ribbon-host, #e8336d)"
          width={300}
          height={30}
          variant={isCartoon ? 'cartoon' : 'refined'}
        />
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
            {host.since && <small className="primo-aboutme-since">{host.since}</small>}
          </div>
        </div>

        {!omitWhy && host.why && (
          <p className="primo-amwhy" data-testid="host-about-story">
            {host.why}
          </p>
        )}

        {host.avatar_mode === 'photo_popart' &&
          host.show_popart_grid &&
          host.avatar_popart_grid_url && (
            <figure className="primo-host-popart-grid" data-testid="host-popart-grid">
              <img
                src={host.avatar_popart_grid_url}
                alt={intl.formatMessage(
                  { id: 'host.popartGridAlt' },
                  { name: host.name || venueName },
                )}
                className="primo-host-popart-grid-img"
                loading="lazy"
              />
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
