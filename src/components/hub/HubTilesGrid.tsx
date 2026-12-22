import { FormattedMessage } from 'react-intl';
import type { CrowdLevel } from '@/logic/surfaces';
import { CrowdGauge } from '@/components/hub/CrowdGauge';

export interface HubSecondaryTile {
  id: string;
  value: string;
  label: string;
  tinted?: boolean;
  onClick?: () => void;
}

export interface HubTilesGridProps {
  showCrowdGauge: boolean;
  crowdLevel: CrowdLevel;
  crowdBubble?: string;
  crowdBubbles?: ReadonlyArray<string>;
  tiles: HubSecondaryTile[];
}

/**
 * Demo-style 2-column Bento tiles grid (public/demo/index.html `.tiles`).
 * Left column spans 2 rows with the CrowdGauge (carrying `hub-quick-actions` for
 * Look-contract border/shadow/backdrop checks); right column renders up to 2 sector tiles.
 */
export function HubTilesGrid({
  showCrowdGauge,
  crowdLevel,
  crowdBubble,
  crowdBubbles,
  tiles,
}: HubTilesGridProps) {
  if (!showCrowdGauge && tiles.length === 0) return null;

  return (
    <section className="primo-hub-tiles" aria-label="Status">
      {showCrowdGauge && (
        <div
          className="primo-hub-tile primo-hub-tile--gauge"
          data-testid="hub-quick-actions"
          data-edge-candidate="true"
        >
          <CrowdGauge level={crowdLevel} bubble={crowdBubble} bubbles={crowdBubbles} />
        </div>
      )}

      {tiles.slice(0, 2).map((tile, idx) => {
        const testId = !showCrowdGauge && idx === 0 ? 'hub-quick-actions' : `hub-tile-${tile.id}`;
        const className = `primo-hub-tile${tile.tinted ? ' primo-hub-tile--tint' : ''}`;
        if (tile.onClick) {
          return (
            <button
              key={tile.id}
              type="button"
              className={className}
              data-testid={testId}
              onClick={tile.onClick}
            >
              <span className="primo-hub-tile-val">{tile.value}</span>
              <span className="primo-hub-tile-lbl">{tile.label}</span>
            </button>
          );
        }
        return (
          <div key={tile.id} className={className} data-testid={testId}>
            <span className="primo-hub-tile-val">{tile.value}</span>
            <span className="primo-hub-tile-lbl">{tile.label}</span>
          </div>
        );
      })}

      {showCrowdGauge && tiles.length === 0 && (
        <div className="primo-hub-tile primo-hub-tile--tint" style={{ gridRow: 'span 2' }}>
          <span className="primo-hub-tile-val">
            <FormattedMessage id="hub.todayTile" />
          </span>
          <span className="primo-hub-tile-lbl">
            <FormattedMessage id="hub.openNow" />
          </span>
        </div>
      )}
    </section>
  );
}
