import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Shared client-side photo processor & Filter A cartoonizer (P07c & P07d).
 *
 * Filter A pipeline (100% local in HTML Canvas, zero external AI service, zero cost):
 *   1. Bilateral smoothing (edge-preserving smoothing so skin/backgrounds flatten cleanly)
 *   2. Color quantization (~9 representative colors via deterministic k-means++, +12% vibrancy)
 *   3. Adaptive-threshold dark ink edges (#10142a) derived from local luminance contrast
 *
 * All outputs are drawn onto a fresh Canvas so EXIF/GPS metadata is stripped completely.
 */

export const CARTOON_ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const MAX_PHOTO_INPUT_BYTES = 5 * 1024 * 1024; // 5 MB input cap (P07c / P07d)
export const HOST_AVATAR_MAX_PX = 800;
export const MEDIA_PHOTO_MAX_PX = 1600;

export interface CartoonFilterOptions {
  /** Target palette size (default 9 colors per P07c Filter A spec). */
  colorCount?: number;
  /** Number of bilateral smoothing passes (default 2). */
  bilateralPasses?: number;
  /** Spatial radius for bilateral filter in pixels (default 2). */
  spatialRadius?: number;
  /** Color sigma for bilateral range kernel (default 34). */
  rangeSigma?: number;
  /** Adaptive threshold offset C for ink edges (default 14). */
  edgeThreshold?: number;
  /** Ink edge RGB color (default Primo marine ink #10142a). */
  inkColor?: readonly [number, number, number];
}

export interface PixelBufferLike {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface PhotoCandidateSet {
  width: number;
  height: number;
  originalDataUrl: string;
  cartoonDataUrl: string;
  originalBlob: Blob;
  cartoonBlob: Blob;
}

function clampByte(n: number): number {
  if (n <= 0) return 0;
  if (n >= 255) return 255;
  return Math.round(n);
}

/**
 * Validates input image file type (JPG/PNG/WebP only — never SVG/HTML) and size (<= 5 MB).
 */
export function validatePhotoFile(file: Pick<File, 'type' | 'size'>): void {
  if (!CARTOON_ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('INVALID_IMAGE_TYPE');
  }
  if (file.size <= 0 || file.size > MAX_PHOTO_INPUT_BYTES) {
    throw new Error('FILE_TOO_LARGE');
  }
}

/**
 * Edge-preserving bilateral filter (fast 2D window with precomputed spatial weights).
 */
function bilateralSmooth(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
  rangeSigma: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const twoSpatialVar = 2 * radius * radius;
  const twoRangeVar = 2 * rangeSigma * rangeSigma;

  const side = radius * 2 + 1;
  const spatialWeights = new Float32Array(side * side);
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      spatialWeights[(dy + radius) * side + (dx + radius)] = Math.exp(
        -(dx * dx + dy * dy) / twoSpatialVar,
      );
    }
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const cr = src[idx] ?? 0;
      const cg = src[idx + 1] ?? 0;
      const cb = src[idx + 2] ?? 0;

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumW = 0;

      const yMin = Math.max(0, y - radius);
      const yMax = Math.min(height - 1, y + radius);
      const xMin = Math.max(0, x - radius);
      const xMax = Math.min(width - 1, x + radius);

      for (let ny = yMin; ny <= yMax; ny += 1) {
        const wyOff = (ny - y + radius) * side;
        const rowOff = ny * width;
        for (let nx = xMin; nx <= xMax; nx += 1) {
          const nIdx = (rowOff + nx) * 4;
          const nr = src[nIdx] ?? 0;
          const ng = src[nIdx + 1] ?? 0;
          const nb = src[nIdx + 2] ?? 0;
          const dr = nr - cr;
          const dg = ng - cg;
          const db = nb - cb;
          const colorDistSq = dr * dr + dg * dg + db * db;
          const sw = spatialWeights[wyOff + (nx - x + radius)] ?? 1;
          const rw = Math.exp(-colorDistSq / (twoRangeVar * 3));
          const w = sw * rw;
          sumR += nr * w;
          sumG += ng * w;
          sumB += nb * w;
          sumW += w;
        }
      }

      const inv = sumW > 0 ? 1 / sumW : 1;
      out[idx] = clampByte(sumR * inv);
      out[idx + 1] = clampByte(sumG * inv);
      out[idx + 2] = clampByte(sumB * inv);
      out[idx + 3] = src[idx + 3] ?? 255;
    }
  }

  return out;
}

/**
 * Deterministic k-means++ color quantization to ~K colors (default 9) with gentle vibrancy boost.
 */
function quantizePalette(
  src: Uint8ClampedArray,
  pixelCount: number,
  k: number,
): Uint8ClampedArray {
  const clampedK = Math.max(2, Math.min(16, Math.round(k)));
  const out = new Uint8ClampedArray(src.length);
  if (pixelCount === 0) return out;

  // Subsample evenly for fast deterministic centroid initialization (max ~2400 samples)
  const stride = Math.max(1, Math.floor(pixelCount / 2400));
  const samples: Array<[number, number, number]> = [];
  for (let i = 0; i < pixelCount; i += stride) {
    const off = i * 4;
    if ((src[off + 3] ?? 255) < 16) continue;
    samples.push([src[off] ?? 0, src[off + 1] ?? 0, src[off + 2] ?? 0]);
  }
  if (samples.length === 0) {
    out.set(src);
    return out;
  }

  // Deterministic farthest-point seeding (k-means++ without RNG jitter)
  const centroids: Array<[number, number, number]> = [samples[Math.floor(samples.length / 2)]!];
  const minDistSq = new Float64Array(samples.length).fill(Infinity);

  while (centroids.length < clampedK && centroids.length < samples.length) {
    const last = centroids[centroids.length - 1]!;
    let bestIdx = 0;
    let bestDist = -1;
    for (let i = 0; i < samples.length; i += 1) {
      const s = samples[i]!;
      const dr = s[0] - last[0];
      const dg = s[1] - last[1];
      const db = s[2] - last[2];
      const d = dr * dr + dg * dg + db * db;
      if (d < (minDistSq[i] ?? Infinity)) {
        minDistSq[i] = d;
      }
      if ((minDistSq[i] ?? 0) > bestDist) {
        bestDist = minDistSq[i] ?? 0;
        bestIdx = i;
      }
    }
    if (bestDist <= 1) break;
    centroids.push([...samples[bestIdx]!] as [number, number, number]);
  }

  // 7 Lloyd iterations on the subsampled pixels
  const sumsR = new Float64Array(centroids.length);
  const sumsG = new Float64Array(centroids.length);
  const sumsB = new Float64Array(centroids.length);
  const counts = new Uint32Array(centroids.length);

  for (let iter = 0; iter < 7; iter += 1) {
    sumsR.fill(0);
    sumsG.fill(0);
    sumsB.fill(0);
    counts.fill(0);

    for (let i = 0; i < samples.length; i += 1) {
      const s = samples[i]!;
      let bestC = 0;
      let bestD = Infinity;
      for (let c = 0; c < centroids.length; c += 1) {
        const cen = centroids[c]!;
        const dr = s[0] - cen[0];
        const dg = s[1] - cen[1];
        const db = s[2] - cen[2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      sumsR[bestC] = (sumsR[bestC] ?? 0) + s[0];
      sumsG[bestC] = (sumsG[bestC] ?? 0) + s[1];
      sumsB[bestC] = (sumsB[bestC] ?? 0) + s[2];
      counts[bestC] = (counts[bestC] ?? 0) + 1;
    }

    for (let c = 0; c < centroids.length; c += 1) {
      const cnt = counts[c] ?? 0;
      if (cnt > 0) {
        centroids[c] = [(sumsR[c] ?? 0) / cnt, (sumsG[c] ?? 0) / cnt, (sumsB[c] ?? 0) / cnt];
      }
    }
  }

  // Gently lift saturation (+12%) so posterized cartoon colors look crisp, never muddy
  const palette: Array<[number, number, number]> = centroids.map(([r, g, b]) => {
    const avg = (r + g + b) / 3;
    return [
      clampByte(avg + (r - avg) * 1.12),
      clampByte(avg + (g - avg) * 1.12),
      clampByte(avg + (b - avg) * 1.12),
    ];
  });

  // Assign every pixel to its nearest palette entry
  for (let i = 0; i < pixelCount; i += 1) {
    const off = i * 4;
    const r = src[off] ?? 0;
    const g = src[off + 1] ?? 0;
    const b = src[off + 2] ?? 0;
    let bestC = 0;
    let bestD = Infinity;
    for (let c = 0; c < palette.length; c += 1) {
      const cen = centroids[c]!;
      const dr = r - cen[0];
      const dg = g - cen[1];
      const db = b - cen[2];
      const d = dr * dr + dg * dg + db * db;
      if (d < bestD) {
        bestD = d;
        bestC = c;
      }
    }
    const p = palette[bestC]!;
    out[off] = p[0];
    out[off + 1] = p[1];
    out[off + 2] = p[2];
    out[off + 3] = src[off + 3] ?? 255;
  }

  return out;
}

/**
 * Adaptive-threshold dark edges using an integral-image local 5x5 luminance mean
 * combined with Sobel gradient magnitude so smooth areas stay clean while contours pop.
 */
function computeAdaptiveEdgeMask(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  thresholdOffset: number,
): Float32Array {
  const n = width * height;
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const off = i * 4;
    lum[i] =
      0.299 * (src[off] ?? 0) + 0.587 * (src[off + 1] ?? 0) + 0.114 * (src[off + 2] ?? 0);
  }

  // 2D integral image of luminance for O(1) local window means
  const stride = width + 1;
  const integral = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    const rowOff = y * width;
    const intRow = (y + 1) * stride;
    const prevRow = y * stride;
    for (let x = 0; x < width; x += 1) {
      rowSum += lum[rowOff + x] ?? 0;
      integral[intRow + x + 1] = (integral[prevRow + x + 1] ?? 0) + rowSum;
    }
  }

  const mask = new Float32Array(n);
  const winR = 2; // 5x5 local neighborhood

  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - winR);
    const y1 = Math.min(height - 1, y + winR);
    const ym = Math.max(0, y - 1);
    const yp = Math.min(height - 1, y + 1);

    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - winR);
      const x1 = Math.min(width - 1, x + winR);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const localSum =
        (integral[(y1 + 1) * stride + (x1 + 1)] ?? 0) -
        (integral[y0 * stride + (x1 + 1)] ?? 0) -
        (integral[(y1 + 1) * stride + x0] ?? 0) +
        (integral[y0 * stride + x0] ?? 0);
      const localMean = localSum / area;
      const curLum = lum[y * width + x] ?? 0;

      // Adaptive dark contour test: pixel is significantly darker than its 5x5 neighborhood
      const adaptiveDiff = localMean - curLum - thresholdOffset;

      // Also check Sobel gradient magnitude for crisp borders between contrasting color blocks
      const xm = Math.max(0, x - 1);
      const xp = Math.min(width - 1, x + 1);
      const tl = lum[ym * width + xm] ?? 0;
      const tc = lum[ym * width + x] ?? 0;
      const tr = lum[ym * width + xp] ?? 0;
      const ml = lum[y * width + xm] ?? 0;
      const mr = lum[y * width + xp] ?? 0;
      const bl = lum[yp * width + xm] ?? 0;
      const bc = lum[yp * width + x] ?? 0;
      const br = lum[yp * width + xp] ?? 0;
      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const grad = Math.hypot(gx, gy) / 4;

      let strength = 0;
      if (adaptiveDiff > 0) {
        strength = Math.max(strength, Math.min(1, adaptiveDiff / 18));
      }
      if (grad > thresholdOffset * 1.9) {
        strength = Math.max(strength, Math.min(1, (grad - thresholdOffset * 1.9) / 26));
      }

      mask[y * width + x] = strength;
    }
  }

  return mask;
}

/**
 * Pure Filter A implementation operating on any ImageData-compatible pixel buffer.
 * Returns a brand-new Uint8ClampedArray of the same dimensions without mutating input.
 */
export function applyCartoonFilterToPixels(
  input: PixelBufferLike,
  options?: CartoonFilterOptions,
): Uint8ClampedArray {
  const width = Math.max(1, Math.floor(input.width));
  const height = Math.max(1, Math.floor(input.height));
  const colorCount = options?.colorCount ?? 9;
  const passes = Math.max(1, Math.min(3, options?.bilateralPasses ?? 2));
  const radius = Math.max(1, Math.min(4, options?.spatialRadius ?? 2));
  const rangeSigma = options?.rangeSigma ?? 34;
  const edgeThreshold = options?.edgeThreshold ?? 14;
  const [inkR, inkG, inkB] = options?.inkColor ?? [16, 20, 42]; // #10142a

  // 1. Bilateral smoothing (edge-preserving)
  let smoothed: Uint8ClampedArray = new Uint8ClampedArray(input.data);
  for (let p = 0; p < passes; p += 1) {
    smoothed = bilateralSmooth(smoothed, width, height, radius, rangeSigma);
  }

  // 2. Quantize into ~9 vivid flat-cartoon colors
  const quantized = quantizePalette(smoothed, width * height, colorCount);

  // 3. Adaptive-threshold dark ink edges from the smoothed luminance
  const edgeMask = computeAdaptiveEdgeMask(smoothed, width, height, edgeThreshold);

  const out = new Uint8ClampedArray(quantized.length);
  const pixelCount = width * height;
  for (let i = 0; i < pixelCount; i += 1) {
    const off = i * 4;
    const edge = (edgeMask[i] ?? 0) * 0.88;
    const inv = 1 - edge;
    out[off] = clampByte((quantized[off] ?? 0) * inv + inkR * edge);
    out[off + 1] = clampByte((quantized[off + 1] ?? 0) * inv + inkG * edge);
    out[off + 2] = clampByte((quantized[off + 2] ?? 0) * inv + inkB * edge);
    out[off + 3] = quantized[off + 3] ?? 255;
  }

  return out;
}

async function decodeImageFile(file: File): Promise<HTMLImageElement> {
  validatePhotoFile(file);
  const objectUrl = URL.createObjectURL(file);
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

async function canvasToWebpOrJpegBlob(canvas: HTMLCanvasElement, quality = 0.82): Promise<Blob> {
  const webp = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/webp', quality);
  });
  if (webp && webp.type === 'image/webp' && webp.size > 0) {
    return webp;
  }
  const jpeg = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/jpeg', quality);
  });
  if (jpeg && jpeg.size > 0) {
    return jpeg;
  }
  throw new Error('IMAGE_ENCODE_FAILED');
}

/**
 * Decodes an uploaded image, strips EXIF/GPS via Canvas, resizes to `maxDimension`
 * (optionally center-cropping to a square for circular avatars), and produces BOTH
 * the cleaned original and Filter A cartoonized preview + Blob so the owner always
 * compares side-by-side and only uploads the chosen result.
 */
export async function buildPhotoCandidates(
  file: File,
  options?: {
    maxDimension?: number;
    squareCrop?: boolean;
    filterOptions?: CartoonFilterOptions;
  },
): Promise<PhotoCandidateSet> {
  const img = await decodeImageFile(file);
  const maxDim = options?.maxDimension ?? HOST_AVATAR_MAX_PX;
  const squareCrop = Boolean(options?.squareCrop);

  const srcW = Math.max(1, img.naturalWidth || img.width || 1);
  const srcH = Math.max(1, img.naturalHeight || img.height || 1);

  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;
  let dstW = srcW;
  let dstH = srcH;

  if (squareCrop) {
    const side = Math.min(srcW, srcH);
    sx = Math.floor((srcW - side) / 2);
    sy = Math.floor((srcH - side) / 2);
    sw = side;
    sh = side;
    const targetSide = Math.min(maxDim, side);
    dstW = targetSide;
    dstH = targetSide;
  } else {
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    dstW = Math.max(1, Math.round(srcW * scale));
    dstH = Math.max(1, Math.round(srcH * scale));
  }

  // 1. Original cleaned canvas (EXIF/GPS stripped)
  const origCanvas = document.createElement('canvas');
  origCanvas.width = dstW;
  origCanvas.height = dstH;
  const origCtx = origCanvas.getContext('2d');
  if (!origCtx) {
    throw new Error('CANVAS_UNAVAILABLE');
  }
  origCtx.drawImage(img, sx, sy, sw, sh, 0, 0, dstW, dstH);

  // 2. Run Filter A at <= 480px working resolution for crisp, fast (<300ms) phone processing,
  //    then scale cleanly onto the target canvas if larger.
  const workMax = Math.min(480, Math.max(dstW, dstH));
  const workScale = Math.min(1, workMax / Math.max(dstW, dstH));
  const workW = Math.max(1, Math.round(dstW * workScale));
  const workH = Math.max(1, Math.round(dstH * workScale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = workW;
  workCanvas.height = workH;
  const workCtx = workCanvas.getContext('2d');
  if (!workCtx) {
    throw new Error('CANVAS_UNAVAILABLE');
  }
  workCtx.drawImage(origCanvas, 0, 0, workW, workH);
  const srcPixels = workCtx.getImageData(0, 0, workW, workH);
  const cartoonPixels = applyCartoonFilterToPixels(srcPixels, options?.filterOptions);
  const outImgData = workCtx.createImageData(workW, workH);
  outImgData.data.set(cartoonPixels);
  workCtx.putImageData(outImgData, 0, 0);

  const cartoonCanvas = document.createElement('canvas');
  cartoonCanvas.width = dstW;
  cartoonCanvas.height = dstH;
  const cartoonCtx = cartoonCanvas.getContext('2d');
  if (!cartoonCtx) {
    throw new Error('CANVAS_UNAVAILABLE');
  }
  cartoonCtx.drawImage(workCanvas, 0, 0, dstW, dstH);

  const [originalBlob, cartoonBlob] = await Promise.all([
    canvasToWebpOrJpegBlob(origCanvas, 0.84),
    canvasToWebpOrJpegBlob(cartoonCanvas, 0.86),
  ]);

  return {
    width: dstW,
    height: dstH,
    originalDataUrl: origCanvas.toDataURL('image/webp', 0.84),
    cartoonDataUrl: cartoonCanvas.toDataURL('image/webp', 0.86),
    originalBlob,
    cartoonBlob,
  };
}

/**
 * Uploads the chosen processed Blob (WebP or JPEG fallback) to `venue-media/<venueId>/<prefix>-<stamp>.<ext>`.
 * Shared by P07c (host avatar) and P07d (news/offers/product photos).
 */
export async function uploadProcessedVenuePhoto(
  client: SupabaseClient,
  venueId: string,
  prefix: string,
  blob: Blob,
): Promise<string> {
  if (blob.size > MAX_PHOTO_INPUT_BYTES) {
    throw new Error('FILE_TOO_LARGE');
  }
  const ext = blob.type === 'image/jpeg' ? 'jpg' : 'webp';
  const contentType = blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `${venueId}/${prefix}-${stamp}.${ext}`;

  const { error } = await client.storage.from('venue-media').upload(path, blob, {
    contentType,
    cacheControl: '31536000',
    upsert: true,
  });
  if (error) {
    throw error;
  }

  const { data } = client.storage.from('venue-media').getPublicUrl(path);
  return data.publicUrl;
}
