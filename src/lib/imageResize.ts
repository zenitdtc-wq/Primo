import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Client-side image resize & WebP conversion (PRIMO_SPEC.md §2, §7.11, §11.3).
 * Generates 480 / 960 / 1600 px WebP variants, strips EXIF/GPS via Canvas,
 * and derives responsive srcset URLs from the `-1600.webp` naming convention.
 * Only JPG, PNG, and WebP inputs are accepted (no SVG/HTML).
 */
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_DIMENSION = 1600;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_INPUT_BYTES = 15 * 1024 * 1024;

export const RESPONSIVE_WEBP_WIDTHS = [480, 960, 1600] as const;
export type ResponsiveWebpWidth = (typeof RESPONSIVE_WEBP_WIDTHS)[number];

export interface ResponsiveWebpVariant {
  width: ResponsiveWebpWidth;
  blob: Blob;
}

async function decodeImageFile(file: File): Promise<HTMLImageElement> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('INVALID_IMAGE_TYPE');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('FILE_TOO_LARGE');
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
      el.src = bitmapUrl;
    });
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

async function renderToWebp(img: HTMLImageElement, maxLongEdge: number, fallbackFile: File): Promise<Blob> {
  const scale = Math.min(1, maxLongEdge / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallbackFile;
  ctx.drawImage(img, 0, 0, width, height);

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/webp', 0.82);
  });

  if (!blob) return fallbackFile;
  if (blob.size > MAX_BYTES) {
    throw new Error('FILE_TOO_LARGE');
  }
  return blob;
}

export async function resizeImageToWebp(file: File): Promise<Blob> {
  const img = await decodeImageFile(file);
  return renderToWebp(img, MAX_DIMENSION, file);
}

/**
 * Produces the 3 responsive WebP widths (480, 960, 1600 px long edge, EXIF stripped).
 */
export async function resizeImageToWebpVariants(file: File): Promise<ResponsiveWebpVariant[]> {
  const img = await decodeImageFile(file);
  const out: ResponsiveWebpVariant[] = [];
  for (const w of RESPONSIVE_WEBP_WIDTHS) {
    const blob = await renderToWebp(img, w, file);
    out.push({ width: w, blob });
  }
  return out;
}

/**
 * Uploads 480w, 960w, and 1600w WebP siblings to `venue-media` with long cache headers
 * and returns the canonical `-1600.webp` public URL so ResponsiveImage can build srcset.
 */
export async function uploadResponsiveWebp(
  client: SupabaseClient,
  venueId: string,
  prefix: string,
  file: File,
): Promise<string> {
  const variants = await resizeImageToWebpVariants(file);
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const basePath = `${venueId}/${prefix}-${stamp}`;

  for (const variant of variants) {
    const path = `${basePath}-${variant.width}.webp`;
    const { error } = await client.storage.from('venue-media').upload(path, variant.blob, {
      contentType: 'image/webp',
      cacheControl: '31536000',
      upsert: true,
    });
    if (error) {
      throw error;
    }
  }

  const { data } = client.storage.from('venue-media').getPublicUrl(`${basePath}-1600.webp`);
  return data.publicUrl;
}

const VARIANT_SUFFIX_RE = /-(?:480|960|1280|1600)\.webp(\?.*)?$/i;

export const BACKGROUND_PHOTO_MAX_PX = 1280;
export const BACKGROUND_SFEER_PX = 480;

async function decodeBlobOrFile(input: Blob): Promise<HTMLImageElement> {
  const bitmapUrl = URL.createObjectURL(input);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
      el.src = bitmapUrl;
    });
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

async function renderBlobToWebp(img: HTMLImageElement, maxLongEdge: number, fallback: Blob): Promise<Blob> {
  const scale = Math.min(1, maxLongEdge / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return fallback;
  ctx.drawImage(img, 0, 0, width, height);

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/webp', 0.82);
  });

  if (!blob) return fallback;
  if (blob.size > MAX_BYTES) {
    throw new Error('FILE_TOO_LARGE');
  }
  return blob;
}

/**
 * Uploads a dedicated background photo as two WebP siblings in `venue-media`:
 *   - `-1280.webp` (sharp max 1280px for Herkenbaar / Duidelijk)
 *   - `-480.webp` (lightweight 480px variant used only for strongly blurred Sfeer mode)
 * Returns the canonical `-1280.webp` public URL.
 */
export async function uploadBackgroundWebp(
  client: SupabaseClient,
  venueId: string,
  blob: Blob,
): Promise<string> {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const basePath = `${venueId}/look-bg-${stamp}`;

  let sharpBlob = blob;
  let smallBlob = blob;
  try {
    const img = await decodeBlobOrFile(blob);
    sharpBlob = await renderBlobToWebp(img, BACKGROUND_PHOTO_MAX_PX, blob);
    smallBlob = await renderBlobToWebp(img, BACKGROUND_SFEER_PX, sharpBlob);
  } catch {
    // Fallback to uploading the already-processed blob as-is (e.g. jsdom without canvas decode)
  }

  for (const [width, payload] of [
    [BACKGROUND_SFEER_PX, smallBlob],
    [BACKGROUND_PHOTO_MAX_PX, sharpBlob],
  ] as const) {
    const path = `${basePath}-${width}.webp`;
    const { error } = await client.storage.from('venue-media').upload(path, payload, {
      contentType: 'image/webp',
      cacheControl: '31536000',
      upsert: true,
    });
    if (error) {
      throw error;
    }
  }

  const { data } = client.storage.from('venue-media').getPublicUrl(`${basePath}-${BACKGROUND_PHOTO_MAX_PX}.webp`);
  return data.publicUrl;
}

/**
 * Picks the lightweight `-480.webp` sibling ONLY for strongly blurred `sfeer` mode;
 * `herkenbaar` and `duidelijk` always use the sharp 1280px/1600px URL.
 */
export function resolveBackgroundVariantUrl(
  url: string | null | undefined,
  bgMode: 'sfeer' | 'herkenbaar' | 'duidelijk',
): string | null {
  const trimmed = (url ?? '').trim();
  if (!trimmed) return null;
  if (bgMode !== 'sfeer' || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return trimmed;
  }
  const match = VARIANT_SUFFIX_RE.exec(trimmed);
  if (!match) {
    return trimmed;
  }
  const query = match[1] ?? '';
  const base = trimmed.slice(0, match.index);
  return `${base}-480.webp${query}`;
}

/**
 * Builds a 3-width srcset (480w, 960w, 1600w) when the URL follows Primo's responsive WebP
 * naming (`...-{480|960|1600}.webp`). Gracefully leaves legacy/external URLs as single `src`.
 */
export function buildResponsiveImageSrcSet(url: string): { src: string; srcSet?: string } {
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return { src: trimmed };
  }
  const match = VARIANT_SUFFIX_RE.exec(trimmed);
  if (!match) {
    return { src: trimmed };
  }
  const query = match[1] ?? '';
  const base = trimmed.slice(0, match.index);
  const srcSet = RESPONSIVE_WEBP_WIDTHS.map((w) => `${base}-${w}.webp${query} ${w}w`).join(', ');
  return {
    src: `${base}-960.webp${query}`,
    srcSet,
  };
}
