import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loginWithCode, psql } from './support/localStack';

const TARGET = process.env.TARGET || 'demo';
const LOCAL_STACK = process.env.PRIMO_LOCAL_STACK === '1';
const shotsDir = process.env.FINDABILITY_SHOTS_DIR || '';

const q = (v: string) => `'${v.replace(/'/g, "''")}'`;

// Full Chromium supports the Notifications API so the P10 soft-ask triggers cleanly.
test.use({ channel: 'chromium' });

async function shot(page: Page, name: string) {
  if (!shotsDir) return;
  fs.mkdirSync(shotsDir, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shotsDir, name), fullPage: false });
}

async function newCtx(browser: Browser, base: string, width = 390): Promise<BrowserContext> {
  return browser.newContext({ baseURL: base, viewport: { width, height: 844 }, reducedMotion: 'reduce' });
}

test.describe('Customer-side findability bundle (real app, local stack, 390px)', () => {
  test.skip(TARGET !== 'app' || !LOCAL_STACK, 'Runs with TARGET=app and PRIMO_LOCAL_STACK=1 (local Supabase + Mailpit)');
  test.describe.configure({ mode: 'serial' });

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const tag = `fb${Date.now().toString(36)}`;
  const venueName = `Moromăt ${tag}`;
  const expectedSlug = `moromat-${tag}`;
  const draftName = `Moromăt Draft ${tag}`;
  let ownerId = '';
  let customerId = '';
  let publishedVenueId = '';
  let draftVenueId = '';
  let ownerCtx: BrowserContext;
  let customerCtx: BrowserContext;
  let owner: Page;
  let customer: Page;

  test.beforeAll(async ({ browser }) => {
    ownerCtx = await newCtx(browser, base, 390);
    customerCtx = await newCtx(browser, base, 390);
    await customerCtx.grantPermissions(['notifications'], { origin: new URL(base).origin });
    owner = await ownerCtx.newPage();
    customer = await customerCtx.newPage();

    ownerId = await loginWithCode(owner, `owner.${tag}@primo.test`, '/me');
    customerId = await loginWithCode(customer, `klant.${tag}@primo.test`, '/me');

    // Create venue via create_venue_onboarding as owner to verify diacritic slug transliteration (ă -> a)
    const createdJson = psql(
      `SELECT set_config('request.jwt.claim.sub', ${q(ownerId)}, true),
              set_config('request.jwt.claim.role', 'authenticated', true),
              public.create_venue_onboarding(
                (SELECT id FROM public.categories WHERE slug = 'cafe'),
                ${q(venueName)},
                'Turnhout'
              ) AS res;`,
    );
    const parsed = JSON.parse(createdJson.split('|').pop()!.trim()) as { id: string; slug: string };
    expect(parsed.slug).toBe(expectedSlug);
    publishedVenueId = parsed.id;

    // Publish the venue so it is searchable
    psql(`UPDATE public.venues SET status = 'published' WHERE id = ${q(publishedVenueId)};`);

    // Create a draft venue with a matching name to verify drafts NEVER show up in search
    draftVenueId = psql(
      `INSERT INTO public.venues (slug, name, city, status, is_demo, category_id)
       VALUES (${q(`${expectedSlug}-draft`)}, ${q(draftName)}, 'Turnhout', 'draft', false, (SELECT id FROM public.categories WHERE slug = 'cafe'))
       RETURNING id;`,
    ).split('\n')[0]!.trim();
  });

  test.afterAll(async () => {
    for (const vid of [publishedVenueId, draftVenueId]) {
      if (!vid) continue;
      psql(
        `DELETE FROM public.notifications WHERE venue_id = ${q(vid)};
         DELETE FROM public.follows WHERE venue_id = ${q(vid)};
         DELETE FROM public.venue_billing WHERE venue_id = ${q(vid)};
         DELETE FROM public.venue_staff WHERE venue_id = ${q(vid)};
         DELETE FROM public.venue_events WHERE venue_id = ${q(vid)};
         DELETE FROM public.venues WHERE id = ${q(vid)};`,
      );
    }
    psql(`DELETE FROM auth.users WHERE email LIKE '%.${tag}@primo.test';`);
    await ownerCtx?.close();
    await customerCtx?.close();
  });

  test('search "moromat" on landing -> result card -> open /v/:slug -> persistent Follow -> P10 soft-ask -> Meldingen switch shows "aan"', async () => {
    // 1. Search "moromat" on landing page (accent/case-insensitive, published only)
    await customer.goto('/#zoek', { waitUntil: 'networkidle' });
    const searchInput = customer.getByTestId('landing-search-input');
    await searchInput.scrollIntoViewIfNeeded();
    await searchInput.fill(`moromat ${tag}`);

    const card = customer.getByTestId(`landing-venue-card-${expectedSlug}`);
    await expect(card).toBeVisible({ timeout: 10_000 });
    await expect(card).toContainText(venueName);
    await expect(card).toContainText('Café');
    await expect(card).toContainText('Turnhout');
    // Draft venue must never appear
    await expect(customer.getByTestId(`landing-venue-card-${expectedSlug}-draft`)).toHaveCount(0);
    await shot(customer, 'findability-app-landing-search.png');

    // 2. Click "Bekijk" -> lands on /v/:slug
    await card.getByTestId(`venue-search-open-${expectedSlug}`).click();
    await expect(customer).toHaveURL(new RegExp(`/v/${expectedSlug}$`));

    // 3. Persistent Follow button in venue header (not only in PRIMO menu)
    const followBtn = customer.getByTestId('hub-follow-btn');
    await expect(followBtn).toBeVisible({ timeout: 10_000 });
    await expect(followBtn).toContainText('Volgen');
    await expect(followBtn).toHaveAttribute('aria-pressed', 'false');
    await shot(customer, 'findability-app-hub-before-follow.png');

    // Click Follow -> becomes "Je volgt deze zaak ✓" and triggers P10 soft-ask once
    await followBtn.click();
    await expect(followBtn).toContainText('Je volgt deze zaak ✓', { timeout: 10_000 });
    await expect(followBtn).toHaveAttribute('aria-pressed', 'true');

    const prompt = customer.getByTestId('push-permission-prompt');
    await expect(prompt).toBeVisible({ timeout: 10_000 });
    await expect(prompt).toContainText(venueName);
    await customer.getByTestId('push-permission-later').click();
    await expect(prompt).toHaveCount(0);
    await shot(customer, 'findability-app-hub-followed.png');

    // 4. Mijn profiel -> Meldingen: real switch shows "aan" + Mijn zaken has Zoek een zaak
    await customer.goto('/me', { waitUntil: 'networkidle' });

    const myVenuesSection = customer.getByTestId('me-my-venues-section');
    await expect(myVenuesSection).toBeVisible();
    const profileSearch = myVenuesSection.getByTestId('venue-search-input');
    await profileSearch.fill(`moromat ${tag}`);
    await expect(myVenuesSection.getByTestId(`venue-search-card-${expectedSlug}`)).toBeVisible({ timeout: 10_000 });

    const notifSection = customer.getByTestId('me-notifications');
    await notifSection.scrollIntoViewIfNeeded();
    await expect(notifSection.getByTestId('me-push-device-state')).toContainText(/Meldingen op dit toestel: (aan|uit)/);

    const venueSwitch = notifSection.locator(`[data-testid="me-venue-notify-toggle"][data-venue-slug="${expectedSlug}"]`);
    await expect(venueSwitch).toBeVisible();
    await expect(venueSwitch).toHaveAttribute('role', 'switch');
    await expect(venueSwitch).toHaveAttribute('aria-checked', 'true');
    await expect(venueSwitch).toContainText('aan');
    await shot(customer, 'findability-app-me-notifications.png');

    // Verify no horizontal overflow at 390px
    const overflow = await customer.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('390px demo references for side-by-side comparison', async ({ browser }) => {
    test.skip(!shotsDir, 'only when FINDABILITY_SHOTS_DIR is set');
    const ctx = await newCtx(browser, base, 390);
    const page = await ctx.newPage();
    await page.goto('/demo/index.html', { waitUntil: 'load' });
    await page.waitForTimeout(500);
    const popX = page.locator('[data-act="popX"]');
    if (await popX.isVisible().catch(() => false)) await popX.click();
    await page.click('#vC');
    await page.waitForTimeout(300);
    await shot(page, 'findability-demo-hub.png');
    await ctx.close();
  });
});
