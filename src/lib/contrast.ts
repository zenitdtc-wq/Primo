/**
 * WCAG 2.1 color contrast utilities for Primo Looks (PRIMO_SPEC.md §14.3, §14.6).
 *
 * - Normal text requires >= 4.5:1
 * - Large text (>= 24px / 18.66px bold) and UI components require >= 3.0:1
 * - --p-on-accent picks #000000 or #FFFFFF (whichever yields higher contrast)
 * - Custom accents failing 4.5:1 against both black and white are rejected
 * - --p-accent-text falls back to --p-text whenever accent vs surface < 4.5:1
 *   (e.g. Werkplaats yellow #F2B705 is never used as text on a light surface)
 */

export const WCAG_AA_NORMAL = 4.5;
export const WCAG_AA_LARGE = 3.0;

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

const HEX6_RE = /^#([0-9a-fA-F]{6})$/;
const HEX3_RE = /^#([0-9a-fA-F]{3})$/;

export function normalizeHex(input: string): string | null {
  const trimmed = input.trim();
  const m6 = HEX6_RE.exec(trimmed);
  if (m6) {
    return `#${m6[1]!.toUpperCase()}`;
  }
  const m3 = HEX3_RE.exec(trimmed);
  if (m3) {
    const [r, g, b] = m3[1]!.split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return null;
}

export function parseHexColor(hex: string): RgbColor | null {
  const norm = normalizeHex(hex);
  if (!norm) return null;
  const raw = norm.slice(1);
  return {
    r: parseInt(raw.slice(0, 2), 16),
    g: parseInt(raw.slice(2, 4), 16),
    b: parseInt(raw.slice(4, 6), 16),
  };
}

export function extractHexColors(cssColorOrGradient: string): string[] {
  const matches = cssColorOrGradient.match(/#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3}\b/g) ?? [];
  return matches
    .map((m) => normalizeHex(m))
    .filter((v): v is string => v !== null);
}

function linearizeChannel(channel255: number): number {
  const s = channel255 / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const rgb = parseHexColor(hex);
  if (!rgb) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  return (
    0.2126 * linearizeChannel(rgb.r) +
    0.7152 * linearizeChannel(rgb.g) +
    0.0722 * linearizeChannel(rgb.b)
  );
}

export function contrastRatio(foregroundHex: string, backgroundHex: string): number {
  const l1 = relativeLuminance(foregroundHex);
  const l2 = relativeLuminance(backgroundHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export interface OnAccentResult {
  color: '#000000' | '#FFFFFF';
  ratio: number;
  valid: boolean;
}

/**
 * Computes --p-on-accent (#000000 or #FFFFFF) for a solid hex or CSS gradient accent.
 * Picks whichever gives the higher worst-case WCAG contrast across all hex stops.
 */
export function computeOnAccent(accent: string): OnAccentResult {
  const stops = extractHexColors(accent);
  if (stops.length === 0) {
    return { color: '#FFFFFF', ratio: 0, valid: false };
  }

  const minVsWhite = Math.min(...stops.map((c) => contrastRatio('#FFFFFF', c)));
  const minVsBlack = Math.min(...stops.map((c) => contrastRatio('#000000', c)));

  if (minVsBlack >= minVsWhite) {
    return {
      color: '#000000',
      ratio: Number(minVsBlack.toFixed(2)),
      valid: minVsBlack >= WCAG_AA_NORMAL,
    };
  }
  return {
    color: '#FFFFFF',
    ratio: Number(minVsWhite.toFixed(2)),
    valid: minVsWhite >= WCAG_AA_NORMAL,
  };
}

/**
 * Validates a custom 6-digit hex accent color per PRIMO_SPEC.md §14.3:
 * must reach >= 4.5:1 with either #000000 or #FFFFFF.
 */
export function isValidCustomAccent(hex: string): boolean {
  const norm = normalizeHex(hex);
  if (!norm) return false;
  return computeOnAccent(norm).valid;
}

/**
 * PRIMO_SPEC.md §14.3 accent-as-text rule:
 * Accent may be used as text color (labels, links) ONLY where it reaches >= 4.5:1
 * against the surface it sits on; otherwise text falls back to --p-text and the accent
 * stays on fills, borders, and bars (e.g. Werkplaats yellow #F2B705 on white).
 */
export function resolveAccentText(
  accent: string,
  surfaceHex: string,
  fallbackTextHex: string,
): { color: string; usesFallback: boolean; ratio: number } {
  const stops = extractHexColors(accent);
  const normSurface = normalizeHex(surfaceHex);
  if (stops.length === 0 || !normSurface) {
    return { color: fallbackTextHex, usesFallback: true, ratio: 0 };
  }

  const minRatio = Math.min(...stops.map((c) => contrastRatio(c, normSurface)));
  if (minRatio >= WCAG_AA_NORMAL) {
    return {
      color: stops.length === 1 ? stops[0]! : fallbackTextHex,
      usesFallback: stops.length !== 1,
      ratio: Number(minRatio.toFixed(2)),
    };
  }

  return {
    color: fallbackTextHex,
    usesFallback: true,
    ratio: Number(minRatio.toFixed(2)),
  };
}
