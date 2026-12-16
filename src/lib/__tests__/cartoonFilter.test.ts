import { describe, expect, it } from 'vitest';
import {
  applyCartoonFilterToPixels,
  MAX_PHOTO_INPUT_BYTES,
  validatePhotoFile,
} from '@/lib/cartoonFilter';

describe('cartoonFilter (P07c shared Filter A module)', () => {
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
    const src = new Uint8ClampedArray(w * h * 4);

    // Build a synthetic face-like scene: warm cream background + peach circle + dark eyes/mouth + noisy gradient
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const idx = (y * w + x) * 4;
        const dx = x - 18;
        const dy = y - 18;
        const dist = Math.hypot(dx, dy);
        const jitter = ((x * 7 + y * 13) % 11) - 5;

        let r = 240 + jitter;
        let g = 230 + jitter;
        let b = 210 + jitter;
        if (dist < 11) {
          r = 235 + jitter;
          g = 185 + jitter;
          b = 148 + jitter;
        }
        if ((Math.hypot(x - 14, y - 16) < 2) || (Math.hypot(x - 22, y - 16) < 2)) {
          r = 28;
          g = 30;
          b = 44;
        }

        src[idx] = Math.max(0, Math.min(255, r));
        src[idx + 1] = Math.max(0, Math.min(255, g));
        src[idx + 2] = Math.max(0, Math.min(255, b));
        src[idx + 3] = 255;
      }
    }

    const snapshot = new Uint8ClampedArray(src);
    const out = applyCartoonFilterToPixels({ width: w, height: h, data: src }, { colorCount: 9 });

    expect(out.length).toBe(src.length);
    // Input must never be mutated
    expect(src).toEqual(snapshot);

    // Interior background pixels (away from edges) should collapse to a tiny set of flat colors
    const bgColors = new Set<string>();
    for (let y = 1; y <= 5; y += 1) {
      for (let x = 1; x <= 5; x += 1) {
        const idx = (y * w + x) * 4;
        bgColors.add(`${out[idx]},${out[idx + 1]},${out[idx + 2]}`);
      }
    }
    expect(bgColors.size).toBeLessThanOrEqual(3);

    // High-contrast dark feature pixels should stay dark ink-toned
    const eyeIdx = (16 * w + 14) * 4;
    expect((out[eyeIdx] ?? 255) + (out[eyeIdx + 1] ?? 255) + (out[eyeIdx + 2] ?? 255)).toBeLessThan(
      220,
    );
  });
});
