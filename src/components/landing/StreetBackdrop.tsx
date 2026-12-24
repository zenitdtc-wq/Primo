import { useEffect, useRef, useState } from 'react';
import { shouldUseStreetPosterOnly } from '@/lib/chromeTheme';

export interface StreetBackdropProps {
  paused?: boolean;
  prerender?: boolean;
}

const STREET_VIDEO_SRC = '/achtergrond/straat-loop.mp4';
const STREET_POSTER_SRC = '/achtergrond/straat-poster.jpg';

/**
 * Full-page fixed street backdrop for primoapp.org `/` (P21 §2).
 * - Approved preset: "Midden" warm cream veil + "Scherp" video (no extra CSS blur).
 * - Falls back to poster-only (no <video>) under prefers-reduced-motion: reduce,
 *   navigator.connection.saveData === true, SSR/prerender, or video load failure.
 * - Pauses video when tab is hidden (`visibilitychange`) or when `paused` is true.
 */
export function StreetBackdrop({ paused = false, prerender = false }: StreetBackdropProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [allowVideo, setAllowVideo] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);

  // Evaluate reduced-motion & Save-Data after mount so prerendered HTML hydrates cleanly.
  useEffect(() => {
    if (prerender) return;
    const evaluate = () => {
      setAllowVideo(!shouldUseStreetPosterOnly());
    };
    evaluate();

    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    let mql: MediaQueryList | null = null;
    try {
      mql = window.matchMedia('(prefers-reduced-motion: reduce)');
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', evaluate);
      }
    } catch {
      mql = null;
    }

    return () => {
      if (mql && typeof mql.removeEventListener === 'function') {
        mql.removeEventListener('change', evaluate);
      }
    };
  }, [prerender]);

  const showVideo = !prerender && allowVideo && !videoFailed;

  // Pause video when tab is hidden (`visibilitychange`) or while intro/paused is active.
  useEffect(() => {
    if (!showVideo || typeof document === 'undefined') return;
    const video = videoRef.current;
    if (!video) return;

    const syncPlayback = () => {
      if (document.hidden || paused) {
        try {
          video.pause();
        } catch {
          // Ignore pause errors in jsdom / unsupported environments.
        }
      } else {
        try {
          const playPromise = video.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {});
          }
        } catch {
          // Ignore autoplay rejection in headless/restricted contexts.
        }
      }
    };

    syncPlayback();
    document.addEventListener('visibilitychange', syncPlayback);
    return () => {
      document.removeEventListener('visibilitychange', syncPlayback);
    };
  }, [showVideo, paused]);

  return (
    <div
      className={`primo-lp-street ${showVideo ? 'primo-lp-street--video' : 'primo-lp-street--poster'}`}
      data-testid="landing-street-bg"
      data-street-mode={showVideo ? 'video' : 'poster'}
      aria-hidden="true"
    >
      <img
        src={STREET_POSTER_SRC}
        alt=""
        className="primo-lp-street-media primo-lp-street-poster"
        data-testid="landing-street-poster"
        decoding="async"
      />
      {showVideo && (
        <video
          ref={videoRef}
          className="primo-lp-street-media primo-lp-street-video"
          data-testid="landing-street-video"
          src={STREET_VIDEO_SRC}
          poster={STREET_POSTER_SRC}
          preload="metadata"
          autoPlay
          muted
          loop
          playsInline
          onError={() => setVideoFailed(true)}
        />
      )}
      <div className="primo-lp-street-veil" />
    </div>
  );
}
