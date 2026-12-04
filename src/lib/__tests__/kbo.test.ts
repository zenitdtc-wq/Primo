import { describe, expect, it } from 'vitest';
import { formatKbo, isValidKbo } from '@/lib/kbo';

describe('Belgian KBO validation (§7.8)', () => {
  it('accepts valid 10-digit KBO numbers with mod-97 check', () => {
    expect(isValidKbo('1038.239.894')).toBe(true);
    expect(isValidKbo('BE 1038.239.894')).toBe(true);
    expect(isValidKbo('0403.199.702')).toBe(true);
    expect(isValidKbo('0403199702')).toBe(true);
  });

  it('rejects invalid check digits, wrong prefix, or wrong length', () => {
    expect(isValidKbo('1038.239.895')).toBe(false);
    expect(isValidKbo('2038.239.894')).toBe(false);
    expect(isValidKbo('12345')).toBe(false);
    expect(isValidKbo('')).toBe(false);
  });

  it('formats normalized KBO as 0xxx.xxx.xxx', () => {
    expect(formatKbo('BE 1038239894')).toBe('1038.239.894');
    expect(formatKbo('0403199702')).toBe('0403.199.702');
  });
});
