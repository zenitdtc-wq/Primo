import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';

export type IntroPhase = 'idle' | 'on' | 'flying' | 'landed' | 'gone';

export interface OnePigeonIntroProps {
  logoRef: RefObject<HTMLAnchorElement | null>;
  disabled?: boolean;
  onStateChange?: (active: boolean) => void;
}

const SESSION_KEY = 'primoIntroSeen';
const STALL_TIMEOUT_MS = 4500;
const HARD_TIMEOUT_MS = 8000;

export function shouldSkipIntro(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return true;
    }
  } catch {
    // ignore
  }
  try {
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (conn?.saveData) {
      return true;
    }
  } catch {
    // ignore
  }
  try {
    if (window.sessionStorage.getItem(SESSION_KEY) === '1') {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

/**
 * Full-screen OnePigeon brand intro overlay (PRIMO_SPEC.md §11.2.0, design/landing/reference.html).
 * - Never rendered during SSR so underlying front-page HTML paints immediately and never delays LCP.
 * - Plays once per browser session, skipped on prefers-reduced-motion or Save-Data.
 * - Dissolves video while FLIP-flying the "primo." wordmark onto the exact header logo position.
 * - Autoplay rejection dismisses immediately; 4.5 s stall guard + 8 s hard cap guarantee removal.
 */
export function OnePigeonIntro({ logoRef, disabled = false, onStateChange }: OnePigeonIntroProps) {
  const intl = useIntl();
  const [phase, setPhase] = useState<IntroPhase>('idle');
  const [flyTransform, setFlyTransform] = useState<string>('none');
  const markRef = useRef<HTMLSpanElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const phaseRef = useRef<IntroPhase>('idle');
  const timersRef = useRef<number[]>([]);
  const playbackStartedRef = useRef(false);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  const updatePhase = useCallback(
    (next: IntroPhase) => {
      phaseRef.current = next;
      setPhase(next);
      onStateChange?.(next === 'on' || next === 'flying' || next === 'landed');
    },
    [onStateChange],
  );

  const endIntro = useCallback(() => {
    if (phaseRef.current !== 'on') return;
    clearTimers();
    try {
      window.sessionStorage.setItem(SESSION_KEY, '1');
    } catch {
      // ignore storage errors in restricted contexts
    }

    let fly = 'none';
    try {
      const m = markRef.current;
      const l = logoRef.current;
      if (m && l) {
        const a = m.getBoundingClientRect();
        const b = l.getBoundingClientRect();
        const fm = parseFloat(getComputedStyle(m).fontSize) || a.height || 1;
        const fl = parseFloat(getComputedStyle(l).fontSize) || b.height || 1;
        const scale = fl / fm;
        fly = `translate(${b.left - a.left}px, ${b.top - a.top}px) scale(${scale})`;
      }
    } catch {
      fly = 'none';
    }

    setFlyTransform(fly);
    updatePhase('flying');

    const tLand = window.setTimeout(() => updatePhase('landed'), 1100);
    const tGone = window.setTimeout(() => updatePhase('gone'), 1550);
    timersRef.current.push(tLand, tGone);
  }, [clearTimers, logoRef, updatePhase]);

  useEffect(() => {
    if (disabled || shouldSkipIntro()) {
      updatePhase('gone');
      return;
    }

    updatePhase('on');

    const tStall = window.setTimeout(() => {
      if (!playbackStartedRef.current) {
        endIntro();
      }
    }, STALL_TIMEOUT_MS);

    const tHard = window.setTimeout(() => {
      endIntro();
    }, HARD_TIMEOUT_MS);

    timersRef.current.push(tStall, tHard);

    return () => {
      clearTimers();
    };
  }, [disabled, clearTimers, endIntro, updatePhase]);

  useEffect(() => {
    if (phase !== 'on') return;
    const video = videoRef.current;
    if (!video) return;
    const playPromise = video.play?.();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Autoplay blocked by browser policy -> dismiss immediately
        endIntro();
      });
    }
  }, [phase, endIntro]);

  if (phase === 'idle' || phase === 'gone') {
    return null;
  }

  const moving = phase === 'flying' || phase === 'landed';

  return (
    <div
      role="dialog"
      aria-label={`${intl.formatMessage({ id: 'landing.introCaption' })} Primo`}
      className="primo-lp-intro"
      data-testid="landing-intro"
      data-phase={phase}
      style={{ pointerEvents: moving ? 'none' : 'auto' }}
    >
      <div className={moving ? 'primo-lp-intro-media primo-lp-intro-media--out' : 'primo-lp-intro-media'}>
        <video
          ref={videoRef}
          src="/media/intro.mp4"
          poster="/media/intro_poster.jpg"
          autoPlay
          muted
          playsInline
          preload="none"
          onPlaying={() => {
            playbackStartedRef.current = true;
          }}
          onEnded={endIntro}
          onError={endIntro}
          aria-hidden="true"
          className="primo-lp-intro-video"
        />
      </div>

      <div className="primo-lp-intro-caption">
        <span className="primo-lp-intro-sub" style={{ opacity: moving ? 0 : 1 }}>
          <FormattedMessage id="landing.introCaption" />
        </span>
        <span
          ref={markRef}
          className="primo-lp-intro-mark"
          style={{
            transform: moving ? flyTransform : 'none',
            opacity: phase === 'landed' ? 0 : 1,
          }}
        >
          primo<span className="primo-lp-accent-dot">.</span>
        </span>
        <span
          className="primo-lp-intro-motto"
          style={{ opacity: moving ? 0 : 1 }}
        >
          <FormattedMessage id="landing.motto" />
        </span>
      </div>

      {phase === 'on' && (
        <button
          type="button"
          className="primo-lp-intro-skip"
          data-testid="landing-intro-skip"
          onClick={endIntro}
        >
          <FormattedMessage id="landing.skip" />
        </button>
      )}
    </div>
  );
}
