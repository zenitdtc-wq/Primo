// Self-hosted Space Grotesk 400 & 600 loaded ONLY by Primo chrome routes (500 & 700 are in main.tsx).
// Never imported by /v/:slug customer pages or / landing page so customer bundles stay untouched.
import '@fontsource/space-grotesk/latin-400.css';
import '@fontsource/space-grotesk/latin-600.css';
import '@/styles/pro-theme.css';

import { useEffect, type ReactNode } from 'react';
import { usePrimoTheme } from '@/theme/PrimoThemeProvider';

export interface PrimoChromeShellProps {
  className?: string;
  as?: 'div' | 'main';
  dataSkin?: string;
  dataTone?: string;
  testId?: string;
  children: ReactNode;
}

/**
 * Shared chrome backdrop layers for Pro mode (pre-blurred street photo + seafoam tint).
 * Can be rendered inside PrimoChromeShell or directly inside LookProvider-backed chrome
 * (StudioPage / OwnerAppPage) when theme === 'pro'.
 */
export function PrimoProBackdrop() {
  const { isPro, solidFallback, glassLite, reportGlassJank } = usePrimoTheme();

  // Lightweight runtime jank detector: if sustained scroll produces >= 4 consecutive
  // frames slower than 60ms while full blur(26px) is active, downgrade to glass-lite.
  useEffect(() => {
    if (!isPro || solidFallback || glassLite || typeof window === 'undefined') return;
    if (typeof window.requestAnimationFrame !== 'function') return;

    let rafId = 0;
    let lastTs = 0;
    let slowFrames = 0;
    let listening = false;
    let idleTimer = 0;

    const tick = (ts: number) => {
      if (lastTs > 0) {
        const delta = ts - lastTs;
        if (delta > 60 && delta < 500) {
          slowFrames += 1;
          if (slowFrames >= 4) {
            reportGlassJank();
            stop();
            return;
          }
        } else if (delta <= 36) {
          slowFrames = 0;
        }
      }
      lastTs = ts;
      if (listening) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const stop = () => {
      listening = false;
      lastTs = 0;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (idleTimer) {
        window.clearTimeout(idleTimer);
        idleTimer = 0;
      }
    };

    const onScroll = () => {
      if (!listening) {
        listening = true;
        lastTs = 0;
        rafId = window.requestAnimationFrame(tick);
      }
      if (idleTimer) window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(stop, 350);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      stop();
    };
  }, [isPro, solidFallback, glassLite, reportGlassJank]);

  if (!isPro) return null;

  return (
    <>
      {!solidFallback && <div className="primo-pro-bg" aria-hidden="true" />}
      <div className="primo-pro-tint" aria-hidden="true" />
    </>
  );
}

export function getChromeDataAttrs(ctx: {
  theme: 'pro' | 'speels';
  mode: 'light' | 'dark';
  reducedTransparency: boolean;
  moreContrast: boolean;
  solidFallback: boolean;
  glassLite: boolean;
}): Record<string, string | undefined> {
  return {
    'data-chrome-theme': ctx.theme,
    'data-chrome-mode': ctx.theme === 'pro' ? ctx.mode : undefined,
    'data-reduced-transparency': ctx.reducedTransparency ? 'true' : undefined,
    'data-more-contrast': ctx.moreContrast ? 'true' : undefined,
    'data-solid-fallback': ctx.solidFallback ? 'true' : undefined,
    'data-glass-lite': ctx.theme === 'pro' && ctx.glassLite ? 'true' : undefined,
  };
}

/**
 * Scoped root wrapper for Primo chrome screens (/me, /login, /signup, /auth/*).
 * In `speels` theme it renders the exact existing stage classes unchanged.
 * In `pro` theme it attaches `data-chrome-theme="pro"` and the fixed glass backdrop layers.
 */
export function PrimoChromeShell({
  className = 'primo-stage',
  as = 'div',
  dataSkin,
  dataTone,
  testId,
  children,
}: PrimoChromeShellProps) {
  const ctx = usePrimoTheme();
  const attrs = getChromeDataAttrs(ctx);
  const classes = [
    className,
    'primo-chrome-root',
    ctx.isPro ? 'primo-chrome-root--pro' : 'primo-chrome-root--speels',
    ctx.isPro && ctx.solidFallback ? 'primo-chrome-root--solid' : '',
    ctx.isPro && ctx.glassLite ? 'primo-chrome-root--lite' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const Tag = as;

  return (
    <Tag
      className={classes}
      data-skin={dataSkin}
      data-tone={dataTone}
      data-testid={testId}
      {...attrs}
    >
      <PrimoProBackdrop />
      {children}
    </Tag>
  );
}
