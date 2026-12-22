import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loginWithCode, psql } from './support/localStack';

const TARGET = process.env.TARGET || 'demo';
const LOCAL_STACK = process.env.PRIMO_LOCAL_STACK === '1';
const shotsDir = process.env.P10_SHOTS_DIR || '';

/**
 * P10 Deel B — notifications on new posts, reach counters and settings, against the REAL app on the LOCAL stack:
 * build with VITE_SUPABASE_URL=http://127.0.0.1:54321 + local publishable key + a throwaway VITE_VAPID_PUBLIC_KEY,
 * `vite preview` on PRIMO_URL, PRIMO_LOCAL_STACK=1. Logins use the 6-digit code from the local Mailpit.
 * P10_SHOTS_DIR=<dir> writes 390px screenshots next to the sales demo (public/demo/index.html).
 */
const q = (v: string) => `'${v.replace(/'/g, "''")}'`;

// Full Chromium (new headless) supports the Notifications API like a real browser; the old headless shell always
// reports permission 'denied' (then Primo rightly never asks).
test.use({ channel: 'chromium' });

async function shot(page: Page, name: string) {
  if (!shotsDir) return;
  fs.mkdirSync(shotsDir, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shotsDir, name), fullPage: false });
}

async function newCtx(browser: Browser, base: string): Promise<BrowserContext> {
  return browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
}

test.describe('P10 Deel B — meldingen bij nieuwe posts, bereik en instellingen (real app, local stack)', () => {
  test.skip(TARGET !== 'app' || !LOCAL_STACK, 'Runs with TARGET=app and PRIMO_LOCAL_STACK=1 (local Supabase + Mailpit)');
  test.describe.configure({ mode: 'serial' });

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const tag = `p10e${Date.now().toString(36)}`;
  const slug = `${tag}-kapsalon`;
  const venueName = `Kapsalon ${tag}`;
  const postTitle = `Knipbeurt -20% ${tag}`;
  let venueId = '';
  let ownerId = '';
  let customerId = '';
  let ownerCtx: BrowserContext;
  let customerCtx: BrowserContext;
  let owner: Page;
  let customer: Page;
  let postId = '';

  test.beforeAll(async ({ browser }) => {
    ownerCtx = await newCtx(browser, base);
    customerCtx = await newCtx(browser, base);
    // Headless Chromium reports Notification.permission = 'denied' (then Primo rightly never asks); a real phone
    // starts at 'default'. Granting gives the same "not yet subscribed" state the soft-ask is meant for.
    await customerCtx.grantPermissions(['notifications'], { origin: new URL(base).origin });
    owner = await ownerCtx.newPage();
    customer = await customerCtx.newPage();
    ownerId = await loginWithCode(owner, `owner.${tag}@primo.test`, '/me');
    customerId = await loginWithCode(customer, `klant.${tag}@primo.test`, '/me');
    venueId = psql(
      `INSERT INTO public.venues (slug, name, status, is_demo, category_id)
       VALUES (${q(slug)}, ${q(venueName)}, 'published', false, (SELECT id FROM public.categories WHERE slug = 'kapper'))
       RETURNING id;`,
    ).split('\n')[0]!.trim();
    psql(`INSERT INTO public.venue_staff (venue_id, user_id, role, display_name, active) VALUES (${q(venueId)}, ${q(ownerId)}, 'owner', 'P10', true);`);
  });

  test.afterAll(async () => {
    if (venueId) {
      psql(
        `DELETE FROM public.notifications WHERE venue_id = ${q(venueId)};
         DELETE FROM public.posts WHERE venue_id = ${q(venueId)};
         DELETE FROM public.follows WHERE venue_id = ${q(venueId)};
         DELETE FROM public.loyalty_cards WHERE venue_id = ${q(venueId)};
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

  test('the push soft-ask never shows on the first visit, only after following the venue', async () => {
    await customer.goto(`/v/${slug}`, { waitUntil: 'networkidle' });
    await customer.waitForTimeout(500);
    await expect(customer.getByTestId('push-permission-prompt')).toHaveCount(0);

    await customer.getByTestId('primo-button').click();
    await customer.getByTestId('menu-item-follow').click();
    const prompt = customer.getByTestId('push-permission-prompt');
    await expect(prompt).toBeVisible();
    await expect(prompt).toContainText(venueName);
    await expect(prompt).toContainText('nooit tussen 22u en 8u');
    await shot(customer, 'p10b-app-push-offer.png');

    await customer.getByTestId('push-permission-later').click();
    await expect(prompt).toHaveCount(0);
    expect(psql(`SELECT push_enabled FROM public.follows WHERE venue_id = ${q(venueId)} AND customer_id = ${q(customerId)};`)).toBe('t');
  });

  test('a new offer reaches the follower inbox (W64) and the item opens the post', async () => {
    await owner.goto(`/studio/${slug}`, { waitUntil: 'networkidle' });
    await owner.getByTestId('studio-tab-posts').click();
    await owner.getByTestId('post-type-select').selectOption('offer');
    await owner.getByTestId('post-title-input').fill(postTitle);
    await owner.getByTestId('post-body-input').fill('Alleen deze week, op afspraak.');
    await owner.getByTestId('post-submit').click();

    await expect
      .poll(() => psql(`SELECT count(*) FROM public.notifications WHERE venue_id = ${q(venueId)} AND channel = 'in_app' AND recipient_user_id = ${q(customerId)};`), {
        timeout: 15_000,
      })
      .toBe('1');
    postId = psql(`SELECT id FROM public.posts WHERE venue_id = ${q(venueId)} AND title = ${q(postTitle)};`);

    await customer.goto(`/v/${slug}`, { waitUntil: 'networkidle' });
    await customer.getByTestId('inbox-bell').click();
    const item = customer.getByTestId('inbox-item-post').first();
    await expect(item).toContainText(`Nieuwe actie: ${postTitle}`);
    await expect(item).toHaveAttribute('data-unread', 'true');
    await shot(customer, 'p10b-app-inbox-post.png');

    await customer.getByTestId('inbox-open-post').first().click();
    const detail = customer.getByTestId('hub-post-detail');
    await expect(detail).toBeVisible();
    await expect(detail).toContainText(postTitle);
    await shot(customer, 'p10b-app-post-detail.png');
    // customers never see reach counters
    await expect(customer.getByTestId('post-reach')).toHaveCount(0);
  });

  test('the owner sees "Verstuurd naar … · … keer geopend · … keer bekeken" and the settings card; the customer does not', async () => {
    await owner.goto(`/studio/${slug}`, { waitUntil: 'networkidle' });
    await owner.getByTestId('studio-tab-posts').click();
    const reach = owner.locator(`[data-testid="post-reach"][data-post-id="${postId}"]`);
    await expect(reach).toBeVisible();
    await expect(reach).toContainText('Verstuurd naar 1 volger');
    await expect(reach).toContainText('1 keer bekeken');
    expect(psql(`SELECT viewed FROM public.post_stats WHERE post_id = ${q(postId)};`)).toBe('1');

    const settings = owner.getByTestId('studio-notify-settings');
    await expect(settings).toBeVisible();
    const digest = owner.getByTestId('studio-weekly-digest-toggle');
    await expect(digest).toHaveAttribute('aria-pressed', 'true');
    await digest.click();
    await expect(digest).toHaveAttribute('aria-pressed', 'false');
    expect(psql(`SELECT weekly_digest_enabled FROM public.venue_settings WHERE venue_id = ${q(venueId)};`)).toBe('f');
    await expect(owner.getByTestId('studio-adult-toggle')).toHaveAttribute('aria-pressed', 'false');
    await reach.scrollIntoViewIfNeeded();
    await shot(owner, 'p10b-app-studio-reach.png');
    await settings.scrollIntoViewIfNeeded();
    await shot(owner, 'p10b-app-studio-settings.png');
    await digest.click();
    await expect(digest).toHaveAttribute('aria-pressed', 'true');

    // RLS: the customer reads no reach counters at all
    const rows = await customer.evaluate(async (vid) => {
      const key = Object.keys(localStorage).find((k) => k.startsWith('sb-') && k.endsWith('-auth-token'));
      const token = key ? JSON.parse(localStorage.getItem(key)!).access_token : '';
      const res = await fetch(`http://127.0.0.1:54321/rest/v1/post_stats?venue_id=eq.${vid}&select=post_id`, {
        headers: { apikey: 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH', Authorization: `Bearer ${token}` },
      });
      return res.json();
    }, venueId);
    expect(rows).toEqual([]);
  });

  test('a tap on the push link (?via=push&post=…) opens that post on the venue page and counts the open once per session', async () => {
    // pretend the push went out (the real delivery is covered by tests/integration/p10LocalDelivery.test.ts)
    psql(`UPDATE public.post_stats SET push_sent = 1 WHERE post_id = ${q(postId)};`);
    await customer.goto(`/v/${slug}?via=push&post=${postId}`, { waitUntil: 'networkidle' });
    await expect(customer.getByTestId('hub-post-detail')).toContainText(postTitle);
    await expect(customer).not.toHaveURL(/post=/);
    await expect.poll(() => psql(`SELECT opened FROM public.post_stats WHERE post_id = ${q(postId)};`)).toBe('1');
    await customer.goto(`/v/${slug}?via=push&post=${postId}`, { waitUntil: 'networkidle' });
    await expect(customer.getByTestId('hub-post-detail')).toBeVisible();
    await customer.waitForTimeout(500);
    expect(psql(`SELECT opened FROM public.post_stats WHERE post_id = ${q(postId)};`)).toBe('1');
  });

  test('"Stil voor deze zaak" from the inbox, and the per-venue switch in Mijn profiel', async () => {
    await customer.goto(`/v/${slug}`, { waitUntil: 'networkidle' });
    await customer.getByTestId('inbox-bell').click();
    await customer.getByTestId('inbox-mute-venue').click();
    await expect(customer.getByTestId('inbox-venue-muted')).toContainText(venueName);
    expect(psql(`SELECT push_enabled FROM public.follows WHERE venue_id = ${q(venueId)} AND customer_id = ${q(customerId)};`)).toBe('f');
    await shot(customer, 'p10b-app-inbox-muted.png');

    await customer.goto('/me', { waitUntil: 'networkidle' });
    const section = customer.getByTestId('me-notifications');
    await expect(section).toBeVisible();
    const toggle = section.getByTestId('me-venue-notify-toggle');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(psql(`SELECT push_enabled FROM public.follows WHERE venue_id = ${q(venueId)} AND customer_id = ${q(customerId)};`)).toBe('t');
    await section.scrollIntoViewIfNeeded();
    await shot(customer, 'p10b-app-me-notifications.png');
  });

  test('390px demo references: Meldingen drawer and inbox of Café De Kroon', async ({ browser }) => {
    test.skip(!shotsDir, 'only when P10_SHOTS_DIR is set');
    const ctx = await newCtx(browser, base);
    const page = await ctx.newPage();
    await page.goto('/demo/index.html', { waitUntil: 'load' });
    await page.waitForTimeout(600);
    const popX = page.locator('[data-act="popX"]');
    if (await popX.isVisible().catch(() => false)) await popX.click();
    await page.click('#vC');
    await page.click('[data-act=inbox]');
    await page.waitForTimeout(400);
    await shot(page, 'p10b-demo-inbox.png');
    await page.evaluate(() => (document.querySelector('.dh [data-act=close]') as HTMLElement | null)?.click());
    await page.click('[data-act=menu]');
    const n = await page.locator('.msec').count();
    for (let i = 0; i < n; i += 1) {
      if (await page.locator('.menu [data-act=notifs]').count()) break;
      await page.click(`[data-sec="${i}"]`);
    }
    await page.click('.menu [data-act=notifs]');
    await page.waitForTimeout(400);
    await shot(page, 'p10b-demo-notifs.png');
    await page.click('#vO');
    await page.waitForTimeout(300);
    await shot(page, 'p10b-demo-owner.png');
    await ctx.close();
  });
});
