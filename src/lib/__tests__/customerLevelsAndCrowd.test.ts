import { describe, expect, it } from 'vitest';
import { MESSAGES } from '@/i18n/messages';
import {
  computeTotalStamps,
  extractFirstName,
  resolveCrowdBubbleKeys,
  resolveCrowdSector,
  resolveCustomerLevel,
  type CrowdTextSector,
} from '@/lib/customerLevelsAndCrowd';
import type { CrowdLevel } from '@/logic/surfaces';

describe('P07f — customer levels & crowd-meter text resolution', () => {
  it('computes lifetime total stamps from current card and redeemed cards', () => {
    expect(computeTotalStamps(0, 0, 10)).toBe(0);
    expect(computeTotalStamps(4, 0, 10)).toBe(4);
    expect(computeTotalStamps(5, 1, 10)).toBe(15);
    expect(computeTotalStamps(2, 4, 10)).toBe(42);
    expect(computeTotalStamps(-3, -1, 10)).toBe(0);
  });

  it('resolves customer level boundaries accurately (5 / 15 / 40)', () => {
    const l0 = resolveCustomerLevel(0);
    expect(l0.level).toBe('nieuwkomer');
    expect(l0.tierIndex).toBe(0);
    expect(l0.nextLevel).toBe('vaste_klant');
    expect(l0.stampsToNext).toBe(5);
    expect(l0.messageKey).toBe('levels.msg.nieuwkomer');

    const l4 = resolveCustomerLevel(4);
    expect(l4.level).toBe('nieuwkomer');
    expect(l4.stampsToNext).toBe(1);

    const l5 = resolveCustomerLevel(5);
    expect(l5.level).toBe('vaste_klant');
    expect(l5.tierIndex).toBe(1);
    expect(l5.nextLevel).toBe('stamgast');
    expect(l5.stampsToNext).toBe(10);

    const l14 = resolveCustomerLevel(14);
    expect(l14.level).toBe('vaste_klant');
    expect(l14.stampsToNext).toBe(1);

    const l15 = resolveCustomerLevel(15);
    expect(l15.level).toBe('stamgast');
    expect(l15.tierIndex).toBe(2);
    expect(l15.nextLevel).toBe('huisvriend');
    expect(l15.stampsToNext).toBe(25);
    expect(l15.messageKey).toBe('levels.msg.stamgast');

    const l39 = resolveCustomerLevel(39);
    expect(l39.level).toBe('stamgast');
    expect(l39.stampsToNext).toBe(1);

    const l40 = resolveCustomerLevel(40);
    expect(l40.level).toBe('huisvriend');
    expect(l40.tierIndex).toBe(3);
    expect(l40.nextLevel).toBeNull();
    expect(l40.stampsToNext).toBe(0);
    expect(l40.tierProgress).toBe(1);
  });

  it('returns neutral sober message keys for sober venues', () => {
    const sober = resolveCustomerLevel(20, 'sober');
    expect(sober.level).toBe('stamgast');
    expect(sober.messageKey).toBe('levels.soberMsg.stamgast');
  });

  it('maps business types, category slugs, and sober tone to crowd text sectors', () => {
    expect(resolveCrowdSector('horeca', 'cafe', 'normal')).toBe('horeca');
    expect(resolveCrowdSector('appointment', 'kapper', 'normal')).toBe('kapper');
    expect(resolveCrowdSector('appointment', 'barbier', 'normal')).toBe('kapper');
    expect(resolveCrowdSector('shop', 'bakker', 'normal')).toBe('bakker');
    expect(resolveCrowdSector('horeca', 'broodjeszaak', 'normal')).toBe('bakker');
    expect(resolveCrowdSector('shop', 'kledingwinkel', 'normal')).toBe('winkel');
    expect(resolveCrowdSector('horeca', 'cafe', 'sober')).toBe('sober');
    expect(resolveCrowdSector('appointment', 'apotheek', 'sober')).toBe('sober');
  });

  it('has complete nl-BE and en translations for every level and every crowd sector/level bubble', () => {
    const sectors: CrowdTextSector[] = ['horeca', 'kapper', 'bakker', 'winkel', 'sober'];
    const levels: CrowdLevel[] = [0, 1, 2, 3];

    for (const sector of sectors) {
      for (const lvl of levels) {
        const [k0, k1] = resolveCrowdBubbleKeys(lvl, sector);
        expect(MESSAGES['nl-BE'][k0]).toBeTruthy();
        expect(MESSAGES['nl-BE'][k1]).toBeTruthy();
        expect(MESSAGES['en'][k0]).toBeTruthy();
        expect(MESSAGES['en'][k1]).toBeTruthy();
        expect(MESSAGES['nl-BE'][k0]).not.toBe(MESSAGES['nl-BE'][k1]);
        expect(MESSAGES['en'][k0]).not.toBe(MESSAGES['en'][k1]);
      }
    }

    // Exact P07f texts and honest "stempels" wording
    expect(MESSAGES['nl-BE']['levels.msg.stamgast']).toBe(
      'Jij bent al bijna deel van het meubilair.',
    );
    expect(MESSAGES['nl-BE']['levels.stampsToNext']).toContain('stempels');
    expect(MESSAGES['nl-BE']['levels.stampsToNext']).not.toContain('bezoeken');
    expect(MESSAGES['nl-BE']['crowdTexts.horeca.0.0']).toBe('Drie man en een paardenkop');
    expect(MESSAGES['nl-BE']['crowdTexts.horeca.0.1']).toBe('Er is hier geen kat');
  });

  it('extracts first name cleanly', () => {
    expect(extractFirstName('Lotte Peeters')).toBe('Lotte');
    expect(extractFirstName('  ')).toBe('');
    expect(extractFirstName(null)).toBe('');
  });
});
