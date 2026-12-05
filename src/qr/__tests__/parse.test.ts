import { describe, expect, it } from 'vitest';
import { parsePrimoQr } from '@/qr/parse';

describe('Phase 03b — src/qr/parse.ts', () => {
  it('parses valid primoapp.org/c|m|q|v URLs with query parameters', () => {
    expect(parsePrimoQr('https://primoapp.org/c/ab12CD34ef56GH78')).toEqual({
      ok: true,
      kind: 'order',
      value: 'ab12CD34ef56GH78',
    });

    expect(parsePrimoQr('https://www.primoapp.org/m/9f8e7d6c5b4a3210')).toEqual({
      ok: true,
      kind: 'member',
      value: '9f8e7d6c5b4a3210',
    });

    expect(parsePrimoQr('https://primoapp.org/q/7K4Q2M?via=raam&i=AB23C')).toEqual({
      ok: true,
      kind: 'venue',
      value: '7K4Q2M',
      via: 'raam',
      invite: 'AB23C',
    });

    expect(parsePrimoQr('primoapp.org/q/PR7K4Q2M?via=toog')).toEqual({
      ok: true,
      kind: 'venue',
      value: '7K4Q2M',
      via: 'toog',
    });

    expect(parsePrimoQr('https://primoapp.org/v/cafe-de-linde?via=flyer')).toEqual({
      ok: true,
      kind: 'venue',
      venue: 'cafe-de-linde',
      value: 'cafe-de-linde',
      via: 'flyer',
    });
  });

  it('parses typed short codes: 4 digits (order), 4 Crockford (member), PR 6-char (venue)', () => {
    expect(parsePrimoQr('4829')).toEqual({
      ok: true,
      kind: 'order',
      value: '4829',
    });

    // When flow prefers member, 4 digits can still route to member
    expect(parsePrimoQr('4829', { preferKind: 'member' })).toEqual({
      ok: true,
      kind: 'member',
      value: '4829',
    });

    expect(parsePrimoQr('7k4q')).toEqual({
      ok: true,
      kind: 'member',
      value: '7K4Q',
    });

    expect(parsePrimoQr('PR 7K4Q 2M')).toEqual({
      ok: true,
      kind: 'venue',
      value: '7K4Q2M',
    });

    expect(parsePrimoQr('7k4q-2m')).toEqual({
      ok: true,
      kind: 'venue',
      value: '7K4Q2M',
    });
  });

  it('rejects foreign URLs, unsafe schemes, unknown Primo paths, and invalid strings', () => {
    const invalidInputs = [
      '',
      '   ',
      'https://evil.example/q/7K4Q2M',
      'https://primoapp.org.evil.com/m/abcd1234',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'https://primoapp.org/admin',
      'https://primoapp.org/q/INVALID0O1I', // contains forbidden look-alikes 0, O, 1, I
      'https://primoapp.org/',
      'hello world',
      '123',
    ];

    for (const input of invalidInputs) {
      expect(parsePrimoQr(input), `expected notPrimo for ${JSON.stringify(input)}`).toEqual({
        ok: false,
        errorKey: 'qr.scan.notPrimo',
      });
    }
  });

  it('enforces venue checks: otherVenue vs staff scanning own Primo-code (tableForCustomer)', () => {
    // Staff scans their own venue Primo-code -> tableForCustomer
    expect(
      parsePrimoQr('https://primoapp.org/q/7K4Q2M?via=toog', {
        side: 'staff',
        expectedVenueCode: '7K4Q2M',
      }),
    ).toEqual({
      ok: false,
      errorKey: 'qr.scan.tableForCustomer',
    });

    // Staff scans another venue's Primo-code -> otherVenue
    expect(
      parsePrimoQr('https://primoapp.org/q/9M8N7P', {
        side: 'staff',
        expectedVenueCode: '7K4Q2M',
      }),
    ).toEqual({
      ok: false,
      errorKey: 'qr.scan.otherVenue',
    });

    // URL tagged with another venue slug -> otherVenue
    expect(
      parsePrimoQr('https://primoapp.org/m/abcd1234efgh5678?venue=other-bar', {
        side: 'staff',
        expectedVenueSlug: 'cafe-de-linde',
      }),
    ).toEqual({
      ok: false,
      errorKey: 'qr.scan.otherVenue',
    });

    // Customer scanning any valid Primo-code succeeds
    expect(
      parsePrimoQr('https://primoapp.org/q/7K4Q2M?via=raam', {
        side: 'customer',
      }),
    ).toEqual({
      ok: true,
      kind: 'venue',
      value: '7K4Q2M',
      via: 'raam',
    });
  });
});
