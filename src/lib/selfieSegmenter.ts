/**
 * Lazy-loaded MediaPipe Selfie Segmenter wrapper (P07d).
 *
 * Licences (Apache-2.0, commercial use permitted — see LICENSES-THIRD-PARTY.md):
 *  - @mediapipe/tasks-vision (WASM bundled locally in public/models/wasm/)
 *  - selfie_segmenter.tflite (~250 KB, bundled locally in public/models/)
 *
 * Zero external CDN requests: everything runs 100% locally in the browser (WASM/WebGL).
 * Only imported dynamically when an owner opens a photo upload / filter screen.
 */

import type { ImageSegmenter } from '@mediapipe/tasks-vision';

export interface PersonSegmentationResult {
  /** Per-pixel foreground (person) probability in [0..1] matching target width * height, or null when no person detected. */
  mask: Float32Array | null;
  width: number;
  height: number;
  personDetected: boolean;
  personRatio: number;
}

const LOCAL_WASM_ROOT = '/models/wasm';
const LOCAL_MODEL_PATH = '/models/selfie_segmenter.tflite';

/** Minimum and maximum fraction of foreground pixels to treat as a real person cutout. */
export const MIN_PERSON_RATIO = 0.08;
export const MAX_PERSON_RATIO = 0.96;

let segmenterPromise: Promise<ImageSegmenter | null> | null = null;

async function getSegmenter(): Promise<ImageSegmenter | null> {
  if (typeof window === 'undefined' || typeof WebAssembly === 'undefined') {
    return null;
  }
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      try {
        const visionMod = await import('@mediapipe/tasks-vision');
        const fileset = await visionMod.FilesetResolver.forVisionTasks(LOCAL_WASM_ROOT);
        // Prefer CPU delegate fallback if GPU delegate throws on headless/older devices
        try {
          return await visionMod.ImageSegmenter.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: LOCAL_MODEL_PATH,
              delegate: 'GPU',
            },
            runningMode: 'IMAGE',
            outputCategoryMask: false,
            outputConfidenceMasks: true,
          });
        } catch {
          return await visionMod.ImageSegmenter.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: LOCAL_MODEL_PATH,
              delegate: 'CPU',
            },
            runningMode: 'IMAGE',
            outputCategoryMask: false,
            outputConfidenceMasks: true,
          });
        }
      } catch {
        return null;
      }
    })();
  }
  return segmenterPromise;
}

/**
 * Resamples a Float32Array mask from (srcW, srcH) to (dstW, dstH) using bilinear interpolation
 * and applies a gentle 3x3 box feather so cutout boundaries blend cleanly without jagged aliasing.
 */
export function resampleAndFeatherMask(
  src: Float32Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): Float32Array {
  const resized = new Float32Array(dstW * dstH);
  if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) return resized;

  if (srcW === dstW && srcH === dstH) {
    resized.set(src.subarray(0, dstW * dstH));
  } else {
    const scaleX = srcW / dstW;
    const scaleY = srcH / dstH;
    for (let y = 0; y < dstH; y += 1) {
      const sy = Math.min(srcH - 1, Math.max(0, (y + 0.5) * scaleY - 0.5));
      const y0 = Math.floor(sy);
      const y1 = Math.min(srcH - 1, y0 + 1);
      const fy = sy - y0;
      const row0 = y0 * srcW;
      const row1 = y1 * srcW;
      for (let x = 0; x < dstW; x += 1) {
        const sx = Math.min(srcW - 1, Math.max(0, (x + 0.5) * scaleX - 0.5));
        const x0 = Math.floor(sx);
        const x1 = Math.min(srcW - 1, x0 + 1);
        const fx = sx - x0;
        const v00 = src[row0 + x0] ?? 0;
        const v10 = src[row0 + x1] ?? 0;
        const v01 = src[row1 + x0] ?? 0;
        const v11 = src[row1 + x1] ?? 0;
        const top = v00 + (v10 - v00) * fx;
        const bot = v01 + (v11 - v01) * fx;
        resized[y * dstW + x] = top + (bot - top) * fy;
      }
    }
  }

  // Gentle 3x3 feather pass
  const out = new Float32Array(dstW * dstH);
  for (let y = 0; y < dstH; y += 1) {
    const yMin = Math.max(0, y - 1);
    const yMax = Math.min(dstH - 1, y + 1);
    for (let x = 0; x < dstW; x += 1) {
      const xMin = Math.max(0, x - 1);
      const xMax = Math.min(dstW - 1, x + 1);
      let sum = 0;
      let cnt = 0;
      for (let ny = yMin; ny <= yMax; ny += 1) {
        const off = ny * dstW;
        for (let nx = xMin; nx <= xMax; nx += 1) {
          sum += resized[off + nx] ?? 0;
          cnt += 1;
        }
      }
      out[y * dstW + x] = cnt > 0 ? sum / cnt : 0;
    }
  }
  return out;
}

/**
 * Evaluates whether a confidence mask represents a clear person subject (vs. a product/room photo).
 */
export function evaluatePersonMask(
  mask: Float32Array,
  threshold = 0.5,
): { personDetected: boolean; personRatio: number } {
  if (mask.length === 0) {
    return { personDetected: false, personRatio: 0 };
  }
  let fgCount = 0;
  for (let i = 0; i < mask.length; i += 1) {
    if ((mask[i] ?? 0) >= threshold) {
      fgCount += 1;
    }
  }
  const personRatio = fgCount / mask.length;
  const personDetected = personRatio >= MIN_PERSON_RATIO && personRatio <= MAX_PERSON_RATIO;
  return { personDetected, personRatio };
}

/**
 * Runs local MediaPipe Selfie Segmenter on a Canvas element.
 * Returns `personDetected: false` (and `mask: null`) for products/rooms without a person
 * or whenever WASM/WebGL is unavailable (e.g. unit tests or older devices).
 */
export async function segmentPersonInCanvas(
  canvas: HTMLCanvasElement,
): Promise<PersonSegmentationResult> {
  const width = Math.max(1, canvas.width);
  const height = Math.max(1, canvas.height);

  const segmenter = await getSegmenter();
  if (!segmenter) {
    return { mask: null, width, height, personDetected: false, personRatio: 0 };
  }

  let result: ReturnType<ImageSegmenter['segment']> | null = null;
  try {
    result = segmenter.segment(canvas);
    const masks = result.confidenceMasks;
    if (!masks || masks.length === 0) {
      return { mask: null, width, height, personDetected: false, personRatio: 0 };
    }
    // selfie_segmenter v1 returns either [person] (len 1) or [background, person] (len 2)
    const fgMask = masks.length >= 2 ? masks[1]! : masks[0]!;
    const raw = fgMask.getAsFloat32Array();
    const maskCopy = new Float32Array(raw.length);
    maskCopy.set(raw);

    const resampled = resampleAndFeatherMask(maskCopy, fgMask.width, fgMask.height, width, height);
    const { personDetected, personRatio } = evaluatePersonMask(resampled);
    return {
      mask: personDetected ? resampled : null,
      width,
      height,
      personDetected,
      personRatio,
    };
  } catch {
    return { mask: null, width, height, personDetected: false, personRatio: 0 };
  } finally {
    try {
      result?.close();
    } catch {
      // ignore cleanup error
    }
  }
}

/** Resets cached singleton (for tests). */
export function resetSelfieSegmenterForTests(): void {
  segmenterPromise = null;
}
