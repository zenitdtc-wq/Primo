import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HOST_AVATAR_CONFIG,
  hasVisibleHostAbout,
  hasVisibleHostCard,
  normalizeAvatarConfig,
  normalizeHostProfile,
  resolveHostGreetingKey,
} from '@/lib/hostProfile';

describe('hostProfile (P07c)', () => {
  it('resolves Brussels time-of-day greetings accurately', () => {
    // UTC 08:30 -> Brussels 09:30 (winter) / 10:30 (summer) -> morning
    expect(resolveHostGreetingKey(new Date('2026-12-16T08:30:00Z'))).toBe('host.greetingMorning');
    // UTC 13:00 -> Brussels 14:00 -> afternoon
    expect(resolveHostGreetingKey(new Date('2026-12-16T13:00:00Z'))).toBe('host.greetingAfternoon');
    // UTC 18:30 -> Brussels 19:30 -> evening
    expect(resolveHostGreetingKey(new Date('2026-12-16T18:30:00Z'))).toBe('host.greetingEvening');
  });

  it('normalizes host profile, strips blank facts, caps at 3, and clears avatar_url in svg mode', () => {
    const profile = normalizeHostProfile({
      name: '  Rita ',
      role: ' de bazin ',
      facts: ['  Eerste weetje ', '', 'Tweede', 'Derde', 'Vierde genegeerd'],
      avatar_mode: 'svg',
      avatar_url: 'https://example.com/should-clear.webp',
      avatar_config: { hairStyle: 'curly', greyStreaks: true, defaultMood: 'lach' },
    });

    expect(profile).not.toBeNull();
    expect(profile?.name).toBe('Rita');
    expect(profile?.role).toBe('de bazin');
    expect(profile?.facts).toEqual(['Eerste weetje', 'Tweede', 'Derde']);
    expect(profile?.avatar_url).toBeNull();
    expect(profile?.avatar_config.hairStyle).toBe('curly');
    expect(profile?.avatar_config.greyStreaks).toBe(true);
    expect(profile?.avatar_config.defaultMood).toBe('lach');
  });

  it('falls back safely on invalid avatar config values', () => {
    const cfg = normalizeAvatarConfig({
      skin: 'not-a-hex',
      hairStyle: 'mohawk-invalid',
      defaultMood: 'angry',
    });
    expect(cfg.skin).toBe(DEFAULT_HOST_AVATAR_CONFIG.skin);
    expect(cfg.hairStyle).toBe(DEFAULT_HOST_AVATAR_CONFIG.hairStyle);
    expect(cfg.defaultMood).toBe('happy');
  });

  it('hides host cards when all fields are empty or unpublished', () => {
    const empty = normalizeHostProfile({});
    expect(hasVisibleHostCard(empty)).toBe(false);
    expect(hasVisibleHostAbout(empty)).toBe(false);

    const unpublished = normalizeHostProfile({ name: 'Rita', why: 'Verhaal', published: false });
    expect(hasVisibleHostCard(unpublished)).toBe(false);
    expect(hasVisibleHostAbout(unpublished)).toBe(false);

    const partial = normalizeHostProfile({ name: 'Rita' });
    expect(hasVisibleHostCard(partial)).toBe(true);
    expect(hasVisibleHostAbout(partial)).toBe(true);
  });
});
