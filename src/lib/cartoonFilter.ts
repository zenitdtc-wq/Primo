import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Shared client-side photo processor, Filter A / A+ ("geschilderd"), and Pop Art engine (P07c & P07d).
 *
 * 100% local in HTML Canvas — zero external AI service, zero network transfer of raw photos.
 * All outputs are drawn onto a fresh Canvas so EXIF/GPS metadata is stripped completely.
 *
 * Pipelines:
 *  - Filter A+ ("geschilderd"):
 *      1. Gentle CLAHE luminance lift (4x4 tiles, soft clip limit & blend)
 *      2. Bilateral smoothing (edge-preserving smoothing)
 *      3. Color quantization (~8 representative colors via deterministic k-means++, +12% vibrancy)
 *      4. Calm dark ink lines (adaptive threshold + connected-component despeckle < ~60px)
 *      5. Optional person cutout composited onto active Look color with dark silhouette outline
 *  - Pop Art (Warhol / Lichtenstein, 4 Look-derived variants):
 *      1. Optional person cutout onto Pop Art background color with Ben-Day halftone dots
 *      2. 4 flat luminance tones mapped to a bold 4-color Pop Art palette
 *      3. Diagonal Ben-Day halftone dots in the midtones and background
 *      4. Thick black ink outline (#10142a) + main contour lines
 */

export const CARTOON_ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const MAX_PHOTO_INPUT_BYTES = 5 * 1024 * 1024; // 5 MB input cap (P07c / P07d)
export const HOST_AVATAR_MAX_PX = 800;
export const MEDIA_PHOTO_MAX_PX = 1600;

export type RgbTuple = readonly [number, number, number];

export interface CartoonFilterOptions {
  /** Target palette size (default 8 for Filter A+, 9 for legacy Filter A). */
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
  inkColor?: RgbTuple;
  /** Enable gentle CLAHE light correction (Filter A+). */
  enableClahe?: boolean;
  /** Minimum connected edge cluster size in pixels at 480px reference (default 60 for Filter A+). */
  despeckleMinPx?: number;
  /** Optional person foreground confidence mask [0..1] of length width * height (null = full-frame). */
  personMask?: Float32Array | null;
  /** Background RGB color used when `personMask` removes the background (derived from active Look). */
  backgroundColor?: RgbTuple;
}

export interface PopArtPalette {
  id: 'look' | 'contrast1' | 'contrast2' | 'contrast3';
  labelKey:
    | 'photo.popartVariant.look'
    | 'photo.popartVariant.contrast1'
    | 'photo.popartVariant.contrast2'
    | 'photo.popartVariant.contrast3';
  /** Flat background fill (and Ben-Day background base). */
  bg: RgbTuple;
  /** Ben-Day dot color drawn on the background. */
  bgDot: RgbTuple;
  /** 4 luminance tones from darkest shadow to brightest highlight. */
  tones: readonly [RgbTuple, RgbTuple, RgbTuple, RgbTuple];
  /** Ben-Day dot color drawn in the midtones. */
  midDot: RgbTuple;
  /** Ink contour color (default #10142a). */
  ink: RgbTuple;
}

export interface PopArtFilterOptions {
  /** Optional person foreground confidence mask [0..1] of length width * height (null = full-frame). */
  personMask?: Float32Array | null;
  /** Dot spacing in pixels at 480px reference (default 7). */
  dotPeriod?: number;
  /** Edge threshold offset for main lines (default 13). */
  edgeThreshold?: number;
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

const DEFAULT_INK: RgbTuple = [16, 20, 42]; // #10142a

function clampByte(n: number): number {
  if (n <= 0) return 0;
  if (n >= 255) return 255;
  return Math.round(n);
}

export function hexToRgb(hex: string | null | undefined, fallback: RgbTuple = [255, 182, 39]): RgbTuple {
  if (!hex) return fallback;
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return fallback;
  const v = parseInt(m[1]!, 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function mixRgb(a: RgbTuple, b: RgbTuple, t: number): RgbTuple {
  const k = Math.max(0, Math.min(1, t));
  return [
    clampByte(a[0] * (1 - k) + b[0] * k),
    clampByte(a[1] * (1 - k) + b[1] * k),
    clampByte(a[2] * (1 - k) + b[2] * k),
  ];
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
 * Gentle Contrast-Limited Adaptive Histogram Equalization (CLAHE) on luminance
 * (4x4 tile grid with bilinear interpolation, soft clip limit and partial blend).
 * Brightens dim/backlit faces smoothly without introducing harsh halos.
 */
export function applySoftClahe(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  clipLimit = 1.8,
  blend = 0.38,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const pixelCount = width * height;
  if (pixelCount === 0) return out;

  const tilesX = Math.max(1, Math.min(4, Math.floor(width / 16) || 1));
  const tilesY = Math.max(1, Math.min(4, Math.floor(height / 16) || 1));
  const bins = 64;
  const tileW = width / tilesX;
  const tileH = height / tilesY;

  // Build clipped CDF lookup table for each tile
  const cdfs: Float32Array[] = [];
  for (let ty = 0; ty < tilesY; ty += 1) {
    const yStart = Math.floor(ty * tileH);
    const yEnd = ty === tilesY - 1 ? height : Math.floor((ty + 1) * tileH);
    for (let tx = 0; tx < tilesX; tx += 1) {
      const xStart = Math.floor(tx * tileW);
      const xEnd = tx === tilesX - 1 ? width : Math.floor((tx + 1) * tileW);
      const hist = new Float32Array(bins);
      let count = 0;

      for (let y = yStart; y < yEnd; y += 1) {
        const rowOff = y * width;
        for (let x = xStart; x < xEnd; x += 1) {
          const off = (rowOff + x) * 4;
          const lum =
            0.299 * (src[off] ?? 0) + 0.587 * (src[off + 1] ?? 0) + 0.114 * (src[off + 2] ?? 0);
          const bin = Math.min(bins - 1, Math.max(0, Math.floor((lum / 256) * bins)));
          hist[bin] = (hist[bin] ?? 0) + 1;
          count += 1;
        }
      }

      const limit = Math.max(1, (count / bins) * clipLimit);
      let excess = 0;
      for (let b = 0; b < bins; b += 1) {
        const v = hist[b] ?? 0;
        if (v > limit) {
          excess += v - limit;
          hist[b] = limit;
        }
      }
      const addEach = excess / bins;
      const cdf = new Float32Array(bins);
      let running = 0;
      const denom = Math.max(1, count);
      for (let b = 0; b < bins; b += 1) {
        running += (hist[b] ?? 0) + addEach;
        cdf[b] = Math.min(255, (running / denom) * 255);
      }
      cdfs.push(cdf);
    }
  }

  for (let y = 0; y < height; y += 1) {
    const fy = (y + 0.5) / tileH - 0.5;
    const ty0 = Math.max(0, Math.min(tilesY - 1, Math.floor(fy)));
    const ty1 = Math.max(0, Math.min(tilesY - 1, ty0 + 1));
    const wy = ty0 === ty1 ? 0 : Math.max(0, Math.min(1, fy - ty0));

    for (let x = 0; x < width; x += 1) {
      const fx = (x + 0.5) / tileW - 0.5;
      const tx0 = Math.max(0, Math.min(tilesX - 1, Math.floor(fx)));
      const tx1 = Math.max(0, Math.min(tilesX - 1, tx0 + 1));
      const wx = tx0 === tx1 ? 0 : Math.max(0, Math.min(1, fx - tx0));

      const off = (y * width + x) * 4;
      const r = src[off] ?? 0;
      const g = src[off + 1] ?? 0;
      const b = src[off + 2] ?? 0;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const bin = Math.min(bins - 1, Math.max(0, Math.floor((lum / 256) * bins)));

      const c00 = cdfs[ty0 * tilesX + tx0]![bin] ?? lum;
      const c10 = cdfs[ty0 * tilesX + tx1]![bin] ?? lum;
      const c01 = cdfs[ty1 * tilesX + tx0]![bin] ?? lum;
      const c11 = cdfs[ty1 * tilesX + tx1]![bin] ?? lum;
      const eqLum = (c00 * (1 - wx) + c10 * wx) * (1 - wy) + (c01 * (1 - wx) + c11 * wx) * wy;

      const targetLum = lum * (1 - blend) + eqLum * blend;
      const ratio = lum > 3 ? Math.max(0.65, Math.min(1.45, targetLum / lum)) : 1;
      const shift = lum <= 3 ? (targetLum - lum) * 0.5 : 0;

      out[off] = clampByte(r * ratio + shift);
      out[off + 1] = clampByte(g * ratio + shift);
      out[off + 2] = clampByte(b * ratio + shift);
      out[off + 3] = src[off + 3] ?? 255;
    }
  }

  return out;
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
 * Deterministic k-means++ color quantization to ~K colors (default 8–9) with gentle vibrancy boost.
 * When `personMask` is supplied, palette centroids are fitted primarily on foreground pixels.
 */
function quantizePalette(
  src: Uint8ClampedArray,
  pixelCount: number,
  k: number,
  personMask?: Float32Array | null,
): Uint8ClampedArray {
  const clampedK = Math.max(2, Math.min(16, Math.round(k)));
  const out = new Uint8ClampedArray(src.length);
  if (pixelCount === 0) return out;

  const stride = Math.max(1, Math.floor(pixelCount / 2400));
  const samples: Array<[number, number, number]> = [];
  for (let i = 0; i < pixelCount; i += stride) {
    const off = i * 4;
    if ((src[off + 3] ?? 255) < 16) continue;
    if (personMask && (personMask[i] ?? 0) < 0.45) continue;
    samples.push([src[off] ?? 0, src[off + 1] ?? 0, src[off + 2] ?? 0]);
  }
  if (samples.length < clampedK) {
    for (let i = 0; i < pixelCount; i += stride) {
      const off = i * 4;
      if ((src[off + 3] ?? 255) < 16) continue;
      samples.push([src[off] ?? 0, src[off + 1] ?? 0, src[off + 2] ?? 0]);
    }
  }
  if (samples.length === 0) {
    out.set(src);
    return out;
  }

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

  const palette: Array<[number, number, number]> = centroids.map(([r, g, b]) => {
    const avg = (r + g + b) / 3;
    return [
      clampByte(avg + (r - avg) * 1.12),
      clampByte(avg + (g - avg) * 1.12),
      clampByte(avg + (b - avg) * 1.12),
    ];
  });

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
  const winR = 2;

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

      const adaptiveDiff = localMean - curLum - thresholdOffset;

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
 * Removes isolated small edge speckles (< minClusterPx connected pixels) using 8-neighbor BFS
 * so Filter A+ and Pop Art show calm, intentional contour lines instead of skin/texture noise.
 */
export function despeckleEdgeMask(
  mask: Float32Array,
  width: number,
  height: number,
  minClusterPx = 60,
  activation = 0.25,
): Float32Array {
  const n = width * height;
  const out = new Float32Array(mask);
  if (n === 0 || minClusterPx <= 1) return out;

  // Scale threshold proportionally to working area (480x480 reference) so small/large canvases behave cleanly
  const areaScale = n / (480 * 480);
  const effectiveMin = Math.max(4, Math.min(minClusterPx, Math.round(minClusterPx * Math.max(areaScale, 0.08))));

  const visited = new Uint8Array(n);
  const queue = new Int32Array(n);
  const component = new Int32Array(n);

  for (let start = 0; start < n; start += 1) {
    if (visited[start] || (out[start] ?? 0) < activation) continue;

    let head = 0;
    let tail = 0;
    let compLen = 0;
    queue[tail++] = start;
    visited[start] = 1;

    while (head < tail) {
      const cur = queue[head++]!;
      component[compLen++] = cur;
      const cx = cur % width;
      const cy = (cur - cx) / width;

      const yMin = Math.max(0, cy - 1);
      const yMax = Math.min(height - 1, cy + 1);
      const xMin = Math.max(0, cx - 1);
      const xMax = Math.min(width - 1, cx + 1);

      for (let ny = yMin; ny <= yMax; ny += 1) {
        const rowOff = ny * width;
        for (let nx = xMin; nx <= xMax; nx += 1) {
          const next = rowOff + nx;
          if (!visited[next] && (out[next] ?? 0) >= activation) {
            visited[next] = 1;
            queue[tail++] = next;
          }
        }
      }
    }

    if (compLen < effectiveMin) {
      for (let k = 0; k < compLen; k += 1) {
        out[component[k]!] = 0;
      }
    }
  }

  return out;
}

/**
 * Computes a crisp outline around a person segmentation mask boundary (for Filter A+ and Pop Art).
 */
function computeMaskOutline(
  personMask: Float32Array,
  width: number,
  height: number,
  thickness = 2,
): Float32Array {
  const n = width * height;
  const outline = new Float32Array(n);
  const r = Math.max(1, Math.min(4, Math.round(thickness)));

  for (let y = 0; y < height; y += 1) {
    const yMin = Math.max(0, y - r);
    const yMax = Math.min(height - 1, y + r);
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      const cur = personMask[idx] ?? 0;
      if (cur < 0.2 || cur > 0.85) {
        // Check if within `r` of a boundary transition
        let minV = cur;
        let maxV = cur;
        const xMin = Math.max(0, x - r);
        const xMax = Math.min(width - 1, x + r);
        for (let ny = yMin; ny <= yMax; ny += 1) {
          const rowOff = ny * width;
          for (let nx = xMin; nx <= xMax; nx += 1) {
            const v = personMask[rowOff + nx] ?? 0;
            if (v < minV) minV = v;
            if (v > maxV) maxV = v;
          }
        }
        if (maxV - minV > 0.45) {
          outline[idx] = Math.min(1, (maxV - minV - 0.45) * 2.2);
        }
      } else {
        outline[idx] = 0.9;
      }
    }
  }
  return outline;
}

/**
 * Legacy Filter A (P07c) & upgraded Filter A+ ("geschilderd", P07d).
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
  const [inkR, inkG, inkB] = options?.inkColor ?? DEFAULT_INK;
  const personMask = options?.personMask ?? null;
  const bgRgb = options?.backgroundColor ?? [255, 203, 33];

  // 0. Optional gentle CLAHE light correction (Filter A+)
  let smoothed: Uint8ClampedArray = options?.enableClahe
    ? applySoftClahe(input.data, width, height)
    : new Uint8ClampedArray(input.data);

  // 1. Bilateral smoothing (edge-preserving)
  for (let p = 0; p < passes; p += 1) {
    smoothed = bilateralSmooth(smoothed, width, height, radius, rangeSigma);
  }

  // 2. Quantize into flat painted colors (~8 for A+, ~9 for A)
  const quantized = quantizePalette(smoothed, width * height, colorCount, personMask);

  // 3. Adaptive-threshold dark ink edges (+ optional despeckle for Filter A+)
  let edgeMask = computeAdaptiveEdgeMask(smoothed, width, height, edgeThreshold);
  if ((options?.despeckleMinPx ?? 0) > 0) {
    edgeMask = despeckleEdgeMask(edgeMask, width, height, options!.despeckleMinPx!);
  }

  const silhouette = personMask ? computeMaskOutline(personMask, width, height, 2) : null;

  const out = new Uint8ClampedArray(quantized.length);
  const pixelCount = width * height;
  for (let i = 0; i < pixelCount; i += 1) {
    const off = i * 4;
    const fgAlpha = personMask ? Math.max(0, Math.min(1, ((personMask[i] ?? 0) - 0.35) / 0.3)) : 1;

    // Painted foreground color + internal ink lines
    const internalEdge = (edgeMask[i] ?? 0) * 0.86 * fgAlpha;
    const fgR = (quantized[off] ?? 0) * (1 - internalEdge) + inkR * internalEdge;
    const fgG = (quantized[off + 1] ?? 0) * (1 - internalEdge) + inkG * internalEdge;
    const fgB = (quantized[off + 2] ?? 0) * (1 - internalEdge) + inkB * internalEdge;

    // Composite onto Look background color when segmented
    let r = fgR * fgAlpha + bgRgb[0] * (1 - fgAlpha);
    let g = fgG * fgAlpha + bgRgb[1] * (1 - fgAlpha);
    let b = fgB * fgAlpha + bgRgb[2] * (1 - fgAlpha);

    // Bold outer silhouette around the segmented person
    if (silhouette) {
      const sEdge = (silhouette[i] ?? 0) * 0.92;
      r = r * (1 - sEdge) + inkR * sEdge;
      g = g * (1 - sEdge) + inkG * sEdge;
      b = b * (1 - sEdge) + inkB * sEdge;
    }

    out[off] = clampByte(r);
    out[off + 1] = clampByte(g);
    out[off + 2] = clampByte(b);
    out[off + 3] = quantized[off + 3] ?? 255;
  }

  return out;
}

/**
 * Filter A+ ("geschilderd", P07d):
 *   soft CLAHE -> bilateral smoothing -> ~8 colors -> calm despeckled lines (< ~60px removed)
 *   -> dark outline + Look-color background when a person mask is detected.
 */
export function applyFilterAPlusToPixels(
  input: PixelBufferLike,
  options?: Omit<CartoonFilterOptions, 'enableClahe' | 'despeckleMinPx'>,
): Uint8ClampedArray {
  return applyCartoonFilterToPixels(input, {
    colorCount: 8,
    bilateralPasses: 2,
    spatialRadius: 2,
    rangeSigma: 36,
    edgeThreshold: 14,
    inkColor: DEFAULT_INK,
    ...options,
    enableClahe: true,
    despeckleMinPx: 60,
  });
}

/**
 * Derives 4 Pop Art color palettes:
 *  - Variant 0: tailored to the active Look / Cartoon scheme (e.g. Mango yellow/orange, Rose Noir rose/gold)
 *  - Variants 1–3: 3 distinct high-contrast Warhol/Lichtenstein sets
 */
export function derivePopArtPalettes(options?: {
  lookSlug?: string | null;
  scheme?: string | null;
  accentHex?: string | null;
}): readonly [PopArtPalette, PopArtPalette, PopArtPalette, PopArtPalette] {
  const slug = (options?.lookSlug ?? 'cartoon').toLowerCase();
  const scheme = (options?.scheme ?? 'mango').toLowerCase();

  let lookPalette: PopArtPalette;
  if (slug === 'rosenoir') {
    lookPalette = {
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: [122, 40, 68], // deep rose noir
      bgDot: [246, 215, 176], // gold dots
      tones: [
        [24, 14, 22],
        [158, 42, 84],
        [232, 130, 152],
        [252, 232, 198],
      ],
      midDot: [201, 152, 114],
      ink: DEFAULT_INK,
    };
  } else if (slug === 'cartoon' && scheme === 'lagune') {
    lookPalette = {
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: [0, 166, 166],
      bgDot: [255, 224, 102],
      tones: [
        [16, 28, 52],
        [214, 62, 74],
        [255, 179, 71],
        [255, 245, 214],
      ],
      midDot: [4, 122, 122],
      ink: DEFAULT_INK,
    };
  } else if (slug === 'cartoon' && scheme === 'framboos') {
    lookPalette = {
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: [232, 51, 109],
      bgDot: [255, 203, 33],
      tones: [
        [22, 16, 48],
        [176, 30, 84],
        [255, 178, 122],
        [255, 246, 224],
      ],
      midDot: [255, 203, 33],
      ink: DEFAULT_INK,
    };
  } else if (slug === 'cartoon' && scheme === 'elektrisch') {
    lookPalette = {
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: [58, 77, 255],
      bgDot: [255, 214, 10],
      tones: [
        [16, 20, 56],
        [216, 48, 96],
        [255, 184, 77],
        [255, 248, 220],
      ],
      midDot: [0, 212, 255],
      ink: DEFAULT_INK,
    };
  } else if (slug === 'cartoon' && scheme === 'pruim') {
    lookPalette = {
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: [123, 44, 191],
      bgDot: [255, 203, 33],
      tones: [
        [26, 14, 46],
        [194, 54, 106],
        [255, 166, 94],
        [255, 244, 214],
      ],
      midDot: [166, 226, 46],
      ink: DEFAULT_INK,
    };
  } else if (slug === 'cartoon' && scheme === 'limoen') {
    lookPalette = {
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: [166, 226, 46],
      bgDot: [16, 20, 42],
      tones: [
        [18, 24, 46],
        [47, 111, 224],
        [255, 128, 72],
        [255, 248, 214],
      ],
      midDot: [232, 51, 109],
      ink: DEFAULT_INK,
    };
  } else if (slug === 'cartoon' || !options?.accentHex) {
    // Mango & default playful yellow/orange
    lookPalette = {
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: [255, 182, 39], // Mango gold
      bgDot: [224, 72, 38], // warm orange-red dots
      tones: [
        [22, 24, 52], // deep marine ink
        [214, 64, 34], // burnt orange-red
        [255, 168, 52], // vivid mango
        [255, 244, 206], // warm cream highlight
      ],
      midDot: [232, 51, 109],
      ink: DEFAULT_INK,
    };
  } else {
    // Derive dynamically from custom/premium Look accent color
    const acc = hexToRgb(options.accentHex, [255, 182, 39]);
    lookPalette = {
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: acc,
      bgDot: mixRgb(acc, [255, 255, 255], 0.55),
      tones: [
        [18, 20, 42],
        mixRgb(acc, [20, 20, 42], 0.35),
        mixRgb(acc, [255, 214, 150], 0.45),
        [255, 248, 232],
      ],
      midDot: mixRgb(acc, [16, 20, 42], 0.45),
      ink: DEFAULT_INK,
    };
  }

  const contrastPool: PopArtPalette[] = [
    {
      id: 'contrast1',
      labelKey: 'photo.popartVariant.contrast1',
      bg: [0, 194, 209], // Electric turquoise
      bgDot: [255, 230, 0], // Canary yellow dots
      tones: [
        [20, 18, 56],
        [232, 38, 122], // Hot magenta
        [255, 178, 132], // Warm peach
        [255, 249, 214], // Pale yellow
      ],
      midDot: [255, 46, 126],
      ink: DEFAULT_INK,
    },
    {
      id: 'contrast2',
      labelKey: 'photo.popartVariant.contrast2',
      bg: [255, 82, 119], // Pop coral pink
      bgDot: [255, 224, 66],
      tones: [
        [18, 22, 64],
        [45, 92, 255], // Cobalt blue
        [255, 205, 56], // Bright yellow
        [255, 248, 236],
      ],
      midDot: [45, 92, 255],
      ink: DEFAULT_INK,
    },
    {
      id: 'contrast3',
      labelKey: 'photo.popartVariant.contrast3',
      bg: [132, 60, 246], // Pop violet
      bgDot: [158, 240, 26], // Acid lime dots
      tones: [
        [16, 18, 42],
        [0, 168, 150], // Emerald teal
        [255, 159, 67], // Tangerine
        [254, 246, 212],
      ],
      midDot: [158, 240, 26],
      ink: DEFAULT_INK,
    },
    {
      id: 'contrast1',
      labelKey: 'photo.popartVariant.contrast1',
      bg: [255, 209, 26], // Warhol yellow
      bgDot: [230, 48, 42],
      tones: [
        [16, 20, 46],
        [218, 44, 56],
        [68, 184, 226],
        [255, 248, 225],
      ],
      midDot: [218, 44, 56],
      ink: DEFAULT_INK,
    },
  ];

  // Pick 3 contrast sets that are visibly distinct from lookPalette.bg
  const distinct = contrastPool.filter((cand) => {
    const dr = cand.bg[0] - lookPalette.bg[0];
    const dg = cand.bg[1] - lookPalette.bg[1];
    const db = cand.bg[2] - lookPalette.bg[2];
    return Math.hypot(dr, dg, db) > 75;
  });

  const c1: PopArtPalette = { ...distinct[0]!, id: 'contrast1', labelKey: 'photo.popartVariant.contrast1' };
  const c2: PopArtPalette = { ...distinct[1]!, id: 'contrast2', labelKey: 'photo.popartVariant.contrast2' };
  const c3: PopArtPalette = { ...distinct[2]!, id: 'contrast3', labelKey: 'photo.popartVariant.contrast3' };

  return [lookPalette, c1, c2, c3];
}

/**
 * Evaluates a diagonal 45-degree Ben-Day halftone dot screen at (x, y).
 * Returns true when the pixel falls inside a dot of the given relative radius (0..0.5).
 */
function isInBenDayDot(x: number, y: number, period: number, radiusFraction: number): boolean {
  // Rotate 45 degrees: u = (x + y) / sqrt2, v = (x - y) / sqrt2
  const invSqrt2 = 0.70710678;
  const u = (x + y) * invSqrt2;
  const v = (x - y) * invSqrt2;
  const cu = ((u % period) + period) % period - period * 0.5;
  const cv = ((v % period) + period) % period - period * 0.5;
  const r = period * radiusFraction;
  return cu * cu + cv * cv <= r * r;
}

/**
 * Pop Art (Warhol / Lichtenstein) pixel filter (P07d):
 *   1. Optional person cutout -> background replaced with flat Pop Art bg + Ben-Day dots
 *   2. 4 flat luminance color tones (calibrated on foreground percentile range)
 *   3. Ben-Day halftone dots in the midtones (and background)
 *   4. Thick black ink outline + despeckled main contour lines
 */
export function applyPopArtFilterToPixels(
  input: PixelBufferLike,
  palette: PopArtPalette,
  options?: PopArtFilterOptions,
): Uint8ClampedArray {
  const width = Math.max(1, Math.floor(input.width));
  const height = Math.max(1, Math.floor(input.height));
  const n = width * height;
  const personMask = options?.personMask ?? null;
  const dotPeriod = Math.max(4, Math.round((options?.dotPeriod ?? 7) * Math.max(0.65, Math.min(1.4, Math.max(width, height) / 420))));

  // Smooth lightly first so 4 tone bands stay clean and graphic
  const lit = applySoftClahe(input.data, width, height, 2.0, 0.42);
  const smoothed = bilateralSmooth(lit, width, height, 2, 38);

  // Compute luminance & subject dynamic range (5th..95th percentile) for balanced 4-tone split
  const lum = new Float32Array(n);
  const hist = new Uint32Array(256);
  let fgSamples = 0;
  for (let i = 0; i < n; i += 1) {
    const off = i * 4;
    const l = 0.299 * (smoothed[off] ?? 0) + 0.587 * (smoothed[off + 1] ?? 0) + 0.114 * (smoothed[off + 2] ?? 0);
    lum[i] = l;
    if (!personMask || (personMask[i] ?? 0) >= 0.45) {
      hist[clampByte(l)] = (hist[clampByte(l)] ?? 0) + 1;
      fgSamples += 1;
    }
  }

  let lo = 25;
  let hi = 230;
  if (fgSamples > 16) {
    let acc = 0;
    const loTarget = fgSamples * 0.06;
    const hiTarget = fgSamples * 0.94;
    for (let v = 0; v < 256; v += 1) {
      acc += hist[v] ?? 0;
      if (acc >= loTarget) {
        lo = v;
        break;
      }
    }
    acc = 0;
    for (let v = 0; v < 256; v += 1) {
      acc += hist[v] ?? 0;
      if (acc >= hiTarget) {
        hi = v;
        break;
      }
    }
    if (hi - lo < 40) {
      lo = Math.max(0, lo - 20);
      hi = Math.min(255, hi + 20);
    }
  }
  const range = Math.max(1, hi - lo);

  // Thick main contour lines (adaptive edges + despeckle + 1px dilation for bold comic ink)
  const rawEdges = computeAdaptiveEdgeMask(smoothed, width, height, options?.edgeThreshold ?? 13);
  const cleanEdges = despeckleEdgeMask(rawEdges, width, height, 48);
  const boldEdges = new Float32Array(n);
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);
      let m = cleanEdges[y * width + x] ?? 0;
      if (m < 0.7) {
        for (let ny = y0; ny <= y1; ny += 1) {
          const rOff = ny * width;
          for (let nx = x0; nx <= x1; nx += 1) {
            const v = cleanEdges[rOff + nx] ?? 0;
            if (v > m) m = v;
          }
        }
      }
      boldEdges[y * width + x] = m > 0.3 ? Math.min(1, m * 1.25) : 0;
    }
  }

  const silhouette = personMask ? computeMaskOutline(personMask, width, height, 3) : null;
  const [inkR, inkG, inkB] = palette.ink;
  const out = new Uint8ClampedArray(n * 4);

  for (let y = 0; y < height; y += 1) {
    const rowOff = y * width;
    for (let x = 0; x < width; x += 1) {
      const i = rowOff + x;
      const off = i * 4;
      const isFg = !personMask || (personMask[i] ?? 0) >= 0.48;

      let r: number;
      let g: number;
      let b: number;

      if (!isFg) {
        // Pop Art background with Ben-Day halftone dots
        const bgDot = isInBenDayDot(x, y, dotPeriod, 0.27);
        const col = bgDot ? palette.bgDot : palette.bg;
        r = col[0];
        g = col[1];
        b = col[2];
      } else {
        // 4 flat tones + Ben-Day halftone dots in midtones (bands 1 and 2)
        const norm = Math.max(0, Math.min(1, ((lum[i] ?? 128) - lo) / range));
        let col: RgbTuple;
        if (norm < 0.24) {
          col = palette.tones[0];
        } else if (norm < 0.52) {
          col = isInBenDayDot(x, y, dotPeriod, 0.28) ? palette.midDot : palette.tones[1];
        } else if (norm < 0.78) {
          col = isInBenDayDot(x, y, dotPeriod, 0.21) ? palette.midDot : palette.tones[2];
        } else {
          col = palette.tones[3];
        }
        r = col[0];
        g = col[1];
        b = col[2];

        // Bold internal ink contours
        const e = boldEdges[i] ?? 0;
        if (e > 0) {
          r = r * (1 - e) + inkR * e;
          g = g * (1 - e) + inkG * e;
          b = b * (1 - e) + inkB * e;
        }
      }

      // Bold silhouette outline when segmented
      if (silhouette) {
        const s = silhouette[i] ?? 0;
        if (s > 0.15) {
          const k = Math.min(1, s * 1.1);
          r = r * (1 - k) + inkR * k;
          g = g * (1 - k) + inkG * k;
          b = b * (1 - k) + inkB * k;
        }
      }

      out[off] = clampByte(r);
      out[off + 1] = clampByte(g);
      out[off + 2] = clampByte(b);
      out[off + 3] = input.data[off + 3] ?? 255;
    }
  }

  return out;
}

/**
 * Composites 4 square Pop Art canvases into a crisp 2x2 Warhol 4-vak canvas with bold ink borders.
 */
export function composePopArtGridCanvas(
  panels: readonly [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement],
  size = HOST_AVATAR_MAX_PX,
): HTMLCanvasElement {
  const finalSize = Math.max(160, Math.min(HOST_AVATAR_MAX_PX, Math.round(size)));
  const border = Math.max(4, Math.round(finalSize * 0.012));
  const cell = Math.floor((finalSize - border * 3) / 2);

  const canvas = document.createElement('canvas');
  canvas.width = finalSize;
  canvas.height = finalSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('CANVAS_UNAVAILABLE');
  }

  ctx.fillStyle = '#10142a';
  ctx.fillRect(0, 0, finalSize, finalSize);

  const coords: ReadonlyArray<readonly [number, number]> = [
    [border, border],
    [border * 2 + cell, border],
    [border, border * 2 + cell],
    [border * 2 + cell, border * 2 + cell],
  ];

  for (let idx = 0; idx < 4; idx += 1) {
    const [dx, dy] = coords[idx]!;
    ctx.drawImage(panels[idx]!, 0, 0, panels[idx]!.width, panels[idx]!.height, dx, dy, cell, cell);
  }

  return canvas;
}

export async function decodeImageFile(file: File): Promise<HTMLImageElement> {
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

export async function canvasToWebpOrJpegBlob(canvas: HTMLCanvasElement, quality = 0.8): Promise<Blob> {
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
 * the cleaned original and Filter A+ cartoonized preview + Blob.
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

  const origCanvas = document.createElement('canvas');
  origCanvas.width = dstW;
  origCanvas.height = dstH;
  const origCtx = origCanvas.getContext('2d');
  if (!origCtx) {
    throw new Error('CANVAS_UNAVAILABLE');
  }
  origCtx.drawImage(img, sx, sy, sw, sh, 0, 0, dstW, dstH);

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
  const cartoonPixels = applyFilterAPlusToPixels(srcPixels, options?.filterOptions);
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
    canvasToWebpOrJpegBlob(origCanvas, 0.8),
    canvasToWebpOrJpegBlob(cartoonCanvas, 0.82),
  ]);

  return {
    width: dstW,
    height: dstH,
    originalDataUrl: origCanvas.toDataURL('image/webp', 0.8),
    cartoonDataUrl: cartoonCanvas.toDataURL('image/webp', 0.82),
    originalBlob,
    cartoonBlob,
  };
}

/**
 * Uploads the chosen processed Blob (WebP or JPEG fallback) to `venue-media/<venueId>/<prefix>-<stamp>.<ext>`.
 * Shared by P07c (host avatar), P07d (news/offers/primeurs/products/popart), and P07e (spotlight/team).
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
