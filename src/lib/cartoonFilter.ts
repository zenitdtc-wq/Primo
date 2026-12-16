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

export type PopArtStyleId = 'kleurblokken' | 'stripverhaal' | 'poster' | 'neon';

export const POP_ART_STYLES: readonly PopArtStyleId[] = [
  'kleurblokken',
  'stripverhaal',
  'poster',
  'neon',
];

export const POP_ART_BUBBLE_MAX_CHARS = 10;
export const DEFAULT_POP_ART_BUBBLE_TEXT = 'HALLO!';

export interface PopArtPalette {
  /** Style this palette belongs to. */
  style: PopArtStyleId;
  /** Stable variant key within the style ('a' | 'b' | 'c' | 'd' | 'look'). */
  id: 'a' | 'b' | 'c' | 'd' | 'look';
  /** i18n key for the variant swatch label. */
  labelKey: string;
  /** Flat background fill (and Ben-Day / fine dot background base). */
  bg: RgbTuple;
  /** Dot color drawn on the background (same as bg for dotless Poster). */
  bgDot: RgbTuple;
  /** 4 luminance tones [dark, mid, light, highlight] from darkest shadow to brightest highlight. */
  tones: readonly [RgbTuple, RgbTuple, RgbTuple, RgbTuple];
  /** Ben-Day dot color drawn in the darker midtone band (band 1). */
  midDot: RgbTuple;
  /** Ben-Day dot color drawn in the lighter midtone band (band 2). */
  midDotLight?: RgbTuple;
  /** Ink contour color (default #10142a; darkest tone for Poster; neon core for Neon). */
  ink: RgbTuple;
  /** Bottom horizontal color band for Poster style. */
  band?: RgbTuple;
  /** Outer halo glow color for Neon style. */
  glowOuter?: RgbTuple;
  /** Bright inner core glow color for Neon style. */
  glowCore?: RgbTuple;
}

export interface PopArtFilterOptions {
  /** Optional person foreground confidence mask [0..1] of length width * height (null = full-frame). */
  personMask?: Float32Array | null;
  /** Dot spacing in pixels at 420px reference (style-dependent default). */
  dotPeriod?: number;
  /** Edge threshold offset for main lines (default 13). */
  edgeThreshold?: number;
}

export interface PopArtPreparedSource {
  width: number;
  height: number;
  sourceAlpha: Uint8ClampedArray;
  lum: Float32Array;
  lo: number;
  hi: number;
  range: number;
  cleanEdges: Float32Array;
  boldEdges: Float32Array;
  posterEdges: Float32Array;
  personMask: Float32Array | null;
  silhouette: Float32Array | null;
  silhouetteThick: Float32Array | null;
  neonGlowHalo: Float32Array;
  neonEdgeCore: Float32Array;
}

export interface SpeechBubbleBounds {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  tailTipX: number;
  tailTipY: number;
  /** Maximum radial distance of bubble body + outline from canvas center, normalized by min(w,h). */
  maxRadiusNorm: number;
  /** Top-most Y of the bubble body (excluding small tail), normalized by height. */
  topNorm: number;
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

export interface DerivePopArtLookOptions {
  lookSlug?: string | null;
  scheme?: string | null;
  accentHex?: string | null;
}

function rgb(hex: string): RgbTuple {
  return hexToRgb(hex, [16, 20, 42]);
}

function deriveKleurblokkenLookPalette(options?: DerivePopArtLookOptions): PopArtPalette {
  const slug = (options?.lookSlug ?? 'cartoon').toLowerCase();
  const scheme = (options?.scheme ?? 'mango').toLowerCase();

  if (slug === 'rosenoir') {
    return {
      style: 'kleurblokken',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#7a2844'),
      bgDot: rgb('#f6d7b0'),
      tones: [rgb('#180e16'), rgb('#9e2a54'), rgb('#e88298'), rgb('#fce8c6')],
      midDot: rgb('#180e16'),
      midDotLight: rgb('#9e2a54'),
      ink: DEFAULT_INK,
    };
  }
  if (slug === 'cartoon' && scheme === 'lagune') {
    return {
      style: 'kleurblokken',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#00a6a6'),
      bgDot: rgb('#ffe066'),
      tones: [rgb('#101c34'), rgb('#d63e4a'), rgb('#ffb347'), rgb('#fff5d6')],
      midDot: rgb('#101c34'),
      midDotLight: rgb('#d63e4a'),
      ink: DEFAULT_INK,
    };
  }
  if (slug === 'cartoon' && scheme === 'framboos') {
    return {
      style: 'kleurblokken',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#e8336d'),
      bgDot: rgb('#ffcb21'),
      tones: [rgb('#161030'), rgb('#b01e54'), rgb('#ffb27a'), rgb('#fff6e0')],
      midDot: rgb('#161030'),
      midDotLight: rgb('#b01e54'),
      ink: DEFAULT_INK,
    };
  }
  if (slug === 'cartoon' && scheme === 'elektrisch') {
    return {
      style: 'kleurblokken',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#3a4dff'),
      bgDot: rgb('#ffd60a'),
      tones: [rgb('#101438'), rgb('#d83060'), rgb('#ffb84d'), rgb('#fff8dc')],
      midDot: rgb('#101438'),
      midDotLight: rgb('#d83060'),
      ink: DEFAULT_INK,
    };
  }
  if (slug === 'cartoon' && scheme === 'pruim') {
    return {
      style: 'kleurblokken',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#7b2cbf'),
      bgDot: rgb('#ffcb21'),
      tones: [rgb('#1a0e2e'), rgb('#c2366a'), rgb('#ffa65e'), rgb('#fff4d6')],
      midDot: rgb('#1a0e2e'),
      midDotLight: rgb('#c2366a'),
      ink: DEFAULT_INK,
    };
  }
  if (slug === 'cartoon' && scheme === 'limoen') {
    return {
      style: 'kleurblokken',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#a6e22e'),
      bgDot: rgb('#6fa314'),
      tones: [rgb('#12182e'), rgb('#2f6fe0'), rgb('#ff8048'), rgb('#fff8d6')],
      midDot: rgb('#12182e'),
      midDotLight: rgb('#2f6fe0'),
      ink: DEFAULT_INK,
    };
  }
  if (slug === 'cartoon' && scheme === 'zonsondergang') {
    return {
      style: 'kleurblokken',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#ff6b35'),
      bgDot: rgb('#d14b1a'),
      tones: [rgb('#1b1636'), rgb('#c8325a'), rgb('#ffd166'), rgb('#fff7df')],
      midDot: rgb('#1b1636'),
      midDotLight: rgb('#c8325a'),
      ink: DEFAULT_INK,
    };
  }
  if (slug === 'cartoon' && scheme === 'rustig') {
    return {
      style: 'kleurblokken',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#e5dccb'),
      bgDot: rgb('#c9bda7'),
      tones: [rgb('#1f2937'), rgb('#c45b42'), rgb('#e8b272'), rgb('#fdf8ee')],
      midDot: rgb('#1f2937'),
      midDotLight: rgb('#c45b42'),
      ink: DEFAULT_INK,
    };
  }
  if (slug === 'cartoon' || !options?.accentHex) {
    // Mango & default playful yellow/orange
    return {
      style: 'kleurblokken',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#ffb627'),
      bgDot: rgb('#e08e0b'),
      tones: [rgb('#161834'), rgb('#d64022'), rgb('#ffa834'), rgb('#fff4ce')],
      midDot: rgb('#161834'),
      midDotLight: rgb('#d64022'),
      ink: DEFAULT_INK,
    };
  }

  const acc = hexToRgb(options.accentHex, [255, 182, 39]);
  const darkTone = mixRgb(acc, [16, 20, 42], 0.78);
  const midTone = mixRgb(acc, [28, 22, 48], 0.25);
  const lightTone = mixRgb(acc, [255, 224, 172], 0.52);
  return {
    style: 'kleurblokken',
    id: 'look',
    labelKey: 'photo.popartVariant.look',
    bg: acc,
    bgDot: mixRgb(acc, [16, 20, 42], 0.24),
    tones: [darkTone, midTone, lightTone, [255, 248, 232]],
    midDot: darkTone,
    midDotLight: midTone,
    ink: DEFAULT_INK,
  };
}

function deriveStripverhaalLookPalette(options?: DerivePopArtLookOptions): PopArtPalette {
  const slug = (options?.lookSlug ?? 'cartoon').toLowerCase();
  const scheme = (options?.scheme ?? 'mango').toLowerCase();

  if (slug === 'rosenoir') {
    return {
      style: 'stripverhaal',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#8f244d'),
      bgDot: rgb('#5e1330'),
      tones: [rgb('#141829'), rgb('#d49a5a'), rgb('#f9dec4'), rgb('#fff7ec')],
      midDot: rgb('#d49a5a'),
      midDotLight: rgb('#b82d60'),
      ink: DEFAULT_INK,
    };
  }
  if (slug === 'cartoon' && scheme === 'lagune') {
    return {
      style: 'stripverhaal',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#00a6a6'),
      bgDot: rgb('#047a7a'),
      tones: [rgb('#141829'), rgb('#e84a36'), rgb('#ffe2b8'), rgb('#fff8e8')],
      midDot: rgb('#e84a36'),
      midDotLight: rgb('#e84a36'),
      ink: DEFAULT_INK,
    };
  }
  if (slug === 'cartoon' && scheme === 'framboos') {
    return {
      style: 'stripverhaal',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#e8336d'),
      bgDot: rgb('#b01c4b'),
      tones: [rgb('#141829'), rgb('#2059d6'), rgb('#ffe2bc'), rgb('#fff7e8')],
      midDot: rgb('#2059d6'),
      midDotLight: rgb('#2059d6'),
      ink: DEFAULT_INK,
    };
  }
  if (slug === 'cartoon' && scheme === 'elektrisch') {
    return {
      style: 'stripverhaal',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#3a4dff'),
      bgDot: rgb('#2130b8'),
      tones: [rgb('#141829'), rgb('#ff5238'), rgb('#ffe4b8'), rgb('#fff8ea')],
      midDot: rgb('#ff5238'),
      midDotLight: rgb('#ff5238'),
      ink: DEFAULT_INK,
    };
  }
  if (slug === 'cartoon' && scheme === 'pruim') {
    return {
      style: 'stripverhaal',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#7b2cbf'),
      bgDot: rgb('#511982'),
      tones: [rgb('#141829'), rgb('#ff7a1a'), rgb('#ffe4b8'), rgb('#fff7e6')],
      midDot: rgb('#ff7a1a'),
      midDotLight: rgb('#ff7a1a'),
      ink: DEFAULT_INK,
    };
  }
  if (slug === 'cartoon' && scheme === 'limoen') {
    return {
      style: 'stripverhaal',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#7ab81d'),
      bgDot: rgb('#507d0e'),
      tones: [rgb('#141829'), rgb('#2059d6'), rgb('#ffe6be'), rgb('#fff9ea')],
      midDot: rgb('#2059d6'),
      midDotLight: rgb('#2059d6'),
      ink: DEFAULT_INK,
    };
  }
  if (slug === 'cartoon' && (scheme === 'mango' || scheme === 'zonsondergang' || !options?.accentHex)) {
    return {
      style: 'stripverhaal',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#ffb627'),
      bgDot: rgb('#d98600'),
      tones: [rgb('#141829'), rgb('#d93829'), rgb('#ffe6bc'), rgb('#fff9ea')],
      midDot: rgb('#d93829'),
      midDotLight: rgb('#d93829'),
      ink: DEFAULT_INK,
    };
  }

  const acc = hexToRgb(options?.accentHex, [255, 182, 39]);
  const shadow = mixRgb(acc, [224, 48, 42], 0.45);
  return {
    style: 'stripverhaal',
    id: 'look',
    labelKey: 'photo.popartVariant.look',
    bg: acc,
    bgDot: mixRgb(acc, [16, 20, 42], 0.28),
    tones: [rgb('#141829'), shadow, rgb('#ffe2b8'), rgb('#fff7e8')],
    midDot: shadow,
    midDotLight: shadow,
    ink: DEFAULT_INK,
  };
}

function derivePosterLookPalette(options?: DerivePopArtLookOptions): PopArtPalette {
  const slug = (options?.lookSlug ?? 'cartoon').toLowerCase();
  const scheme = (options?.scheme ?? 'mango').toLowerCase();

  if (slug === 'rosenoir') {
    return {
      style: 'poster',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#f7ebe4'),
      bgDot: rgb('#f7ebe4'),
      tones: [rgb('#2a101d'), rgb('#b83862'), rgb('#f7ebe4'), rgb('#f7ebe4')],
      midDot: rgb('#b83862'),
      ink: rgb('#2a101d'),
      band: rgb('#b83862'),
    };
  }
  if (slug === 'cartoon' && scheme === 'lagune') {
    return {
      style: 'poster',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#f2f6ef'),
      bgDot: rgb('#f2f6ef'),
      tones: [rgb('#0e2f38'), rgb('#009e9e'), rgb('#f2f6ef'), rgb('#f2f6ef')],
      midDot: rgb('#009e9e'),
      ink: rgb('#0e2f38'),
      band: rgb('#009e9e'),
    };
  }
  if (slug === 'cartoon' && scheme === 'framboos') {
    return {
      style: 'poster',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#faf0eb'),
      bgDot: rgb('#faf0eb'),
      tones: [rgb('#2b1124'), rgb('#d62b63'), rgb('#faf0eb'), rgb('#faf0eb')],
      midDot: rgb('#d62b63'),
      ink: rgb('#2b1124'),
      band: rgb('#d62b63'),
    };
  }
  if (slug === 'cartoon' && scheme === 'elektrisch') {
    return {
      style: 'poster',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#f3f2e8'),
      bgDot: rgb('#f3f2e8'),
      tones: [rgb('#111b4a'), rgb('#3449e8'), rgb('#f3f2e8'), rgb('#f3f2e8')],
      midDot: rgb('#3449e8'),
      ink: rgb('#111b4a'),
      band: rgb('#3449e8'),
    };
  }
  if (slug === 'cartoon' && scheme === 'pruim') {
    return {
      style: 'poster',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#f5efe6'),
      bgDot: rgb('#f5efe6'),
      tones: [rgb('#27123d'), rgb('#8635c4'), rgb('#f5efe6'), rgb('#f5efe6')],
      midDot: rgb('#8635c4'),
      ink: rgb('#27123d'),
      band: rgb('#8635c4'),
    };
  }
  if (slug === 'cartoon' && scheme === 'limoen') {
    return {
      style: 'poster',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#f4f3e4'),
      bgDot: rgb('#f4f3e4'),
      tones: [rgb('#1b2e16'), rgb('#7ab31d'), rgb('#f4f3e4'), rgb('#f4f3e4')],
      midDot: rgb('#7ab31d'),
      ink: rgb('#1b2e16'),
      band: rgb('#7ab31d'),
    };
  }
  if (slug === 'cartoon' || !options?.accentHex) {
    return {
      style: 'poster',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#fbf1da'),
      bgDot: rgb('#fbf1da'),
      tones: [rgb('#1b223c'), rgb('#e08a14'), rgb('#fbf1da'), rgb('#fbf1da')],
      midDot: rgb('#e08a14'),
      ink: rgb('#1b223c'),
      band: rgb('#e08a14'),
    };
  }

  const acc = hexToRgb(options.accentHex, [224, 138, 20]);
  const dark = mixRgb(acc, [18, 20, 32], 0.78);
  const cream: RgbTuple = [245, 238, 224];
  return {
    style: 'poster',
    id: 'look',
    labelKey: 'photo.popartVariant.look',
    bg: cream,
    bgDot: cream,
    tones: [dark, acc, cream, cream],
    midDot: acc,
    ink: dark,
    band: acc,
  };
}

function deriveNeonLookPalette(options?: DerivePopArtLookOptions): PopArtPalette {
  const slug = (options?.lookSlug ?? 'cartoon').toLowerCase();
  const scheme = (options?.scheme ?? 'mango').toLowerCase();

  if (slug === 'rosenoir') {
    return {
      style: 'neon',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#1b0816'),
      bgDot: rgb('#4d183d'),
      tones: [rgb('#2c0e24'), rgb('#ff4d94'), rgb('#ffd166'), rgb('#fff5d6')],
      midDot: rgb('#ff4d94'),
      ink: rgb('#ffe6a3'),
      glowOuter: rgb('#ff4d94'),
      glowCore: rgb('#ffd166'),
    };
  }
  if (slug === 'cartoon' && scheme === 'lagune') {
    return {
      style: 'neon',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#061a1e'),
      bgDot: rgb('#124b54'),
      tones: [rgb('#0c2c33'), rgb('#00e6d6'), rgb('#ffca3a'), rgb('#ebfffd')],
      midDot: rgb('#00e6d6'),
      ink: rgb('#a6fff7'),
      glowOuter: rgb('#00e6d6'),
      glowCore: rgb('#ffca3a'),
    };
  }
  if (slug === 'cartoon' && scheme === 'framboos') {
    return {
      style: 'neon',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#1e0818'),
      bgDot: rgb('#541642'),
      tones: [rgb('#2e0d25'), rgb('#ff3b82'), rgb('#ffd93b'), rgb('#fff4d6')],
      midDot: rgb('#ff3b82'),
      ink: rgb('#ffd93b'),
      glowOuter: rgb('#ff3b82'),
      glowCore: rgb('#ffd93b'),
    };
  }
  if (slug === 'cartoon' && scheme === 'elektrisch') {
    return {
      style: 'neon',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#080d29'),
      bgDot: rgb('#1b286b'),
      tones: [rgb('#111a4a'), rgb('#4c6bff'), rgb('#2ef2ff'), rgb('#e8fcff')],
      midDot: rgb('#4c6bff'),
      ink: rgb('#9ef8ff'),
      glowOuter: rgb('#4c6bff'),
      glowCore: rgb('#2ef2ff'),
    };
  }
  if (slug === 'cartoon' && scheme === 'pruim') {
    return {
      style: 'neon',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#140824'),
      bgDot: rgb('#3b1866'),
      tones: [rgb('#230e3d'), rgb('#b35cff'), rgb('#39ff9c'), rgb('#ecfff5')],
      midDot: rgb('#b35cff'),
      ink: rgb('#8effc6'),
      glowOuter: rgb('#b35cff'),
      glowCore: rgb('#39ff9c'),
    };
  }
  if (slug === 'cartoon' && scheme === 'limoen') {
    return {
      style: 'neon',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#0b1909'),
      bgDot: rgb('#224a1b'),
      tones: [rgb('#152e11'), rgb('#b6ff2b'), rgb('#22e5ff'), rgb('#f0ffdf')],
      midDot: rgb('#b6ff2b'),
      ink: rgb('#d8ff8a'),
      glowOuter: rgb('#b6ff2b'),
      glowCore: rgb('#22e5ff'),
    };
  }
  if (slug === 'cartoon' || !options?.accentHex) {
    // Mango warm gold / magenta neon
    return {
      style: 'neon',
      id: 'look',
      labelKey: 'photo.popartVariant.look',
      bg: rgb('#1a0f08'),
      bgDot: rgb('#4f2e16'),
      tones: [rgb('#2b180c'), rgb('#ff6b2b'), rgb('#ffd43b'), rgb('#fff7d6')],
      midDot: rgb('#ff6b2b'),
      ink: rgb('#ffe37d'),
      glowOuter: rgb('#ff6b2b'),
      glowCore: rgb('#ffd43b'),
    };
  }

  const acc = hexToRgb(options.accentHex, [255, 182, 39]);
  const nightBg = mixRgb(acc, [10, 8, 22], 0.88);
  const darkTone = mixRgb(acc, [18, 12, 34], 0.76);
  const brightNeon = mixRgb(acc, [255, 255, 255], 0.22);
  return {
    style: 'neon',
    id: 'look',
    labelKey: 'photo.popartVariant.look',
    bg: nightBg,
    bgDot: mixRgb(acc, nightBg, 0.68),
    tones: [darkTone, acc, brightNeon, mixRgb(brightNeon, [255, 255, 255], 0.65)],
    midDot: acc,
    ink: mixRgb(brightNeon, [255, 255, 255], 0.55),
    glowOuter: acc,
    glowCore: brightNeon,
  };
}

/**
 * Hand-picked palettes per Pop Art style (P07d2):
 * 4 fixed variants (A..D) + 1 Look-derived variant (index 4).
 * Never uses naive hue rotation.
 */
export function derivePopArtStylePalettes(
  style: PopArtStyleId,
  options?: DerivePopArtLookOptions,
): readonly [PopArtPalette, PopArtPalette, PopArtPalette, PopArtPalette, PopArtPalette] {
  if (style === 'kleurblokken') {
    return [
      {
        style: 'kleurblokken',
        id: 'a',
        labelKey: 'photo.popartColor.geelRoze',
        tones: [rgb('#2b1d6e'), rgb('#e8336d'), rgb('#ff9ec4'), rgb('#fff3f8')],
        bg: rgb('#ffd400'),
        bgDot: rgb('#ffb000'),
        midDot: rgb('#2b1d6e'),
        midDotLight: rgb('#e8336d'),
        ink: DEFAULT_INK,
      },
      {
        style: 'kleurblokken',
        id: 'b',
        labelKey: 'photo.popartColor.roodBlauw',
        tones: [rgb('#103a7a'), rgb('#1fa3ff'), rgb('#ffd400'), rgb('#ffffff')],
        bg: rgb('#ff3d7f'),
        bgDot: rgb('#e0215f'),
        midDot: rgb('#103a7a'),
        midDotLight: rgb('#1fa3ff'),
        ink: DEFAULT_INK,
      },
      {
        style: 'kleurblokken',
        id: 'c',
        labelKey: 'photo.popartColor.tealOranje',
        tones: [rgb('#5a1a00'), rgb('#ff6a00'), rgb('#ffd23f'), rgb('#fff8e1')],
        bg: rgb('#00c2b8'),
        bgDot: rgb('#009c94'),
        midDot: rgb('#5a1a00'),
        midDotLight: rgb('#ff6a00'),
        ink: DEFAULT_INK,
      },
      {
        style: 'kleurblokken',
        id: 'd',
        labelKey: 'photo.popartColor.rozePaars',
        tones: [rgb('#1b1b1b'), rgb('#7b2ff7'), rgb('#38e8a0'), rgb('#f4fff9')],
        bg: rgb('#ff7ad9'),
        bgDot: rgb('#e055bd'),
        midDot: rgb('#1b1b1b'),
        midDotLight: rgb('#7b2ff7'),
        ink: DEFAULT_INK,
      },
      deriveKleurblokkenLookPalette(options),
    ];
  }

  if (style === 'stripverhaal') {
    return [
      {
        style: 'stripverhaal',
        id: 'a',
        labelKey: 'photo.popartColor.blauw',
        tones: [rgb('#141829'), rgb('#e0302a'), rgb('#ffd9a8'), rgb('#fff6e0')],
        bg: rgb('#1e63d6'),
        bgDot: rgb('#13449e'),
        midDot: rgb('#e0302a'),
        midDotLight: rgb('#e0302a'),
        ink: DEFAULT_INK,
      },
      {
        style: 'stripverhaal',
        id: 'b',
        labelKey: 'photo.popartColor.rood',
        tones: [rgb('#141829'), rgb('#1e63d6'), rgb('#ffe0b5'), rgb('#fff8e8')],
        bg: rgb('#e0302a'),
        bgDot: rgb('#a81e1a'),
        midDot: rgb('#1e63d6'),
        midDotLight: rgb('#1e63d6'),
        ink: DEFAULT_INK,
      },
      {
        style: 'stripverhaal',
        id: 'c',
        labelKey: 'photo.popartColor.geel',
        tones: [rgb('#141829'), rgb('#e0302a'), rgb('#fff0c4'), rgb('#ffffff')],
        bg: rgb('#ffd400'),
        bgDot: rgb('#e09b00'),
        midDot: rgb('#e0302a'),
        midDotLight: rgb('#e0302a'),
        ink: DEFAULT_INK,
      },
      {
        style: 'stripverhaal',
        id: 'd',
        labelKey: 'photo.popartColor.groen',
        tones: [rgb('#141829'), rgb('#ff7a1a'), rgb('#ffe4b8'), rgb('#fff7e6')],
        bg: rgb('#2fae5a'),
        bgDot: rgb('#1e7e3e'),
        midDot: rgb('#ff7a1a'),
        midDotLight: rgb('#ff7a1a'),
        ink: DEFAULT_INK,
      },
      deriveStripverhaalLookPalette(options),
    ];
  }

  if (style === 'poster') {
    return [
      {
        style: 'poster',
        id: 'a',
        labelKey: 'photo.popartColor.navyRood',
        tones: [rgb('#13294b'), rgb('#c8322a'), rgb('#f3e6c8'), rgb('#f3e6c8')],
        bg: rgb('#f3e6c8'),
        bgDot: rgb('#f3e6c8'),
        midDot: rgb('#c8322a'),
        ink: rgb('#13294b'),
        band: rgb('#c8322a'),
      },
      {
        style: 'poster',
        id: 'b',
        labelKey: 'photo.popartColor.bosgroenOker',
        tones: [rgb('#1f3d2b'), rgb('#d99a2b'), rgb('#f4ecd8'), rgb('#f4ecd8')],
        bg: rgb('#f4ecd8'),
        bgDot: rgb('#f4ecd8'),
        midDot: rgb('#d99a2b'),
        ink: rgb('#1f3d2b'),
        band: rgb('#d99a2b'),
      },
      {
        style: 'poster',
        id: 'c',
        labelKey: 'photo.popartColor.aubergineRoze',
        tones: [rgb('#3a1838'), rgb('#e0607e'), rgb('#f2e3d5'), rgb('#f2e3d5')],
        bg: rgb('#f2e3d5'),
        bgDot: rgb('#f2e3d5'),
        midDot: rgb('#e0607e'),
        ink: rgb('#3a1838'),
        band: rgb('#e0607e'),
      },
      {
        style: 'poster',
        id: 'd',
        labelKey: 'photo.popartColor.zwartGoud',
        tones: [rgb('#141414'), rgb('#c9a24a'), rgb('#f6f0e2'), rgb('#f6f0e2')],
        bg: rgb('#f6f0e2'),
        bgDot: rgb('#f6f0e2'),
        midDot: rgb('#c9a24a'),
        ink: rgb('#141414'),
        band: rgb('#c9a24a'),
      },
      derivePosterLookPalette(options),
    ];
  }

  // Neon
  return [
    {
      style: 'neon',
      id: 'a',
      labelKey: 'photo.popartColor.rozeCyaan',
      tones: [rgb('#1b0e3d'), rgb('#ff2bd6'), rgb('#22e5ff'), rgb('#e8feff')],
      bg: rgb('#120a2a'),
      bgDot: rgb('#3b1c6e'),
      midDot: rgb('#ff2bd6'),
      ink: rgb('#a3f5ff'),
      glowOuter: rgb('#ff2bd6'),
      glowCore: rgb('#22e5ff'),
    },
    {
      style: 'neon',
      id: 'b',
      labelKey: 'photo.popartColor.oranjePaars',
      tones: [rgb('#281030'), rgb('#7b2ff7'), rgb('#ff7a1a'), rgb('#fff1e0')],
      bg: rgb('#1a0b1e'),
      bgDot: rgb('#4a1c5e'),
      midDot: rgb('#7b2ff7'),
      ink: rgb('#ffc696'),
      glowOuter: rgb('#7b2ff7'),
      glowCore: rgb('#ff7a1a'),
    },
    {
      style: 'neon',
      id: 'c',
      labelKey: 'photo.popartColor.limoenRoze',
      tones: [rgb('#13291b'), rgb('#ff2b8a'), rgb('#b6ff2b'), rgb('#f5ffe0')],
      bg: rgb('#0d1a12'),
      bgDot: rgb('#234a31'),
      midDot: rgb('#ff2b8a'),
      ink: rgb('#d8ff8a'),
      glowOuter: rgb('#ff2b8a'),
      glowCore: rgb('#b6ff2b'),
    },
    {
      style: 'neon',
      id: 'd',
      labelKey: 'photo.popartColor.cyaanGeel',
      tones: [rgb('#0b2938'), rgb('#22e5ff'), rgb('#ffe02b'), rgb('#fffce0')],
      bg: rgb('#061a24'),
      bgDot: rgb('#124861'),
      midDot: rgb('#22e5ff'),
      ink: rgb('#fff39e'),
      glowOuter: rgb('#22e5ff'),
      glowCore: rgb('#ffe02b'),
    },
    deriveNeonLookPalette(options),
  ];
}

/**
 * Backward-compatible helper returning the 4 fixed Kleurblokken palettes + Look variant (first 4).
 */
export function derivePopArtPalettes(
  options?: DerivePopArtLookOptions,
): readonly [PopArtPalette, PopArtPalette, PopArtPalette, PopArtPalette] {
  const [a, b, c, , look] = derivePopArtStylePalettes('kleurblokken', options);
  return [look, a, b, c];
}

/**
 * Evaluates a diagonal 45-degree Ben-Day halftone dot screen at (x, y).
 * Returns true when the pixel falls inside a dot of the given relative radius (0..0.5).
 */
function isInBenDayDot(x: number, y: number, period: number, radiusFraction: number): boolean {
  const invSqrt2 = 0.70710678;
  const u = (x + y) * invSqrt2;
  const v = (x - y) * invSqrt2;
  const cu = ((u % period) + period) % period - period * 0.5;
  const cv = ((v % period) + period) % period - period * 0.5;
  const r = period * radiusFraction;
  return cu * cu + cv * cv <= r * r;
}

/**
 * Fast separable 1D horizontal + vertical box blur for the Neon glowing outline halo.
 */
function separableBoxBlur(
  src: Float32Array,
  width: number,
  height: number,
  radius: number,
): Float32Array {
  const n = width * height;
  if (n === 0 || radius <= 0) return new Float32Array(src);
  const r = Math.max(1, Math.min(12, Math.round(radius)));
  const horiz = new Float32Array(n);
  const out = new Float32Array(n);

  for (let y = 0; y < height; y += 1) {
    const rowOff = y * width;
    let sum = 0;
    let count = 0;
    for (let x = 0; x <= Math.min(width - 1, r); x += 1) {
      sum += src[rowOff + x] ?? 0;
      count += 1;
    }
    for (let x = 0; x < width; x += 1) {
      horiz[rowOff + x] = count > 0 ? sum / count : 0;
      const addX = x + r + 1;
      if (addX < width) {
        sum += src[rowOff + addX] ?? 0;
        count += 1;
      }
      const remX = x - r;
      if (remX >= 0) {
        sum -= src[rowOff + remX] ?? 0;
        count -= 1;
      }
    }
  }

  for (let x = 0; x < width; x += 1) {
    let sum = 0;
    let count = 0;
    for (let y = 0; y <= Math.min(height - 1, r); y += 1) {
      sum += horiz[y * width + x] ?? 0;
      count += 1;
    }
    for (let y = 0; y < height; y += 1) {
      out[y * width + x] = count > 0 ? sum / count : 0;
      const addY = y + r + 1;
      if (addY < height) {
        sum += horiz[addY * width + x] ?? 0;
        count += 1;
      }
      const remY = y - r;
      if (remY >= 0) {
        sum -= horiz[remY * width + x] ?? 0;
        count -= 1;
      }
    }
  }

  return out;
}

/**
 * Precomputes shared CLAHE, bilateral smoothing, luminance percentiles, edges, silhouette,
 * and neon glow halo ONCE per source photo so switching between 4 styles x 5 variants is instant.
 */
export function preparePopArtSource(
  input: PixelBufferLike,
  options?: PopArtFilterOptions,
): PopArtPreparedSource {
  const width = Math.max(1, Math.floor(input.width));
  const height = Math.max(1, Math.floor(input.height));
  const n = width * height;
  const personMask = options?.personMask ?? null;

  const sourceAlpha = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i += 1) {
    sourceAlpha[i] = input.data[i * 4 + 3] ?? 255;
  }

  const lit = applySoftClahe(input.data, width, height, 2.0, 0.42);
  const smoothed = bilateralSmooth(lit, width, height, 2, 38);

  const lum = new Float32Array(n);
  const hist = new Uint32Array(256);
  let fgSamples = 0;
  for (let i = 0; i < n; i += 1) {
    const off = i * 4;
    const l =
      0.299 * (smoothed[off] ?? 0) +
      0.587 * (smoothed[off + 1] ?? 0) +
      0.114 * (smoothed[off + 2] ?? 0);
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

  const rawEdges = computeAdaptiveEdgeMask(smoothed, width, height, options?.edgeThreshold ?? 13);
  const cleanEdges = despeckleEdgeMask(rawEdges, width, height, 48);
  const posterEdges = despeckleEdgeMask(rawEdges, width, height, 72, 0.34);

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
  const silhouetteThick = personMask ? computeMaskOutline(personMask, width, height, 4) : null;

  // Neon glow halo: combine silhouette (or strong contours when full-frame) and blur twice
  const neonEdgeCore = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const isFg = !personMask || (personMask[i] ?? 0) >= 0.45;
    const s = silhouette ? silhouette[i] ?? 0 : 0;
    const e = isFg ? (cleanEdges[i] ?? 0) * 0.75 : 0;
    neonEdgeCore[i] = Math.min(1, Math.max(s, e));
  }
  const glowRadius = Math.max(3, Math.round(Math.max(width, height) / 70));
  const neonGlowHalo = separableBoxBlur(
    separableBoxBlur(neonEdgeCore, width, height, glowRadius),
    width,
    height,
    glowRadius,
  );

  return {
    width,
    height,
    sourceAlpha,
    lum,
    lo,
    hi,
    range,
    cleanEdges,
    boldEdges,
    posterEdges,
    personMask,
    silhouette,
    silhouetteThick,
    neonGlowHalo,
    neonEdgeCore,
  };
}

/**
 * Renders a single Pop Art variant from a precomputed `PopArtPreparedSource` in one linear pass.
 */
export function renderPopArtVariantFromPrepared(
  prepared: PopArtPreparedSource,
  palette: PopArtPalette,
  options?: Pick<PopArtFilterOptions, 'dotPeriod'>,
): Uint8ClampedArray {
  const { width, height, lum, lo, range, personMask, sourceAlpha } = prepared;
  const n = width * height;
  const scaleFactor = Math.max(0.65, Math.min(1.4, Math.max(width, height) / 420));
  const out = new Uint8ClampedArray(n * 4);
  const [inkR, inkG, inkB] = palette.ink;

  if (palette.style === 'poster') {
    // 3 flat tones, zero dots, horizontal color band at bottom, ink in darkest tone
    const bandTop = Math.floor(height * 0.8);
    const ruleThickness = Math.max(2, Math.round(height * 0.01));
    const bandColor = palette.band ?? palette.tones[1];
    const darkInk = palette.tones[0];

    for (let y = 0; y < height; y += 1) {
      const rowOff = y * width;
      const inBandRule = y >= bandTop && y < bandTop + ruleThickness;
      const inBand = y >= bandTop + ruleThickness;

      for (let x = 0; x < width; x += 1) {
        const i = rowOff + x;
        const off = i * 4;
        let r: number;
        let g: number;
        let b: number;

        if (inBandRule) {
          r = darkInk[0];
          g = darkInk[1];
          b = darkInk[2];
        } else if (inBand) {
          r = bandColor[0];
          g = bandColor[1];
          b = bandColor[2];
        } else {
          const isFg = !personMask || (personMask[i] ?? 0) >= 0.48;
          if (!isFg) {
            r = palette.bg[0];
            g = palette.bg[1];
            b = palette.bg[2];
          } else {
            const norm = Math.max(0, Math.min(1, ((lum[i] ?? 128) - lo) / range));
            const col =
              norm < 0.34 ? palette.tones[0] : norm < 0.68 ? palette.tones[1] : palette.tones[2];
            r = col[0];
            g = col[1];
            b = col[2];

            const e = (prepared.posterEdges[i] ?? 0) * 0.9;
            if (e > 0) {
              r = r * (1 - e) + darkInk[0] * e;
              g = g * (1 - e) + darkInk[1] * e;
              b = b * (1 - e) + darkInk[2] * e;
            }
          }

          if (prepared.silhouette) {
            const s = prepared.silhouette[i] ?? 0;
            if (s > 0.2) {
              const k = Math.min(1, s * 1.05);
              r = r * (1 - k) + darkInk[0] * k;
              g = g * (1 - k) + darkInk[1] * k;
              b = b * (1 - k) + darkInk[2] * k;
            }
          }
        }

        out[off] = clampByte(r);
        out[off + 1] = clampByte(g);
        out[off + 2] = clampByte(b);
        out[off + 3] = sourceAlpha[i] ?? 255;
      }
    }
    return out;
  }

  if (palette.style === 'neon') {
    // Dark background with fine dots, 3 neon tones, glowing outline (halo + bright core)
    const finePeriod = Math.max(4, Math.round((options?.dotPeriod ?? 5.5) * scaleFactor));
    const glowOuter = palette.glowOuter ?? palette.tones[1];
    const glowCore = palette.glowCore ?? palette.tones[2];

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
          const fineDot = isInBenDayDot(x, y, finePeriod, 0.17);
          const col = fineDot ? palette.bgDot : palette.bg;
          r = col[0];
          g = col[1];
          b = col[2];
        } else {
          const norm = Math.max(0, Math.min(1, ((lum[i] ?? 128) - lo) / range));
          const col =
            norm < 0.34 ? palette.tones[0] : norm < 0.7 ? palette.tones[1] : palette.tones[2];
          r = col[0];
          g = col[1];
          b = col[2];
        }

        // Additive neon glow halo around silhouette & key contours
        const halo = Math.min(1, (prepared.neonGlowHalo[i] ?? 0) * 2.1);
        if (halo > 0.02) {
          r += glowOuter[0] * halo * 0.72;
          g += glowOuter[1] * halo * 0.72;
          b += glowOuter[2] * halo * 0.72;
        }

        // Bright glowing tube core directly on contour/silhouette
        const core = prepared.neonEdgeCore[i] ?? 0;
        if (core > 0.18) {
          const k = Math.min(1, (core - 0.18) * 1.35);
          const tubeR = glowCore[0] * 0.55 + inkR * 0.45;
          const tubeG = glowCore[1] * 0.55 + inkG * 0.45;
          const tubeB = glowCore[2] * 0.55 + inkB * 0.45;
          r = r * (1 - k) + tubeR * k;
          g = g * (1 - k) + tubeG * k;
          b = b * (1 - k) + tubeB * k;
        }

        out[off] = clampByte(r);
        out[off + 1] = clampByte(g);
        out[off + 2] = clampByte(b);
        out[off + 3] = sourceAlpha[i] ?? 255;
      }
    }
    return out;
  }

  if (palette.style === 'stripverhaal') {
    // 3 primary comic tones, dark hair, large 45-deg Ben-Day dots on skin & bg, thick ink lines
    const comicPeriod = Math.max(6, Math.round((options?.dotPeriod ?? 10.5) * scaleFactor));
    const skinDot = palette.midDot;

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
          const bgDot = isInBenDayDot(x, y, comicPeriod, 0.33);
          const col = bgDot ? palette.bgDot : palette.bg;
          r = col[0];
          g = col[1];
          b = col[2];
        } else {
          const norm = Math.max(0, Math.min(1, ((lum[i] ?? 128) - lo) / range));
          let col: RgbTuple;
          if (norm < 0.28) {
            // Dark hair & deep comic shadow
            col = palette.tones[0];
          } else if (norm < 0.56) {
            // Mid/skin shadow: large 45-degree primary-color dots over skin tone
            col = isInBenDayDot(x, y, comicPeriod, 0.34) ? skinDot : palette.tones[2];
          } else if (norm < 0.84) {
            // Lit skin with crisp smaller 45-degree comic dots
            col = isInBenDayDot(x, y, comicPeriod, 0.2) ? skinDot : palette.tones[2];
          } else {
            col = palette.tones[3];
          }
          r = col[0];
          g = col[1];
          b = col[2];

          const e = prepared.boldEdges[i] ?? 0;
          if (e > 0) {
            const k = Math.min(1, e * 1.15);
            r = r * (1 - k) + inkR * k;
            g = g * (1 - k) + inkG * k;
            b = b * (1 - k) + inkB * k;
          }
        }

        if (prepared.silhouetteThick) {
          const s = prepared.silhouetteThick[i] ?? 0;
          if (s > 0.12) {
            const k = Math.min(1, s * 1.2);
            r = r * (1 - k) + inkR * k;
            g = g * (1 - k) + inkG * k;
            b = b * (1 - k) + inkB * k;
          }
        }

        out[off] = clampByte(r);
        out[off + 1] = clampByte(g);
        out[off + 2] = clampByte(b);
        out[off + 3] = sourceAlpha[i] ?? 255;
      }
    }
    return out;
  }

  // Kleurblokken (default): 4 flat tones, 45-deg Ben-Day dots in midtones + bg, thick black outline
  const dotPeriod = Math.max(4, Math.round((options?.dotPeriod ?? 7) * scaleFactor));
  const midDotDark = palette.midDot;
  const midDotLight = palette.midDotLight ?? palette.midDot;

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
        const bgDot = isInBenDayDot(x, y, dotPeriod, 0.27);
        const col = bgDot ? palette.bgDot : palette.bg;
        r = col[0];
        g = col[1];
        b = col[2];
      } else {
        const norm = Math.max(0, Math.min(1, ((lum[i] ?? 128) - lo) / range));
        let col: RgbTuple;
        if (norm < 0.24) {
          col = palette.tones[0];
        } else if (norm < 0.52) {
          col = isInBenDayDot(x, y, dotPeriod, 0.26) ? midDotDark : palette.tones[1];
        } else if (norm < 0.78) {
          col = isInBenDayDot(x, y, dotPeriod, 0.22) ? midDotLight : palette.tones[2];
        } else {
          col = palette.tones[3];
        }
        r = col[0];
        g = col[1];
        b = col[2];

        const e = prepared.boldEdges[i] ?? 0;
        if (e > 0) {
          r = r * (1 - e) + inkR * e;
          g = g * (1 - e) + inkG * e;
          b = b * (1 - e) + inkB * e;
        }
      }

      if (prepared.silhouette) {
        const s = prepared.silhouette[i] ?? 0;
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
      out[off + 3] = sourceAlpha[i] ?? 255;
    }
  }

  return out;
}

/**
 * Convenience single-call Pop Art pixel filter (supports all 4 styles via `palette.style`).
 */
export function applyPopArtFilterToPixels(
  input: PixelBufferLike,
  palette: PopArtPalette,
  options?: PopArtFilterOptions,
): Uint8ClampedArray {
  const prepared = preparePopArtSource(input, options);
  return renderPopArtVariantFromPrepared(prepared, palette, options);
}

/**
 * Sanitizes Stripverhaal speech bubble text (trimmed, collapsed whitespace, max 10 chars).
 */
export function sanitizePopArtBubbleText(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, POP_ART_BUBBLE_MAX_CHARS);
}

/**
 * Computes deterministic speech bubble geometry for Stripverhaal.
 * Placed in the lower safe band so that:
 *  - Every point of the bubble + ink outline + shadow stays strictly inside the circular avatar crop
 *    (max radial distance from center <= 0.44 * min(w, h) < 0.50).
 *  - The bubble NEVER overlaps the eye band (y in [0.30, 0.55]).
 */
export function computeSpeechBubbleBounds(width: number, height: number): SpeechBubbleBounds {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const minSide = Math.min(w, h);

  const cx = w * 0.5;
  const cy = h * 0.8;
  const rx = minSide * 0.245;
  const ry = minSide * 0.088;
  const tailTipX = cx - rx * 0.28;
  const tailTipY = cy - ry - minSide * 0.055;

  // Verify farthest point on the rounded pill from center (0.5w, 0.5h)
  const dx = rx / minSide;
  const dy = (cy - h * 0.5 + ry * 0.65) / minSide;
  const maxRadiusNorm = Math.hypot(dx, dy);

  return {
    cx,
    cy,
    rx,
    ry,
    tailTipX,
    tailTipY,
    maxRadiusNorm,
    topNorm: (cy - ry) / h,
  };
}

/**
 * Draws a crisp comic speech bubble onto a Stripverhaal Canvas 2D context.
 * Empty text draws nothing so the owner can optionally hide the bubble.
 */
export function drawComicSpeechBubble(canvas: HTMLCanvasElement, rawText: string | null | undefined): void {
  const text = sanitizePopArtBubbleText(rawText);
  if (!text) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  const minSide = Math.min(w, h);
  const b = computeSpeechBubbleBounds(w, h);
  const lineW = Math.max(2, Math.round(minSide * 0.011));
  const shadowOff = Math.max(2, Math.round(minSide * 0.012));

  const traceBubblePath = (offsetX: number, offsetY: number) => {
    const cx = b.cx + offsetX;
    const cy = b.cy + offsetY;
    const rx = b.rx;
    const ry = b.ry;
    const r = ry;
    const left = cx - rx;
    const right = cx + rx;
    const top = cy - ry;
    const bottom = cy + ry;

    const tailBaseLeft = cx - rx * 0.34;
    const tailBaseRight = cx - rx * 0.06;

    ctx.beginPath();
    ctx.moveTo(left + r, top);
    ctx.lineTo(tailBaseLeft, top);
    ctx.lineTo(b.tailTipX + offsetX, b.tailTipY + offsetY);
    ctx.lineTo(tailBaseRight, top);
    ctx.lineTo(right - r, top);
    ctx.arcTo(right, top, right, bottom, r);
    ctx.arcTo(right, bottom, left, bottom, r);
    ctx.lineTo(left + r, bottom);
    ctx.arcTo(left, bottom, left, top, r);
    ctx.arcTo(left, top, right, top, r);
    ctx.closePath();
  };

  ctx.save();

  // Solid comic offset drop shadow
  traceBubblePath(shadowOff, shadowOff);
  ctx.fillStyle = '#10142a';
  ctx.fill();

  // Crisp white comic bubble + thick black ink border
  traceBubblePath(0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = lineW;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#10142a';
  ctx.stroke();

  // Auto-fitted bold uppercase comic lettering
  const display = text.toUpperCase();
  const maxTextW = b.rx * 1.66;
  let fontPx = Math.max(10, Math.round(b.ry * 1.12));
  const fontFamily = '"Lilita One", "Space Grotesk", "Arial Black", sans-serif';
  ctx.font = `900 ${fontPx}px ${fontFamily}`;
  const measured = ctx.measureText(display).width;
  if (measured > maxTextW && measured > 0) {
    fontPx = Math.max(9, Math.floor((fontPx * maxTextW) / measured));
    ctx.font = `900 ${fontPx}px ${fontFamily}`;
  }

  ctx.fillStyle = '#10142a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(display, b.cx, b.cy + fontPx * 0.04, maxTextW);

  ctx.restore();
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
