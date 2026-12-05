import rawLooksJson from '../../design/looks/looks.json';
import rawColorSchemesJson from '../../seed/color_schemes.json';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { computeOnAccent, normalizeHex, resolveAccentText } from '@/lib/contrast';
import type { BusinessTypeSlug, CategoryTone } from '@/lib/categories';

export type LookGroup = 'standard' | 'stoer' | 'elegant' | 'rust';
export type LookGlareMode = 'random' | 'calm' | 'off';
export type LookBackgroundMode = 'foto' | 'off';
export type LookEdgesMode = 'spin' | 'pulse' | 'off';

export interface LookSample {
  name?: string;
  category_label?: string;
  tagline?: string;
  cta_primary?: string;
  cta_secondary?: string;
}

export interface NormalizedLook {
  slug: string;
  name: string;
  group: LookGroup;
  premium: boolean;
  noCartoon: boolean;
  bestFor: string;
  effectsNl: string;
  suggestedForNl: string;
  referenceFile: string | null;
  sample: LookSample;
  googleFamilies: string[];
  accentOptions: string[];
  accentDefault: string;
  coverMotif: string;
  coverHeightPx: number;
  align: 'left' | 'center';
  rules: {
    showPrimeurs: boolean;
    starterBadge: boolean;
  };
  tokens: {
    bg: string;
    surface: string;
    surface2: string;
    text: string;
    muted: string;
    line: string;
    accent: string;
    onAccent: string;
    header: string;
    onHeader: string;
    radius: string;
    radiusButton: string;
    fontHeading: string;
    fontBody: string;
    headingCase: string;
    headingStyle: string;
    headingWeight: string;
    coverBg: string;
    coverPlaceholder: string;
    shadow: string;
    texture: string;
  };
}

export interface ColorSchemeDef {
  key: string;
  name_nl: string;
  background: string;
  soft: string;
  text_on_background: string;
  contrast: number;
  body_text_on_background: boolean;
  primo_button: string;
  primo_button_text: string;
}

export interface VenueLookSettings {
  look_slug?: string;
  accent_color?: string;
  scheme?: string | null;
  glare?: LookGlareMode;
  background?: LookBackgroundMode;
  edges?: LookEdgesMode;
  draft?: {
    look_slug?: string;
    accent_color?: string;
    cover_url?: string | null;
    cover_focal_x?: number;
    cover_focal_y?: number;
    scheme?: string | null;
    glare?: LookGlareMode;
    background?: LookBackgroundMode;
    edges?: LookEdgesMode;
    saved_at?: string;
  };
}

export const COLOR_SCHEMES: ReadonlyArray<ColorSchemeDef> =
  rawColorSchemesJson as ColorSchemeDef[];

const SCHEME_MAP = new Map<string, ColorSchemeDef>(
  COLOR_SCHEMES.map((s) => [s.key.toLowerCase(), s]),
);

export function getColorScheme(key: string | null | undefined): ColorSchemeDef | null {
  if (!key) return null;
  return SCHEME_MAP.get(key.trim().toLowerCase()) ?? null;
}

function extractPrimaryFontFamily(fontStack: string): string | null {
  const first = (fontStack.split(',')[0] ?? '').trim().replace(/^['"]|['"]$/g, '');
  if (!first || /^(serif|sans-serif|monospace|system-ui)$/i.test(first)) {
    return null;
  }
  return first;
}

type RawLookEntry = (typeof rawLooksJson)['looks'][number];

function normalizeRawLook(raw: RawLookEntry): NormalizedLook {
  if ('colors' in raw && raw.colors) {
    const c = raw.colors;
    const f = raw.fonts;
    const s = raw.shape;
    const l = raw.layout;
    const onAccent = computeOnAccent(c.accent_default).color;
    const cardRadius = s.radius_px === 999 ? '18px' : `${s.radius_px}px`;
    const buttonRadius = s.button === 'pill' ? '999px' : `${s.radius_px}px`;

    return {
      slug: raw.slug,
      name: raw.name,
      group: 'standard',
      premium: false,
      noCartoon: false,
      bestFor: raw.best_for ?? '',
      effectsNl: '',
      suggestedForNl: '',
      referenceFile: raw.reference_file ?? null,
      sample: raw.sample ?? {},
      googleFamilies: [...(f.google_families ?? [])],
      accentOptions: [...(c.accent_options ?? [c.accent_default])],
      accentDefault: c.accent_default,
      coverMotif: l.cover_motif ?? 'none',
      coverHeightPx: l.cover_height_px ?? 104,
      align: l.align === 'center' ? 'center' : 'left',
      rules: {
        showPrimeurs: raw.rules?.show_primeurs !== false,
        starterBadge: Boolean(raw.rules?.starter_badge),
      },
      tokens: {
        bg: c.background,
        surface: c.surface,
        surface2: c.surface,
        text: c.text,
        muted: c.muted,
        line: c.line,
        accent: c.accent_default,
        onAccent,
        header: c.background,
        onHeader: c.text,
        radius: cardRadius,
        radiusButton: buttonRadius,
        fontHeading: f.heading,
        fontBody: f.body,
        headingCase: 'none',
        headingStyle: 'normal',
        headingWeight: '700',
        coverBg: c.cover_background,
        coverPlaceholder: 'none',
        shadow: 'none',
        texture: 'none',
      },
    };
  }

  // Premium Stoer / Elegant / Rust Look (§14.1b, §14.1c)
  const prem = raw as Extract<RawLookEntry, { tokens: Record<string, string> }>;
  const t = prem.tokens;
  const headingFam = extractPrimaryFontFamily(t['--p-font-heading'] ?? '');
  const bodyFam = extractPrimaryFontFamily(t['--p-font-body'] ?? '');
  const googleFamilies = Array.from(
    new Set([headingFam, bodyFam].filter((x): x is string => Boolean(x))),
  );
  const accent = t['--p-accent'] ?? '#2b6cf0';
  const accentHex = normalizeHex(accent);
  const accentOptions = accentHex ? [accentHex] : [];
  const group: LookGroup =
    prem.group === 'stoer' || prem.group === 'elegant' || prem.group === 'rust'
      ? prem.group
      : 'stoer';

  return {
    slug: prem.slug,
    name: prem.name,
    group,
    premium: Boolean(prem.premium),
    noCartoon: Boolean(prem.no_cartoon),
    bestFor: prem.suggested_for_nl ?? '',
    effectsNl: prem.effects_nl ?? '',
    suggestedForNl: prem.suggested_for_nl ?? '',
    referenceFile: null,
    sample: {},
    googleFamilies,
    accentOptions,
    accentDefault: accent,
    coverMotif: 'placeholder',
    coverHeightPx: 148,
    align: group === 'elegant' || group === 'rust' ? 'center' : 'left',
    rules: {
      showPrimeurs: true,
      starterBadge: false,
    },
    tokens: {
      bg: t['--p-bg'] ?? '#0a0a0b',
      surface: t['--p-surface'] ?? '#141518',
      surface2: t['--p-surface-2'] ?? t['--p-surface'] ?? '#1d1e22',
      text: t['--p-text'] ?? '#ffffff',
      muted: t['--p-muted'] ?? '#a2a5ab',
      line: t['--p-line'] ?? 'rgba(255,255,255,.14)',
      accent,
      onAccent: t['--p-on-accent'] ?? computeOnAccent(accent).color,
      header: t['--p-header'] ?? t['--p-bg'] ?? '#0a0a0b',
      onHeader: t['--p-on-header'] ?? t['--p-text'] ?? '#ffffff',
      radius: t['--p-radius'] ?? '4px',
      radiusButton: t['--p-radius-button'] ?? t['--p-radius'] ?? '4px',
      fontHeading: t['--p-font-heading'] ?? "'Inter', sans-serif",
      fontBody: t['--p-font-body'] ?? "'Inter', sans-serif",
      headingCase: t['--p-heading-case'] ?? 'none',
      headingStyle: t['--p-heading-style'] ?? 'normal',
      headingWeight: t['--p-heading-weight'] ?? '700',
      coverBg: t['--p-bg'] ?? '#0a0a0b',
      coverPlaceholder: t['--p-cover-placeholder'] ?? 'none',
      shadow: t['--p-shadow'] ?? 'none',
      texture: t['--p-texture'] ?? 'none',
    },
  };
}

export const ALL_LOOKS: ReadonlyArray<NormalizedLook> = rawLooksJson.looks.map(normalizeRawLook);
export const STANDARD_LOOKS: ReadonlyArray<NormalizedLook> = ALL_LOOKS.filter((l) => !l.premium);
export const PREMIUM_LOOKS: ReadonlyArray<NormalizedLook> = ALL_LOOKS.filter((l) => l.premium);

const LOOK_BY_SLUG = new Map<string, NormalizedLook>(
  ALL_LOOKS.map((l) => [l.slug.toLowerCase(), l]),
);

export function getLookBySlug(slug: string | null | undefined): NormalizedLook {
  const key = (slug ?? '').trim().toLowerCase();
  return LOOK_BY_SLUG.get(key) ?? LOOK_BY_SLUG.get('bistro')!;
}

export function isValidLookSlug(slug: string | null | undefined): boolean {
  if (!slug) return false;
  return LOOK_BY_SLUG.has(slug.trim().toLowerCase());
}

/**
 * Fetches active Look slugs from Supabase `looks` table with local JSON fallback.
 */
export async function fetchActiveLooks(): Promise<NormalizedLook[]> {
  if (!isSupabaseConfigured) {
    return [...ALL_LOOKS];
  }
  const { data, error } = await supabase
    .from('looks')
    .select('slug, active, sort_order')
    .eq('active', true)
    .order('sort_order', { ascending: true });

  if (error || !Array.isArray(data) || data.length === 0) {
    return [...ALL_LOOKS];
  }

  return data
    .map((row) => LOOK_BY_SLUG.get(String((row as { slug: string }).slug).toLowerCase()))
    .filter((l): l is NormalizedLook => Boolean(l));
}

export interface VenueLookPolicyContext {
  tone?: CategoryTone | null;
  isStarter?: boolean;
  starterPhase?: string | null;
}

export function isSoberVenue(ctx?: VenueLookPolicyContext): boolean {
  return ctx?.tone === 'sober';
}

export function isStarterPreActive(ctx?: VenueLookPolicyContext): boolean {
  if (!ctx?.isStarter) return false;
  const phase = (ctx.starterPhase ?? 'idea').toLowerCase();
  return phase === 'idea' || phase === 'practice';
}

/**
 * Enforces PRIMO_SPEC.md §14.3 Look restrictions:
 * - Sober categories may only choose Sereen or Atelier.
 * - Starters in phase idea/practice use Start.
 * - Every other venue may freely choose any Look (standard, Stoer, Elegant, Rust).
 */
export function isLookAllowedForVenue(
  lookSlug: string,
  ctx?: VenueLookPolicyContext,
): boolean {
  const slug = lookSlug.trim().toLowerCase();
  if (!LOOK_BY_SLUG.has(slug)) return false;
  if (isSoberVenue(ctx)) {
    return slug === 'sereen' || slug === 'atelier';
  }
  if (isStarterPreActive(ctx)) {
    return slug === 'start';
  }
  return true;
}

export function resolveEffectiveLookSlug(
  requestedSlug: string | null | undefined,
  ctx?: VenueLookPolicyContext,
): string {
  const candidate = (requestedSlug ?? '').trim().toLowerCase();
  if (isSoberVenue(ctx)) {
    return candidate === 'atelier' ? 'atelier' : 'sereen';
  }
  if (isStarterPreActive(ctx)) {
    return 'start';
  }
  return LOOK_BY_SLUG.has(candidate) ? candidate : 'bistro';
}

/**
 * Builds the exact Google Fonts CSS2 URL for ONLY the active Look's 1–2 font families
 * with font-display: swap (PRIMO_SPEC.md §14.3).
 */
const GOOGLE_FONT_SPEC: Readonly<Record<string, string>> = {
  Fraunces: 'Fraunces:opsz,wght@9..144,600;9..144,700',
  Inter: 'Inter:wght@400;500;600',
  'DM Serif Display': 'DM+Serif+Display',
  'DM Sans': 'DM+Sans:wght@400;500;700',
  'Cormorant Garamond': 'Cormorant+Garamond:ital,wght@0,500;0,600;1,500',
  Jost: 'Jost:wght@400;500;600',
  Archivo: 'Archivo:wght@400;500;700;900',
  'Space Grotesk': 'Space+Grotesk:wght@500;700',
  'Playfair Display': 'Playfair+Display:wght@500;600',
  Karla: 'Karla:wght@400;500;700',
  Cormorant: 'Cormorant:wght@500;600',
  Montserrat: 'Montserrat:wght@400;500',
  Lora: 'Lora:wght@500;600',
  'Source Sans 3': 'Source+Sans+3:wght@400;500;600',
  'Bricolage Grotesque': 'Bricolage+Grotesque:opsz,wght@12..96,600;12..96,800',
  'Archivo Narrow': 'Archivo+Narrow:wght@600;700',
  'Barlow Condensed': 'Barlow+Condensed:ital,wght@1,700;1,800',
  'Barlow Semi Condensed': 'Barlow+Semi+Condensed:wght@400;500;600',
  'Big Shoulders Display': 'Big+Shoulders+Display:wght@800;900',
  'IBM Plex Sans Condensed': 'IBM+Plex+Sans+Condensed:wght@400;500;600',
  'Bodoni Moda': 'Bodoni+Moda:opsz,wght@6..96,500;6..96,600',
  'Gilda Display': 'Gilda+Display',
  Manrope: 'Manrope:wght@400;500;600',
  'Shippori Mincho': 'Shippori+Mincho:wght@500;700',
  'Zen Old Mincho': 'Zen+Old+Mincho:wght@500;700',
  'Zen Maru Gothic': 'Zen+Maru+Gothic:wght@500;700',
  'Zen Kaku Gothic New': 'Zen+Kaku+Gothic+New:wght@400;500;700',
};

export function getLookGoogleFontsUrl(look: NormalizedLook): string | null {
  const families = look.googleFamilies
    .slice(0, 2)
    .map((fam) => GOOGLE_FONT_SPEC[fam] ?? encodeURIComponent(fam).replace(/%20/g, '+'));
  if (families.length === 0) return null;
  return `https://fonts.googleapis.com/css2?${families.map((f) => `family=${f}`).join('&')}&display=swap`;
}

/**
 * Computes the complete --p-* CSS custom properties map for a Look + optional accent/scheme.
 * Tokens from design/looks/looks.json (--p-bg, --p-surface, --p-text, --p-muted, --p-line)
 * are passed through verbatim with zero runtime contrast mutation.
 */
export function resolveLookCssVars(
  look: NormalizedLook,
  options?: {
    accentColor?: string | null;
    scheme?: string | null;
  },
): Record<string, string> {
  const customHex = options?.accentColor ? normalizeHex(options.accentColor) : null;
  // Premium looks keep their signature accent unless an explicit valid custom hex override is given
  const activeAccent =
    !look.premium && customHex
      ? customHex
      : look.premium && customHex && normalizeHex(look.accentDefault) && customHex !== normalizeHex(look.accentDefault)
        ? customHex
        : look.tokens.accent;

  const computedOnAccent =
    activeAccent === look.tokens.accent && look.premium
      ? look.tokens.onAccent
      : computeOnAccent(activeAccent).color;

  // §14.3: Accent used as text only when >= 4.5:1 on surface; otherwise falls back to --p-text
  const accentText = resolveAccentText(activeAccent, look.tokens.surface, look.tokens.text).color;

  // W20: active color scheme overrides header color for standard Looks
  const schemeDef = !look.noCartoon ? getColorScheme(options?.scheme) : null;
  const headerBg = schemeDef ? schemeDef.background : look.tokens.header;
  const onHeader = schemeDef ? schemeDef.text_on_background : look.tokens.onHeader;

  return {
    '--p-bg': look.tokens.bg,
    '--p-surface': look.tokens.surface,
    '--p-surface-2': look.tokens.surface2,
    '--p-text': look.tokens.text,
    '--p-muted': look.tokens.muted,
    '--p-line': look.tokens.line,
    '--p-accent': activeAccent,
    '--p-accent-text': accentText,
    '--p-on-accent': computedOnAccent,
    '--p-header': headerBg,
    '--p-on-header': onHeader,
    '--p-radius': look.tokens.radius,
    '--p-radius-button': look.tokens.radiusButton,
    '--p-font-heading': look.tokens.fontHeading,
    '--p-font-body': look.tokens.fontBody,
    '--p-align': look.align,
    '--p-cover-bg': look.tokens.coverBg,
    '--p-cover-placeholder': look.tokens.coverPlaceholder,
    '--p-shadow': look.tokens.shadow,
    '--p-texture': look.tokens.texture,
    '--p-heading-case': look.tokens.headingCase,
    '--p-heading-style': look.tokens.headingStyle,
    '--p-heading-weight': look.tokens.headingWeight,
  };
}

/**
 * PRIMO_SPEC.md §14.3 business-type CTA i18n keys.
 */
export function resolveBusinessTypeCtas(
  businessType: BusinessTypeSlug | string | null | undefined,
  ctx?: VenueLookPolicyContext,
): { primaryKey: string; secondaryKey: string } {
  if (isSoberVenue(ctx)) {
    return { primaryKey: 'cta.soberCall', secondaryKey: 'cta.soberTalk' };
  }
  if (isStarterPreActive(ctx)) {
    return { primaryKey: 'cta.starterNotify', secondaryKey: 'starter.portfolio' };
  }
  switch (businessType) {
    case 'horeca':
      return { primaryKey: 'cta.horecaReserve', secondaryKey: 'cta.horecaOrder' };
    case 'appointment':
      return { primaryKey: 'cta.appointmentBook', secondaryKey: 'cta.viewServices' };
    case 'capacity':
      return { primaryKey: 'cta.capacityBook', secondaryKey: 'cta.viewPackages' };
    case 'shop':
      return { primaryKey: 'cta.shopOrder', secondaryKey: 'cta.shopPrerequest' };
    case 'mobile':
      return { primaryKey: 'cta.mobileBook', secondaryKey: 'cta.viewServices' };
    case 'quote':
      return { primaryKey: 'cta.quoteRequest', secondaryKey: 'cta.viewServices' };
    default:
      return { primaryKey: 'cta.horecaReserve', secondaryKey: 'cta.viewCatalog' };
  }
}
