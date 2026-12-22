import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { psql } from './support/localStack';

const TARGET = process.env.TARGET || 'demo';
const LOCAL_STACK = process.env.PRIMO_LOCAL_STACK === '1';
const shotsDir = process.env.TURNSTILE_SHOTS_DIR || '';
const SLUG = 'cafe-de-linde';
const tag = `tse2e${Date.now().toString(36)}`;

async function shot(page: Page, name: string) {
  if (!shotsDir) return;
  fs.mkdirSync(shotsDir, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shotsDir, name), fullPage: false });
}

async function noOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(2);
}

test.describe('Cloudflare Turnstile on guest forms (real app, local stack + official test keys)', () => {
  test.skip(TARGET !== 'app' || !LOCAL_STACK, 'Runs with TARGET=app and PRIMO_LOCAL_STACK=1');
  test.describe.configure({ mode: 'serial' });

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';

  test.beforeAll(() => {
    psql(`DELETE FROM public.rate_counters WHERE key LIKE 'guest:%' OR key LIKE 'turnstile:%' OR key LIKE 'tip:%';`);
  });

  test.afterAll(() => {
    psql(`
      DELETE FROM public.venue_suggestions WHERE business_name LIKE '${tag}%';
      DELETE FROM public.orders WHERE customer_name LIKE '${tag}%';
      DELETE FROM public.rate_counters WHERE key LIKE 'guest:%' OR key LIKE 'turnstile:%' OR key LIKE 'tip:%';
    `);
  });

  test('demo reference screenshot (390px) for side-by-side comparison', async ({ page }) => {
    test.skip(!shotsDir, 'only when TURNSTILE_SHOTS_DIR is set');
    const demo = 'file://' + path.resolve(__dirname, '../../public/demo/index.html');
    await page.route('**/*', (r) => (/fonts\.g|qrcode|jsqr/.test(r.request().url()) ? r.fulfill({ body: '', contentType: 'text/plain' }) : r.continue()));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(demo);
    await page.waitForTimeout(400);
    const clickJs = (sel: string) => page.evaluate((s) => (document.querySelector(s) as HTMLElement | null)?.click(), sel);
    if (await page.locator('#pop.on').count()) await clickJs('[data-act=popX]');
    await clickJs('[data-act=menu]');
    await clickJs('.menu [data-sec="1"]');
    await clickJs('.menu [data-act=book]');
    await page.waitForTimeout(400);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await shot(page, 'demo-booking-bottom.png');
  });

  test('Tip een zaak ("Zaak voorstellen") passes real Cloudflare test Turnstile and saves suggestion', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const page = await ctx.newPage();

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const tipToggle = page.locator('button.primo-lp-link-btn').first();
    await expect(tipToggle).toBeVisible({ timeout: 15_000 });
    await tipToggle.scrollIntoViewIfNeeded();
    await tipToggle.click();

    const form = page.getByTestId('tip-venue-form').first();
    await expect(form).toBeVisible({ timeout: 10_000 });
    await form.scrollIntoViewIfNeeded();
    await expect(form.getByTestId('turnstile-tip-venue')).toBeAttached();
    await expect(form.getByTestId('tip-submit')).toBeEnabled({ timeout: 20_000 });

    await form.getByTestId('tip-business-name').fill(`${tag} Bakkerij`);
    await form.getByTestId('tip-city').fill('Turnhout');
    await form.getByTestId('tip-email').fill(`tip@${tag}.test`);
    await noOverflow(page);
    await form.getByTestId('tip-submit').click();

    await expect(page.getByTestId('tip-thanks').first()).toBeVisible({ timeout: 15_000 });
    expect(psql(`SELECT count(*) FROM public.venue_suggestions WHERE business_name = '${tag} Bakkerij';`)).toBe('1');

    await ctx.close();
  });

  test('Counter Bestelcode uses interaction-only Turnstile and succeeds seamlessly', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();

    await page.goto(`/v/${SLUG}`, { waitUntil: 'networkidle' });
    await page.getByTestId('primo-button').click();
    await page.getByTestId('menu-item-order').click();
    await expect(page.getByTestId('detail')).toBeVisible();

    await page.getByTestId('menu-plus').first().click();
    await page.getByTestId('order-mode-counter').click();

    await expect(page.getByTestId('turnstile-guest-order')).toBeAttached();
    await expect(page.getByTestId('order-submit')).toBeEnabled({ timeout: 20_000 });
    await page.getByTestId('order-submit').click();

    await expect(page.getByTestId('order-code')).toBeVisible({ timeout: 15_000 });
    await noOverflow(page);
    await ctx.close();
  });

  test('Blocking Turnstile shows graceful fallback ("Probeer opnieuw") + staff hint on counter Bestelcode, and blocks submit (no silent bypass)', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.route('**/challenges.cloudflare.com/**', (route) => route.abort());

    // 1. Guest booking fallback (nl-BE)
    await page.goto(`/v/${SLUG}`, { waitUntil: 'networkidle' });
    await page.getByTestId('hub-cta-primary').click();
    await expect(page.getByTestId('booking-slot-grid')).toBeVisible();
    await expect(page.getByTestId('turnstile-fallback')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('turnstile-retry')).toContainText(/Probeer opnieuw/i);
    await expect(page.getByTestId('book-submit')).toBeDisabled();
    await page.getByTestId('turnstile-fallback').scrollIntoViewIfNeeded();
    await noOverflow(page);
    await shot(page, 'app-booking-turnstile-fallback.png');

    // 2. Counter Bestelcode fallback includes "Probeer opnieuw" + hint to ask staff
    await page.goto(`/v/${SLUG}`, { waitUntil: 'networkidle' });
    await page.getByTestId('primo-button').click();
    await page.getByTestId('menu-item-order').click();
    await page.getByTestId('menu-plus').first().click();
    await page.getByTestId('order-mode-counter').click();

    const fallback = page.getByTestId('turnstile-fallback');
    await expect(fallback).toBeVisible({ timeout: 15_000 });
    await expect(fallback).toContainText(/personeel/i);
    await expect(page.getByTestId('turnstile-retry')).toContainText(/Probeer opnieuw/i);
    await expect(page.getByTestId('order-submit')).toBeDisabled();
    await fallback.scrollIntoViewIfNeeded();
    await noOverflow(page);
    await shot(page, 'app-counter-turnstile-fallback.png');

    await ctx.close();
  });
});
