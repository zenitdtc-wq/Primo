import { describe, expect, it } from 'vitest';
import {
  getSectorFeaturePresets,
  isGalleryPhotoDisplayable,
  isValidBannerSticker,
  parseSinceFact,
  sanitizeVenueFeatureKeys,
  type VenueGalleryPhotoRow,
} from '@/lib/venueAbout';

describe('venueAbout helpers', () => {
  it('validates banner_sticker max 20 chars and rejects URLs', () => {
    expect(isValidBannerSticker('')).toBe(true);
    expect(isValidBannerSticker('Sinds 1987')).toBe(true);
    expect(isValidBannerSticker('12345678901234567890')).toBe(true);
    expect(isValidBannerSticker('123456789012345678901')).toBe(false);
    expect(isValidBannerSticker('https://example.be')).toBe(false);
    expect(isValidBannerSticker('www.dekroon.be')).toBe(false);
    expect(isValidBannerSticker('dekroon.be')).toBe(false);
    expect(isValidBannerSticker('visit foo.com')).toBe(false);
  });

  it('sanitizes feature keys strictly against the predefined allowlist and caps at 12', () => {
    const input = [
      'Speciaalbier',
      'terras',
      'TERRAS',
      'free text not allowed',
      'payconiq',
      'bancontact',
      'wifi',
      'groepen',
      'darts',
      'biljart',
      'live_muziek',
      'honden_welkom',
      'rolstoeltoegankelijk',
      'vegetarisch',
      'desembrood',
      'glutenvrij',
    ];
    const clean = sanitizeVenueFeatureKeys(input);
    expect(clean).not.toContain('free text not allowed');
    expect(clean).toHaveLength(12);
    expect(clean[0]).toBe('speciaalbier');
    expect(clean.filter((k) => k === 'terras')).toHaveLength(1);
  });

  it('returns sector-appropriate feature presets', () => {
    expect(getSectorFeaturePresets('cafe', 'horeca')).toContain('speciaalbier');
    expect(getSectorFeaturePresets('bakker', 'shop')).toContain('desembrood');
    expect(getSectorFeaturePresets('kapper', 'appointment')).toContain('walk_in');
    expect(getSectorFeaturePresets('winkel', 'shop')).toContain('cadeauverpakking');
  });

  it('derives Sinds fact only from real data and never invents placeholders', () => {
    expect(parseSinceFact('Sinds 1987', null)).toEqual({ value: '1987', showSinceLabel: true });
    expect(parseSinceFact('Since 1994', null)).toEqual({ value: '1994', showSinceLabel: true });
    expect(parseSinceFact('Ambachtelijk', null)).toEqual({
      value: 'Ambachtelijk',
      showSinceLabel: false,
    });
    expect(parseSinceFact('', 'Achter de toog sinds 1999')).toEqual({
      value: '1999',
      showSinceLabel: true,
    });
    expect(parseSinceFact('', '')).toBeNull();
  });

  it('blocks gallery photos with people unless consent is confirmed', () => {
    const base: VenueGalleryPhotoRow = {
      id: '1',
      venue_id: 'v1',
      image_url: 'https://example.test/venue-media/v1/gallery-1.webp',
      storage_path: 'v1/gallery-1.webp',
      caption: 'Terras',
      sort_order: 0,
      has_people: false,
      people_consent_confirmed: false,
      created_at: '2026-12-22T10:00:00Z',
    };
    expect(isGalleryPhotoDisplayable(base)).toBe(true);
    expect(isGalleryPhotoDisplayable({ ...base, has_people: true, people_consent_confirmed: false })).toBe(false);
    expect(isGalleryPhotoDisplayable({ ...base, has_people: true, people_consent_confirmed: true })).toBe(true);
  });
});
