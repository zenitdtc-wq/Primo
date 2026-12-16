import { describe, expect, it } from 'vitest';
import { formatKbo, formatKboWithBe, isValidKbo } from '@/lib/kbo';

describe('Belgian KBO validation (§7.8 & P13)', () => {
  it('accepts valid 10-digit KBO numbers with mod-97 check (with or without BE prefix)', () => {
    expect(isValidKbo('1038.239.894')).toBe(true);
    expect(isValidKbo('BE 1038.239.894')).toBe(true);
    expect(isValidKbo('BE1038.239.894')).toBe(true);
    expect(isValidKbo('be0403.199.702')).toBe(true);
    expect(isValidKbo('0403.199.702')).toBe(true);
    expect(isValidKbo('0403199702')).toBe(true);
    // Mod-97 remainder 0 edge case: 97 - (0 % 97) = 97
    expect(isValidKbo('BE0000.000.097')).toBe(true);
  });

  it('rejects invalid check digits, wrong prefix, or wrong length', () => {
    expect(isValidKbo('1038.239.895')).toBe(false);
    expect(isValidKbo('BE0403.199.703')).toBe(false);
    expect(isValidKbo('2038.239.894')).toBe(false);
    expect(isValidKbo('BE2038.239.894')).toBe(false);
    expect(isValidKbo('12345')).toBe(false);
    expect(isValidKbo('NL0403.199.702')).toBe(false);
    expect(isValidKbo('')).toBe(false);
  });

  it('formats normalized KBO as 0xxx.xxx.xxx and BE0xxx.xxx.xxx', () => {
    expect(formatKbo('BE 1038239894')).toBe('1038.239.894');
    expect(formatKbo('0403199702')).toBe('0403.199.702');
    expect(formatKboWithBe('0403199702')).toBe('BE0403.199.702');
    expect(formatKboWithBe('BE 1038.239.894')).toBe('BE1038.239.894');
  });
});
