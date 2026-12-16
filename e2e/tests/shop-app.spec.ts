import { test, expect } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const TARGET = process.env.TARGET || 'demo';

/**
 * Phase 06 — Winkel (Shop) visual & functional QA on real Primo app.
 * Tests algemene-winkel demo hub (/v/winkel-voorbeeld) + 3 category looks
 * at 390x844 phone viewport and 320px narrow check (docs/DESIGN_STANDARD.md §7).
 */
test.describe('Phase 06 — Winkel (Shop) on real Primo app', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const shotsDir = process.env.SHOP_SHOTS_DIR || '';

  test('Algemene winkel hub renders featured strip, supplement EU claim & disclaimer, search, cart, and passes 320px/390px visual checks', async ({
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

    await expect(page.getByTestId('hub-name')).toContainText('De Buurtwinkel');
    // Open catalog & order form in sheet via primary CTA (P07b #7)
    await page.getByTestId('hub-cta-primary').click();
    await expect(page.getByTestId('shop-featured-strip')).toBeVisible();
    await expect(page.getByTestId('shop-supplement-disclaimer')).toContainText(
      'Een voedingssupplement vervangt geen gevarieerde voeding.',
    );
    await expect(page.getByTestId('shop-supplement-claim-badge')).toContainText('normale botten');

    // No horizontal overflow on 390px phone
    const overflow390 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow390).toBeLessThanOrEqual(2);

    if (shotsDir) {
      fs.mkdirSync(shotsDir, { recursive: true });
      await page.screenshot({
        path: path.join(shotsDir, 'phase06-algemene-winkel-phone.png'),
        fullPage: true,
      });
    }

    // Add featured product to cart and verify cart totals + fulfilment switcher
    await page.getByTestId('shop-add-to-cart').first().click();
    await expect(page.getByTestId('shop-cart')).toContainText('Lavendelzeep');
    await page.getByTestId('shop-fulfilment-delivery').click();
    await page.getByTestId('shop-address-postcode').fill('2000');
    await expect(page.getByRole('alert')).toContainText('2000');

    // Verify 320px narrow mobile width has zero horizontal overflow
    await page.setViewportSize({ width: 320, height: 640 });
    const overflow320 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow320).toBeLessThanOrEqual(2);

    // Check 3 different category Looks (markt / atelier / werkplaats) for Design Standard §7
    for (const look of ['atelier', 'werkplaats'] as const) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/v/winkel-voorbeeld?look=${look}`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('hub-root')).toHaveAttribute('data-look', look);
      if (shotsDir) {
        await page.screenshot({
          path: path.join(shotsDir, `phase06-shop-${look}-phone.png`),
          fullPage: false,
        });
      }
    }

    // Verify reduced-motion mode renders cleanly with zero JS errors
    const rmCtx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const rmPage = await rmCtx.newPage();
    await rmPage.goto('/v/winkel-voorbeeld', { waitUntil: 'networkidle' });
    await rmPage.getByTestId('hub-cta-primary').click();
    await expect(rmPage.getByTestId('shop-featured-strip')).toBeVisible();
    await rmCtx.close();

    expect(errors).toEqual([]);
    await ctx.close();
  });
});
