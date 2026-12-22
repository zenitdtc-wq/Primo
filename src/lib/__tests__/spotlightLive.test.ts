import { describe, expect, it } from 'vitest';
import {
  computeLiveRemaining,
  isTimedPostActiveNow,
  parseAndValidateArtistLinks,
  resolveSpotlightWindow,
  validateArtistLinkUrl,
  willLivePushBeDeferredPastEnd,
} from '@/lib/spotlightLive';

describe('spotlightLive helpers', () => {
  it('validates all 8 artist link platforms (https only, strict domain allowlist)', () => {
    const validCases: Array<[string, string]> = [
      ['https://www.youtube.com/watch?v=abc123', 'youtube'],
      ['https://youtu.be/abc123', 'youtube'],
      ['https://open.spotify.com/artist/123', 'spotify'],
      ['https://www.instagram.com/djruben/', 'instagram'],
      ['https://www.facebook.com/djruben', 'facebook'],
      ['https://www.tiktok.com/@djruben', 'tiktok'],
      ['https://soundcloud.com/djruben', 'soundcloud'],
      ['https://kempenblues.bandcamp.com/album/live', 'bandcamp'],
      ['https://djruben.be/gigs', 'website'],
    ];

    for (const [url, expectedPlatform] of validCases) {
      const res = validateArtistLinkUrl(url);
      expect(res, url).toEqual({ platform: expectedPlatform, url });
    }
  });

  it('rejects non-https, javascript, credentials, ports, localhost, IPs, and malformed links', () => {
    const badUrls = [
      'http://www.youtube.com/watch?v=abc',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'https://localhost/test',
      'https://127.0.0.1/test',
      'https://user:pass@youtube.com/watch',
      'https://youtube.com:8443/watch',
      'https://intranet.local/page',
      'not-a-url',
    ];
    for (const bad of badUrls) {
      expect(validateArtistLinkUrl(bad), bad).toBeNull();
    }
  });

  it('parses newline-separated links, deduplicates, and flags >8 links', () => {
    const parsed = parseAndValidateArtistLinks(
      'https://youtu.be/1\nhttps://youtu.be/1\nhttps://open.spotify.com/artist/2\nhttp://evil.com',
    );
    expect(parsed.links).toHaveLength(2);
    expect(parsed.invalid).toEqual(['http://evil.com']);
    expect(parsed.tooMany).toBe(false);

    const nineLinks = Array.from({ length: 9 }, (_, i) => `https://example${i}.be`).join('\n');
    const over = parseAndValidateArtistLinks(nineLinks);
    expect(over.tooMany).toBe(true);
    expect(over.links).toHaveLength(8);
  });

  it('resolves Brussels spotlight windows including overnight end times', () => {
    // 2026-12-26 is CET (UTC+1)
    const sameDay = resolveSpotlightWindow('2026-12-26', '20:00', '23:00');
    expect(sameDay.rollsOverMidnight).toBe(false);
    expect(sameDay.startsAtIso).toBe('2026-12-26T19:00:00.000Z');
    expect(sameDay.endsAtIso).toBe('2026-12-26T22:00:00.000Z');

    const overnight = resolveSpotlightWindow('2026-12-26', '22:00', '02:00');
    expect(overnight.rollsOverMidnight).toBe(true);
    expect(overnight.startsAtIso).toBe('2026-12-26T21:00:00.000Z');
    expect(overnight.endsAtIso).toBe('2026-12-27T01:00:00.000Z');
  });

  it('computes active status and live countdown accurately', () => {
    const now = Date.parse('2026-12-22T15:00:00.000Z');
    expect(isTimedPostActiveNow({ ends_at: '2026-12-22T15:30:00.000Z', stopped_at: null }, now)).toBe(true);
    expect(isTimedPostActiveNow({ ends_at: '2026-12-22T14:59:00.000Z', stopped_at: null }, now)).toBe(false);
    expect(
      isTimedPostActiveNow(
        { ends_at: '2026-12-22T15:30:00.000Z', stopped_at: '2026-12-22T14:55:00.000Z' },
        now,
      ),
    ).toBe(false);

    const rem = computeLiveRemaining('2026-12-22T16:15:00.000Z', now);
    expect(rem).toMatchObject({ expired: false, hours: 1, minutes: 15, totalMinutes: 75 });
    expect(computeLiveRemaining('2026-12-22T14:59:00.000Z', now).expired).toBe(true);
  });

  it('detects when a live moment push would be deferred past ends_at during Brussels quiet hours', () => {
    // 22:30 Brussels (CET, UTC+1) -> 21:30 UTC; next morning 08:00 Brussels is 9.5h away
    const lateNight = new Date('2026-12-22T21:30:00.000Z');
    expect(willLivePushBeDeferredPastEnd(30, lateNight)).toBe(true);
    expect(willLivePushBeDeferredPastEnd(240, lateNight)).toBe(true);

    // 06:30 Brussels -> 05:30 UTC; next 08:00 is 1.5h away: 60m ends before 08:00, 120m ends after 08:00
    const earlyMorning = new Date('2026-12-23T05:30:00.000Z');
    expect(willLivePushBeDeferredPastEnd(60, earlyMorning)).toBe(true);
    expect(willLivePushBeDeferredPastEnd(120, earlyMorning)).toBe(false);

    // 14:00 Brussels -> 13:00 UTC: daytime, never deferred
    const daytime = new Date('2026-12-22T13:00:00.000Z');
    expect(willLivePushBeDeferredPastEnd(30, daytime)).toBe(false);
  });
});
