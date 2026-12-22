import { useEffect, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { computeLiveRemaining, type TimedPostFields } from '@/lib/spotlightLive';

export interface LiveMomentBannerProps {
  post: TimedPostFields;
  onOpenDetail?: () => void;
  onExpired?: () => void;
}

/**
 * Top-of-venue-page spontaneous Live moment banner with live countdown (P07e-lite).
 * Auto-disappears at ends_at; Look-aware high-contrast surface (never plain on plain).
 */
export function LiveMomentBanner({ post, onOpenDetail, onExpired }: LiveMomentBannerProps) {
  const intl = useIntl();
  const [nowMs, setNowMs] = useState(() => Date.now());

  const remaining = computeLiveRemaining(post.ends_at, nowMs);

  useEffect(() => {
    if (!post.ends_at) return;
    const endsMs = Date.parse(post.ends_at);
    if (Number.isNaN(endsMs) || endsMs <= Date.now()) {
      onExpired?.();
      return;
    }

    const tickMs = endsMs - Date.now() <= 120_000 ? 1000 : 15_000;
    const intervalId = window.setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      if (t >= endsMs) {
        window.clearInterval(intervalId);
        onExpired?.();
      }
    }, tickMs);

    const exactTimeoutId = window.setTimeout(
      () => {
        setNowMs(Date.now());
        onExpired?.();
      },
      Math.max(0, endsMs - Date.now()) + 100,
    );

    return () => {
      window.clearInterval(intervalId);
      window.clearTimeout(exactTimeoutId);
    };
  }, [post.ends_at, onExpired]);

  if (post.stopped_at || remaining.expired) {
    return null;
  }

  const countdownText =
    remaining.hours > 0
      ? intl.formatMessage(
          { id: 'live.countdownHourMin' },
          { hours: remaining.hours, minutes: remaining.minutes },
        )
      : remaining.totalMinutes <= 1
        ? intl.formatMessage({ id: 'live.countdownSec' }, { seconds: remaining.seconds })
        : intl.formatMessage({ id: 'live.countdownMin' }, { minutes: remaining.totalMinutes });

  return (
    <button
      type="button"
      className="primo-live-banner"
      data-testid="hub-live-banner"
      data-post-id={post.id}
      onClick={onOpenDetail}
    >
      {post.image_url && (
        <img
          src={post.image_url}
          alt={post.title}
          className="primo-live-banner-thumb"
          loading="lazy"
        />
      )}
      <span className="primo-live-banner-body">
        <span className="primo-live-banner-top">
          <span className="primo-live-pill-badge">
            <span className="primo-live-dot" aria-hidden="true" />
            <FormattedMessage id="live.badge" />
          </span>
          <span className="primo-live-countdown" data-testid="hub-live-countdown">
            {countdownText}
          </span>
        </span>
        <strong className="primo-live-banner-text">{post.title}</strong>
      </span>
      <span className="primo-live-banner-chev" aria-hidden="true">
        ›
      </span>
    </button>
  );
}
