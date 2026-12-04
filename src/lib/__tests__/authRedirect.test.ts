import { describe, expect, it } from 'vitest';
import { sanitizeNextPath } from '@/lib/authRedirect';

describe('sanitizeNextPath (§3.8 same-origin redirect guard)', () => {
  it('allows relative app paths with query and hash', () => {
    expect(sanitizeNextPath('/v/cafe-de-linde?invite=abc#book')).toBe('/v/cafe-de-linde?invite=abc#book');
    expect(sanitizeNextPath('/studio/cafe-de-linde')).toBe('/studio/cafe-de-linde');
  });

  it('blocks external URLs, protocol-relative URLs, and javascript schemes', () => {
    expect(sanitizeNextPath('https://evil.example/phish')).toBe('/me');
    expect(sanitizeNextPath('//evil.example/phish')).toBe('/me');
    expect(sanitizeNextPath('/\\evil.example')).toBe('/me');
    expect(sanitizeNextPath('javascript:alert(1)')).toBe('/me');
    expect(sanitizeNextPath(null)).toBe('/me');
  });
});
