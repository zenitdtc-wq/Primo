import { describe, expect, it } from 'vitest';
import {
  detectChatPii,
  isWithinChatHoursClient,
  mapChatErrorToI18nKey,
  mergeChatSettings,
  normalizeChatPublicInfo,
  responseBadgeBucket,
  validateChatDisplayName,
} from '@/lib/chat';

describe('P15 chat pure helpers', () => {
  it('validates chat display names (2–30 chars, no email, phone, or URL)', () => {
    expect(validateChatDisplayName('Lotte')).toEqual({ valid: true, cleaned: 'Lotte' });
    expect(validateChatDisplayName('  Jan-Willem  ')).toEqual({ valid: true, cleaned: 'Jan-Willem' });
    expect(validateChatDisplayName('A')).toEqual({ valid: false, error: 'length' });
    expect(validateChatDisplayName('x'.repeat(31))).toEqual({ valid: false, error: 'length' });
    expect(validateChatDisplayName('lotte@example.be')).toEqual({ valid: false, error: 'email' });
    expect(validateChatDisplayName('0470 12 34 56')).toEqual({ valid: false, error: 'phone' });
    expect(validateChatDisplayName('https://example.be')).toEqual({ valid: false, error: 'url' });
  });

  it('detects phone numbers, e-mail addresses, and IBANs for PII warning', () => {
    expect(detectChatPii('Mag mijn hond mee binnen?').hasPii).toBe(false);
    expect(detectChatPii('Bel mij op 0470 12 34 56').hasPhone).toBe(true);
    expect(detectChatPii('Mail naar lotte@example.be').hasEmail).toBe(true);
    expect(detectChatPii('Mijn rekening is BE68 5390 0754 7034').hasIban).toBe(true);
  });

  it('evaluates chat hours accurately in Europe/Brussels including overnight windows', () => {
    // 2026-07-01T10:30:00Z = 12:30 CEST (Brussels)
    const noonBrussels = new Date('2026-07-01T10:30:00Z');
    expect(
      isWithinChatHoursClient({ hours_enabled: true, hours_from: '10:00', hours_until: '17:00' }, 'Europe/Brussels', noonBrussels),
    ).toBe(true);
    // 2026-07-01T17:30:00Z = 19:30 CEST (Brussels)
    const eveningBrussels = new Date('2026-07-01T17:30:00Z');
    expect(
      isWithinChatHoursClient({ hours_enabled: true, hours_from: '10:00', hours_until: '17:00' }, 'Europe/Brussels', eveningBrussels),
    ).toBe(false);
    // Overnight 18:00–02:00
    expect(
      isWithinChatHoursClient({ hours_enabled: true, hours_from: '18:00', hours_until: '02:00' }, 'Europe/Brussels', eveningBrussels),
    ).toBe(true);
    // Disabled always open
    expect(
      isWithinChatHoursClient({ hours_enabled: false, hours_from: '10:00', hours_until: '17:00' }, 'Europe/Brussels', eveningBrussels),
    ).toBe(true);
  });

  it('hides response badge below 10 answered conversations and formats buckets at >= 10', () => {
    expect(responseBadgeBucket({ sample_count: 9, median_minutes: 25 })).toBeNull();
    expect(responseBadgeBucket({ sample_count: 10, median_minutes: 22 })).toEqual({ key: 'minutes', value: 20 });
    expect(responseBadgeBucket({ sample_count: 14, median_minutes: 65 })).toEqual({ key: 'oneHour' });
    expect(responseBadgeBucket({ sample_count: 12, median_minutes: 180 })).toEqual({ key: 'hours', value: 3 });
    expect(responseBadgeBucket({ sample_count: 12, median_minutes: 900 })).toEqual({ key: 'oneDay' });
  });

  it('normalizes chat settings & public info safely with bookings_only default', () => {
    const def = mergeChatSettings(null);
    expect(def.mode).toBe('bookings_only');
    expect(def.hours_enabled).toBe(false);

    const pub = normalizeChatPublicInfo({
      mode: 'open',
      hours_enabled: true,
      hours_from: '09:00',
      hours_until: '18:00',
      is_within_hours: false,
      response_badge: { sample_count: 5, median_minutes: 15 },
    });
    expect(pub.mode).toBe('open');
    expect(pub.is_within_hours).toBe(false);
    expect(pub.response_badge).toBeNull();
  });

  it('maps server chat error codes to i18n keys', () => {
    expect(mapChatErrorToI18nKey({ message: 'CHAT_BLOCKED' })).toBe('chat.errBlocked');
    expect(mapChatErrorToI18nKey({ message: 'CHAT_RATE_LIMIT' })).toBe('chat.errRateLimit');
    expect(mapChatErrorToI18nKey({ message: 'CHAT_WAIT_COOLDOWN' })).toBe('chat.errWaitCooldown');
    expect(mapChatErrorToI18nKey({ message: 'CHAT_MAX_OPEN_THREADS' })).toBe('chat.errMaxOpenThreads');
    expect(mapChatErrorToI18nKey({ message: 'Owner role required' })).toBe('chat.errOwnerOnly');
  });
});
