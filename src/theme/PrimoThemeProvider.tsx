import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_CHROME_MODE,
  DEFAULT_CHROME_THEME,
  readChromeFallbackFlags,
  readStoredChromeMode,
  readStoredChromeTheme,
  writeStoredChromeMode,
  writeStoredChromeTheme,
  type ChromeFallbackFlags,
  type PrimoChromeMode,
  type PrimoChromeTheme,
} from '@/lib/chromeTheme';

export interface PrimoThemeContextValue extends ChromeFallbackFlags {
  theme: PrimoChromeTheme;
  mode: PrimoChromeMode;
  isPro: boolean;
  setTheme: (next: PrimoChromeTheme) => void;
  setMode: (next: PrimoChromeMode) => void;
  reportGlassJank: () => void;
}

const PrimoThemeContext = createContext<PrimoThemeContextValue>({
  theme: DEFAULT_CHROME_THEME,
  mode: DEFAULT_CHROME_MODE,
  isPro: true,
  reducedTransparency: false,
  moreContrast: false,
  solidFallback: false,
  glassLite: false,
  setTheme: () => {},
  setMode: () => {},
  reportGlassJank: () => {},
});

/**
 * Provides user-selectable Primo chrome theme (`pro` | `speels`) and Pro appearance (`light` | `dark`).
 * Strictly NEVER sets classes or attributes on <html> or <body> — scoping happens ONLY on
 * Primo chrome roots (Studio, /zaak, /me, login/signup) so customer venue pages (/v/:slug)
 * remain byte-identical.
 */
export function PrimoThemeProvider({
  children,
  initialTheme,
  initialMode,
}: {
  children: ReactNode;
  initialTheme?: PrimoChromeTheme;
  initialMode?: PrimoChromeMode;
}) {
  const [theme, setThemeState] = useState<PrimoChromeTheme>(
    () => initialTheme ?? readStoredChromeTheme(),
  );
  const [mode, setModeState] = useState<PrimoChromeMode>(
    () => initialMode ?? readStoredChromeMode(),
  );
  const [jankDetected, setJankDetected] = useState(false);
  const [fallbacks, setFallbacks] = useState<ChromeFallbackFlags>(() =>
    readChromeFallbackFlags(false),
  );

  useEffect(() => {
    setFallbacks(readChromeFallbackFlags(jankDetected));
  }, [jankDetected]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const queries = [
      '(prefers-reduced-transparency: reduce)',
      '(prefers-contrast: more)',
    ];
    const mqls: MediaQueryList[] = [];
    const refresh = () => setFallbacks(readChromeFallbackFlags(jankDetected));

    for (const q of queries) {
      try {
        const mql = window.matchMedia(q);
        mqls.push(mql);
        if (typeof mql.addEventListener === 'function') {
          mql.addEventListener('change', refresh);
        }
      } catch {
        // Ignore unsupported media queries in jsdom / legacy browsers.
      }
    }

    return () => {
      for (const mql of mqls) {
        if (typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', refresh);
        }
      }
    };
  }, [jankDetected]);

  const setTheme = useCallback((next: PrimoChromeTheme) => {
    setThemeState(next);
    writeStoredChromeTheme(next);
  }, []);

  const setMode = useCallback((next: PrimoChromeMode) => {
    setModeState(next);
    writeStoredChromeMode(next);
  }, []);

  const reportGlassJank = useCallback(() => {
    setJankDetected(true);
  }, []);

  const value = useMemo<PrimoThemeContextValue>(
    () => ({
      theme,
      mode,
      isPro: theme === 'pro',
      reducedTransparency: fallbacks.reducedTransparency,
      moreContrast: fallbacks.moreContrast,
      solidFallback: fallbacks.solidFallback,
      glassLite: fallbacks.glassLite,
      setTheme,
      setMode,
      reportGlassJank,
    }),
    [theme, mode, fallbacks, setTheme, setMode, reportGlassJank],
  );

  return <PrimoThemeContext.Provider value={value}>{children}</PrimoThemeContext.Provider>;
}

export function usePrimoTheme(): PrimoThemeContextValue {
  return useContext(PrimoThemeContext);
}
