import '@/styles/looks.css';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  getLookBySlug,
  getLookGoogleFontsUrl,
  resolveEffectiveLookSlug,
  resolveLookCssVars,
  type LookBackgroundMode,
  type LookEdgesMode,
  type LookGlareMode,
  type NormalizedLook,
  type VenueLookPolicyContext,
} from '@/lib/looks';

export interface LookContextValue {
  look: NormalizedLook;
  effectiveSlug: string;
  accentColor: string;
  showPrimeurs: boolean;
  showStarterBadge: boolean;
  noCartoon: boolean;
  glare: LookGlareMode;
  background: LookBackgroundMode;
  edges: LookEdgesMode;
}

const LookContext = createContext<LookContextValue | null>(null);

export function useLook(): LookContextValue {
  const ctx = useContext(LookContext);
  if (!ctx) {
    const fallback = getLookBySlug('bistro');
    return {
      look: fallback,
      effectiveSlug: fallback.slug,
      accentColor: fallback.accentDefault,
      showPrimeurs: true,
      showStarterBadge: false,
      noCartoon: false,
      glare: 'random',
      background: 'foto',
      edges: 'spin',
    };
  }
  return ctx;
}

export interface LookProviderProps {
  lookSlug?: string | null;
  accentColor?: string | null;
  scheme?: string | null;
  coverUrl?: string | null;
  coverFocalX?: number | null;
  coverFocalY?: number | null;
  glare?: LookGlareMode;
  background?: LookBackgroundMode;
  edges?: LookEdgesMode;
  policy?: VenueLookPolicyContext;
  /** Set true inside embedded phone frames / gallery cards so root is not 100dvh */
  embedded?: boolean;
  /** Load Google Fonts dynamically for this Look (default true; disable inside 135-card admin grids) */
  loadFonts?: boolean;
  className?: string;
  testId?: string;
  children: ReactNode;
}

const FONT_LINK_ATTR = 'data-primo-look-fonts';

/**
 * Sets all --p-* custom properties on the hub root, computes --p-on-accent & --p-accent-text,
 * loads only the active Look's Google font families (display=swap), renders premium/Rust
 * translucent photo+veil layers, and cycles the single active dynamic edge (.edge-on).
 */
export function LookProvider({
  lookSlug,
  accentColor,
  scheme,
  coverUrl,
  coverFocalX = 0.5,
  coverFocalY = 0.5,
  glare = 'random',
  background = 'foto',
  edges = 'spin',
  policy,
  embedded = false,
  loadFonts = true,
  className,
  testId = 'hub-root',
  children,
}: LookProviderProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);

  const effectiveSlug = resolveEffectiveLookSlug(lookSlug, policy);
  const look = useMemo(() => getLookBySlug(effectiveSlug), [effectiveSlug]);

  const cssVars = useMemo(
    () => resolveLookCssVars(look, { accentColor, scheme }),
    [look, accentColor, scheme],
  );

  const showPrimeurs = look.rules.showPrimeurs && policy?.tone !== 'sober';
  const showStarterBadge =
    look.rules.starterBadge ||
    (Boolean(policy?.isStarter) &&
      ['idea', 'practice'].includes((policy?.starterPhase ?? 'idea').toLowerCase()));

  // Load ONLY the active Look's Google font families (§14.3)
  useEffect(() => {
    if (!loadFonts || typeof document === 'undefined') return;
    const href = getLookGoogleFontsUrl(look);
    const head = document.head;
    if (!head) return;

    const existing = head.querySelector<HTMLLinkElement>(`link[${FONT_LINK_ATTR}]`);
    if (!href) {
      existing?.remove();
      return;
    }

    if (existing) {
      if (existing.getAttribute('href') !== href) {
        existing.setAttribute('href', href);
        existing.setAttribute('data-look', look.slug);
      }
      return;
    }

    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.setAttribute(FONT_LINK_ATTR, 'true');
    link.setAttribute('data-look', look.slug);
    head.appendChild(link);
  }, [look, loadFonts]);

  // Dynamic edges (§14.1b, TH6): never more than ONE .edge-on element at a time, cycling every ~5s
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const clearAll = () => {
      root.querySelectorAll('.edge-on').forEach((el) => el.classList.remove('edge-on'));
    };

    if (!look.noCartoon || edges === 'off') {
      clearAll();
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      clearAll();
      return;
    }

    let idx = 0;
    const applyNext = () => {
      const candidates = Array.from(root.querySelectorAll<HTMLElement>('[data-edge-candidate]'));
      clearAll();
      if (candidates.length === 0) return;
      const target = candidates[idx % candidates.length];
      target?.classList.add('edge-on');
      idx = (idx + 1) % candidates.length;
    };

    applyNext();
    const timer = window.setInterval(applyNext, 5000);
    return () => {
      window.clearInterval(timer);
      clearAll();
    };
  }, [look.noCartoon, look.slug, edges]);

  const contextValue = useMemo<LookContextValue>(
    () => ({
      look,
      effectiveSlug,
      accentColor: cssVars['--p-accent'] ?? look.accentDefault,
      showPrimeurs,
      showStarterBadge,
      noCartoon: look.noCartoon,
      glare,
      background,
      edges,
    }),
    [look, effectiveSlug, cssVars, showPrimeurs, showStarterBadge, glare, background, edges],
  );

  const showPhotoBgLayer = look.noCartoon && background === 'foto';
  const fxPct = Math.round(Math.min(1, Math.max(0, coverFocalX ?? 0.5)) * 100);
  const fyPct = Math.round(Math.min(1, Math.max(0, coverFocalY ?? 0.5)) * 100);
  const bgLayerStyle: CSSProperties = coverUrl
    ? { backgroundImage: `url("${coverUrl}")`, backgroundPosition: `${fxPct}% ${fyPct}%` }
    : { backgroundImage: look.tokens.coverPlaceholder };

  return (
    <LookContext.Provider value={contextValue}>
      <div
        ref={rootRef}
        className={`primo-look-root${className ? ` ${className}` : ''}`}
        data-testid={testId}
        data-look={look.slug}
        data-th={look.noCartoon ? look.slug : undefined}
        data-no-cartoon={look.noCartoon ? 'true' : 'false'}
        data-align={look.align}
        data-has-texture={look.tokens.texture !== 'none' ? 'true' : 'false'}
        data-bg={showPhotoBgLayer ? 'foto' : undefined}
        data-edge={look.noCartoon && edges !== 'off' ? edges : undefined}
        data-glare={look.noCartoon && glare !== 'off' ? glare : undefined}
        data-embedded={embedded ? 'true' : undefined}
        style={cssVars as CSSProperties}
      >
        {showPhotoBgLayer && (
          <div className="primo-bglay" aria-hidden="true">
            <div className="primo-bgph" style={bgLayerStyle} />
            <div className="primo-veil" />
          </div>
        )}
        <div className="primo-look-content">{children}</div>
      </div>
    </LookContext.Provider>
  );
}
