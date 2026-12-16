import { describe, expect, it } from 'vitest';
import {
  applyCartoonFilterToPixels,
  applyFilterAPlusToPixels,
  applyPopArtFilterToPixels,
  applySoftClahe,
  computeSpeechBubbleBounds,
  derivePopArtPalettes,
  derivePopArtStylePalettes,
  despeckleEdgeMask,
  hexToRgb,
  MAX_PHOTO_INPUT_BYTES,
  POP_ART_STYLES,
  preparePopArtSource,
  renderPopArtVariantFromPrepared,
  sanitizePopArtBubbleText,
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

  it('derives 4 hand-picked palettes + 1 Look-derived palette for every Pop Art style (P07d2)', () => {
    for (const style of POP_ART_STYLES) {
      const mango = derivePopArtStylePalettes(style, { lookSlug: 'cartoon', scheme: 'mango' });
      const rose = derivePopArtStylePalettes(style, { lookSlug: 'rosenoir' });
      expect(mango).toHaveLength(5);
      expect(rose).toHaveLength(5);
      expect(mango[4].id).toBe('look');
      expect(mango[4].labelKey).toBe('photo.popartVariant.look');
      // Look-derived 5th variant differs across Looks
      expect(mango[4].tones).not.toEqual(rose[4].tones);
    }

    // Verify Matei's approved Kleurblokken hexes
    const kb = derivePopArtStylePalettes('kleurblokken');
    expect(kb[0].tones[0]).toEqual(hexToRgb('#2b1d6e'));
    expect(kb[0].tones[1]).toEqual(hexToRgb('#e8336d'));
    expect(kb[0].bg).toEqual(hexToRgb('#ffd400'));
    expect(kb[0].bgDot).toEqual(hexToRgb('#ffb000'));
    expect(kb[1].bg).toEqual(hexToRgb('#ff3d7f'));
    expect(kb[2].bg).toEqual(hexToRgb('#00c2b8'));
    expect(kb[3].bg).toEqual(hexToRgb('#ff7ad9'));

    // Verify Stripverhaal, Poster, Neon fixed palettes
    const strip = derivePopArtStylePalettes('stripverhaal');
    expect(strip[0].bg).toEqual(hexToRgb('#1e63d6'));
    expect(strip[0].tones[1]).toEqual(hexToRgb('#e0302a'));
    expect(strip[3].bg).toEqual(hexToRgb('#2fae5a'));

    const poster = derivePopArtStylePalettes('poster');
    expect(poster[0].tones[0]).toEqual(hexToRgb('#13294b'));
    expect(poster[0].ink).toEqual(hexToRgb('#13294b'));
    expect(poster[0].band).toEqual(hexToRgb('#c8322a'));
    expect(poster[3].tones[1]).toEqual(hexToRgb('#c9a24a'));

    const neon = derivePopArtStylePalettes('neon');
    expect(neon[0].bg).toEqual(hexToRgb('#120a2a'));
    expect(neon[0].tones[1]).toEqual(hexToRgb('#ff2bd6'));
    expect(neon[0].tones[2]).toEqual(hexToRgb('#22e5ff'));
  });

  it('renders Poster (0 dots, bottom band), Neon (dark fine dots + glow), and Stripverhaal (safe bubble bounds)', () => {
    const w = 64;
    const h = 64;
    const { pixels, personMask } = makeSyntheticFaceScene(w, h);
    const prepared = preparePopArtSource({ width: w, height: h, data: pixels }, { personMask });

    // Poster: flat dotless upper background + horizontal color band at bottom
    const posterPal = derivePopArtStylePalettes('poster')[0];
    const posterOut = renderPopArtVariantFromPrepared(prepared, posterPal);
    const upperBgSet = new Set<string>();
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const off = (y * w + x) * 4;
        upperBgSet.add(`${posterOut[off]},${posterOut[off + 1]},${posterOut[off + 2]}`);
      }
    }
    expect(upperBgSet.size).toBe(1);
    expect([...upperBgSet][0]).toBe(posterPal.bg.join(','));
    const bandOff = (Math.floor(h * 0.9) * w + Math.floor(w * 0.5)) * 4;
    expect([posterOut[bandOff], posterOut[bandOff + 1], posterOut[bandOff + 2]]).toEqual(
      posterPal.band,
    );

    // Neon: dark background + glow brightening silhouette boundary
    const neonPal = derivePopArtStylePalettes('neon')[0];
    const neonOut = renderPopArtVariantFromPrepared(prepared, neonPal);
    const cornerLum =
      0.299 * (neonOut[0] ?? 0) + 0.587 * (neonOut[1] ?? 0) + 0.114 * (neonOut[2] ?? 0);
    expect(cornerLum).toBeLessThan(55);

    // Stripverhaal speech bubble: strictly inside inscribed circle and below eye region
    const bounds = computeSpeechBubbleBounds(400, 400);
    expect(bounds.maxRadiusNorm).toBeLessThan(0.46);
    expect(bounds.topNorm).toBeGreaterThan(0.65);
    expect(sanitizePopArtBubbleText('  HALLO WERELD!!  ')).toBe('HALLO WERE');
    expect(sanitizePopArtBubbleText('   ')).toBe('');
  });
});
