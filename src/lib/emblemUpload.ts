import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Venue emblem processor & uploader (P22 §5b).
 * - Accepts PNG, JPG, WebP, and SVG (rasterized client-side to PNG — raw SVG is never uploaded).
 * - Center square crops and renders at 512x512 on a fresh Canvas (stripping EXIF/GPS).
 * - Enforces < 150 KB output size (PNG first, WebP fallback with quality stepping if PNG >= 150 KB).
 * - Uploads to existing `venue-media` bucket under `<venueId>/emblem-<stamp>.(png|webp)` and
 *   persists via owner-only `save_venue_emblem(venueId, url)` RPC reusing `venues.logo_url`.
 */
export const EMBLEM_ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
]);

export const EMBLEM_SIZE_PX = 512;
export const EMBLEM_MAX_OUTPUT_BYTES = 150 * 1024; // 150 KB
export const EMBLEM_MAX_INPUT_BYTES = 5 * 1024 * 1024; // 5 MB

export interface PreparedEmblem {
  blob: Blob;
  contentType: 'image/png' | 'image/webp';
  ext: 'png' | 'webp';
  previewDataUrl: string;
  sizeBytes: number;
}

export function validateEmblemFile(file: Pick<File, 'type' | 'size' | 'name'>): void {
  const mime = (file.type || '').toLowerCase();
  const isSvgByExt = !mime && /\.svg$/i.test(file.name || '');
  if (!EMBLEM_ALLOWED_MIME_TYPES.has(mime) && !isSvgByExt) {
    throw new Error('INVALID_EMBLEM_TYPE');
  }
  if (file.size <= 0 || file.size > EMBLEM_MAX_INPUT_BYTES) {
    throw new Error('FILE_TOO_LARGE');
  }
}

/**
 * Strips script tags, event handlers, and javascript: URIs from SVG text before
 * rasterizing via an isolated Image element onto Canvas (never injected into DOM).
 */
export function sanitizeSvgForRaster(rawSvg: string): string {
  return rawSvg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');
}

async function decodeToImage(blob: Blob): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), type, quality);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('DATA_URL_FAILED'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Square-crops and rasterizes a PNG/JPG/WebP/SVG file to 512x512 (< 150 KB).
 */
export async function prepareVenueEmblem(file: File): Promise<PreparedEmblem> {
  validateEmblemFile(file);

  const isSvg = file.type.toLowerCase() === 'image/svg+xml' || /\.svg$/i.test(file.name);
  let sourceBlob: Blob = file;
  if (isSvg) {
    const rawText = await file.text();
    const cleaned = sanitizeSvgForRaster(rawText);
    sourceBlob = new Blob([cleaned], { type: 'image/svg+xml;charset=utf-8' });
  }

  const img = await decodeToImage(sourceBlob);
  const srcW = img.naturalWidth || img.width || EMBLEM_SIZE_PX;
  const srcH = img.naturalHeight || img.height || EMBLEM_SIZE_PX;

  const canvas = document.createElement('canvas');
  canvas.width = EMBLEM_SIZE_PX;
  canvas.height = EMBLEM_SIZE_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('CANVAS_UNAVAILABLE');
  }

  ctx.clearRect(0, 0, EMBLEM_SIZE_PX, EMBLEM_SIZE_PX);

  // Center square crop (for SVG, fit inside square with small padding if non-square; for raster, cover-crop square)
  if (isSvg) {
    const scale = Math.min(EMBLEM_SIZE_PX / srcW, EMBLEM_SIZE_PX / srcH);
    const drawW = Math.round(srcW * scale);
    const drawH = Math.round(srcH * scale);
    const dx = Math.floor((EMBLEM_SIZE_PX - drawW) / 2);
    const dy = Math.floor((EMBLEM_SIZE_PX - drawH) / 2);
    ctx.drawImage(img, dx, dy, drawW, drawH);
  } else {
    const side = Math.min(srcW, srcH);
    const sx = Math.floor((srcW - side) / 2);
    const sy = Math.floor((srcH - side) / 2);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, EMBLEM_SIZE_PX, EMBLEM_SIZE_PX);
  }

  // Try PNG first (always preferred for SVG / crisp logos)
  const pngBlob = await canvasToBlob(canvas, 'image/png');
  if (pngBlob && pngBlob.size > 0 && pngBlob.size < EMBLEM_MAX_OUTPUT_BYTES) {
    return {
      blob: pngBlob,
      contentType: 'image/png',
      ext: 'png',
      previewDataUrl: await blobToDataUrl(pngBlob),
      sizeBytes: pngBlob.size,
    };
  }

  // Fallback to WebP quality steps to guarantee < 150 KB for photographic emblems
  for (const q of [0.88, 0.78, 0.65, 0.5, 0.36]) {
    const webpBlob = await canvasToBlob(canvas, 'image/webp', q);
    if (webpBlob && webpBlob.size > 0 && webpBlob.size < EMBLEM_MAX_OUTPUT_BYTES) {
      return {
        blob: webpBlob,
        contentType: 'image/webp',
        ext: 'webp',
        previewDataUrl: await blobToDataUrl(webpBlob),
        sizeBytes: webpBlob.size,
      };
    }
  }

  throw new Error('EMBLEM_TOO_LARGE');
}

export async function uploadAndSaveVenueEmblem(
  client: SupabaseClient,
  venueId: string,
  prepared: PreparedEmblem,
): Promise<string> {
  if (prepared.blob.size >= EMBLEM_MAX_OUTPUT_BYTES) {
    throw new Error('EMBLEM_TOO_LARGE');
  }

  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `${venueId}/emblem-${stamp}.${prepared.ext}`;

  const { error: uploadErr } = await client.storage.from('venue-media').upload(path, prepared.blob, {
    contentType: prepared.contentType,
    cacheControl: '31536000',
    upsert: true,
  });
  if (uploadErr) {
    throw uploadErr;
  }

  const { data: urlData } = client.storage.from('venue-media').getPublicUrl(path);
  const publicUrl = urlData.publicUrl;

  const { data: rpcData, error: rpcErr } = await client.rpc('save_venue_emblem', {
    p_venue_id: venueId,
    p_logo_url: publicUrl,
  });

  if (rpcErr) {
    // Clean up orphaned upload on RPC failure
    await client.storage.from('venue-media').remove([path]).catch(() => undefined);
    throw rpcErr;
  }

  const prevPath = (rpcData as { previous_storage_path?: string | null } | null)?.previous_storage_path;
  if (typeof prevPath === 'string' && prevPath.trim() && prevPath !== path) {
    await client.storage.from('venue-media').remove([prevPath]).catch(() => undefined);
  }

  return publicUrl;
}

export async function removeVenueEmblem(
  client: SupabaseClient,
  venueId: string,
): Promise<void> {
  const { data: rpcData, error: rpcErr } = await client.rpc('save_venue_emblem', {
    p_venue_id: venueId,
    p_logo_url: null,
  });
  if (rpcErr) {
    throw rpcErr;
  }
  const prevPath = (rpcData as { previous_storage_path?: string | null } | null)?.previous_storage_path;
  if (typeof prevPath === 'string' && prevPath.trim()) {
    await client.storage.from('venue-media').remove([prevPath]).catch(() => undefined);
  }
}
