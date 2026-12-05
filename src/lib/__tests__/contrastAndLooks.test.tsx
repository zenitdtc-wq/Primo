import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  WCAG_AA_LARGE,
  WCAG_AA_NORMAL,
  computeOnAccent,
  contrastRatio,
  extractHexColors,
  isValidCustomAccent,
  resolveAccentText,
} from '@/lib/contrast';
import {
  ALL_LOOKS,
  PREMIUM_LOOKS,
  STANDARD_LOOKS,
  getLookBySlug,
  getLookGoogleFontsUrl,
  isLookAllowedForVenue,
  resolveBusinessTypeCtas,
  resolveEffectiveLookSlug,
  resolveLookCssVars,
} from '@/lib/looks';
import { LookProvider } from '@/components/looks/LookProvider';

describe('Phase 05 — WCAG contrast across all 18 Looks (looks.json regression guard)', () => {
  it('seeds all 18 Looks: 9 standard + 6 stoer/elegant + 3 rust', () => {
    expect(ALL_LOOKS).toHaveLength(18);
    expect(STANDARD_LOOKS).toHaveLength(9);
    expect(PREMIUM_LOOKS).toHaveLength(9);
    expect(PREMIUM_LOOKS.filter((l) => l.group === 'stoer')).toHaveLength(3);
    expect(PREMIUM_LOOKS.filter((l) => l.group === 'elegant')).toHaveLength(3);
    expect(PREMIUM_LOOKS.filter((l) => l.group === 'rust')).toHaveLength(3);
  });

  it('guarantees every Look --p-text (--p-fg) and --p-muted pass >= 4.5:1 on both --p-bg and --p-surface', () => {
    for (const look of ALL_LOOKS) {
      const { bg, surface, text, muted } = look.tokens;

      const textOnBg = contrastRatio(text, bg);
      const textOnSurface = contrastRatio(text, surface);
      const mutedOnBg = contrastRatio(muted, bg);
      const mutedOnSurface = contrastRatio(muted, surface);

      expect(textOnBg, `${look.slug}: --p-text (${text}) on --p-bg (${bg})`).toBeGreaterThanOrEqual(
        WCAG_AA_NORMAL,
      );
      expect(
        textOnSurface,
        `${look.slug}: --p-text (${text}) on --p-surface (${surface})`,
      ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
      expect(
        mutedOnBg,
        `${look.slug}: --p-muted (${muted}) on --p-bg (${bg})`,
      ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
      expect(
        mutedOnSurface,
        `${look.slug}: --p-muted (${muted}) on --p-surface (${surface})`,
      ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    }
  });

  it('guarantees every Look x accent option x --p-on-accent passes >= 4.5:1 (normal) and >= 3.0:1 (large)', () => {
    for (const look of ALL_LOOKS) {
      const candidates =
        look.accentOptions.length > 0 ? look.accentOptions : [look.tokens.accent];
      for (const accent of candidates) {
        const res = computeOnAccent(accent);
        expect(res.valid, `${look.slug} accent ${accent} must reach >= 4.5:1`).toBe(true);
        expect(res.ratio).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
        expect(res.ratio).toBeGreaterThanOrEqual(WCAG_AA_LARGE);

        // Also check defined --p-on-accent on premium looks against every accent stop
        if (look.premium) {
          const stops = extractHexColors(look.tokens.accent);
          for (const stop of stops) {
            expect(
              contrastRatio(look.tokens.onAccent, stop),
              `${look.slug}: --p-on-accent (${look.tokens.onAccent}) on stop ${stop}`,
            ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
          }
        }
      }
    }
  });

  it('never uses Werkplaats yellow (#F2B705) as text on a light surface (§14.3)', () => {
    const werkplaats = getLookBySlug('werkplaats');
    const resolved = resolveAccentText('#F2B705', werkplaats.tokens.surface, werkplaats.tokens.text);
    expect(resolved.usesFallback).toBe(true);
    expect(resolved.color).toBe(werkplaats.tokens.text);

    const vars = resolveLookCssVars(werkplaats);
    expect(vars['--p-accent']).toBe('#F2B705');
    expect(vars['--p-accent-text']).toBe('#1D1D1B');
    expect(vars['--p-on-accent']).toBe('#000000');
  });

  it('validates custom accent colors and computes exact on-accent polarity', () => {
    expect(isValidCustomAccent('#1F1A17')).toBe(true);
    expect(computeOnAccent('#1F1A17').color).toBe('#FFFFFF');
    expect(isValidCustomAccent('#F2B705')).toBe(true);
    expect(computeOnAccent('#F2B705').color).toBe('#000000');
    expect(isValidCustomAccent('not-a-color')).toBe(false);
  });
});

describe('Phase 05 — LookProvider, font loading & venue rules', () => {
  it('enforces sober (Sereen/Atelier only) and starter (Start in idea/practice) rules', () => {
    expect(isLookAllowedForVenue('sereen', { tone: 'sober' })).toBe(true);
    expect(isLookAllowedForVenue('atelier', { tone: 'sober' })).toBe(true);
    expect(isLookAllowedForVenue('bistro', { tone: 'sober' })).toBe(false);
    expect(isLookAllowedForVenue('rosso', { tone: 'sober' })).toBe(false);
    expect(resolveEffectiveLookSlug('rosso', { tone: 'sober' })).toBe('sereen');

    expect(isLookAllowedForVenue('start', { isStarter: true, starterPhase: 'idea' })).toBe(true);
    expect(isLookAllowedForVenue('salon', { isStarter: true, starterPhase: 'practice' })).toBe(false);
    expect(isLookAllowedForVenue('salon', { isStarter: true, starterPhase: 'active' })).toBe(true);
    expect(resolveEffectiveLookSlug('salon', { isStarter: true, starterPhase: 'idea' })).toBe('start');
  });

  it('loads only the active Look Google font families with display=swap', () => {
    const url = getLookGoogleFontsUrl(getLookBySlug('bistro'));
    expect(url).toContain('family=Fraunces');
    expect(url).toContain('family=Inter');
    expect(url).toContain('display=swap');
    expect(url).not.toContain('Cormorant');

    const { rerender } = render(
      <LookProvider lookSlug="bistro">
        <span>Hub</span>
      </LookProvider>,
    );
    const link1 = document.head.querySelector('link[data-primo-look-fonts="true"]');
    expect(link1?.getAttribute('href')).toContain('Fraunces');

    rerender(
      <LookProvider lookSlug="zen">
        <span>Hub</span>
      </LookProvider>,
    );
    const links = document.head.querySelectorAll('link[data-primo-look-fonts="true"]');
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute('href')).toContain('Shippori+Mincho');
    expect(links[0]?.getAttribute('href')).toContain('Zen+Kaku+Gothic+New');
  });

  it('sets --p-* variables, W20 lagune scheme header, and premium no-cartoon attributes on root', () => {
    const { rerender } = render(
      <LookProvider lookSlug="bistro" scheme="lagune">
        <span>Content</span>
      </LookProvider>,
    );
    const root = screen.getByTestId('hub-root');
    expect(root).toHaveAttribute('data-look', 'bistro');
    expect(root).toHaveAttribute('data-no-cartoon', 'false');
    expect(root.style.getPropertyValue('--p-header')).toBe('#00A6A6');

    rerender(
      <LookProvider lookSlug="couture" background="foto" edges="spin">
        <button data-edge-candidate="true" type="button">
          CTA
        </button>
      </LookProvider>,
    );
    expect(root).toHaveAttribute('data-look', 'couture');
    expect(root).toHaveAttribute('data-th', 'couture');
    expect(root).toHaveAttribute('data-no-cartoon', 'true');
    expect(root).toHaveAttribute('data-bg', 'foto');
    expect(root).toHaveAttribute('data-edge', 'spin');
    expect(root.querySelector('.primo-bglay .primo-bgph')).toBeTruthy();
    expect(root.querySelector('.primo-bglay .primo-veil')).toBeTruthy();
    expect(root.querySelectorAll('.edge-on')).toHaveLength(1);
  });

  it('resolves business-type CTAs cleanly per §14.3', () => {
    expect(resolveBusinessTypeCtas('horeca')).toEqual({
      primaryKey: 'cta.horecaReserve',
      secondaryKey: 'cta.horecaOrder',
    });
    expect(resolveBusinessTypeCtas('appointment')).toEqual({
      primaryKey: 'cta.appointmentBook',
      secondaryKey: 'cta.viewServices',
    });
    expect(resolveBusinessTypeCtas('horeca', { tone: 'sober' })).toEqual({
      primaryKey: 'cta.soberCall',
      secondaryKey: 'cta.soberTalk',
    });
    expect(resolveBusinessTypeCtas('appointment', { isStarter: true, starterPhase: 'idea' })).toEqual({
      primaryKey: 'cta.starterNotify',
      secondaryKey: 'starter.portfolio',
    });
  });
});
