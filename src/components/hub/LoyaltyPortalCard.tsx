import { useId } from 'react';
import { FormattedMessage } from 'react-intl';
import { useLook } from '@/components/looks/LookProvider';
import { DemoShardsSvg } from '@/components/hub/DemoShardsSvg';
import { SectorMotifSticker } from '@/components/looks/SectorMotifSticker';

export interface LoyaltyPortalCardProps {
  stamps: number;
  stampsRequired: number;
  rewardText: string;
  isLoggedIn: boolean;
  onOpenCard: () => void;
}

/**
 * Geometric star-medal emblem with radial progress ring (public/demo/index.html `medal()`).
 * Purely geometric medal/star — no cartoon characters.
 */
function MedalStarSvg({ ratio, isCartoon }: { ratio: number; isCartoon: boolean }) {
  const gradId = useId();
  const clamped = Math.max(0, Math.min(1, ratio));
  const ringDash = Math.round(163 * clamped);

  return (
    <svg width={isCartoon ? 58 : 44} height={isCartoon ? 58 : 44} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <radialGradient id={gradId} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.35" stopColor="#ffd66b" />
          <stop offset="1" stopColor="#b8860b" />
        </radialGradient>
      </defs>
      {isCartoon && (
        <>
          <path
            d="M20 40l-6 20 8-4 4 7 6-18z"
            fill="#e0302a"
            stroke="#10142a"
            strokeWidth="2"
          />
          <path
            d="M44 40l6 20-8-4-4 7-6-18z"
            fill="#2f6fe0"
            stroke="#10142a"
            strokeWidth="2"
          />
          <circle cx="34" cy="34" r="24" fill="#10142a" />
        </>
      )}
      <circle
        cx="32"
        cy="32"
        r="24"
        fill={isCartoon ? `url(#${gradId})` : 'var(--p-accent)'}
        stroke={isCartoon ? '#10142a' : 'var(--p-line)'}
        strokeWidth={isCartoon ? 2.5 : 1.5}
      />
      <path
        d="M32 21l3.2 6.8 7.4.9-5.5 5 1.5 7.3-6.6-3.7-6.6 3.7 1.5-7.3-5.5-5 7.4-.9z"
        fill={isCartoon ? '#ffffff' : 'var(--p-on-accent)'}
        stroke={isCartoon ? '#10142a' : 'none'}
        strokeWidth={isCartoon ? 1.6 : 0}
      />
      <circle
        cx="32"
        cy="32"
        r="26"
        fill="none"
        stroke={isCartoon ? '#7cff5a' : 'var(--p-accent-solid, var(--p-accent))'}
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray={`${ringDash} 200`}
        transform="rotate(-90 32 32)"
      />
    </svg>
  );
}

/**
 * Colored Loyalty / Stamp Card inspired by public/demo/index.html `.pt`.
 * Renders identically for logged-in users ("Bekijk kaart") and guests ("Begin met sparen", P14).
 */
export function LoyaltyPortalCard({
  stamps,
  stampsRequired,
  rewardText,
  isLoggedIn,
  onOpenCard,
}: LoyaltyPortalCardProps) {
  const { look } = useLook();
  const isCartoon = look.slug === 'cartoon';
  const safeTotal = Math.max(1, stampsRequired);
  const safeStamps = Math.max(0, Math.min(safeTotal, stamps));
  const remaining = Math.max(0, safeTotal - safeStamps);
  const ratio = safeStamps / safeTotal;
  const pct = Math.round(ratio * 100);

  return (
    <section
      className="primo-loyalty-card"
      data-testid="hub-stamp-card"
      data-edge-candidate="true"
    >
      <div className="primo-loyalty-bg" aria-hidden="true">
        {isCartoon ? (
          <DemoShardsSvg fill="var(--p-card-loyalty-bg)" width={300} height={200} />
        ) : (
          <span className="primo-corner-shard" />
        )}
      </div>
      <SectorMotifSticker position="top-right" />

      <h2 className="primo-loyalty-title">
        <FormattedMessage id="hub.stampCard" />
      </h2>

      <div className="primo-loyalty-top">
        <span className="primo-loyalty-medal">
          <MedalStarSvg ratio={ratio} isCartoon={isCartoon} />
        </span>
        <div className="primo-loyalty-meta">
          <span className="primo-loyalty-kicker">
            <FormattedMessage
              id="hub.stamps"
              values={{ count: safeStamps, total: safeTotal }}
            />
          </span>
          <span className="primo-loyalty-progress-text">
            {remaining === 0 ? (
              <FormattedMessage id="hub.cardFull" />
            ) : (
              <FormattedMessage
                id="hub.visitsRemaining"
                values={{ remaining, reward: rewardText }}
              />
            )}
          </span>
        </div>
      </div>

      <div className="primo-loyalty-bar" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </div>

      <p className="primo-loyalty-reward">
        <FormattedMessage id="hub.reward" values={{ reward: rewardText }} />
      </p>

      <button
        type="button"
        className="primo-hub-btn primo-hub-btn--primary primo-loyalty-cta"
        data-testid="hub-loyalty-cta"
        data-glare-target="true"
        onClick={onOpenCard}
      >
        <FormattedMessage id={isLoggedIn ? 'hub.viewCard' : 'hub.startSaving'} />
      </button>
    </section>
  );
}
