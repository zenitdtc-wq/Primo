import { resolveSectorMotifKey, type SectorMotifKey } from '@/lib/sectorMotifs';

export const BANNER_STICKER_MAX_CHARS = 20;
export const GALLERY_MAX_PHOTOS = 12;
export const GALLERY_CAPTION_MAX_CHARS = 60;
export const FEATURES_MAX_COUNT = 12;

export const ALLOWED_VENUE_FEATURE_KEYS = [
  'speciaalbier',
  'terras',
  'live_muziek',
  'biljart',
  'rolstoeltoegankelijk',
  'payconiq',
  'honden_welkom',
  'wifi',
  'groepen',
  'darts',
  'vegetarisch',
  'bancontact',
  'desembrood',
  'glutenvrij',
  'ontbijtmanden',
  'taarten_op_bestelling',
  'verse_koffie',
  'walk_in',
  'baard',
  'kinderen_welkom',
  'fade',
  'warme_handdoek',
  'cadeauverpakking',
  'levering',
  'lokaal_aanbod',
  'proeverijen',
  'navulstation',
  'kindvriendelijk',
] as const;

export type VenueFeatureKey = (typeof ALLOWED_VENUE_FEATURE_KEYS)[number];

const ALLOWED_FEATURE_SET = new Set<string>(ALLOWED_VENUE_FEATURE_KEYS);

export const SECTOR_FEATURE_PRESETS: Readonly<Record<SectorMotifKey, readonly VenueFeatureKey[]>> =
  {
    cafe: [
      'speciaalbier',
      'terras',
      'live_muziek',
      'biljart',
      'darts',
      'rolstoeltoegankelijk',
      'payconiq',
      'bancontact',
      'honden_welkom',
      'wifi',
      'groepen',
      'vegetarisch',
    ],
    bar: [
      'speciaalbier',
      'terras',
      'live_muziek',
      'biljart',
      'darts',
      'rolstoeltoegankelijk',
      'payconiq',
      'bancontact',
      'honden_welkom',
      'wifi',
      'groepen',
    ],
    bakker: [
      'desembrood',
      'glutenvrij',
      'ontbijtmanden',
      'taarten_op_bestelling',
      'verse_koffie',
      'lokaal_aanbod',
      'bancontact',
      'payconiq',
      'rolstoeltoegankelijk',
    ],
    broodjeszaak: [
      'desembrood',
      'glutenvrij',
      'vegetarisch',
      'verse_koffie',
      'terras',
      'levering',
      'bancontact',
      'payconiq',
      'wifi',
    ],
    kaas_wijn: [
      'proeverijen',
      'lokaal_aanbod',
      'cadeauverpakking',
      'ontbijtmanden',
      'levering',
      'bancontact',
      'payconiq',
      'rolstoeltoegankelijk',
    ],
    kapper: [
      'walk_in',
      'baard',
      'kinderen_welkom',
      'fade',
      'warme_handdoek',
      'bancontact',
      'payconiq',
      'wifi',
      'rolstoeltoegankelijk',
    ],
    winkel: [
      'cadeauverpakking',
      'levering',
      'lokaal_aanbod',
      'navulstation',
      'proeverijen',
      'bancontact',
      'payconiq',
      'rolstoeltoegankelijk',
      'honden_welkom',
    ],
    restaurant: [
      'terras',
      'vegetarisch',
      'glutenvrij',
      'kindvriendelijk',
      'groepen',
      'rolstoeltoegankelijk',
      'payconiq',
      'bancontact',
      'wifi',
      'honden_welkom',
    ],
    neutraal: [
      'rolstoeltoegankelijk',
      'payconiq',
      'bancontact',
      'wifi',
      'kindvriendelijk',
      'honden_welkom',
      'cadeauverpakking',
      'levering',
      'lokaal_aanbod',
    ],
  };

export interface VenueGalleryPhotoRow {
  id: string;
  venue_id: string;
  image_url: string;
  storage_path: string;
  caption: string;
  sort_order: number;
  has_people: boolean;
  people_consent_confirmed: boolean;
  created_at: string;
}

const URL_PATTERN =
  /(https?:\/\/|www\.|[a-z0-9-]+\.(com|be|org|net|eu|nl|io|co|fr|de|uk)\b)/i;

export function isValidBannerSticker(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length > BANNER_STICKER_MAX_CHARS) return false;
  if (trimmed.length === 0) return true;
  return !URL_PATTERN.test(trimmed);
}

export function isValidVenueFeatureKey(key: string): key is VenueFeatureKey {
  return ALLOWED_FEATURE_SET.has(key);
}

export function sanitizeVenueFeatureKeys(keys: readonly string[] | null | undefined): VenueFeatureKey[] {
  if (!Array.isArray(keys)) return [];
  const out: VenueFeatureKey[] = [];
  const seen = new Set<string>();
  for (const raw of keys) {
    const normalized = String(raw ?? '').trim().toLowerCase();
    if (!normalized || seen.has(normalized) || !ALLOWED_FEATURE_SET.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized as VenueFeatureKey);
    if (out.length >= FEATURES_MAX_COUNT) break;
  }
  return out;
}

export function getSectorFeaturePresets(
  categorySlug?: string | null,
  businessType?: string | null,
): readonly VenueFeatureKey[] {
  const motif = resolveSectorMotifKey(categorySlug, businessType);
  return SECTOR_FEATURE_PRESETS[motif] ?? SECTOR_FEATURE_PRESETS.neutraal;
}

export function getFeatureMessageId(key: VenueFeatureKey): string {
  return `features.${key}`;
}

export interface SinceFact {
  value: string;
  showSinceLabel: boolean;
}

/**
 * Derives the "Sinds" fact tile strictly from real existing venue/host data.
 * Returns null if neither bannerSticker nor hostSince contains real content.
 */
export function parseSinceFact(
  bannerSticker?: string | null,
  hostSince?: string | null,
): SinceFact | null {
  const sticker = (bannerSticker ?? '').trim();
  if (sticker) {
    const sinceMatch = /^(?:sinds|since)\s+(.+)$/i.exec(sticker);
    if (sinceMatch && sinceMatch[1]?.trim()) {
      return { value: sinceMatch[1].trim(), showSinceLabel: true };
    }
    return { value: sticker, showSinceLabel: false };
  }
  const since = (hostSince ?? '').trim();
  if (since) {
    const yearMatch = /\b(19\d{2}|20\d{2})\b/.exec(since);
    if (yearMatch) {
      return { value: yearMatch[1]!, showSinceLabel: true };
    }
    return { value: since, showSinceLabel: false };
  }
  return null;
}

export function isGalleryPhotoDisplayable(photo: VenueGalleryPhotoRow): boolean {
  if (!photo.image_url?.trim()) return false;
  if (photo.has_people && !photo.people_consent_confirmed) return false;
  return true;
}
