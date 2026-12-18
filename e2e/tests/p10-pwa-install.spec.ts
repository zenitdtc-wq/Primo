import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loginWithCode, psql } from './support/localStack';

const TARGET = process.env.TARGET || 'demo';
const LOCAL_STACK = process.env.PRIMO_LOCAL_STACK === '1';
const shotsDir = process.env.P10_SHOTS_DIR || '';
const CAFE = '11111111-1111-4111-8111-111111111101';
const CAFE_SLUG = 'cafe-de-linde';

/**
 * P10 Part A — installable Primo (manifest, icons, app-shell service worker) and the install button / iPhone hint.
 * Runs against a production build served with `vite preview` (the service worker only registers in PROD):
 * TARGET=app PRIMO_URL=http://127.0.0.1:4173. P10_SHOTS_DIR=<dir> writes 390px screenshots next to the demo.
 */

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';

function pngSize(buf: Buffer): { width: number; height: number } {
  // PNG signature (8 bytes) + IHDR length/type (8 bytes) → width, height (big-endian uint32)
  expect(buf.subarray(1, 4).toString('ascii')).toBe('PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

async function shot(page: Page, name: string) {
  if (!shotsDir) return;
  fs.mkdirSync(shotsDir, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shotsDir, name), fullPage: false });
}

async function fireInstallPrompt(page: Page) {
  await page.evaluate(() => {
    const evt = new Event('beforeinstallprompt') as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: string }>;
    };
    (window as unknown as { __promptCalls: number }).__promptCalls = 0;
    evt.prompt = async () => {
      (window as unknown as { __promptCalls: number }).__promptCalls += 1;
    };
    evt.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(evt);
  });
}

test.describe('P10 Part A — installeerbare Primo', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app (production build) when TARGET=app');
  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';

  test('manifest, icons and apple meta are reachable and complete', async ({ request }) => {
    const res = await request.get(`${base}/manifest.webmanifest`);
    expect(res.status()).toBe(200);
    const manifest = await res.json();
    expect(manifest).toMatchObject({
      name: 'Primo',
      short_name: 'Primo',
      start_url: '/?via=app',
      display: 'standalone',
      lang: 'nl-BE',
      scope: '/',
    });
    expect(manifest.theme_color).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(manifest.background_color).toMatch(/^#[0-9A-Fa-f]{6}$/);

    const icons = manifest.icons as Array<{ src: string; sizes: string; purpose: string; type: string }>;
    expect(icons.map((i) => `${i.sizes}:${i.purpose}`).sort()).toEqual(['192x192:any', '512x512:any', '512x512:maskable']);
    for (const icon of [...icons, { src: '/icons/apple-touch-icon.png', sizes: '180x180' }, { src: '/icons/favicon-32.png', sizes: '32x32' }]) {
      const r = await request.get(`${base}${icon.src}`);
      expect(r.status(), icon.src).toBe(200);
      expect(r.headers()['content-type']).toContain('image/png');
      const [w, h] = icon.sizes.split('x').map(Number);
      expect(pngSize(await r.body())).toEqual({ width: w, height: h });
    }

    const html = await (await request.get(`${base}/`)).text();
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest"');
    expect(html).toContain('<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png"');
    expect(html).toContain('name="apple-mobile-web-app-capable" content="yes"');

    const sw = await request.get(`${base}/sw.js`);
    expect(sw.status()).toBe(200);
    const swText = await sw.text();
    expect(swText).toContain("url.origin !== self.location.origin");
    expect(swText).toContain("p.startsWith('/demo')");
  });

  test('registers the app-shell service worker and never controls the demo', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto('/', { waitUntil: 'load' });
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
    expect(scope).toBe(`${new URL(base).origin}/`);

    const demo = await ctx.newPage();
    await demo.goto('/demo/index.html', { waitUntil: 'load' });
    expect(await demo.locator('link[rel="manifest"]').count()).toBe(0);
    await expect(demo.getByTestId('pwa-install-card')).toHaveCount(0);
    await ctx.close();
  });

  test('install button appears only after beforeinstallprompt and disappears after installing', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('pwa-install-card')).toHaveCount(0);

    await fireInstallPrompt(page);
    const button = page.getByTestId('pwa-install-button');
    await expect(button).toBeVisible();
    await expect(button).toHaveText('Installeer Primo');
    await page.getByTestId('pwa-install-card').scrollIntoViewIfNeeded();
    await shot(page, 'p10-app-landing-install.png');

    await button.click();
    await expect(page.getByTestId('pwa-install-card')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __promptCalls: number }).__promptCalls)).toBe(1);
    await ctx.close();
  });

  test('stays hidden when Primo already runs as installed app (standalone)', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (q: string) =>
        q.includes('display-mode: standalone')
          ? ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList)
          : real(q);
    });
    const page = await ctx.newPage();
    await page.goto('/?via=app', { waitUntil: 'networkidle' });
    await fireInstallPrompt(page);
    await page.waitForTimeout(300);
    await expect(page.getByTestId('pwa-install-card')).toHaveCount(0);
    await ctx.close();
  });

  test('iPhone Safari gets the one-time "Zet op beginscherm" hint with the push note', async ({ browser }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
      userAgent: IPHONE_SAFARI,
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();
    await page.goto('/', { waitUntil: 'networkidle' });
    const hint = page.getByTestId('pwa-ios-hint');
    await expect(hint).toBeVisible();
    await expect(hint).toContainText('Zet op beginscherm');
    await expect(hint).toContainText('Meldingen werken op iPhone pas');
    await hint.scrollIntoViewIfNeeded();
    await shot(page, 'p10-app-ios-hint.png');

    await page.getByTestId('pwa-ios-hint-dismiss').click();
    await expect(page.getByTestId('pwa-install-card')).toHaveCount(0);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    await expect(page.getByTestId('pwa-install-card')).toHaveCount(0);
    await ctx.close();
  });

  test('Studio offers it once after the owner logs in; Mijn profiel always offers it', async ({ browser }) => {
    test.skip(!LOCAL_STACK, 'needs PRIMO_LOCAL_STACK=1 (local Supabase + Mailpit login code)');
    const email = `p10owner${Date.now().toString(36)}@primo.test`;
    const ctx = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    const uid = await loginWithCode(page, email, '/me');
    psql(
      `INSERT INTO public.venue_staff (venue_id, user_id, role, display_name, active) VALUES ('${CAFE}', '${uid}', 'owner', 'P10', true) ON CONFLICT DO NOTHING;`,
    );
    try {
      await page.goto(`/studio/${CAFE_SLUG}`, { waitUntil: 'networkidle' });
      await fireInstallPrompt(page);
      const card = page.getByTestId('pwa-install-card');
      await expect(card).toBeVisible();
      await card.scrollIntoViewIfNeeded();
      await shot(page, 'p10-app-studio-install.png');
      await page.getByTestId('pwa-install-later').click();
      await expect(card).toHaveCount(0);

      await page.reload({ waitUntil: 'networkidle' });
      await fireInstallPrompt(page);
      await page.waitForTimeout(300);
      await expect(page.getByTestId('pwa-install-card')).toHaveCount(0);

      await page.goto('/me', { waitUntil: 'networkidle' });
      await fireInstallPrompt(page);
      await expect(page.getByTestId('pwa-install-button')).toBeVisible();
      await page.getByTestId('pwa-install-card').scrollIntoViewIfNeeded();
      await shot(page, 'p10-app-me-install.png');
    } finally {
      psql(`DELETE FROM public.venue_staff WHERE user_id = '${uid}';`);
      await ctx.close();
    }
  });

  test('screenshot of the demo card style for the side-by-side comparison', async ({ browser }) => {
    test.skip(!shotsDir, 'only when P10_SHOTS_DIR is set');
    const ctx = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto('/demo/index.html', { waitUntil: 'load' });
    await page.waitForTimeout(800);
    const popX = page.locator('[data-act="popX"]');
    if (await popX.isVisible().catch(() => false)) await popX.click();
    await page.waitForTimeout(400);
    await shot(page, 'p10-demo-reference.png');
    await ctx.close();
  });
});
