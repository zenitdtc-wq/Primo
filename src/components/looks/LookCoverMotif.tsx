import type { NormalizedLook } from '@/lib/looks';

export interface LookCoverMotifProps {
  look: NormalizedLook;
  venueName: string;
  coverUrl?: string | null;
  focalX?: number;
  focalY?: number;
}

const WERKPLAATS_ACCENT_CELLS = new Set([0, 5, 10, 15]);
const START_LARGE_DOTS = new Set([0, 3, 6, 9, 12, 15, 18, 21]);

/**
 * Renders either the venue's uploaded cover photo (cropped around focalX/focalY)
 * or the active Look's pure CSS/SVG motif matching design/looks/reference/*.html
 * and §14.1b / §14.1c premium & Rust placeholders.
 */
export function LookCoverMotif({
  look,
  venueName,
  coverUrl,
  focalX = 0.5,
  focalY = 0.5,
}: LookCoverMotifProps) {
  const initial = (venueName.trim()[0] ?? 'P').toUpperCase();

  if (coverUrl) {
    const posX = `${Math.round(Math.min(1, Math.max(0, focalX)) * 100)}%`;
    const posY = `${Math.round(Math.min(1, Math.max(0, focalY)) * 100)}%`;
    return (
      <div className="primo-hub-cover" data-testid="hub-cover">
        <img
          src={coverUrl}
          alt=""
          className="primo-hub-cover-img"
          style={{ objectPosition: `${posX} ${posY}` }}
        />
        {look.slug === 'zen' && (
          <span className="primo-zen-seal" aria-hidden="true">
            {initial}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="primo-hub-cover" data-testid="hub-cover" aria-hidden="true">
      {look.coverMotif === 'placeholder' && (
        <div className="primo-hub-cover-placeholder" />
      )}

      {look.coverMotif === 'arch' && (
        <div className="primo-motif-layer">
          <div className="primo-motif-bistro-outer" />
          <div className="primo-motif-bistro-inner" />
        </div>
      )}

      {look.coverMotif === 'stripes' && (
        <div className="primo-motif-layer">
          <div className="primo-motif-markt-stripes" />
        </div>
      )}

      {look.coverMotif === 'circle' && (
        <div className="primo-motif-layer">
          <div className="primo-motif-salon-ring" />
          <div className="primo-motif-salon-disc" />
        </div>
      )}

      {look.coverMotif === 'grid' && (
        <svg
          className="primo-motif-layer"
          viewBox="0 0 390 160"
          preserveAspectRatio="xMidYMin slice"
          width="100%"
          height="100%"
        >
          {Array.from({ length: 18 }, (_, i) => {
            const col = i % 6;
            const row = Math.floor(i / 6);
            const isAccent = WERKPLAATS_ACCENT_CELLS.has(i);
            return (
              <rect
                key={i}
                x={24 + col * 58}
                y={18 + row * 54}
                width={34}
                height={34}
                fill={isAccent ? 'var(--p-accent)' : '#2C2C29'}
              />
            );
          })}
        </svg>
      )}

      {look.coverMotif === 'diagonal' && (
        <div className="primo-motif-layer">
          <div className="primo-motif-garage-bar-1" />
          <div className="primo-motif-garage-bar-2" />
        </div>
      )}

      {look.coverMotif === 'leaf' && (
        <div className="primo-motif-layer">
          <div className="primo-motif-atelier-leaf" />
          <div className="primo-motif-atelier-vein" />
        </div>
      )}

      {look.coverMotif === 'rings' && (
        <div className="primo-motif-layer">
          <div className="primo-motif-ceremonie-ring-l" />
          <div className="primo-motif-ceremonie-ring-r" />
        </div>
      )}

      {look.coverMotif === 'none' && (
        <div className="primo-motif-layer">
          <div className="primo-motif-sereen-rule" />
        </div>
      )}

      {look.coverMotif === 'dots' && (
        <svg
          className="primo-motif-layer"
          viewBox="0 0 390 160"
          preserveAspectRatio="xMidYMin slice"
          width="100%"
          height="100%"
        >
          {Array.from({ length: 24 }, (_, i) => {
            const col = i % 8;
            const row = Math.floor(i / 8);
            const r = START_LARGE_DOTS.has(i) ? 13 : 7;
            return (
              <circle
                key={i}
                cx={36 + col * 44}
                cy={32 + row * 44}
                r={r}
                fill="var(--p-accent)"
              />
            );
          })}
        </svg>
      )}

      {look.slug === 'zen' && (
        <span className="primo-zen-seal">{initial}</span>
      )}
    </div>
  );
}
