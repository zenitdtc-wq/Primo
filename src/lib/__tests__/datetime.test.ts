import { describe, expect, it } from 'vitest';
import {
  brusselsLocalToIso,
  formatBrusselsTime,
  getBrusselsOffsetMinutes,
} from '@/lib/datetime';

describe('Europe/Brussels timezone & DST handling (§1.7)', () => {
  it('uses CET (UTC+1 = +60 min) in winter', () => {
    const winterIso = brusselsLocalToIso('2026-01-15', '19:30');
    expect(winterIso).toBe('2026-01-15T18:30:00.000Z');
    expect(getBrusselsOffsetMinutes(new Date(winterIso))).toBe(60);
    expect(formatBrusselsTime(winterIso, 'nl-BE')).toBe('19:30');
  });

  it('uses CEST (UTC+2 = +120 min) in summer', () => {
    const summerIso = brusselsLocalToIso('2026-07-15', '19:30');
    expect(summerIso).toBe('2026-07-15T17:30:00.000Z');
    expect(getBrusselsOffsetMinutes(new Date(summerIso))).toBe(120);
    expect(formatBrusselsTime(summerIso, 'nl-BE')).toBe('19:30');
  });

  it('handles spring-forward DST transition accurately (29 Mar 2026)', () => {
    // 29 Mar 2026: clocks jump 02:00 CET -> 03:00 CEST.
    const beforeJump = brusselsLocalToIso('2026-03-29', '01:30');
    const afterJump = brusselsLocalToIso('2026-03-29', '03:30');
    expect(beforeJump).toBe('2026-03-29T00:30:00.000Z');
    expect(afterJump).toBe('2026-03-29T01:30:00.000Z');
    expect(formatBrusselsTime(beforeJump, 'nl-BE')).toBe('01:30');
    expect(formatBrusselsTime(afterJump, 'nl-BE')).toBe('03:30');
  });

  it('handles fall-back DST transition accurately (25 Oct 2026)', () => {
    // 25 Oct 2026: clocks fall back 03:00 CEST -> 02:00 CET.
    const beforeEnd = brusselsLocalToIso('2026-10-25', '01:30');
    const afterEnd = brusselsLocalToIso('2026-10-25', '04:00');
    expect(beforeEnd).toBe('2026-10-24T23:30:00.000Z');
    expect(afterEnd).toBe('2026-10-25T03:00:00.000Z');
    expect(formatBrusselsTime(afterEnd, 'nl-BE')).toBe('04:00');
  });
});
