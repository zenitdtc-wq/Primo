/**
 * "De mens achter de zaak" host profile & SVG avatar builder model (P07c).
 * Mirrors public/demo/index.html `S.host` + `hostFace()` + `hostHello()` with
 * full owner customization and zero hard-coded user-facing strings.
 */

export type HostAvatarMode = 'svg' | 'photo_popart' | 'photo_cartoon' | 'photo_plain';
export type HostFeatureImageMode = 'none' | 'photo_plain' | 'photo_cartoon' | 'photo_popart';
export type HostFeatureLayout = 'single' | 'grid';
export const HOST_FEATURE_CAPTION_MAX_CHARS = 80;
export type HostAvatarMood = 'happy' | 'wink' | 'shock' | 'lach';
export type HostHairStyle =
  | 'knot'
  | 'short'
  | 'long'
  | 'curly'
  | 'bald'
  | 'bob'
  | 'quiff'
  | 'wavy';
export type HostEyebrowStyle = 'thin' | 'normal' | 'thick';
export type HostBeardStyle = 'none' | 'stubble' | 'short' | 'full';
export type HostMustacheStyle = 'none' | 'thin' | 'full';
export type HostGlassesStyle = 'none' | 'round' | 'square' | 'sunglasses';
export type HostEarringsStyle = 'none' | 'studs' | 'hoops';
export type HostCollarStyle = 'vneck' | 'zip' | 'round' | 'collar';

export interface HostAvatarConfig {
  skin: string;
  hairStyle: HostHairStyle;
  hairColor: string;
  greyStreaks: boolean;
  eyebrows: HostEyebrowStyle;
  beard: HostBeardStyle;
  mustache: HostMustacheStyle;
  glasses: HostGlassesStyle;
  earrings: HostEarringsStyle;
  shirtColor: string;
  collar: HostCollarStyle;
  defaultMood: HostAvatarMood;
}

export interface VenueHostProfile {
  name: string;
  role: string;
  since: string;
  hello: string;
  pick: string;
  pick_why: string;
  why: string;
  note: string;
  facts: string[];
  avatar_mode: HostAvatarMode;
  avatar_config: HostAvatarConfig;
  avatar_url: string | null;
  avatar_popart_grid_url?: string | null;
  show_popart_grid?: boolean;
  feature_image_url?: string | null;
  feature_image_mode?: HostFeatureImageMode;
  feature_layout?: HostFeatureLayout;
  feature_caption?: string;
  show_feature?: boolean;
  feature_has_people?: boolean;
  feature_consent_confirmed?: boolean;
  feature_consent_at?: string | null;
  published?: boolean;
}

export const HOST_SKIN_TONES = [
  '#FDE2C8',
  '#F2C29B',
  '#E2A87E',
  '#C68658',
  '#A4653E',
  '#7C4728',
  '#562E18',
  '#3B1F11',
] as const;

export const HOST_HAIR_COLORS = [
  '#1E1B18',
  '#4A2E1B',
  '#7C4823',
  '#C88A3B',
  '#D9B45A',
  '#B54A27',
  '#8A8F98',
  '#E6E8EC',
] as const;

export const HOST_SHIRT_COLORS = [
  '#C2361F',
  '#2F6FE0',
  '#0F6E56',
  '#7B2CBF',
  '#10142A',
  '#D97706',
  '#BE185D',
  '#475569',
] as const;

export const HOST_HAIR_STYLES: ReadonlyArray<HostHairStyle> = [
  'knot',
  'short',
  'long',
  'curly',
  'bob',
  'wavy',
  'quiff',
  'bald',
];

export const HOST_EYEBROW_STYLES: ReadonlyArray<HostEyebrowStyle> = ['thin', 'normal', 'thick'];
export const HOST_BEARD_STYLES: ReadonlyArray<HostBeardStyle> = ['none', 'stubble', 'short', 'full'];
export const HOST_MUSTACHE_STYLES: ReadonlyArray<HostMustacheStyle> = ['none', 'thin', 'full'];
export const HOST_GLASSES_STYLES: ReadonlyArray<HostGlassesStyle> = [
  'none',
  'round',
  'square',
  'sunglasses',
];
export const HOST_EARRINGS_STYLES: ReadonlyArray<HostEarringsStyle> = ['none', 'studs', 'hoops'];
export const HOST_COLLAR_STYLES: ReadonlyArray<HostCollarStyle> = ['vneck', 'zip', 'round', 'collar'];
export const HOST_MOODS: ReadonlyArray<HostAvatarMood> = ['happy', 'wink', 'shock', 'lach'];

export const DEFAULT_HOST_AVATAR_CONFIG: HostAvatarConfig = {
  skin: '#F2C29B',
  hairStyle: 'knot',
  hairColor: '#8A8F98',
  greyStreaks: false,
  eyebrows: 'normal',
  beard: 'none',
  mustache: 'none',
  glasses: 'none',
  earrings: 'studs',
  shirtColor: '#C2361F',
  collar: 'vneck',
  defaultMood: 'happy',
};

export const EMPTY_HOST_PROFILE: VenueHostProfile = {
  name: '',
  role: '',
  since: '',
  hello: '',
  pick: '',
  pick_why: '',
  why: '',
  note: '',
  facts: [],
  avatar_mode: 'svg',
  avatar_config: { ...DEFAULT_HOST_AVATAR_CONFIG },
  avatar_url: null,
  avatar_popart_grid_url: null,
  show_popart_grid: false,
  feature_image_url: null,
  feature_image_mode: 'none',
  feature_layout: 'single',
  feature_caption: '',
  show_feature: false,
  feature_has_people: false,
  feature_consent_confirmed: false,
  feature_consent_at: null,
  published: true,
};

function isHexColor(val: unknown): val is string {
  return typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

function pickEnum<T extends string>(val: unknown, allowed: readonly T[], fallback: T): T {
  return typeof val === 'string' && (allowed as readonly string[]).includes(val)
    ? (val as T)
    : fallback;
}

export function normalizeAvatarConfig(raw: unknown): HostAvatarConfig {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    skin: isHexColor(src.skin) ? src.skin : DEFAULT_HOST_AVATAR_CONFIG.skin,
    hairStyle: pickEnum(src.hairStyle, HOST_HAIR_STYLES, DEFAULT_HOST_AVATAR_CONFIG.hairStyle),
    hairColor: isHexColor(src.hairColor) ? src.hairColor : DEFAULT_HOST_AVATAR_CONFIG.hairColor,
    greyStreaks: Boolean(src.greyStreaks),
    eyebrows: pickEnum(src.eyebrows, HOST_EYEBROW_STYLES, DEFAULT_HOST_AVATAR_CONFIG.eyebrows),
    beard: pickEnum(src.beard, HOST_BEARD_STYLES, DEFAULT_HOST_AVATAR_CONFIG.beard),
    mustache: pickEnum(src.mustache, HOST_MUSTACHE_STYLES, DEFAULT_HOST_AVATAR_CONFIG.mustache),
    glasses: pickEnum(src.glasses, HOST_GLASSES_STYLES, DEFAULT_HOST_AVATAR_CONFIG.glasses),
    earrings: pickEnum(src.earrings, HOST_EARRINGS_STYLES, DEFAULT_HOST_AVATAR_CONFIG.earrings),
    shirtColor: isHexColor(src.shirtColor) ? src.shirtColor : DEFAULT_HOST_AVATAR_CONFIG.shirtColor,
    collar: pickEnum(src.collar, HOST_COLLAR_STYLES, DEFAULT_HOST_AVATAR_CONFIG.collar),
    defaultMood: pickEnum(src.defaultMood, HOST_MOODS, DEFAULT_HOST_AVATAR_CONFIG.defaultMood),
  };
}

export function normalizeHostProfile(raw: unknown): VenueHostProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const str = (key: string) => (typeof r[key] === 'string' ? (r[key] as string).trim() : '');
  const rawFacts = Array.isArray(r.facts)
    ? r.facts
        .filter((f): f is string => typeof f === 'string')
        .map((f) => f.trim())
        .filter(Boolean)
        .slice(0, 3)
    : [];

  const mode = pickEnum<HostAvatarMode>(
    r.avatar_mode,
    ['svg', 'photo_popart', 'photo_cartoon', 'photo_plain'],
    'svg',
  );
  const avatarUrl =
    typeof r.avatar_url === 'string' && r.avatar_url.trim().length > 0 ? r.avatar_url.trim() : null;
  const popartGridUrl =
    typeof r.avatar_popart_grid_url === 'string' && r.avatar_popart_grid_url.trim().length > 0
      ? r.avatar_popart_grid_url.trim()
      : null;
  const showPopartGrid = mode === 'photo_popart' && Boolean(r.show_popart_grid) && Boolean(popartGridUrl);

  const featureMode = pickEnum<HostFeatureImageMode>(
    r.feature_image_mode,
    ['none', 'photo_plain', 'photo_cartoon', 'photo_popart'],
    'none',
  );
  const rawFeatureUrl =
    typeof r.feature_image_url === 'string' && r.feature_image_url.trim().length > 0
      ? r.feature_image_url.trim()
      : null;
  const rawFeatureLayout = pickEnum<HostFeatureLayout>(
    r.feature_layout,
    ['single', 'grid'],
    'single',
  );
  const featureLayout: HostFeatureLayout =
    featureMode === 'photo_popart' ? rawFeatureLayout : 'single';
  const featureHasPeople = Boolean(r.feature_has_people);
  const featureConsentAt =
    typeof r.feature_consent_at === 'string' && r.feature_consent_at.trim().length > 0
      ? r.feature_consent_at.trim()
      : null;
  const featureConsentConfirmed =
    Boolean(r.feature_consent_confirmed) || Boolean(featureConsentAt);
  const showFeature =
    Boolean(r.show_feature) &&
    Boolean(rawFeatureUrl) &&
    featureMode !== 'none' &&
    (!featureHasPeople || featureConsentConfirmed);

  return {
    name: str('name'),
    role: str('role'),
    since: str('since'),
    hello: str('hello'),
    pick: str('pick'),
    pick_why: str('pick_why'),
    why: str('why'),
    note: str('note'),
    facts: rawFacts,
    avatar_mode: mode,
    avatar_config: normalizeAvatarConfig(r.avatar_config),
    avatar_url: mode === 'svg' ? null : avatarUrl,
    avatar_popart_grid_url: showPopartGrid ? popartGridUrl : null,
    show_popart_grid: showPopartGrid,
    feature_image_url: rawFeatureUrl,
    feature_image_mode: rawFeatureUrl ? featureMode : 'none',
    feature_layout: featureLayout,
    feature_caption: str('feature_caption').slice(0, HOST_FEATURE_CAPTION_MAX_CHARS),
    show_feature: showFeature,
    feature_has_people: featureHasPeople,
    feature_consent_confirmed: featureConsentConfirmed,
    feature_consent_at: featureConsentAt,
    published: r.published === false ? false : true,
  };
}

export interface ResolvedHostFeatureImage {
  imageUrl: string;
  layout: HostFeatureLayout;
  caption: string;
  isLegacyPopArtFallback: boolean;
}

/**
 * Resolves the visible featured image on Over ons, preferring the dedicated P07d2
 * `feature_*` fields and falling back to legacy `avatar_popart_grid_url` if present.
 */
export function resolveVisibleHostFeature(
  host: VenueHostProfile | null | undefined,
): ResolvedHostFeatureImage | null {
  if (!host || host.published === false) return null;

  if (
    host.show_feature &&
    host.feature_image_url &&
    host.feature_image_mode !== 'none' &&
    (!host.feature_has_people || host.feature_consent_confirmed || Boolean(host.feature_consent_at))
  ) {
    return {
      imageUrl: host.feature_image_url,
      layout: host.feature_image_mode === 'photo_popart' ? (host.feature_layout ?? 'single') : 'single',
      caption: (host.feature_caption ?? '').trim(),
      isLegacyPopArtFallback: false,
    };
  }

  if (
    host.avatar_mode === 'photo_popart' &&
    host.show_popart_grid &&
    host.avatar_popart_grid_url
  ) {
    return {
      imageUrl: host.avatar_popart_grid_url,
      layout: 'grid',
      caption: '',
      isLegacyPopArtFallback: true,
    };
  }

  return null;
}

/** True when `since` is a bare 4-digit year (e.g. "2016") that should display as "Sinds 2016" / "Since 2016". */
export function isBareYearSince(since: string | null | undefined): boolean {
  return /^\d{4}$/.test((since ?? '').trim());
}

/** True when at least one public host field should be rendered on the Over ons tab. */
export function hasVisibleHostAbout(host: VenueHostProfile | null | undefined): boolean {
  if (!host || host.published === false) return false;
  return Boolean(
    host.name ||
      host.role ||
      host.since ||
      host.why ||
      host.pick ||
      host.note ||
      host.facts.some((f) => f.trim().length > 0) ||
      resolveVisibleHostFeature(host),
  );
}

/** True when the Nu tab greeting card (hostCard) has content to display. */
export function hasVisibleHostCard(host: VenueHostProfile | null | undefined): boolean {
  if (!host || host.published === false) return false;
  return Boolean(host.name || host.hello);
}

/**
 * Returns the i18n greeting key matching Europe/Brussels local hour (demo `hostHello()`):
 *   00–11 -> Goeiemorgen / Good morning
 *   12–17 -> Dag / Good afternoon
 *   18–23 -> Goeienavond / Good evening
 */
export function resolveHostGreetingKey(
  now: Date = new Date(),
  timeZone = 'Europe/Brussels',
): 'host.greetingMorning' | 'host.greetingAfternoon' | 'host.greetingEvening' {
  let hour = now.getHours();
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      hour12: false,
      timeZone,
    }).formatToParts(now);
    const hrPart = parts.find((p) => p.type === 'hour')?.value;
    const parsed = hrPart ? Number(hrPart) : NaN;
    if (Number.isFinite(parsed)) {
      hour = parsed % 24;
    }
  } catch {
    // Fallback to local clock when Intl timeZone is unavailable
  }

  if (hour < 12) return 'host.greetingMorning';
  if (hour < 18) return 'host.greetingAfternoon';
  return 'host.greetingEvening';
}
