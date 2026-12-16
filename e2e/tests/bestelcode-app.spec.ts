import { test, expect } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const TARGET = process.env.TARGET || 'demo';

/**
 * Phase 06b — Bestelcode (scan-to-order) real-app Playwright QA.
 * Verifies:
 * 1. Customer generates Bestelcode on /v/winkel-voorbeeld ("Aan de toog" mode)
 * 2. Strict #10142A on #FFFFFF QR (>= 170px), 4-digit fallback code, countdown, cached items
 * 3. Zero horizontal overflow on 390x844 and 320x640 viewports
 * 4. Lazy bundle hygiene: jsQR is NEVER present in initial index/hub JS bundles (§16.7.19)
 */
test.describe('Phase 06b — Bestelcode on real Primo app', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const shotsDir = process.env.BESTELCODE_SHOTS_DIR || '';

  test('Customer generates Bestelcode with high-contrast QR, 4-digit code, cached items, and passes 390px/320px checks', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
    });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await page.goto('/v/winkel-voorbeeld', { waitUntil: 'networkidle' });

    // Open order sheet via primary CTA (P07b #7), add item and switch to counter Bestelcode mode
    await page.getByTestId('hub-cta-primary').click();
    await page.getByTestId('shop-add-to-cart').first().click();
    await page.getByTestId('order-mode-counter').click();
    await page.getByTestId('order-submit').click();

    const stage = page.getByTestId('order-code-display');
    await expect(stage).toBeVisible();
    await expect(page.getByTestId('order-code')).toContainText(/\d{4}/);
    await expect(page.getByTestId('order-code-countdown')).toBeVisible();
    await expect(page.getByTestId('order-code-cached-items')).toContainText('Lavendelzeep');

    // Verify QR SVG is black-on-white (#10142A on #FFFFFF) and >= 170px wide
    const qrMetrics = await page.getByTestId('order-code-qr').evaluate((el) => {
      const svg = el.querySelector('svg');
      const rect = svg ? svg.getBoundingClientRect() : null;
      const html = svg ? svg.outerHTML : '';
      return {
        width: rect ? rect.width : 0,
        height: rect ? rect.height : 0,
        hasWhiteBg: html.includes('#FFFFFF') || html.includes('#ffffff'),
        hasInkFg: html.includes('#10142A') || html.includes('#10142a'),
      };
    });
    expect(qrMetrics.width).toBeGreaterThanOrEqual(170);
    expect(qrMetrics.height).toBeGreaterThanOrEqual(170);
    expect(qrMetrics.hasWhiteBg).toBe(true);
    expect(qrMetrics.hasInkFg).toBe(true);

    // No horizontal overflow on 390px phone
    const overflow390 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow390).toBeLessThanOrEqual(2);

    if (shotsDir) {
      fs.mkdirSync(shotsDir, { recursive: true });
      await stage.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: path.join(shotsDir, 'phase06b-bestelcode-phone.png'),
        fullPage: false,
      });
    }

    // 320px narrow viewport check
    await page.setViewportSize({ width: 320, height: 640 });
    const overflow320 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow320).toBeLessThanOrEqual(2);

    // Check Atelier Look variant screenshot as well
    if (shotsDir) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/v/winkel-voorbeeld?look=atelier', { waitUntil: 'networkidle' });
      await page.getByTestId('hub-cta-primary').click();
      // Cached order code reloads immediately from localStorage!
      await expect(page.getByTestId('order-code-display')).toBeVisible();
      await page.getByTestId('order-code-display').scrollIntoViewIfNeeded();
      await page.screenshot({
        path: path.join(shotsDir, 'phase06b-bestelcode-atelier-phone.png'),
        fullPage: false,
      });
    }

    expect(errors).toEqual([]);
    await ctx.close();
  });

  test('Scanner and jsQR are lazy-loaded and absent from initial dist entry/hub chunks (§16.7.19)', () => {
    const assetsDir = path.resolve(process.cwd(), '../dist/assets');
    if (!fs.existsSync(assetsDir)) {
      test.skip(true, 'dist/assets not found');
      return;
    }
    const files = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
    const initialChunks = files.filter(
      (f) => f.startsWith('index-') || f.startsWith('VenueHubPage-'),
    );
    expect(initialChunks.length).toBeGreaterThan(0);
    for (const file of initialChunks) {
      const content = fs.readFileSync(path.join(assetsDir, file), 'utf8');
      expect(content, `${file} must not bundle jsQR`).not.toContain('inversionAttempts');
    }
  });
});
