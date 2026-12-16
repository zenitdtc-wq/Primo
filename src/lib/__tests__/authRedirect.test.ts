import { describe, expect, it } from 'vitest';
import {
  ALLOWED_REDIRECT_ORIGINS,
  resolveConfirmTargetPath,
  sanitizeNextPath,
} from '@/lib/authRedirect';

describe('sanitizeNextPath (§3.8 same-origin redirect guard)', () => {
  it('allows relative app paths with query and hash', () => {
    expect(sanitizeNextPath('/')).toBe('/');
    expect(sanitizeNextPath('/me')).toBe('/me');
    expect(sanitizeNextPath('/v/cafe-de-linde?invite=abc#book')).toBe('/v/cafe-de-linde?invite=abc#book');
    expect(sanitizeNextPath('/studio/cafe-de-linde')).toBe('/studio/cafe-de-linde');
  });

  it('respects custom fallback when input is missing or blank', () => {
    expect(sanitizeNextPath(null, '/')).toBe('/');
    expect(sanitizeNextPath(undefined, '/')).toBe('/');
    expect(sanitizeNextPath('', '/')).toBe('/');
    expect(sanitizeNextPath('   ', '/')).toBe('/');
  });

  it('blocks external URLs, protocol-relative URLs, backslashes, non-slash paths, schemes, and control chars', () => {
    expect(sanitizeNextPath('https://evil.example/phish', '/')).toBe('/');
    expect(sanitizeNextPath('http://primoapp.org/me', '/')).toBe('/');
    expect(sanitizeNextPath('//evil.example/phish', '/')).toBe('/');
    expect(sanitizeNextPath('///evil.example/phish', '/')).toBe('/');
    expect(sanitizeNextPath('/\\evil.example', '/')).toBe('/');
    expect(sanitizeNextPath('me', '/')).toBe('/');
    expect(sanitizeNextPath('javascript:alert(1)', '/')).toBe('/');
    expect(sanitizeNextPath('data:text/html,<script>alert(1)</script>', '/')).toBe('/');
    expect(sanitizeNextPath('/me\r\nSet-Cookie: a=b', '/')).toBe('/');
    expect(sanitizeNextPath('/\t/evil.example', '/')).toBe('/');
    expect(sanitizeNextPath(null)).toBe('/me');
  });
});

describe('resolveConfirmTargetPath (P03b next + redirect_to allowlist)', () => {
  it('contains exactly the 4 fixed allowed origins', () => {
    expect([...ALLOWED_REDIRECT_ORIGINS]).toEqual([
      'https://primoapp.org',
      'https://www.primoapp.org',
      'https://primo.zenit-dtc.workers.dev',
      'http://localhost:5173',
    ]);
  });

  it('returns null when neither next nor redirect_to is provided (triggers normal post-login redirect)', () => {
    expect(resolveConfirmTargetPath(null, null)).toBeNull();
    expect(resolveConfirmTargetPath('', '')).toBeNull();
    expect(resolveConfirmTargetPath('  ', '  ')).toBeNull();
  });

  it('validates direct next parameter and falls back to / when unsafe', () => {
    expect(resolveConfirmTargetPath('/v/cafe-de-linde', null)).toBe('/v/cafe-de-linde');
    expect(resolveConfirmTargetPath('//evil.example', null)).toBe('/');
    expect(resolveConfirmTargetPath('https://evil.example/phish', null)).toBe('/');
  });

  it('extracts next or path from redirect_to for every allowed origin', () => {
    expect(
      resolveConfirmTargetPath(
        null,
        'https://primoapp.org/auth/callback?next=%2Fv%2Fcafe-de-linde',
      ),
    ).toBe('/v/cafe-de-linde');

    expect(
      resolveConfirmTargetPath(null, 'https://www.primoapp.org/studio/cafe-de-linde'),
    ).toBe('/studio/cafe-de-linde');

    expect(
      resolveConfirmTargetPath(null, 'https://primo.zenit-dtc.workers.dev/me?tab=cards#top'),
    ).toBe('/me?tab=cards#top');

    expect(
      resolveConfirmTargetPath(null, 'http://localhost:5173/auth/callback?next=%2Fme'),
    ).toBe('/me');
  });

  it('returns null for allowed-origin /auth/callback or /auth/confirm without a next param', () => {
    expect(resolveConfirmTargetPath(null, 'https://primoapp.org/auth/callback')).toBeNull();
    expect(resolveConfirmTargetPath(null, 'http://localhost:5173/auth/callback')).toBeNull();
    expect(resolveConfirmTargetPath(null, 'https://primoapp.org/auth/confirm')).toBeNull();
  });

  it('falls back to / when redirect_to has a disallowed origin, invalid URL, or unsafe nested next', () => {
    expect(
      resolveConfirmTargetPath(null, 'https://evil.example/auth/callback?next=%2Fme'),
    ).toBe('/');
    expect(resolveConfirmTargetPath(null, 'http://primoapp.org/me')).toBe('/');
    expect(resolveConfirmTargetPath(null, 'https://primoapp.org.evil.example/me')).toBe('/');
    expect(resolveConfirmTargetPath(null, 'http://127.0.0.1:5173/me')).toBe('/');
    expect(
      resolveConfirmTargetPath(null, 'https://primoapp.org/auth/callback?next=//evil.example'),
    ).toBe('/');
    expect(resolveConfirmTargetPath(null, 'not-a-valid-url')).toBe('/');
    expect(resolveConfirmTargetPath(null, 'https://primoapp.org/me\r\n')).toBe('/');
  });

  it('prefers direct next over redirect_to when both are present', () => {
    expect(
      resolveConfirmTargetPath('/me', 'https://primoapp.org/v/cafe-de-linde'),
    ).toBe('/me');
  });
});
