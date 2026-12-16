import { test, expect } from '@playwright/test';

const TARGET = process.env.TARGET || 'demo';

/**
 * Phase 05 (Step 0 + A + B) — Real app Look verification (TH2, TH4) & 390x844 phone screenshots.
 * Runs when TARGET=app with PRIMO_URL set (e.g. local Vite dev/preview server or staging).
 */
const PREMIUM_AND_RUST_LOOKS = [
  'strak',
  'rosso',
  'werf',
  'couture',
  'rosenoir',
  'champagne',
  'zen',
  'wabi',
  'matcha',
] as const;

test.describe('Phase 05 — Looks on real Primo app (Step 0 + A + B)', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const venueSlug = process.env.PRIMO_VENUE || 'cafe-de-linde';
  const shotsDir = process.env.LOOK_SHOTS_DIR || '';

  test('P07a · Cartoon Look renders shards backdrop, thick marine borders & offset shadows with zero page errors', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
    });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await page.goto(`/v/${venueSlug}?look=cartoon`, { waitUntil: 'networkidle' });
    const root = page.getByTestId('hub-root');
    await expect(root).toHaveAttribute('data-look', 'cartoon');
    await expect(root).not.toHaveAttribute('data-th', /.+/);
    await expect(root.locator('.primo-cartoon-bg')).toHaveCount(1);

    const cardCheck = await page.getByTestId('hub-quick-actions').evaluate((el) => {
      const cs = getComputedStyle(el);
      return { borderWidth: cs.borderTopWidth, shadow: cs.boxShadow, backdrop: cs.backdropFilter };
    });
    expect(parseFloat(cardCheck.borderWidth)).toBeGreaterThanOrEqual(2);
    expect(cardCheck.shadow).not.toBe('none');
    expect(cardCheck.backdrop).toBe('none');

    if (shotsDir) {
      await page.screenshot({
        path: `${shotsDir}/app-look-cartoon.png`,
        fullPage: false,
      });
    }

    expect(errors).toEqual([]);
    await ctx.close();
  });

  test('TH2 + TH4 (app) · All 9 premium & Rust Looks render with zero cartoon strokes/shadows, no per-card backdrop-filter, and zero page errors', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
    });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    for (const look of PREMIUM_AND_RUST_LOOKS) {
      await page.goto(`/v/${venueSlug}?look=${look}`, { waitUntil: 'networkidle' });
      const root = page.getByTestId('hub-root');
      await expect(root).toHaveAttribute('data-look', look);
      await expect(root).toHaveAttribute('data-th', look);
      await expect(root).toHaveAttribute('data-no-cartoon', 'true');

      const coverHeight = await page
        .getByTestId('hub-cover')
        .evaluate((el) => el.getBoundingClientRect().height);
      expect(coverHeight).toBeGreaterThanOrEqual(100);

      const ctaCheck = await page.getByTestId('hub-cta-primary').evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          stroke: (cs as unknown as { webkitTextStrokeWidth?: string }).webkitTextStrokeWidth ?? '0px',
          shadow: cs.boxShadow,
          font: cs.fontFamily,
        };
      });
      expect(ctaCheck.stroke).toBe('0px');
      expect(ctaCheck.shadow).toBe('none');
      expect(ctaCheck.font).not.toMatch(/Luckiest Guy|Lilita One/i);

      // P07c #7 matglas experiment: blurred mode uses matglas backdrop-filter; solid mode uses none
      const bgMode = await root.getAttribute('data-bg');
      const cardBackdrop = await page.getByTestId('hub-quick-actions').evaluate((el) => {
        return getComputedStyle(el).backdropFilter;
      });
      if (bgMode === 'foto') {
        expect(cardBackdrop).toContain('blur(');
      } else {
        expect(cardBackdrop).toBe('none');
      }

      // Rust Looks (zen, wabi, matcha) carry soft 3D shadow on cards
      if (look === 'zen' || look === 'wabi' || look === 'matcha') {
        const cardShadow = await page.getByTestId('hub-quick-actions').evaluate((el) => {
          return getComputedStyle(el).boxShadow;
        });
        expect(cardShadow).not.toBe('none');
      }

      if (shotsDir) {
        await page.screenshot({
          path: `${shotsDir}/app-look-${look}.png`,
          fullPage: false,
        });
      }
    }

    expect(errors).toEqual([]);
    await ctx.close();
  });

  test('Step C · All 9 standard Looks match design/looks/reference/<Look>.html tokens, radii, alignment & rules', async ({
    browser,
  }) => {
    const expected: Record<
      string,
      { bg: string; radius: string; align: string; headingFont: string; showPrimeur: boolean }
    > = {
      bistro: { bg: 'rgb(31, 26, 23)', radius: '14px', align: 'left', headingFont: 'Fraunces', showPrimeur: true },
      markt: { bg: 'rgb(251, 246, 238)', radius: '10px', align: 'left', headingFont: 'DM Serif Display', showPrimeur: true },
      salon: { bg: 'rgb(247, 238, 234)', radius: '999px', align: 'center', headingFont: 'Cormorant Garamond', showPrimeur: true },
      werkplaats: { bg: 'rgb(241, 240, 236)', radius: '4px', align: 'left', headingFont: 'Archivo', showPrimeur: true },
      garage: { bg: 'rgb(15, 18, 22)', radius: '8px', align: 'left', headingFont: 'Space Grotesk', showPrimeur: true },
      atelier: { bg: 'rgb(243, 240, 232)', radius: '2px', align: 'center', headingFont: 'Playfair Display', showPrimeur: true },
      ceremonie: { bg: 'rgb(250, 247, 242)', radius: '0px', align: 'center', headingFont: 'Cormorant', showPrimeur: true },
      sereen: { bg: 'rgb(238, 240, 242)', radius: '6px', align: 'center', headingFont: 'Lora', showPrimeur: false },
      start: { bg: 'rgb(255, 255, 255)', radius: '16px', align: 'left', headingFont: 'Bricolage Grotesque', showPrimeur: true },
    };

    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
    });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    for (const [slug, spec] of Object.entries(expected)) {
      await page.goto(`/v/sample-${slug}`, { waitUntil: 'networkidle' });
      const root = page.getByTestId('hub-root');
      await expect(root).toHaveAttribute('data-look', slug);
      await expect(root).toHaveAttribute('data-align', spec.align);

      const bg = await root.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(bg, `${slug} backgroundColor`).toBe(spec.bg);

      const ctaRadius = await page
        .getByTestId('hub-cta-primary')
        .evaluate((el) => getComputedStyle(el).borderRadius);
      expect(ctaRadius, `${slug} primary CTA radius`).toBe(spec.radius);

      const h1Font = await page
        .getByTestId('hub-name')
        .evaluate((el) => getComputedStyle(el).fontFamily);
      expect(h1Font, `${slug} heading font`).toContain(spec.headingFont);

      const coverH = await page
        .getByTestId('hub-cover')
        .evaluate((el) => Math.round(el.getBoundingClientRect().height));
      expect(coverH, `${slug} mobile cover height`).toBe(104);

      if (spec.showPrimeur) {
        await expect(page.getByTestId('hub-primeur-card')).toBeVisible();
      } else {
        await expect(page.getByTestId('hub-primeur-card')).toHaveCount(0);
      }

      if (slug === 'werkplaats') {
        const kickerColor = await page
          .locator('[data-testid="hub-primeur-card"] .primo-hub-kicker')
          .evaluate((el) => getComputedStyle(el).color);
        expect(kickerColor, 'Werkplaats yellow must never be text on white').toBe('rgb(29, 29, 27)');
      }

      if (slug === 'start') {
        await expect(page.getByTestId('hub-starter-badge')).toContainText('Nog niet gestart');
      }

      if (shotsDir) {
        await page.screenshot({ path: `${shotsDir}/ref-look-${slug}.png`, fullPage: false });
      }
    }

    // Desktop check: centred max-width 480px, cover 160px (§14.3)
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/v/sample-bistro', { waitUntil: 'networkidle' });
    const desktopMetrics = await page.evaluate(() => {
      const col = document.querySelector('.primo-hub-column')!.getBoundingClientRect();
      const cov = document.querySelector('[data-testid="hub-cover"]')!.getBoundingClientRect();
      return { colWidth: Math.round(col.width), coverHeight: Math.round(cov.height) };
    });
    expect(desktopMetrics.colWidth).toBeLessThanOrEqual(482);
    expect(desktopMetrics.coverHeight).toBe(160);

    expect(errors).toEqual([]);
    await ctx.close();
  });

  test('Step E · Category phone previews render on /sectoren/:slug with zero overflow at 320px width', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
    });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    for (const sector of ['bakker', 'elektricien', 'nagelstudio'] as const) {
      await page.goto(`/sectoren/${sector}`, { waitUntil: 'networkidle' });
      const frame = page.getByTestId('sector-phone-preview');
      await expect(frame).toBeVisible();
      await expect(frame).not.toContainText(/\[NAAM|\[Naam/);
      if (shotsDir) {
        await page.screenshot({ path: `${shotsDir}/sector-${sector}.png`, fullPage: false });
      }
    }

    // 320px narrow phone check (DESIGN_STANDARD.md §7)
    await page.setViewportSize({ width: 320, height: 667 });
    await page.goto('/v/sample-werkplaats', { waitUntil: 'networkidle' });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, 'Zero horizontal overflow at 320px').toBeLessThanOrEqual(1);

    expect(errors).toEqual([]);
    await ctx.close();
  });
});
