import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  applyFilterAPlusToPixels,
  derivePopArtStylePalettes,
  preparePopArtSource,
  renderPopArtVariantFromPrepared,
} from '@/lib/cartoonFilter';
import { contrastRatio, extractHexColors, parseHexColor, WCAG_AA_NORMAL } from '@/lib/contrast';
import {
  EMPTY_HOST_PROFILE,
  isBareYearSince,
  normalizeHostProfile,
  resolveVisibleHostFeature,
} from '@/lib/hostProfile';
import { resolveBackgroundVariantUrl } from '@/lib/imageResize';
import { ALL_LOOKS, BG_CLARITY_SPECS, type LookBgClarityMode } from '@/lib/looks';

function blendRgb(
  fg: { r: number; g: number; b: number },
  bg: { r: number; g: number; b: number },
  alpha: number,
): { r: number; g: number; b: number } {
  return {
    r: Math.round(fg.r * alpha + bg.r * (1 - alpha)),
    g: Math.round(fg.g * alpha + bg.g * (1 - alpha)),
    b: Math.round(fg.b * alpha + bg.b * (1 - alpha)),
  };
}

function rgbToHex(c: { r: number; g: number; b: number }): string {
  const h = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`.toUpperCase();
}

function buildDeterministicPortraitImageData(w = 32, h = 32): ImageData {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = (y * w + x) * 4;
      const dx = (x - w / 2) / (w * 0.35);
      const dy = (y - h / 2) / (h * 0.4);
      const inside = dx * dx + dy * dy < 1;
      data[idx] = inside ? 210 - y * 2 : 40 + x * 3;
      data[idx + 1] = inside ? 160 - x : 90 + y * 2;
      data[idx + 2] = inside ? 130 : 180 - x * 2;
      data[idx + 3] = 255;
    }
  }
  return { data, width: w, height: h, colorSpace: 'srgb' } as ImageData;
}

describe('P07d2 Part 1 byte-for-byte regression', () => {
  it('produces identical deterministic pixel output across Filter A+ and all 4 Pop Art styles', () => {
    const src = buildDeterministicPortraitImageData(32, 32);
    const mask = new Float32Array(32 * 32);
    for (let y = 0; y < 32; y += 1) {
      for (let x = 0; x < 32; x += 1) {
        const dx = (x - 16) / 10;
        const dy = (y - 16) / 12;
        mask[y * 32 + x] = dx * dx + dy * dy < 1 ? 0.95 : 0.05;
      }
    }

    const cartoon1 = applyFilterAPlusToPixels(src, {
      personMask: mask,
      backgroundColor: [255, 182, 39],
    });
    const cartoon2 = applyFilterAPlusToPixels(src, {
      personMask: mask,
      backgroundColor: [255, 182, 39],
    });
    expect(Buffer.compare(Buffer.from(cartoon1), Buffer.from(cartoon2))).toBe(0);

    const prepared1 = preparePopArtSource(src, { personMask: mask });
    const prepared2 = preparePopArtSource(src, { personMask: mask });
    const styles = ['kleurblokken', 'stripverhaal', 'poster', 'neon'] as const;
    const hashes = new Set<string>();

    for (const style of styles) {
      const palettes = derivePopArtStylePalettes(style, {
        lookSlug: 'cartoon',
        scheme: 'mango',
        accentHex: '#FFCB21',
      });
      const out1 = renderPopArtVariantFromPrepared(prepared1, palettes[0]);
      const out2 = renderPopArtVariantFromPrepared(prepared2, palettes[0]);
      expect(Buffer.compare(Buffer.from(out1), Buffer.from(out2))).toBe(0);

      const digest = crypto.createHash('sha256').update(Buffer.from(out1)).digest('hex');
      hashes.add(digest);
    }

    // All 4 styles produce distinct deterministic outputs
    expect(hashes.size).toBe(4);
  });
});

describe('P07d2 Part 2 — AA contrast per Look x background clarity mode', () => {
  const noCartoonLooks = ALL_LOOKS.filter((l) => l.noCartoon);
  const modes: LookBgClarityMode[] = ['sfeer', 'herkenbaar', 'duidelijk'];

  it('maintains >= 4.5:1 AA text contrast on every non-cartoon Look in every clarity mode against worst-case bright/dark photos', () => {
    expect(noCartoonLooks.length).toBeGreaterThan(0);

    const extremes = [
      { label: 'pure-white-photo', rgb: { r: 255, g: 255, b: 255 } },
      { label: 'pure-black-photo', rgb: { r: 0, g: 0, b: 0 } },
    ];

    for (const look of noCartoonLooks) {
      const bgHex = extractHexColors(look.tokens.bg)[0];
      const surfaceHex = extractHexColors(look.tokens.surface)[0];
      const textHex = extractHexColors(look.tokens.text)[0];
      expect(bgHex, `${look.slug} missing bg hex`).toBeTruthy();
      expect(surfaceHex, `${look.slug} missing surface hex`).toBeTruthy();
      expect(textHex, `${look.slug} missing text hex`).toBeTruthy();

      const bgRgb = parseHexColor(bgHex!)!;
      const surfaceRgb = parseHexColor(surfaceHex!)!;

      for (const mode of modes) {
        const spec = BG_CLARITY_SPECS[mode];
        for (const ext of extremes) {
          // Photo blended onto base bg at photoOpacity, then Look veil on top, then matglas card surface
          const afterPhoto = blendRgb(ext.rgb, bgRgb, spec.photoOpacity);
          const afterVeil = blendRgb(bgRgb, afterPhoto, spec.veilOpacity);
          const cardBg = blendRgb(surfaceRgb, afterVeil, spec.glassSurfaceMixPct / 100);
          const ratio = contrastRatio(textHex!, rgbToHex(cardBg));

          expect(
            ratio,
            `Look "${look.slug}" in mode "${mode}" vs ${ext.label}: contrast ${ratio.toFixed(2)} < ${WCAG_AA_NORMAL}`,
          ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
        }
      }
    }

    // Verify monotonic safety: less blur => stronger veil & stronger card surface opacity
    expect(BG_CLARITY_SPECS.sfeer.blurPx).toBeGreaterThan(BG_CLARITY_SPECS.herkenbaar.blurPx);
    expect(BG_CLARITY_SPECS.herkenbaar.blurPx).toBeGreaterThan(BG_CLARITY_SPECS.duidelijk.blurPx);
    expect(BG_CLARITY_SPECS.sfeer.veilOpacity).toBeLessThan(BG_CLARITY_SPECS.herkenbaar.veilOpacity);
    expect(BG_CLARITY_SPECS.herkenbaar.veilOpacity).toBeLessThan(BG_CLARITY_SPECS.duidelijk.veilOpacity);
    expect(BG_CLARITY_SPECS.sfeer.glassSurfaceMixPct).toBeLessThan(
      BG_CLARITY_SPECS.herkenbaar.glassSurfaceMixPct,
    );
    expect(BG_CLARITY_SPECS.herkenbaar.glassSurfaceMixPct).toBeLessThan(
      BG_CLARITY_SPECS.duidelijk.glassSurfaceMixPct,
    );
  });
});

describe('P07d2 Part 2 — background resolution & Over mij helpers', () => {
  it('uses -480.webp ONLY for sfeer and keeps sharp 1280/1600px URL for herkenbaar and duidelijk', () => {
    const bg1280 = 'https://cdn.example.com/storage/v1/object/public/venue-media/v1/look-bg-1280.webp';
    const cover1600 = 'https://cdn.example.com/storage/v1/object/public/venue-media/v1/cover-1600.webp';

    expect(resolveBackgroundVariantUrl(bg1280, 'sfeer')).toBe(
      'https://cdn.example.com/storage/v1/object/public/venue-media/v1/look-bg-480.webp',
    );
    expect(resolveBackgroundVariantUrl(bg1280, 'herkenbaar')).toBe(bg1280);
    expect(resolveBackgroundVariantUrl(bg1280, 'duidelijk')).toBe(bg1280);

    expect(resolveBackgroundVariantUrl(cover1600, 'sfeer')).toBe(
      'https://cdn.example.com/storage/v1/object/public/venue-media/v1/cover-480.webp',
    );
    expect(resolveBackgroundVariantUrl(cover1600, 'duidelijk')).toBe(cover1600);
  });

  it('detects bare 4-digit year for "Sinds 2016" formatting while preserving full phrases', () => {
    expect(isBareYearSince('2016')).toBe(true);
    expect(isBareYearSince(' 2016 ')).toBe(true);
    expect(isBareYearSince('Sinds 2016')).toBe(false);
    expect(isBareYearSince('Al 10 jaar')).toBe(false);
    expect(isBareYearSince('')).toBe(false);
  });

  it('resolves dedicated featured image, enforces consent gate, and keeps legacy 4-vak fallback', () => {
    const legacyHost = normalizeHostProfile({
      ...EMPTY_HOST_PROFILE,
      name: 'Matei',
      avatar_mode: 'photo_popart',
      avatar_url: 'https://cdn.example.com/venue-media/v1/avatar.webp',
      avatar_popart_grid_url: 'https://cdn.example.com/venue-media/v1/grid.webp',
      show_popart_grid: true,
    });
    const legacyResolved = resolveVisibleHostFeature(legacyHost);
    expect(legacyResolved).not.toBeNull();
    expect(legacyResolved?.isLegacyPopArtFallback).toBe(true);
    expect(legacyResolved?.layout).toBe('grid');
    expect(legacyResolved?.imageUrl).toContain('grid.webp');

    const unconsentedHost = normalizeHostProfile({
      ...EMPTY_HOST_PROFILE,
      name: 'Matei',
      feature_image_url: 'https://cdn.example.com/venue-media/v1/team.webp',
      feature_image_mode: 'photo_plain',
      show_feature: true,
      feature_has_people: true,
      feature_consent_confirmed: false,
    });
    expect(resolveVisibleHostFeature(unconsentedHost)).toBeNull();

    const consentedHost = normalizeHostProfile({
      ...EMPTY_HOST_PROFILE,
      name: 'Matei',
      feature_image_url: 'https://cdn.example.com/venue-media/v1/team.webp',
      feature_image_mode: 'photo_popart',
      feature_layout: 'grid',
      feature_caption: 'Ons team',
      show_feature: true,
      feature_has_people: true,
      feature_consent_confirmed: true,
    });
    const resolved = resolveVisibleHostFeature(consentedHost);
    expect(resolved).not.toBeNull();
    expect(resolved?.isLegacyPopArtFallback).toBe(false);
    expect(resolved?.layout).toBe('grid');
    expect(resolved?.caption).toBe('Ons team');
  });
});
