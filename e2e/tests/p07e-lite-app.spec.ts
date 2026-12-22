import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loginWithCode, psql } from './support/localStack';

const TARGET = process.env.TARGET || 'demo';
const LOCAL_STACK = process.env.PRIMO_LOCAL_STACK === '1';
const shotsDir = process.env.P07E_SHOTS_DIR || '';

const q = (v: string) => `'${v.replace(/'/g, "''")}'`;

async function shot(page: Page, name: string) {
  if (!shotsDir) return;
  fs.mkdirSync(shotsDir, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shotsDir, name), fullPage: false });
}

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${label} horizontal overflow`).toBeLessThanOrEqual(1);
}

async function newCtx(browser: Browser, base: string, width = 390, height = 844): Promise<BrowserContext> {
  return browser.newContext({ baseURL: base, viewport: { width, height }, reducedMotion: 'reduce' });
}

test.describe('P07e-lite — Spotlight + Live moment (real app, local stack, 320/390px)', () => {
  test.skip(TARGET !== 'app' || !LOCAL_STACK, 'Runs with TARGET=app and PRIMO_LOCAL_STACK=1 (local Supabase + Mailpit)');
  test.describe.configure({ mode: 'serial' });

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const tag = `p07e${Date.now().toString(36)}`;
  const slug = `${tag}-cafe`;
  const venueName = `Café ${tag}`;
  let venueId = '';
  let ownerId = '';
  let customerId = '';
  let ownerCtx: BrowserContext;
  let customerCtx: BrowserContext;
  let owner: Page;
  let customer: Page;

  test.beforeAll(async ({ browser }) => {
    ownerCtx = await newCtx(browser, base, 390, 844);
    customerCtx = await newCtx(browser, base, 390, 844);
    owner = await ownerCtx.newPage();
    customer = await customerCtx.newPage();
    ownerId = await loginWithCode(owner, `owner.${tag}@primo.test`, '/me');
    customerId = await loginWithCode(customer, `klant.${tag}@primo.test`, '/me');
    psql(`UPDATE public.profiles SET display_name = 'Lotte' WHERE id = ${q(customerId)};`);

    venueId = psql(
      `INSERT INTO public.venues (slug, name, status, is_demo, look_slug, plan, business_type, category_id)
       VALUES (${q(slug)}, ${q(venueName)}, 'published', false, 'cartoon', 'pro', 'horeca',
               (SELECT id FROM public.categories WHERE slug = 'cafe'))
       RETURNING id;`,
    ).split('\n')[0]!.trim();

    psql(
      `INSERT INTO public.venue_staff (venue_id, user_id, role, display_name, active)
       VALUES (${q(venueId)}, ${q(ownerId)}, 'owner', 'Rita', true);`,
    );
    psql(
      `INSERT INTO public.follows (venue_id, customer_id, push_enabled)
       VALUES (${q(venueId)}, ${q(customerId)}, true);`,
    );
  });

  test.afterAll(async () => {
    if (venueId) {
      psql(
        `DELETE FROM public.notifications WHERE venue_id = ${q(venueId)};
         DELETE FROM public.spotlight_attendance WHERE venue_id = ${q(venueId)};
         DELETE FROM public.posts WHERE venue_id = ${q(venueId)};
         DELETE FROM public.follows WHERE venue_id = ${q(venueId)};
         DELETE FROM public.venue_settings WHERE venue_id = ${q(venueId)};
         DELETE FROM public.venue_staff WHERE venue_id = ${q(venueId)};
         DELETE FROM public.venue_events WHERE venue_id = ${q(venueId)};
         DELETE FROM public.venues WHERE id = ${q(venueId)};
         DELETE FROM public.venue_events WHERE venue_id = ${q(venueId)};`,
      );
    }
    psql(`DELETE FROM auth.users WHERE email LIKE '%.${tag}@primo.test';`);
    await ownerCtx?.close();
    await customerCtx?.close();
  });

  test('owner creates Spotlight & Live moment from /zaak tiles (sticky submit, 390px)', async () => {
    await owner.goto(`/zaak/${slug}?zaak=v2`, { waitUntil: 'networkidle' });
    await expect(owner.getByTestId('owner-quick-spot')).toBeVisible();
    await expect(owner.getByTestId('owner-quick-live')).toBeVisible();
    await assertNoHorizontalOverflow(owner, '/zaak 390px');
    await owner.getByTestId('owner-quick-spot').scrollIntoViewIfNeeded();
    await shot(owner, 'app-zaak-tiles-390.png');

    // Open Spotlight drawer & submit via sticky footer
    await owner.getByTestId('owner-quick-spot').click();
    await expect(owner.getByTestId('detail-footer')).toBeVisible();

    const tomorrow = new Date(Date.now() + 24 * 3600_000).toISOString().slice(0, 10);
    await owner.getByTestId('spot-name').fill('DJ Ruben');
    await owner.getByTestId('spot-date').fill(tomorrow);
    await owner.getByTestId('spot-time').fill('21:00');
    await owner.getByTestId('spot-end-time').fill('23:30');
    await owner.getByTestId('spot-body').fill('Soul en funk op vinyl in de zaal.');
    await owner
      .getByTestId('artist-links')
      .fill('https://www.youtube.com/watch?v=test123\nhttps://open.spotify.com/artist/test123');
    await shot(owner, 'app-zaak-spotlight-drawer-390.png');

    await owner.getByTestId('spot-save').click();
    await expect(owner.getByTestId('owner-spotlight-active')).toBeVisible();
    await expect(owner.getByTestId('owner-spotlight-active')).toContainText('DJ Ruben');
    await owner.getByTestId('detail-close').click();

    // Open Live moment drawer, pick template + 30m duration & submit via sticky footer
    await owner.getByTestId('owner-quick-live').click();
    await expect(owner.getByTestId('detail-footer')).toBeVisible();
    await owner.getByTestId('live-template-fresh-oven').click();
    await owner.getByTestId('live-duration-30').click();
    await shot(owner, 'app-zaak-live-drawer-390.png');

    await owner.getByTestId('live-send').click();
    await expect(owner.getByTestId('owner-live-active')).toBeVisible();
    await expect(owner.getByTestId('owner-live-active')).toContainText('Vers uit de oven');
    await owner.getByTestId('detail-close').click();
  });

  test('customer sees Live banner + countdown, Spotlight hero + plain link buttons (0 iframes), reel slides, inbox, and toggles Ik kom!', async () => {
    await customer.goto(`/v/${slug}`, { waitUntil: 'networkidle' });
    await expect(customer.getByTestId('hub-live-banner')).toBeVisible();
    await expect(customer.getByTestId('hub-live-banner')).toContainText('Vers uit de oven');
    await expect(customer.getByTestId('hub-live-countdown')).toBeVisible();

    await expect(customer.getByTestId('hub-spotlight-hero')).toBeVisible();
    await expect(customer.getByTestId('hub-spotlight-hero')).toContainText('DJ Ruben');
    await expect(customer.locator('iframe')).toHaveCount(0);

    const links = customer.getByTestId('spotlight-artist-link');
    await expect(links).toHaveCount(2);
    await expect(links.nth(0)).toHaveAttribute('target', '_blank');
    await expect(links.nth(0)).toHaveAttribute('rel', 'noopener noreferrer');

    await assertNoHorizontalOverflow(customer, '/v/:slug 390px');
    await shot(customer, 'app-customer-hub-390.png');

    // "Ik kom!" toggle -> 1 -> undo -> 0 -> toggle -> 1
    await customer.getByTestId('spotlight-going-btn').click();
    await expect(customer.getByTestId('spotlight-going-count')).toContainText('1');
    await customer.getByTestId('spotlight-going-btn').click();
    await expect(customer.getByTestId('spotlight-going-count')).toContainText('Nog niemand');
    await customer.getByTestId('spotlight-going-btn').click();
    await expect(customer.getByTestId('spotlight-going-count')).toContainText('1');

    // Inbox received P10 fan-out items for both Spotlight & Live moment
    await customer.getByTestId('inbox-bell').click();
    await expect(customer.getByTestId('hub-inbox-list')).toContainText('In de spotlight: DJ Ruben');
    await expect(customer.getByTestId('hub-inbox-list')).toContainText('Live: Vers uit de oven');
    await customer.getByTestId('detail-close').click();

    // 320px responsive zero-overflow check
    await customer.setViewportSize({ width: 320, height: 668 });
    await assertNoHorizontalOverflow(customer, '/v/:slug 320px');
    await customer.setViewportSize({ width: 390, height: 844 });
  });

  test('Studio Nieuws & acties shows Spotlight attendees + reach, and Stop nu / Uit de spotlight halen hides both from customer', async () => {
    await owner.goto(`/studio/${slug}?tab=posts`, { waitUntil: 'networkidle' });
    await expect(owner.getByTestId('owner-spotlight-panel')).toBeVisible();
    await expect(owner.getByTestId('owner-live-panel')).toBeVisible();
    await assertNoHorizontalOverflow(owner, '/studio posts 390px');

    await owner.getByTestId('spot-attendees-toggle').click();
    await expect(owner.getByTestId('spot-attendees-list')).toContainText('Lotte');
    await expect(owner.getByTestId('owner-spotlight-panel').getByTestId('post-reach').first()).toBeVisible();
    await expect(owner.getByTestId('owner-live-panel').getByTestId('post-reach').first()).toBeVisible();

    // 320px check on Studio Nieuws & acties
    await owner.setViewportSize({ width: 320, height: 668 });
    await assertNoHorizontalOverflow(owner, '/studio posts 320px');
    await owner.setViewportSize({ width: 390, height: 844 });

    // Stop Live moment and Spotlight
    await owner.getByTestId('live-stop').click();
    await owner.getByTestId('confirm-yes').click();
    await expect(owner.getByTestId('owner-live-active')).toHaveCount(0);

    await owner.getByTestId('spot-off').click();
    await expect(owner.getByTestId('owner-spotlight-active')).toHaveCount(0);

    // Customer reloads -> both gone!
    await customer.goto(`/v/${slug}`, { waitUntil: 'networkidle' });
    await expect(customer.getByTestId('hub-live-banner')).toHaveCount(0);
    await expect(customer.getByTestId('hub-spotlight-hero')).toHaveCount(0);
  });

  test('captures 390px sales demo comparison screenshots (public/demo/index.html)', async ({ browser }) => {
    test.skip(!shotsDir, 'Only runs when P07E_SHOTS_DIR is set');
    const demoCtx = await newCtx(browser, base, 430, 920);
    const page = await demoCtx.newPage();
    try {
      await page.goto('/demo/index.html', { waitUntil: 'domcontentloaded' });
      const phone = page.locator('#ph');
      await expect(phone).toBeVisible();
      fs.mkdirSync(shotsDir, { recursive: true });

      // Customer Nu view (dismiss popup first if shown)
      if (await phone.locator('[data-act="popX"]').isVisible().catch(() => false)) {
        await phone.locator('[data-act="popX"]').click({ timeout: 3000 });
        await page.waitForTimeout(200);
      }
      if ((await phone.locator('[data-pg="1"]').getAttribute('aria-selected')) !== 'true') {
        await phone.locator('[data-pg="1"]').click({ timeout: 5000 });
        await page.waitForTimeout(300);
      }
      await phone.screenshot({ path: path.join(shotsDir, 'demo-customer-hub-390.png') });

      // Switch to Owner view in demo -> scroll to Spotlight/Live tiles
      await page.locator('#vO').click({ timeout: 5000 });
      await page.waitForTimeout(300);
      await phone.locator('[data-act="spot"]').first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      await phone.screenshot({ path: path.join(shotsDir, 'demo-zaak-tiles-390.png') });

      // Open demo Spotlight drawer
      await phone.locator('[data-act="spot"]').first().click({ timeout: 5000 });
      await page.waitForTimeout(250);
      await phone.screenshot({ path: path.join(shotsDir, 'demo-zaak-spotlight-drawer-390.png') });
      await phone.locator('[data-act="close"]').first().click({ timeout: 5000 });
      await page.waitForTimeout(200);

      // Open demo Live moment drawer
      await phone.locator('[data-act="live"]').first().click({ timeout: 5000 });
      await page.waitForTimeout(250);
      await phone.screenshot({ path: path.join(shotsDir, 'demo-zaak-live-drawer-390.png') });
    } finally {
      await demoCtx.close();
    }
  });
});
