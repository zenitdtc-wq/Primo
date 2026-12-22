import { useId } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useLook } from '@/components/looks/LookProvider';
import { DemoShardsSvg } from '@/components/hub/DemoShardsSvg';
import { SectorMotifSticker } from '@/components/looks/SectorMotifSticker';
import { resolveCustomerLevel } from '@/lib/customerLevelsAndCrowd';

export interface LoyaltyPortalCardProps {
  stamps: number;
  stampsRequired: number;
  rewardText: string;
  isLoggedIn: boolean;
  onOpenCard: () => void;
  /** Lifetime total stamps earned at this venue (stamps + redeemed_count * stampsRequired) */
  totalStamps?: number;
  venueName?: string;
  isSober?: boolean;
}

const MEDAL_PALETTES: ReadonlyArray<readonly [string, string]> = [
  ['#9a5b2e', '#c98a52'], // 0: Nieuwkomer (bronze)
  ['#6b737e', '#d7dde3'], // 1: Vaste klant (silver)
  ['#a87a0a', '#ffd66b'], // 2: Stamgast (gold)
  ['#0f6e56', '#7cffc4'], // 3: Huisvriend (emerald-platinum)
];

/**
 * Geometric star-medal emblem with radial progress ring (public/demo/index.html `medal()`).
 * Purely geometric medal/star — no cartoon characters.
 */
function MedalStarSvg({
  ratio,
  isCartoon,
  tierIndex,
}: {
  ratio: number;
  isCartoon: boolean;
  tierIndex: 0 | 1 | 2 | 3;
}) {
  const gradId = useId();
  const clamped = Math.max(0, Math.min(1, ratio));
  const ringDash = Math.round(163 * clamped);
  const [darkStop, lightStop] = MEDAL_PALETTES[tierIndex] ?? MEDAL_PALETTES[0]!;

  return (
    <svg width={isCartoon ? 58 : 44} height={isCartoon ? 58 : 44} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <radialGradient id={gradId} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.35" stopColor={lightStop} />
          <stop offset="1" stopColor={darkStop} />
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
  totalStamps,
  venueName = '',
  isSober = false,
}: LoyaltyPortalCardProps) {
  const intl = useIntl();
  const { look } = useLook();
  const isCartoon = look.slug === 'cartoon';
  const safeTotal = Math.max(1, stampsRequired);
  const safeStamps = isLoggedIn ? Math.max(0, Math.min(safeTotal, stamps)) : 0;
  const remaining = Math.max(0, safeTotal - safeStamps);
  const ratio = safeStamps / safeTotal;
  const pct = Math.round(ratio * 100);
  const effectiveTotalStamps = isLoggedIn ? (totalStamps ?? stamps) : 0;
  const levelInfo = resolveCustomerLevel(effectiveTotalStamps, isSober ? 'sober' : 'normal');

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
          <MedalStarSvg
            ratio={isLoggedIn ? levelInfo.tierProgress : ratio}
            isCartoon={isCartoon}
            tierIndex={levelInfo.tierIndex}
          />
        </span>
        <div className="primo-loyalty-meta">
          <div className="primo-loyalty-kicker-row">
            <span className="primo-loyalty-kicker">
              <FormattedMessage
                id="hub.stamps"
                values={{ count: safeStamps, total: safeTotal }}
              />
            </span>
            <span className="primo-loyalty-level-badge" data-testid="loyalty-level-badge">
              <FormattedMessage id={levelInfo.labelKey} />
            </span>
          </div>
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
          <span className="primo-loyalty-level-next" data-testid="loyalty-level-next">
            {!isLoggedIn ? (
              <FormattedMessage id="levels.guestHint" />
            ) : levelInfo.nextLabelKey ? (
              <FormattedMessage
                id="levels.stampsToNext"
                values={{
                  count: levelInfo.stampsToNext,
                  next: intl.formatMessage({ id: levelInfo.nextLabelKey }),
                }}
              />
            ) : (
              <FormattedMessage id="levels.topLevel" />
            )}
          </span>
        </div>
      </div>

      <p className="primo-loyalty-level-msg" data-testid="loyalty-level-message">
        <FormattedMessage id={levelInfo.messageKey} values={{ zaak: venueName }} />
      </p>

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
