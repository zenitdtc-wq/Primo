import { test, expect } from '@playwright/test';

/**
 * Phase 03d real-app verification (TARGET=app):
 *  1) W17 online (<= 10s) AND offline -> reconnect (<= 5s) end-to-end.
 *  2) /dev/wires live test ("Test op de testzaak"), Realtime log with invalidated TanStack Query keys,
 *     "Vergelijk" server-vs-client diff, and 320px zero horizontal overflow check.
 */
const TARGET = (process.env.TARGET || 'demo').toLowerCase();

test.describe('Phase 03d — Bedrading (app)', () => {
  test.skip(TARGET !== 'app', 'Runs against the real Primo app (TARGET=app)');

  test('W17 crowd meter updates online within 10s and after offline reconnect within 5s', async ({
    browser,
  }) => {
    const base = process.env.PRIMO_URL!;
    const venue = process.env.PRIMO_VENUE!;
    const ownerCtx = await browser.newContext({
      baseURL: base,
      storageState: process.env.OWNER_STATE!,
      viewport: { width: 390, height: 844 },
    });
    const custCtx = await browser.newContext({
      baseURL: base,
      storageState: process.env.CUSTOMER_STATE!,
      viewport: { width: 390, height: 844 },
    });

    try {
      const ownerPage = await ownerCtx.newPage();
      const custPage = await custCtx.newPage();

      await ownerPage.goto(`/studio/${venue}`);
      await custPage.goto(`/v/${venue}`);

      // Reset to Rustig (0) first so the transition to Vol (3) is unambiguous
      await ownerPage.getByTestId('crowd-level-0').click();
      await expect(custPage.getByTestId('hub-crowd-gauge')).toContainText('Rustig', {
        timeout: 10_000,
      });

      // 1. Online update: owner clicks Vol (3) -> customer gauge changes within 10s
      const tOnline = Date.now();
      await ownerPage.getByTestId('crowd-level-3').click();
      await expect(custPage.getByTestId('hub-crowd-gauge')).toContainText('Vol', {
        timeout: 10_000,
      });
      expect(Date.now() - tOnline).toBeLessThanOrEqual(10_000);

      // 2. Offline -> reconnect: customer goes offline, owner sets Rustig (0), customer reconnects -> updates within 5s
      await custCtx.setOffline(true);
      await ownerPage.getByTestId('crowd-level-0').click();
      // Give DB write a brief beat while customer is offline
      await ownerPage.waitForTimeout(400);

      const tReconnect = Date.now();
      await custCtx.setOffline(false);
      await expect(custPage.getByTestId('hub-crowd-gauge')).toContainText('Rustig', {
        timeout: 5_000,
      });
      expect(Date.now() - tReconnect).toBeLessThanOrEqual(5_000);
    } finally {
      await ownerCtx.close();
      await custCtx.close();
    }
  });

  test('/dev/wires shows the W17 event, invalidated query keys, Vergelijk diff, and 0px overflow at 320px', async ({
    browser,
  }) => {
    const base = process.env.PRIMO_URL!;
    const ownerCtx = await browser.newContext({
      baseURL: base,
      storageState: process.env.OWNER_STATE!,
      viewport: { width: 390, height: 844 },
    });

    try {
      const page = await ownerCtx.newPage();
      await page.goto('/dev/wires');
      await expect(page.getByTestId('dev-wires-page')).toBeVisible();

      // Run W17 test on the test venue
      await page.getByTestId('dev-wire-test-W17').click();
      await expect(page.getByTestId('dev-wire-result-W17')).toContainText('OK', {
        timeout: 10_000,
      });

      // Realtime log must contain the crowd event and its invalidated ["venue", "<id>", "state"] key
      const logBox = page.getByTestId('dev-wires-realtime-log');
      await expect(logBox).toContainText('crowd:', { timeout: 10_000 });
      await expect(logBox).toContainText('"state"', { timeout: 10_000 });

      // Click Vergelijk to compare server venue_public_state against client surfaces.ts
      await page.getByTestId('dev-wires-compare').click();
      await expect(page.getByTestId('dev-wires-compare-panel')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId('dev-wires-compare-panel')).toContainText('crowd.level');

      // Optional screenshot capture when artifact path is provided (phone viewport showing Compare + Realtime log + Wires)
      if (process.env.DEV_WIRES_SCREENSHOT_PATH) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: process.env.DEV_WIRES_SCREENSHOT_PATH,
          clip: { x: 0, y: 0, width: 390, height: 1400 },
        });
      }

      // Check 320px viewport has 0px horizontal overflow
      await page.setViewportSize({ width: 320, height: 668 });
      const overflowPx = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflowPx).toBeLessThanOrEqual(0);
    } finally {
      await ownerCtx.close();
    }
  });
});
