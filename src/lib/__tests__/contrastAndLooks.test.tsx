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
  DEFAULT_LOOK_SLUG,
  DEMO_LOOKS,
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

describe('Phase 05 + P07a — WCAG contrast across all 19 Looks (10 demo + 9 classic)', () => {
  it('seeds all 19 Looks: 1 speels (Cartoon) + 9 demo (stoer/elegant/rust) + 9 classic standard', () => {
    expect(ALL_LOOKS).toHaveLength(19);
    expect(DEMO_LOOKS).toHaveLength(10);
    expect(DEMO_LOOKS.map((l) => l.slug)).toEqual([
      'cartoon',
      'strak',
      'rosso',
      'werf',
      'couture',
      'rosenoir',
      'champagne',
      'zen',
      'wabi',
      'matcha',
    ]);
    expect(STANDARD_LOOKS).toHaveLength(9);
    expect(PREMIUM_LOOKS).toHaveLength(9);
    expect(PREMIUM_LOOKS.filter((l) => l.group === 'stoer')).toHaveLength(3);
    expect(PREMIUM_LOOKS.filter((l) => l.group === 'elegant')).toHaveLength(3);
    expect(PREMIUM_LOOKS.filter((l) => l.group === 'rust')).toHaveLength(3);
    expect(DEFAULT_LOOK_SLUG).toBe('cartoon');
    expect(getLookBySlug(null).slug).toBe('cartoon');
    expect(resolveEffectiveLookSlug(null)).toBe('cartoon');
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

      // P08: Studio Look group headings & "Standaard" / "Klassieke Looks" summary on --p-surface-2
      const textOnSurface2 = contrastRatio(text, look.tokens.surface2);
      expect(
        textOnSurface2,
        `${look.slug}: --p-text (${text}) on --p-surface-2 (${look.tokens.surface2})`,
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

  it('P07a: renders Cartoon default shards backdrop, demo edge/texture tokens, calm glare timings, and isolates .primo-game-surface', () => {
    const { rerender } = render(
      <LookProvider lookSlug="cartoon" scheme="mango">
        <button data-glare-target="true" type="button">
          CTA
        </button>
      </LookProvider>,
    );
    const root = screen.getByTestId('hub-root');
    expect(root).toHaveAttribute('data-look', 'cartoon');
    expect(root).not.toHaveAttribute('data-th');
    expect(root).not.toHaveAttribute('data-glare');
    expect(root.querySelector('.primo-cartoon-bg')).toBeTruthy();
    expect(root.style.getPropertyValue('--p-header')).toBe('#FFB627');

    // Sync demo edge & texture tokens on Zen & Wabi
    const zenVars = resolveLookCssVars(getLookBySlug('zen'));
    expect(zenVars['--p-edge-color']).toBe('#a8402e');
    expect(zenVars['--p-texture-size']).toBe('7px 7px, 11px 11px');
    const wabiVars = resolveLookCssVars(getLookBySlug('wabi'));
    expect(wabiVars['--p-edge-color']).toBe('#d08c5c');
    expect(wabiVars['--p-texture-size']).toBe('auto, auto');

    // Strict Look calm glare sets staggered --p-glare-delay and skips .primo-game-surface
    rerender(
      <LookProvider lookSlug="rosenoir" glare="calm" edges="pulse">
        <button data-testid="btn-a" data-glare-target="true" data-edge-candidate="true" type="button">
          A
        </button>
        <button data-testid="btn-b" data-glare-target="true" type="button">
          B
        </button>
        <div className="primo-game-surface">
          <button
            data-testid="game-btn"
            data-glare-target="true"
            data-edge-candidate="true"
            type="button"
          >
            Play
          </button>
        </div>
      </LookProvider>,
    );

    expect(root).toHaveAttribute('data-th', 'rosenoir');
    expect(root).toHaveAttribute('data-glare', 'calm');
    expect(root).toHaveAttribute('data-edge', 'pulse');
    expect(screen.getByTestId('btn-a').style.getPropertyValue('--p-glare-delay')).toBe('0.0s');
    expect(screen.getByTestId('btn-b').style.getPropertyValue('--p-glare-delay')).toBe('1.3s');
    expect(screen.getByTestId('btn-b').style.getPropertyValue('--p-glare-duration')).toBe('9s');
    expect(screen.getByTestId('game-btn').style.getPropertyValue('--p-glare-delay')).toBe('');
    expect(screen.getByTestId('game-btn')).not.toHaveClass('edge-on');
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

  it('P07c Deel B: enforces AA contrast on mix surfaces/picks and renders sector motifs ONLY in Cartoon when enabled', () => {
    const cartoon = getLookBySlug('cartoon');
    for (const scheme of ['mango', 'framboos', 'lagune', 'elektrisch', 'pruim', 'limoen', 'zonsondergang', 'rustig']) {
      const vars = resolveLookCssVars(cartoon, { scheme });
      expect(contrastRatio(vars['--p-card-surface']!, '#10142A')).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(vars['--p-input-surface']!, '#10142A')).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(vars['--p-pick-bg']!, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    }

    // Cartoon with broodjeszaak + motifs ON
    const { rerender } = render(
      <LookProvider
        lookSlug="cartoon"
        scheme="mango"
        categorySlug="broodjeszaak"
        motifsEnabled
        loadFonts={false}
      >
        <span>ok</span>
      </LookProvider>,
    );
    const root = screen.getByTestId('hub-root');
    expect(root).toHaveAttribute('data-motifs', 'broodjeszaak');
    expect(root.querySelector('.primo-cartoon-motifs')).toBeTruthy();

    // Motifs toggled OFF in Studio
    rerender(
      <LookProvider
        lookSlug="cartoon"
        scheme="mango"
        categorySlug="broodjeszaak"
        motifsEnabled={false}
        loadFonts={false}
      >
        <span>ok</span>
      </LookProvider>,
    );
    expect(root).toHaveAttribute('data-motifs', 'off');
    expect(root.querySelector('.primo-cartoon-motifs')).toBeNull();

    // Serious Look (Rose Noir) NEVER shows Cartoon motifs and exposes matglas + shard tokens
    rerender(
      <LookProvider
        lookSlug="rosenoir"
        categorySlug="bar-cocktailbar"
        motifsEnabled
        background="foto"
        loadFonts={false}
      >
        <span>ok</span>
      </LookProvider>,
    );
    expect(root).toHaveAttribute('data-motifs', 'off');
    expect(root).toHaveAttribute('data-bg', 'foto');
    expect(root.querySelector('.primo-cartoon-motifs')).toBeNull();
    expect(root.style.getPropertyValue('--p-shard-1')).toBe('#7A2844');
    expect(root.style.getPropertyValue('--p-glass-bg')).toContain('color-mix');
  });
});
