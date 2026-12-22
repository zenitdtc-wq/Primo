import { FormattedMessage } from 'react-intl';
import { useLook } from '@/components/looks/LookProvider';
import { DemoShardsSvg } from '@/components/hub/DemoShardsSvg';
import type { SupportedLocale } from '@/i18n/messages';
import {
  ARTIST_PLATFORM_META,
  extractDisplayHost,
  formatSpotlightSchedule,
  normalizeSpotlightLinks,
  type TimedPostFields,
} from '@/lib/spotlightLive';

export interface SpotlightHeroCardProps {
  post: TimedPostFields;
  locale: SupportedLocale;
  goingCount: number;
  userGoing: boolean;
  togglingGoing: boolean;
  isLoggedIn: boolean;
  onToggleGoing: () => void;
}

/**
 * Planned Spotlight hero card on the customer venue page (P07e-lite).
 * Matches public/demo/index.html colored card styling (thick border, offset shadow, shards/photo);
 * plain HTTPS allowlisted link buttons only (zero embeds, iframes, or autoplay).
 */
export function SpotlightHeroCard({
  post,
  locale,
  goingCount,
  userGoing,
  togglingGoing,
  isLoggedIn,
  onToggleGoing,
}: SpotlightHeroCardProps) {
  const { look } = useLook();
  const isCartoon = look.slug === 'cartoon';
  const links = normalizeSpotlightLinks(post.links);
  const scheduleText = formatSpotlightSchedule(post.starts_at, post.ends_at, locale);

  return (
    <section
      className="primo-spotlight-hero"
      data-testid="hub-spotlight-hero"
      data-post-id={post.id}
      data-edge-candidate="true"
    >
      <div className="primo-spotlight-hero-head">
        {post.image_url ? (
          <img
            src={post.image_url}
            alt={post.title}
            className="primo-spotlight-hero-photo"
            loading="lazy"
          />
        ) : (
          <span className="primo-spotlight-hero-shards" aria-hidden="true">
            <DemoShardsSvg
              fill="var(--p-slide-1, #2f6fe0)"
              width={340}
              height={170}
              variant={isCartoon ? 'cartoon' : 'refined'}
            />
          </span>
        )}
        <span className="primo-spotlight-hero-scrim" aria-hidden="true" />
        <div className="primo-spotlight-hero-head-content">
          <span className="primo-spotlight-sticker">
            <FormattedMessage id="spotlight.badge" />
          </span>
          <h2 className="primo-spotlight-hero-title">{post.title}</h2>
          {scheduleText && <p className="primo-spotlight-hero-time">{scheduleText}</p>}
        </div>
      </div>

      <div className="primo-spotlight-hero-body">
        {post.body && <p className="primo-spotlight-hero-desc">{post.body}</p>}

        {links.length > 0 && (
          <div className="primo-spotlight-links" data-testid="spotlight-links">
            {links.map((link) => {
              const meta = ARTIST_PLATFORM_META[link.platform];
              return (
                <a
                  key={link.url}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="primo-spotlight-link-btn"
                  data-testid="spotlight-artist-link"
                  data-platform={link.platform}
                >
                  <span
                    className="primo-platform-dot"
                    style={{ background: meta.color }}
                    aria-hidden="true"
                  />
                  <span className="primo-spotlight-link-name">{meta.label}</span>
                  <span className="primo-spotlight-link-host">
                    · {extractDisplayHost(link.url)}
                  </span>
                  <span className="primo-spotlight-link-ext" aria-hidden="true">
                    ↗
                  </span>
                </a>
              );
            })}
          </div>
        )}

        <div className="primo-spotlight-going-row">
          <button
            type="button"
            className={`primo-btn ${userGoing ? 'primo-btn-secondary' : 'primo-btn-primary'} primo-spotlight-going-btn`}
            data-testid="spotlight-going-btn"
            aria-pressed={userGoing}
            disabled={togglingGoing}
            onClick={onToggleGoing}
          >
            <FormattedMessage id={userGoing ? 'spotlight.goingActiveCta' : 'spotlight.goingCta'} />
          </button>
          <span className="primo-spotlight-going-count" data-testid="spotlight-going-count">
            <FormattedMessage id="spotlight.goingCount" values={{ count: goingCount }} />
          </span>
        </div>

        {!isLoggedIn && (
          <p className="primo-spotlight-login-hint">
            <FormattedMessage id="spotlight.goingLoginHint" />
          </p>
        )}
      </div>
    </section>
  );
}
