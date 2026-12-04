import { describe, expect, it } from 'vitest';
import { MESSAGES } from '@/i18n/messages';

describe('i18n parity & placeholder checks (§15, §11.2.1)', () => {
  it('has identical key sets in nl-BE and en', () => {
    const nlKeys = Object.keys(MESSAGES['nl-BE']).sort();
    const enKeys = Object.keys(MESSAGES.en).sort();
    expect(nlKeys).toEqual(enKeys);
    expect(nlKeys.length).toBeGreaterThan(1700);
  });

  it('contains no uppercase technical placeholders like [NAME] in any locale', () => {
    const forbidden = /\[[A-Z_]{2,}\]/;
    for (const [locale, dict] of Object.entries(MESSAGES)) {
      for (const [key, val] of Object.entries(dict)) {
        expect(val, `${locale}:${key} contains forbidden placeholder`).not.toMatch(forbidden);
      }
    }
  });

  it('contains zero Turnhout references in landing namespace copy', () => {
    for (const [locale, dict] of Object.entries(MESSAGES)) {
      for (const [key, val] of Object.entries(dict)) {
        if (key.startsWith('landing.')) {
          expect(val, `${locale}:${key} must not contain Turnhout`).not.toMatch(/turnhout/i);
        }
      }
    }
  });
});
