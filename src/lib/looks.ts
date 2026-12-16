import rawLooksJson from '../../design/looks/looks.json';
import rawColorSchemesJson from '../../seed/color_schemes.json';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { computeOnAccent, extractHexColors, normalizeHex, resolveAccentText } from '@/lib/contrast';
import type { BusinessTypeSlug, CategoryTone } from '@/lib/categories';

export type LookGroup = 'speels' | 'standard' | 'stoer' | 'elegant' | 'rust';
export type LookGlareMode = 'random' | 'calm' | 'off';
export type LookBackgroundMode = 'foto' | 'off';
export type LookEdgesMode = 'spin' | 'pulse' | 'off';

export const DEFAULT_LOOK_SLUG = 'cartoon';

export interface CartoonSchemeShades {
  base: string;
  light: string;
  deep: string;
}

/**
 * 3-tone shards palette per Cartoon color scheme (matching public/demo/index.html SCH
 * plus the extended schemes in seed/color_schemes.json).
 */
export const CARTOON_SCHEME_SHADES: Readonly<Record<string, CartoonSchemeShades>> = {
  mango: { base: '#FFB627', light: '#FFCF66', deep: '#E08E0B' },
  framboos: { base: '#E8336D', light: '#F36A93', deep: '#B81E50' },
  lagune: { base: '#00A6A6', light: '#35C4C4', deep: '#047A7A' },
  elektrisch: { base: '#3A4DFF', light: '#6C7BFF', deep: '#2232C4' },
  pruim: { base: '#7B2CBF', light: '#9B5AD6', deep: '#5A1D93' },
  limoen: { base: '#A6E22E', light: '#C4F066', deep: '#7BB016' },
  zonsondergang: { base: '#FF6B35', light: '#FF976D', deep: '#D14B1A' },
  rustig: { base: '#F6F1E7', light: '#FFFFFF', deep: '#E5DCCB' },
};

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
  descriptionKey: string;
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
    edge: string;
    radius: string;
    radiusButton: string;
    fontHeading: string;
    fontBody: string;
    headingCase: string;
    headingStyle: string;
    headingWeight: string;
    letterSpacing: string;
    coverBg: string;
    coverPlaceholder: string;
    shadow: string;
    texture: string;
    textureSize: string;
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
    const isCartoon = raw.slug === 'cartoon';
    const cardRadius = s.radius_px === 999 ? '18px' : `${s.radius_px}px`;
    const buttonRadius = isCartoon
      ? '12px'
      : s.button === 'pill'
        ? '999px'
        : `${s.radius_px}px`;
    const rawGroup = 'group' in raw ? raw.group : undefined;
    const group: LookGroup = rawGroup === 'speels' ? 'speels' : 'standard';

    return {
      slug: raw.slug,
      name: raw.name,
      group,
      premium: false,
      noCartoon: false,
      descriptionKey: `looks.${raw.slug}Desc`,
      bestFor: raw.best_for ?? '',
      effectsNl: '',
      suggestedForNl: '',
      referenceFile: 'reference_file' in raw ? (raw.reference_file ?? null) : null,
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
        surface2: isCartoon ? '#FFF4D6' : c.surface,
        text: c.text,
        muted: c.muted,
        line: c.line,
        accent: c.accent_default,
        onAccent: isCartoon ? '#10142A' : onAccent,
        header: c.background,
        onHeader: c.text,
        edge: c.accent_default,
        radius: cardRadius,
        radiusButton: buttonRadius,
        fontHeading: f.heading,
        fontBody: f.body,
        headingCase: isCartoon ? 'uppercase' : 'none',
        headingStyle: 'normal',
        headingWeight: isCartoon ? '400' : '700',
        letterSpacing: isCartoon ? '0.02em' : '0',
        coverBg: c.cover_background,
        coverPlaceholder: 'none',
        shadow: isCartoon ? '4px 4px 0 #10142a' : 'none',
        texture: 'none',
        textureSize: 'auto',
      },
    };
  }

  // Premium Stoer / Elegant / Rust Look (§14.1b, §14.1c, public/demo/index.html THEMES)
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
    descriptionKey: `looks.${prem.slug}Desc`,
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
      edge: t['--p-edge'] ?? accentHex ?? '#ffffff',
      radius: t['--p-radius'] ?? '4px',
      radiusButton: t['--p-radius-button'] ?? t['--p-radius'] ?? '4px',
      fontHeading: t['--p-font-heading'] ?? "'Inter', sans-serif",
      fontBody: t['--p-font-body'] ?? "'Inter', sans-serif",
      headingCase: t['--p-heading-case'] ?? 'none',
      headingStyle: t['--p-heading-style'] ?? 'normal',
      headingWeight: t['--p-heading-weight'] ?? '700',
      letterSpacing: t['--p-letter-spacing'] ?? '0',
      coverBg: t['--p-bg'] ?? '#0a0a0b',
      coverPlaceholder: t['--p-cover-placeholder'] ?? 'none',
      shadow: t['--p-shadow'] ?? 'none',
      texture: t['--p-texture'] ?? 'none',
      textureSize: t['--p-texture-size'] ?? 'auto',
    },
  };
}

export const ALL_LOOKS: ReadonlyArray<NormalizedLook> = rawLooksJson.looks.map(normalizeRawLook);
export const STANDARD_LOOKS: ReadonlyArray<NormalizedLook> = ALL_LOOKS.filter(
  (l) => l.group === 'standard',
);
export const PREMIUM_LOOKS: ReadonlyArray<NormalizedLook> = ALL_LOOKS.filter((l) => l.premium);
export const DEMO_LOOKS: ReadonlyArray<NormalizedLook> = ALL_LOOKS.filter(
  (l) => l.group === 'speels' || l.premium,
);

const LOOK_BY_SLUG = new Map<string, NormalizedLook>(
  ALL_LOOKS.map((l) => [l.slug.toLowerCase(), l]),
);

export function getLookBySlug(slug: string | null | undefined): NormalizedLook {
  const key = (slug ?? '').trim().toLowerCase();
  return LOOK_BY_SLUG.get(key) ?? LOOK_BY_SLUG.get(DEFAULT_LOOK_SLUG)!;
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
  return LOOK_BY_SLUG.has(candidate) ? candidate : DEFAULT_LOOK_SLUG;
}

/**
 * Builds the exact Google Fonts CSS2 URL for ONLY the active Look's 1–2 font families
 * with font-display: swap (PRIMO_SPEC.md §14.3, synced with public/demo/index.html).
 */
const GOOGLE_FONT_SPEC: Readonly<Record<string, string>> = {
  Nunito: 'Nunito:wght@500;700',
  Fraunces: 'Fraunces:opsz,wght@9..144,600;9..144,700',
  Inter: 'Inter:wght@400;500;600',
  'DM Serif Display': 'DM+Serif+Display',
  'DM Sans': 'DM+Sans:wght@400;500;700',
  'Cormorant Garamond': 'Cormorant+Garamond:ital,wght@0,500;0,600;1,500',
  Jost: 'Jost:wght@400;500;600',
  Archivo: 'Archivo:wght@400;500;700;900',
  'Space Grotesk': 'Space+Grotesk:wght@500;700',
  'Playfair Display': 'Playfair+Display:wght@500;600;700',
  Karla: 'Karla:wght@400;500;700',
  Cormorant: 'Cormorant:wght@500;600',
  Montserrat: 'Montserrat:wght@400;500',
  Lora: 'Lora:wght@500;600',
  'Source Sans 3': 'Source+Sans+3:wght@400;500;600',
  'Bricolage Grotesque': 'Bricolage+Grotesque:opsz,wght@12..96,600;12..96,800',
  'Archivo Narrow': 'Archivo+Narrow:wght@500;600;700',
  'Barlow Condensed': 'Barlow+Condensed:ital,wght@0,700;1,800',
  'Barlow Semi Condensed': 'Barlow+Semi+Condensed:wght@400;500;600',
  'Big Shoulders Display': 'Big+Shoulders+Display:wght@800;900',
  'IBM Plex Sans Condensed': 'IBM+Plex+Sans+Condensed:wght@400;500;600',
  'Bodoni Moda': 'Bodoni+Moda:ital,opsz,wght@0,6..96,500;1,6..96,400',
  'Gilda Display': 'Gilda+Display',
  Manrope: 'Manrope:wght@400;500;600;700',
  'Shippori Mincho': 'Shippori+Mincho:wght@500;600;700',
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
  const isCartoon = look.slug === 'cartoon';
  const customHex = options?.accentColor ? normalizeHex(options.accentColor) : null;

  if (isCartoon) {
    const schemeKey = (options?.scheme ?? 'mango').trim().toLowerCase();
    const schemeDef = getColorScheme(schemeKey) ?? getColorScheme('mango')!;
    const shades = CARTOON_SCHEME_SHADES[schemeDef.key] ?? CARTOON_SCHEME_SHADES.mango!;
    const onBg =
      schemeDef.key === 'framboos' ? '#000000' : schemeDef.text_on_background;
    const onBgMuted = onBg === '#ffffff' ? '#F3F4F6' : '#262A3E';
    const primoBtnBg = schemeDef.primo_button;
    const primoBtnFg = schemeDef.primo_button_text;
    const primoDot = primoBtnBg.toLowerCase() === '#ffffff' ? '#C2410C' : '#FF7A1A';

    // Demo-matched rich slide & portal palette, avoiding collision with the active Cartoon scheme
    const slidePaletteByScheme: Record<string, [string, string, string, string, string]> = {
      mango: ['#2F6FE0', '#C2361F', '#7B2CBF', '#0F6E56', '#7B2CBF'],
      framboos: ['#2F6FE0', '#0F6E56', '#7B2CBF', '#C2551F', '#185FA5'],
      lagune: ['#C2361F', '#7B2CBF', '#2F6FE0', '#B5651D', '#7B2CBF'],
      elektrisch: ['#C2361F', '#0F6E56', '#7B2CBF', '#B5651D', '#0F6E56'],
      pruim: ['#0F6E56', '#C2361F', '#2F6FE0', '#B5651D', '#0F6E56'],
      limoen: ['#2F6FE0', '#C2361F', '#7B2CBF', '#0F6E56', '#7B2CBF'],
      zonsondergang: ['#2F6FE0', '#0F6E56', '#7B2CBF', '#185FA5', '#7B2CBF'],
      rustig: ['#2F6FE0', '#C2361F', '#7B2CBF', '#0F6E56', '#7B2CBF'],
    };
    const [s1, s2, s3, s4, loyaltyBg] =
      slidePaletteByScheme[schemeDef.key] ?? slidePaletteByScheme.mango!;

    return {
      '--p-bg': shades.base,
      '--p-on-bg': onBg,
      '--p-on-bg-muted': onBgMuted,
      '--p-cartoon-base': shades.base,
      '--p-cartoon-light': shades.light,
      '--p-cartoon-deep': shades.deep,
      '--p-surface': '#FFFFFF',
      '--p-surface-2': schemeDef.soft,
      '--p-text': '#10142A',
      '--p-muted': '#4A4A46',
      '--p-line': '#10142A',
      '--p-accent': '#FFCB21',
      '--p-accent-solid': '#FFCB21',
      '--p-accent-text': '#10142A',
      '--p-on-accent': '#10142A',
      '--p-header': shades.base,
      '--p-on-header': onBg,
      '--p-primo-btn-bg': primoBtnBg,
      '--p-primo-btn-fg': primoBtnFg,
      '--p-primo-dot': primoDot,
      '--p-edge-color': '#10142A',
      '--p-badge-bg': '#7A3B1E',
      '--p-badge-fg': '#FFFFFF',
      '--p-burst-bg': '#E0302A',
      '--p-burst-fg': '#FFFFFF',
      '--p-slide-1': s1,
      '--p-slide-2': s2,
      '--p-slide-3': s3,
      '--p-slide-4': s4,
      '--p-slide-fg': '#FFFFFF',
      '--p-card-loyalty-bg': loyaltyBg,
      '--p-card-loyalty-fg': '#FFFFFF',
      '--p-card-tint': schemeDef.soft,
      '--p-ribbon-1': '#C2361F',
      '--p-ribbon-2': '#7A3B1E',
      '--p-tile-tint': 'rgba(255, 203, 33, 0.35)',
      '--p-radius': '14px',
      '--p-radius-button': '12px',
      '--p-font-heading': look.tokens.fontHeading,
      '--p-font-body': look.tokens.fontBody,
      '--p-align': 'left',
      '--p-cover-bg': shades.light,
      '--p-cover-placeholder': 'none',
      '--p-shadow': '4px 4px 0 #10142a',
      '--p-texture': 'none',
      '--p-texture-size': 'auto',
      '--p-heading-case': 'uppercase',
      '--p-heading-style': 'normal',
      '--p-heading-weight': '400',
      '--p-letter-spacing': '0.02em',
    };
  }

  // Premium & Rust Looks always keep their signature --p-accent from looks.json (§14.1b, §14.1c)
  const activeAccent = !look.premium && customHex ? customHex : look.tokens.accent;
  const accentSolid =
    normalizeHex(activeAccent) ?? extractHexColors(activeAccent)[0] ?? '#2B6CF0';
  const edgeSolid =
    normalizeHex(look.tokens.edge) ?? extractHexColors(look.tokens.edge)[0] ?? accentSolid;

  const computedOnAccent = look.premium
    ? look.tokens.onAccent
    : computeOnAccent(activeAccent).color;

  // §14.3: Accent used as text only when >= 4.5:1 on surface; otherwise falls back to --p-text
  const accentText = resolveAccentText(activeAccent, look.tokens.surface, look.tokens.text).color;

  // W20: active color scheme overrides header color for non-strict Looks
  const schemeDef = !look.noCartoon ? getColorScheme(options?.scheme) : null;
  const headerBg = schemeDef ? schemeDef.background : look.tokens.header;
  const onHeader = schemeDef ? schemeDef.text_on_background : look.tokens.onHeader;

  // Distinct surface tinting per Look ("nooit plain on plain") while preserving high contrast
  const loyaltyBg = `color-mix(in srgb, ${accentSolid} 18%, ${look.tokens.surface2})`;
  const cardTint = `color-mix(in srgb, ${accentSolid} 8%, ${look.tokens.surface2})`;
  const tileTint = `color-mix(in srgb, ${accentSolid} 22%, transparent)`;

  // Rich slide tones derived from the active Look's own accent/edge palette, dark-mixed for #FFFFFF readability
  const slide1 = `color-mix(in srgb, ${accentSolid} 64%, #10142A)`;
  const slide2 = `color-mix(in srgb, ${edgeSolid} 54%, #1E1624)`;
  const slide3 = `color-mix(in srgb, ${accentSolid} 44%, #14362D)`;
  const slide4 = `color-mix(in srgb, ${edgeSolid} 48%, #2C1B18)`;

  return {
    '--p-bg': look.tokens.bg,
    '--p-on-bg': look.tokens.text,
    '--p-on-bg-muted': look.tokens.muted,
    '--p-surface': look.tokens.surface,
    '--p-surface-2': look.tokens.surface2,
    '--p-text': look.tokens.text,
    '--p-muted': look.tokens.muted,
    '--p-line': look.tokens.line,
    '--p-accent': activeAccent,
    '--p-accent-solid': accentSolid,
    '--p-accent-text': accentText,
    '--p-on-accent': computedOnAccent,
    '--p-header': headerBg,
    '--p-on-header': onHeader,
    '--p-edge-color': look.tokens.edge,
    '--p-badge-bg': activeAccent,
    '--p-badge-fg': computedOnAccent,
    '--p-burst-bg': activeAccent,
    '--p-burst-fg': computedOnAccent,
    '--p-slide-1': slide1,
    '--p-slide-2': slide2,
    '--p-slide-3': slide3,
    '--p-slide-4': slide4,
    '--p-slide-fg': '#FFFFFF',
    '--p-card-loyalty-bg': loyaltyBg,
    '--p-card-loyalty-fg': look.tokens.text,
    '--p-card-tint': cardTint,
    '--p-ribbon-1': `color-mix(in srgb, ${accentSolid} 26%, ${look.tokens.surface2})`,
    '--p-ribbon-2': `color-mix(in srgb, ${edgeSolid} 22%, ${look.tokens.surface2})`,
    '--p-tile-tint': tileTint,
    '--p-radius': look.tokens.radius,
    '--p-radius-button': look.tokens.radiusButton,
    '--p-font-heading': look.tokens.fontHeading,
    '--p-font-body': look.tokens.fontBody,
    '--p-align': look.align,
    '--p-cover-bg': look.tokens.coverBg,
    '--p-cover-placeholder': look.tokens.coverPlaceholder,
    '--p-shadow': look.tokens.shadow,
    '--p-texture': look.tokens.texture,
    '--p-texture-size': look.tokens.textureSize,
    '--p-heading-case': look.tokens.headingCase,
    '--p-heading-style': look.tokens.headingStyle,
    '--p-heading-weight': look.tokens.headingWeight,
    '--p-letter-spacing': look.tokens.letterSpacing,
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
