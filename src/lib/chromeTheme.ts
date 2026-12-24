export type PrimoChromeTheme = 'pro' | 'speels';
export type PrimoChromeMode = 'light' | 'dark';

export const CHROME_THEME_STORAGE_KEY = 'primo:chrome-theme';
export const CHROME_MODE_STORAGE_KEY = 'primo:chrome-mode';

export const DEFAULT_CHROME_THEME: PrimoChromeTheme = 'pro';
export const DEFAULT_CHROME_MODE: PrimoChromeMode = 'light';

interface NavigatorConnectionLike {
  saveData?: boolean;
}

interface NavigatorHardwareLike {
  hardwareConcurrency?: number;
  deviceMemory?: number;
  connection?: NavigatorConnectionLike;
}

export function safeMatchMedia(query: string): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return Boolean(window.matchMedia(query).matches);
  } catch {
    return false;
  }
}

export function readStoredChromeTheme(): PrimoChromeTheme {
  if (typeof window === 'undefined') return DEFAULT_CHROME_THEME;
  try {
    const raw = window.localStorage.getItem(CHROME_THEME_STORAGE_KEY);
    if (raw === 'pro' || raw === 'speels') return raw;
  } catch {
    // Ignore storage access errors (private browsing / restricted iframes).
  }
  return DEFAULT_CHROME_THEME;
}

export function writeStoredChromeTheme(theme: PrimoChromeTheme): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CHROME_THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage access errors.
  }
}

export function readStoredChromeMode(): PrimoChromeMode {
  if (typeof window === 'undefined') return DEFAULT_CHROME_MODE;
  try {
    const raw = window.localStorage.getItem(CHROME_MODE_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark') return raw;
  } catch {
    // Ignore storage access errors.
  }
  return safeMatchMedia('(prefers-color-scheme: dark)') ? 'dark' : DEFAULT_CHROME_MODE;
}

export function writeStoredChromeMode(mode: PrimoChromeMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CHROME_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage access errors.
  }
}

export function prefersReducedMotion(): boolean {
  return safeMatchMedia('(prefers-reduced-motion: reduce)');
}

export function isSaveDataEnabled(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & NavigatorHardwareLike;
  return Boolean(nav.connection?.saveData);
}

export function shouldUseStreetPosterOnly(): boolean {
  return prefersReducedMotion() || isSaveDataEnabled();
}

export function prefersReducedTransparency(): boolean {
  return safeMatchMedia('(prefers-reduced-transparency: reduce)');
}

export function prefersMoreContrast(): boolean {
  return safeMatchMedia('(prefers-contrast: more)');
}

/**
 * Glass lite mode keeps 60fps scroll on mid/low-end phones by downgrading heavy
 * backdrop-filter blur(26px) to blur(12px) or solid --pro-glass-strong when:
 * - navigator.hardwareConcurrency <= 4 (when available)
 * - navigator.deviceMemory <= 4 (when available)
 */
export function isLowPowerDeviceForGlass(navOverride?: NavigatorHardwareLike): boolean {
  const nav =
    navOverride ??
    (typeof navigator !== 'undefined' ? (navigator as Navigator & NavigatorHardwareLike) : undefined);
  if (!nav) return false;
  if (typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0 && nav.hardwareConcurrency <= 4) {
    return true;
  }
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0 && nav.deviceMemory <= 4) {
    return true;
  }
  return false;
}

export interface ChromeFallbackFlags {
  reducedTransparency: boolean;
  moreContrast: boolean;
  solidFallback: boolean;
  glassLite: boolean;
}

export function readChromeFallbackFlags(jankDetected = false): ChromeFallbackFlags {
  const reducedTransparency = prefersReducedTransparency();
  const moreContrast = prefersMoreContrast();
  const solidFallback = reducedTransparency || moreContrast;
  const glassLite = !solidFallback && (jankDetected || isLowPowerDeviceForGlass());
  return {
    reducedTransparency,
    moreContrast,
    solidFallback,
    glassLite,
  };
}
