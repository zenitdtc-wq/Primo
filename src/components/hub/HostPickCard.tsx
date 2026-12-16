import { FormattedMessage } from 'react-intl';
import { useLook } from '@/components/looks/LookProvider';
import { DemoShardsSvg } from '@/components/hub/DemoShardsSvg';
import { SectorMotifSticker } from '@/components/looks/SectorMotifSticker';
import type { VenueHostProfile } from '@/lib/hostProfile';

export interface HostPickCardProps {
  host: VenueHostProfile | null | undefined;
  /** CTA label key (e.g. 'host.orderIt' or 'host.bookIt'); omit when ordering/booking is disabled */
  actionLabelId?: 'host.orderIt' | 'host.bookIt' | null;
  onAction?: () => void;
}

/**
 * Customer Nu-tab host recommendation blikvanger matching `hostPick()` in public/demo/index.html.
 * Only renders when `host.pick` is filled in; CTA button only renders when ordering/booking is enabled.
 */
export function HostPickCard({ host, actionLabelId, onAction }: HostPickCardProps) {
  const { look } = useLook();
  const isCartoon = look.slug === 'cartoon';

  if (!host || host.published === false || !host.pick.trim()) {
    return null;
  }

  return (
    <section
      className="primo-hpick"
      data-testid="host-pick-card"
      data-edge-candidate="true"
      data-glare-target="true"
    >
      <div className="primo-hpbg" aria-hidden="true">
        {isCartoon ? (
          <DemoShardsSvg fill="var(--p-pick-bg, #7a3b1e)" width={300} height={150} />
        ) : (
          <span className="primo-corner-shard" />
        )}
      </div>
      <SectorMotifSticker position="top-right" />
      <div className="primo-hpick-inner">
        <span className="primo-hpick-badge">
          {host.name ? (
            <FormattedMessage id="host.recommends" values={{ name: host.name }} />
          ) : (
            <FormattedMessage id="host.recommendsGeneric" />
          )}
        </span>
        <strong className="primo-hpick-title">{host.pick}</strong>
        {host.pick_why && <p className="primo-hpick-quote">“{host.pick_why}”</p>}
        {actionLabelId && onAction && (
          <button
            type="button"
            className="primo-hub-btn primo-hub-btn--primary primo-hpick-cta"
            data-testid="host-pick-cta"
            onClick={onAction}
          >
            <FormattedMessage id={actionLabelId} />
          </button>
        )}
      </div>
    </section>
  );
}
