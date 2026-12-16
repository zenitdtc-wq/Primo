import { describe, expect, it } from 'vitest';
import {
  applyCartoonFilterToPixels,
  applyFilterAPlusToPixels,
  applyPopArtFilterToPixels,
  applySoftClahe,
  derivePopArtPalettes,
  despeckleEdgeMask,
  MAX_PHOTO_INPUT_BYTES,
  validatePhotoFile,
} from '@/lib/cartoonFilter';
import { evaluatePersonMask, resampleAndFeatherMask } from '@/lib/selfieSegmenter';

function makeSyntheticFaceScene(w: number, h: number): {
  pixels: Uint8ClampedArray;
  personMask: Float32Array;
} {
  const pixels = new Uint8ClampedArray(w * h * 4);
  const personMask = new Float32Array(w * h);
  const cx = w / 2;
  const cy = h / 2;
  const radius = Math.min(w, h) * 0.34;

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = (y * w + x) * 4;
      const dist = Math.hypot(x - cx, y - cy);
      const jitter = ((x * 7 + y * 13) % 11) - 5;

      let r = 215 + jitter;
      let g = 210 + jitter;
      let b = 200 + jitter;
      if (dist < radius) {
        personMask[y * w + x] = 0.95;
        // Gradient across face so all 4 luminance bands are represented
        const shade = (x - (cx - radius)) / (radius * 2);
        r = 120 + shade * 120 + jitter;
        g = 90 + shade * 105 + jitter;
        b = 70 + shade * 85 + jitter;
      } else {
        personMask[y * w + x] = 0.02;
      }
      if (Math.hypot(x - (cx - 5), y - (cy - 3)) < 2.2 || Math.hypot(x - (cx + 5), y - (cy - 3)) < 2.2) {
        r = 24;
        g = 26;
        b = 40;
      }

      pixels[idx] = Math.max(0, Math.min(255, Math.round(r)));
      pixels[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      pixels[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      pixels[idx + 3] = 255;
    }
  }
  return { pixels, personMask };
}

describe('cartoonFilter & selfieSegmenter (P07c + P07d)', () => {
  it('validates allowed image mime types and 5 MB input size limit', () => {
    expect(() => validatePhotoFile({ type: 'image/jpeg', size: 1024 })).not.toThrow();
    expect(() => validatePhotoFile({ type: 'image/png', size: 2048 })).not.toThrow();
    expect(() => validatePhotoFile({ type: 'image/webp', size: 4096 })).not.toThrow();

    expect(() => validatePhotoFile({ type: 'image/svg+xml', size: 512 })).toThrow(
      'INVALID_IMAGE_TYPE',
    );
    expect(() => validatePhotoFile({ type: 'text/html', size: 512 })).toThrow('INVALID_IMAGE_TYPE');
    expect(() =>
      validatePhotoFile({ type: 'image/jpeg', size: MAX_PHOTO_INPUT_BYTES + 1 }),
    ).toThrow('FILE_TOO_LARGE');
    expect(() => validatePhotoFile({ type: 'image/jpeg', size: 0 })).toThrow('FILE_TOO_LARGE');
  });

  it('applies bilateral smoothing, ~9-color quantization, and dark ink edges without mutating input', () => {
    const w = 36;
    const h = 36;
    const { pixels: src } = makeSyntheticFaceScene(w, h);
    const snapshot = new Uint8ClampedArray(src);
    const out = applyCartoonFilterToPixels({ width: w, height: h, data: src }, { colorCount: 9 });

    expect(out.length).toBe(src.length);
    expect(src).toEqual(snapshot);

    const bgColors = new Set<string>();
    for (let y = 1; y <= 4; y += 1) {
      for (let x = 1; x <= 4; x += 1) {
        const idx = (y * w + x) * 4;
        bgColors.add(`${out[idx]},${out[idx + 1]},${out[idx + 2]}`);
      }
    }
    expect(bgColors.size).toBeLessThanOrEqual(3);
  });

  it('applies soft CLAHE and despeckles tiny isolated edge clusters while preserving main contours', () => {
    const w = 48;
    const h = 48;
    const { pixels } = makeSyntheticFaceScene(w, h);
    const lit = applySoftClahe(pixels, w, h);
    expect(lit.length).toBe(pixels.length);

    // Edge mask with one 2px speckle and one 40px contour line
    const mask = new Float32Array(w * h);
    mask[2 * w + 2] = 0.9;
    mask[2 * w + 3] = 0.9; // 2px isolated speckle -> should be removed
    for (let x = 4; x < 44; x += 1) {
      mask[24 * w + x] = 0.9; // 40px continuous line -> should survive
    }
    const clean = despeckleEdgeMask(mask, w, h, 60);
    expect(clean[2 * w + 2]).toBe(0);
    expect(clean[24 * w + 20]).toBeGreaterThan(0.5);
  });

  it('Filter A+ replaces background with Look color ONLY when a personMask is present', () => {
    const w = 40;
    const h = 40;
    const { pixels, personMask } = makeSyntheticFaceScene(w, h);
    const lookBg = [255, 182, 39] as const;

    // With personMask: corner background turns into Look color
    const withCutout = applyFilterAPlusToPixels(
      { width: w, height: h, data: pixels },
      { personMask, backgroundColor: lookBg },
    );
    expect(withCutout[0]).toBe(lookBg[0]);
    expect(withCutout[1]).toBe(lookBg[1]);
    expect(withCutout[2]).toBe(lookBg[2]);

    // Without personMask (e.g. product/room photo): corner stays close to original gray/cream, NOT replaced by lookBg
    const fullFrame = applyFilterAPlusToPixels(
      { width: w, height: h, data: pixels },
      { personMask: null, backgroundColor: lookBg },
    );
    expect(Math.abs((fullFrame[2] ?? 0) - lookBg[2])).toBeGreaterThan(80);
  });

  it('Pop Art derives 4 distinct Look-aware palettes and produces 4-tone Ben-Day output', () => {
    const mangoPalettes = derivePopArtPalettes({ lookSlug: 'cartoon', scheme: 'mango' });
    const rosePalettes = derivePopArtPalettes({ lookSlug: 'rosenoir' });
    expect(mangoPalettes).toHaveLength(4);
    expect(rosePalettes).toHaveLength(4);
    expect(mangoPalettes[0].bg).not.toEqual(rosePalettes[0].bg);

    // All 4 backgrounds in a set must be distinct
    const bgKeys = new Set(mangoPalettes.map((p) => p.bg.join(',')));
    expect(bgKeys.size).toBe(4);

    const w = 48;
    const h = 48;
    const { pixels, personMask } = makeSyntheticFaceScene(w, h);
    const popOut = applyPopArtFilterToPixels(
      { width: w, height: h, data: pixels },
      mangoPalettes[0],
      { personMask },
    );
    expect(popOut.length).toBe(pixels.length);

    // Background corner should contain either palette.bg or palette.bgDot (Ben-Day dots)
    const allowedBg = new Set([mangoPalettes[0].bg.join(','), mangoPalettes[0].bgDot.join(',')]);
    let bgMatches = 0;
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const off = (y * w + x) * 4;
        if (allowedBg.has(`${popOut[off]},${popOut[off + 1]},${popOut[off + 2]}`)) {
          bgMatches += 1;
        }
      }
    }
    expect(bgMatches).toBeGreaterThan(55);
  });

  it('evaluates person mask thresholds (detects portraits, skips empty/product or full-frame noise)', () => {
    const empty = new Float32Array(100).fill(0.05);
    expect(evaluatePersonMask(empty).personDetected).toBe(false);

    const fullNoise = new Float32Array(100).fill(0.99);
    expect(evaluatePersonMask(fullNoise).personDetected).toBe(false);

    const portrait = new Float32Array(100).fill(0.05);
    for (let i = 0; i < 40; i += 1) portrait[i] = 0.92;
    const res = evaluatePersonMask(portrait);
    expect(res.personDetected).toBe(true);
    expect(res.personRatio).toBeCloseTo(0.4, 2);

    const resampled = resampleAndFeatherMask(portrait, 10, 10, 20, 20);
    expect(resampled.length).toBe(400);
  });
});
