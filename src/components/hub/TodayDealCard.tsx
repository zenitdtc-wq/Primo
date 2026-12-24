import { useEffect, useRef, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { computeTodayDealCountdown, type ModulePostRow } from '@/lib/venueModules';

export interface TodayDealCardProps {
  post: ModulePostRow;
  onOpenDetail?: () => void;
  onExpired?: () => void;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Customer Vandaag-deal card with live hh:mm:ss countdown (P22 §3).
 * - Ticks every 1s ONLY while card is visible in viewport AND tab is visible.
 * - Under prefers-reduced-motion: shows static "Nog X uur" / "Nog X min" (no 1s ticking).
 * - Disappears automatically at ends_at without page reload.
 */
export function TodayDealCard({ post, onOpenDetail, onExpired }: TodayDealCardProps) {
  const intl = useIntl();
  const cardRef = useRef<HTMLElement | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
  const [inViewport, setInViewport] = useState(true);
  const [docVisible, setDocVisible] = useState(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden',
  );

  // Track prefers-reduced-motion changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(mq.matches);
    setReducedMotion(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  // Track tab visibility
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => {
      const vis = document.visibilityState !== 'hidden';
      setDocVisible(vis);
      if (vis) setNowMs(Date.now());
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Track viewport visibility via IntersectionObserver
  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        setInViewport(visible);
        if (visible) setNowMs(Date.now());
      },
      { threshold: 0.05 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Exact expiry timeout so card always vanishes without reload, even under reduced motion
  useEffect(() => {
    if (!post.ends_at) return;
    const endsMs = Date.parse(post.ends_at);
    if (Number.isNaN(endsMs) || endsMs <= Date.now()) {
      onExpired?.();
      return;
    }
    const delay = Math.min(endsMs - Date.now() + 100, 2_147_483_000);
    const timeoutId = window.setTimeout(() => {
      setNowMs(Date.now());
      onExpired?.();
    }, Math.max(50, delay));
    return () => window.clearTimeout(timeoutId);
  }, [post.ends_at, onExpired]);

  // 1-second live tick ONLY when visible and motion is not reduced
  useEffect(() => {
    if (reducedMotion || !inViewport || !docVisible || !post.ends_at) return;
    const endsMs = Date.parse(post.ends_at);
    if (Number.isNaN(endsMs) || endsMs <= Date.now()) return;

    const intervalId = window.setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      if (t >= endsMs) {
        window.clearInterval(intervalId);
        onExpired?.();
      }
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [reducedMotion, inViewport, docVisible, post.ends_at, onExpired]);

  const countdown = computeTodayDealCountdown(post.ends_at, nowMs);
  if (post.stopped_at || countdown.expired) {
    return null;
  }

  const countdownLabel = reducedMotion
    ? countdown.hours >= 1
      ? intl.formatMessage({ id: 'todayDeal.staticHoursLeft' }, { hours: countdown.remainingHoursCeil })
      : intl.formatMessage({ id: 'todayDeal.staticMinutesLeft' }, { minutes: countdown.remainingMinutesCeil })
    : countdown.hms;

  return (
    <section
      ref={cardRef}
      className="primo-today-deal-card"
      data-testid="hub-today-deal"
      data-post-id={post.id}
      data-edge-candidate="true"
    >
      <button
        type="button"
        className="primo-today-deal-btn"
        onClick={onOpenDetail}
      >
        {post.image_url && (
          <img
            src={post.image_url}
            alt={post.title}
            className="primo-today-deal-img"
            loading="lazy"
          />
        )}
        <div className="primo-today-deal-content">
          <div className="primo-today-deal-top">
            <span className="primo-today-deal-badge">
              <FormattedMessage id="todayDeal.badge" />
            </span>
            <span
              className="primo-today-deal-timer"
              data-testid="hub-today-deal-countdown"
              data-reduced-motion={reducedMotion ? 'true' : 'false'}
            >
              {countdownLabel}
            </span>
          </div>
          <h2 className="primo-today-deal-title">{post.title}</h2>
          {post.body && <p className="primo-today-deal-body">{post.body}</p>}
        </div>
      </button>
    </section>
  );
}
