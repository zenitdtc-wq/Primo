import { describe, expect, it } from 'vitest';
import {
  getSectorMotifDefinition,
  resolveSectorMotifKey,
  SECTOR_MOTIFS,
} from '@/lib/sectorMotifs';
import { getLocalSeedCategories } from '@/lib/categories';

describe('sectorMotifs (P07c #6 — Cartoon-only sector motif registry)', () => {
  it('maps each core sector to its dedicated motif set (fixing broodjeszaak != cafe)', () => {
    expect(resolveSectorMotifKey('cafe', 'horeca')).toBe('cafe');
    expect(resolveSectorMotifKey('bar-cocktailbar', 'horeca')).toBe('bar');
    expect(resolveSectorMotifKey('bakker', 'shop')).toBe('bakker');
    expect(resolveSectorMotifKey('broodjeszaak', 'horeca')).toBe('broodjeszaak');
    expect(resolveSectorMotifKey('kaaswinkel', 'shop')).toBe('kaas_wijn');
    expect(resolveSectorMotifKey('wijnhandel', 'shop')).toBe('kaas_wijn');
    expect(resolveSectorMotifKey('kapper', 'appointment')).toBe('kapper');
    expect(resolveSectorMotifKey('barbier', 'appointment')).toBe('kapper');
    expect(resolveSectorMotifKey('algemene-winkel', 'shop')).toBe('winkel');
    expect(resolveSectorMotifKey('restaurant', 'horeca')).toBe('restaurant');
    expect(resolveSectorMotifKey('elektricien', 'quote')).toBe('neutraal');
    expect(resolveSectorMotifKey(null, 'quote')).toBe('neutraal');
  });

  it('resolves every active category in seed/categories.csv to a valid inline SVG motif set', () => {
    const categories = getLocalSeedCategories();
    expect(categories.length).toBeGreaterThan(50);

    for (const cat of categories) {
      const def = getSectorMotifDefinition(cat.slug, cat.business_type);
      expect(SECTOR_MOTIFS[def.key]).toBeDefined();
      expect(def.patternSvg).toContain('<g');
      expect(def.stickerSvg).toContain('<g');
      // Inline vector paths only — never external image URLs
      expect(def.patternSvg).not.toMatch(/https?:|<img/i);
      expect(def.stickerSvg).not.toMatch(/https?:|<img/i);
    }
  });
});
