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

  test('TH2 + TH4 (app) · All 9 premium & Rust Looks render with zero cartoon strokes/shadows and zero page errors', async ({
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
});
