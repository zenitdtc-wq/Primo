import { useEffect, useRef, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useLook } from '@/components/looks/LookProvider';
import { DemoShardsSvg } from '@/components/hub/DemoShardsSvg';

export type ReelSlideIcon = 'tag' | 'spark' | 'star' | 'bag' | 'cal' | 'music' | 'bolt';

export interface HubReelSlide {
  id: string;
  title: string;
  caption: string;
  badge?: string | null;
  imageUrl?: string | null;
  icon: ReelSlideIcon;
  onClick?: () => void;
}

export interface SpotlightReelProps {
  slides: HubReelSlide[];
  venueName: string;
  emptySubtitle?: string;
  onEmptyClick?: () => void;
}

const SLIDE_COLOR_VARS = [
  'var(--p-slide-1)',
  'var(--p-slide-2)',
  'var(--p-slide-3)',
  'var(--p-slide-4)',
] as const;

function SlideIconSvg({ icon }: { icon: ReelSlideIcon }) {
  switch (icon) {
    case 'tag':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 12V4h8l10 10-8 8z" />
          <circle cx="7.5" cy="8.5" r="1.5" />
        </svg>
      );
    case 'star':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
        </svg>
      );
    case 'bag':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 7h12l-1 13H7z" />
          <path d="M9 7a3 3 0 0 1 6 0" />
        </svg>
      );
    case 'cal':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="4" y="5" width="16" height="16" rx="2" />
          <path d="M16 3v4M8 3v4M4 11h16" />
        </svg>
      );
    case 'music':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M9 18V5l12-2v13" />
          <circle cx="6" cy="18" r="3" />
          <circle cx="18" cy="16" r="3" />
        </svg>
      );
    case 'bolt':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6" />
        </svg>
      );
  }
}

/**
 * Swipeable "In de kijker" reel matching public/demo/index.html `.rl` & `.strip`.
 * Each slide takes a distinct color from the active Look palette (--p-slide-1..4),
 * protruding display title in Cartoon (crisp inside-card heading in [data-th]),
 * starburst/pill badge, dot indicator strip, and a rich colored empty-state placeholder.
 */
export function SpotlightReel({
  slides,
  venueName,
  emptySubtitle,
  onEmptyClick,
}: SpotlightReelProps) {
  const intl = useIntl();
  const { look } = useLook();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const pauseUntilRef = useRef(0);

  const effectiveSlides: HubReelSlide[] =
    slides.length > 0
      ? slides
      : [
          {
            id: 'empty-welcome',
            title: intl.formatMessage({ id: 'hub.reelEmptyTitle' }, { name: venueName }),
            caption:
              emptySubtitle?.trim() || intl.formatMessage({ id: 'hub.reelEmptySubtitle' }),
            badge: intl.formatMessage({ id: 'hub.reelBadgeNew' }),
            icon: 'spark',
            onClick: onEmptyClick,
          },
        ];

  const safeIndex = Math.min(activeIndex, effectiveSlides.length - 1);

  const scrollToSlide = (idx: number, manual: boolean) => {
    const clamped = Math.max(0, Math.min(effectiveSlides.length - 1, idx));
    setActiveIndex(clamped);
    if (manual) {
      pauseUntilRef.current = Date.now() + 8000;
    }
    const track = trackRef.current;
    const child = track?.children[clamped] as HTMLElement | undefined;
    if (track && child && typeof track.scrollTo === 'function') {
      track.scrollTo({ left: Math.max(0, child.offsetLeft - 6), behavior: 'smooth' });
    }
  };

  // Gentle auto-advance (4.5s) paused on user interaction & disabled under prefers-reduced-motion
  useEffect(() => {
    if (effectiveSlides.length <= 1) return;
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      if (Date.now() < pauseUntilRef.current) return;
      setActiveIndex((prev) => {
        const next = (prev + 1) % effectiveSlides.length;
        const track = trackRef.current;
        const child = track?.children[next] as HTMLElement | undefined;
        if (track && child && typeof track.scrollTo === 'function') {
          track.scrollTo({ left: Math.max(0, child.offsetLeft - 6), behavior: 'smooth' });
        }
        return next;
      });
    }, 4500);
    return () => window.clearInterval(timer);
  }, [effectiveSlides.length]);

  const handleTrackScroll = () => {
    const track = trackRef.current;
    if (!track || track.children.length <= 1) return;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < track.children.length; i += 1) {
      const child = track.children[i] as HTMLElement;
      const dist = Math.abs(child.offsetLeft - 6 - track.scrollLeft);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    if (best !== activeIndex) {
      setActiveIndex(best);
    }
  };

  const isCartoon = look.slug === 'cartoon';

  return (
    <section className="primo-reel" data-testid="hub-primeur-card">
      <div className="primo-reel-head">
        <h2 className="primo-reel-heading">
          <FormattedMessage id="hub.inTheSpotlight" />
        </h2>
      </div>

      <div
        ref={trackRef}
        className={`primo-reel-track${effectiveSlides.length === 1 ? ' primo-reel-track--single' : ''}`}
        data-testid="hub-reel"
        onScroll={handleTrackScroll}
        onPointerDown={() => {
          pauseUntilRef.current = Date.now() + 8000;
        }}
      >
        {effectiveSlides.map((slide, idx) => {
          const slideColor = SLIDE_COLOR_VARS[idx % SLIDE_COLOR_VARS.length]!;
          const hasPhoto = Boolean(slide.imageUrl);
          return (
            <button
              key={slide.id}
              type="button"
              className={`primo-reel-slide${hasPhoto ? ' primo-reel-slide--photo' : ''}`}
              style={{ ['--slide-bg' as string]: slideColor }}
              data-has-photo={hasPhoto ? 'true' : 'false'}
              data-edge-candidate={idx === 0 ? 'true' : undefined}
              data-glare-target="true"
              aria-label={`${slide.title}: ${slide.caption}`}
              onClick={slide.onClick}
            >
              <span className="primo-reel-in">
                {hasPhoto ? (
                  <img
                    src={slide.imageUrl!}
                    alt=""
                    className="primo-reel-photo"
                    data-testid="reel-slide-photo"
                    loading="lazy"
                  />
                ) : (
                  isCartoon && <DemoShardsSvg fill={slideColor} width={300} height={170} />
                )}
              </span>
              {!hasPhoto && <span className="primo-reel-gloss" aria-hidden="true" />}
              {!hasPhoto && (
                <span className="primo-reel-icon" aria-hidden="true">
                  <SlideIconSvg icon={slide.icon} />
                </span>
              )}
              <span className="primo-reel-title" data-testid="reel-slide-title">
                {slide.title}
              </span>
              {slide.badge && <span className="primo-reel-burst">{slide.badge}</span>}
              <span className="primo-reel-caption">
                <span>{slide.caption}</span>
              </span>
            </button>
          );
        })}
      </div>

      {effectiveSlides.length > 1 && (
        <div
          className="primo-reel-dots"
          role="tablist"
          aria-label={intl.formatMessage({ id: 'hub.reelSlideNav' })}
        >
          {effectiveSlides.map((slide, idx) => (
            <button
              key={slide.id}
              type="button"
              role="tab"
              className="primo-reel-dot"
              data-testid={`hub-reel-dot-${idx}`}
              aria-selected={idx === safeIndex}
              aria-label={slide.title}
              onClick={() => scrollToSlide(idx, true)}
              onKeyDown={(ev) => {
                if (ev.key === 'ArrowRight') scrollToSlide(safeIndex + 1, true);
                if (ev.key === 'ArrowLeft') scrollToSlide(safeIndex - 1, true);
              }}
            >
              <span />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
