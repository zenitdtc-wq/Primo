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
  DEFAULT_LOOK_SLUG,
  getLookBySlug,
  getLookGoogleFontsUrl,
  normalizeBgClarityMode,
  resolveEffectiveLookSlug,
  resolveLookCssVars,
  type LookBackgroundMode,
  type LookBgClarityMode,
  type LookEdgesMode,
  type LookGlareMode,
  type NormalizedLook,
  type VenueLookPolicyContext,
} from '@/lib/looks';
import { resolveBackgroundVariantUrl } from '@/lib/imageResize';
import { getSectorMotifDefinition } from '@/lib/sectorMotifs';

export interface LookContextValue {
  look: NormalizedLook;
  effectiveSlug: string;
  accentColor: string;
  scheme: string | null;
  showPrimeurs: boolean;
  showStarterBadge: boolean;
  noCartoon: boolean;
  glare: LookGlareMode;
  background: LookBackgroundMode;
  bgMode: LookBgClarityMode;
  edges: LookEdgesMode;
  motifsEnabled: boolean;
  categorySlug: string | null;
  businessType: string | null;
}

const LookContext = createContext<LookContextValue | null>(null);

export function useLook(): LookContextValue {
  const ctx = useContext(LookContext);
  if (!ctx) {
    const fallback = getLookBySlug(DEFAULT_LOOK_SLUG);
    return {
      look: fallback,
      effectiveSlug: fallback.slug,
      accentColor: fallback.accentDefault,
      scheme: null,
      showPrimeurs: true,
      showStarterBadge: false,
      noCartoon: false,
      glare: 'random',
      background: 'foto',
      bgMode: 'sfeer',
      edges: 'spin',
      motifsEnabled: true,
      categorySlug: null,
      businessType: null,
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
  bgImageUrl?: string | null;
  bgFocalX?: number | null;
  bgFocalY?: number | null;
  bgMode?: LookBgClarityMode;
  glare?: LookGlareMode;
  background?: LookBackgroundMode;
  edges?: LookEdgesMode;
  motifsEnabled?: boolean;
  categorySlug?: string | null;
  businessType?: string | null;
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

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Sets all --p-* custom properties on the hub root, computes --p-on-accent & --p-accent-text,
 * loads only the active Look's Google font families (display=swap), renders Cartoon 3-tone
 * shard+motif layers or sleek translucent photo+veil layers, cycles the single active dynamic
 * edge (.edge-on), and applies demo-matched random/calm glare timings.
 */
export function LookProvider({
  lookSlug,
  accentColor,
  scheme,
  coverUrl,
  coverFocalX = 0.5,
  coverFocalY = 0.5,
  bgImageUrl = null,
  bgFocalX = null,
  bgFocalY = null,
  bgMode = 'sfeer',
  glare = 'random',
  background = 'foto',
  edges = 'spin',
  motifsEnabled = true,
  categorySlug = null,
  businessType = null,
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

  // Dynamic edges (§14.1b, demo edgeCycle): never more than ONE .edge-on at a time, cycling every 5.2s
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const clearAll = () => {
      root.querySelectorAll('.edge-on').forEach((el) => el.classList.remove('edge-on'));
    };

    if (!look.noCartoon || edges === 'off' || prefersReducedMotion()) {
      clearAll();
      return;
    }

    let idx = 0;
    const applyNext = () => {
      const candidates = Array.from(
        root.querySelectorAll<HTMLElement>('[data-edge-candidate]'),
      ).filter((el) => !el.closest('.primo-game-surface'));
      clearAll();
      if (candidates.length === 0) return;
      const target = candidates[idx % candidates.length];
      target?.classList.add('edge-on');
      idx = (idx + 1) % candidates.length;
    };

    applyNext();
    const timer = window.setInterval(applyNext, 5200);
    return () => {
      window.clearInterval(timer);
      clearAll();
    };
  }, [look.noCartoon, look.slug, edges]);

  // Glare timings (demo glareTimes): only on strict Looks, disabled for prefers-reduced-motion
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const targets = Array.from(
      root.querySelectorAll<HTMLElement>('[data-glare-target], .primo-hub-btn--primary'),
    ).filter((el) => !el.closest('.primo-game-surface'));

    if (!look.noCartoon || glare === 'off' || prefersReducedMotion()) {
      targets.forEach((el) => {
        el.style.removeProperty('--p-glare-delay');
        el.style.removeProperty('--p-glare-duration');
      });
      return;
    }

    targets.forEach((el, i) => {
      if (glare === 'random') {
        const delay = (-Math.random() * 9).toFixed(2);
        const duration = (5 + Math.random() * 7).toFixed(2);
        el.style.setProperty('--p-glare-delay', `${delay}s`);
        el.style.setProperty('--p-glare-duration', `${duration}s`);
      } else {
        el.style.setProperty('--p-glare-delay', `${(i * 1.3).toFixed(1)}s`);
        el.style.setProperty('--p-glare-duration', '9s');
      }
    });
  }, [look.noCartoon, look.slug, glare]);

  const normalizedBgMode = normalizeBgClarityMode(bgMode);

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
      bgMode: normalizedBgMode,
      edges,
      motifsEnabled,
      categorySlug: categorySlug ?? null,
      businessType: businessType ?? null,
      scheme: scheme ?? null,
    }),
    [
      look,
      effectiveSlug,
      cssVars,
      scheme,
      showPrimeurs,
      showStarterBadge,
      glare,
      background,
      normalizedBgMode,
      edges,
      motifsEnabled,
      categorySlug,
      businessType,
    ],
  );

  const isCartoon = look.slug === 'cartoon';
  const showCartoonMotifs = isCartoon && motifsEnabled;
  const motifDef = useMemo(
    () => getSectorMotifDefinition(categorySlug, businessType),
    [categorySlug, businessType],
  );
  const showPhotoBgLayer = look.noCartoon && background === 'foto';
  const hasSeparateBg = Boolean(bgImageUrl && bgImageUrl.trim().length > 0);
  const rawBgUrl = hasSeparateBg ? bgImageUrl : coverUrl;
  const effectiveBgUrl = resolveBackgroundVariantUrl(rawBgUrl, normalizedBgMode);
  const fxSource = hasSeparateBg ? (bgFocalX ?? 0.5) : (coverFocalX ?? 0.5);
  const fySource = hasSeparateBg ? (bgFocalY ?? 0.5) : (coverFocalY ?? 0.5);
  const fxPct = Math.round(Math.min(1, Math.max(0, fxSource)) * 100);
  const fyPct = Math.round(Math.min(1, Math.max(0, fySource)) * 100);
  const bgLayerStyle: CSSProperties = effectiveBgUrl
    ? { backgroundImage: `url("${effectiveBgUrl}")`, backgroundPosition: `${fxPct}% ${fyPct}%` }
    : { backgroundImage: cssVars['--p-blur-blobs'] ?? look.tokens.coverPlaceholder };

  const motifPatternId = embedded ? `primo-mot-emb-${testId}` : `primo-mot-${testId}`;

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
        data-bg={showPhotoBgLayer ? 'foto' : 'off'}
        data-bg-mode={showPhotoBgLayer ? normalizedBgMode : undefined}
        data-motifs={showCartoonMotifs ? motifDef.key : 'off'}
        data-edge={look.noCartoon && edges !== 'off' ? edges : undefined}
        data-glare={look.noCartoon && glare !== 'off' ? glare : undefined}
        data-embedded={embedded ? 'true' : undefined}
        style={cssVars as CSSProperties}
      >
        {isCartoon && (
          <div className="primo-cartoon-bg" aria-hidden="true">
            <svg viewBox="0 0 390 800" preserveAspectRatio="none">
              <polygon
                points="0,0 200,0 70,800 0,800"
                fill="var(--p-cartoon-light, #FFCF66)"
                opacity="0.6"
              />
              <polygon
                points="200,0 260,0 150,350 210,350 60,800 90,800 280,320 230,320 390,0"
                fill="var(--p-cartoon-light, #FFCF66)"
                opacity="0.4"
              />
              <polygon
                points="390,150 390,800 270,800 345,400 300,400"
                fill="var(--p-cartoon-deep, #E08E0B)"
                opacity="0.55"
              />
            </svg>
            {showCartoonMotifs && (
              <svg className="primo-cartoon-motifs" data-motif={motifDef.key}>
                <defs>
                  <pattern
                    id={motifPatternId}
                    width="64"
                    height="64"
                    patternUnits="userSpaceOnUse"
                    dangerouslySetInnerHTML={{ __html: motifDef.patternSvg }}
                  />
                </defs>
                <rect width="100%" height="100%" fill={`url(#${motifPatternId})`} />
              </svg>
            )}
          </div>
        )}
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
