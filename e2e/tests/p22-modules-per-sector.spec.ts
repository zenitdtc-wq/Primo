import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loginWithCode, psql } from './support/localStack';

const TARGET = process.env.TARGET || 'demo';
const LOCAL_STACK = process.env.PRIMO_LOCAL_STACK === '1';
const shotsDir = process.env.P22_SHOTS_DIR || '';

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
  return browser.newContext({ baseURL: base, viewport: { width, height } });
}

test.describe('P22 — Optional modules per sector + Venue emblem (390px, local stack)', () => {
  test.skip(TARGET !== 'app' || !LOCAL_STACK, 'Runs with TARGET=app and PRIMO_LOCAL_STACK=1 (local Supabase + Mailpit)');
  test.describe.configure({ mode: 'serial' });

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const tag = `p22e${Date.now().toString(36)}`;
  const bakkerSlug = `${tag}-bakker`;
  const vakmanSlug = `${tag}-vakman`;
  let bakkerId = '';
  let vakmanId = '';
  let ownerId = '';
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

    bakkerId = psql(
      `INSERT INTO public.venues (slug, name, status, is_demo, look_slug, plan, business_type, category_id)
       VALUES (${q(bakkerSlug)}, ${q(`Bakkerij ${tag}`)}, 'published', false, 'cartoon', 'pro', 'shop',
               (SELECT id FROM public.categories WHERE slug = 'bakker'))
       RETURNING id;`,
    ).split('\n')[0]!.trim();

    vakmanId = psql(
      `INSERT INTO public.venues (slug, name, status, is_demo, look_slug, plan, business_type, category_id)
       VALUES (${q(vakmanSlug)}, ${q(`Loodgieter ${tag}`)}, 'published', false, 'cartoon', 'pro', 'quote',
               (SELECT id FROM public.categories WHERE slug = 'loodgieter-sanitair'))
       RETURNING id;`,
    ).split('\n')[0]!.trim();

    psql(
      `INSERT INTO public.venue_staff (venue_id, user_id, role, display_name, active) VALUES
        (${q(bakkerId)}, ${q(ownerId)}, 'owner', 'Bakker Jan', true),
        (${q(vakmanId)}, ${q(ownerId)}, 'owner', 'Bakker Jan', true);`,
    );

    // Seed 2 timed offers for bakker (different valid_until to verify earliest-end sort in Deze week)
    psql(
      `INSERT INTO public.posts (venue_id, type, title, body, valid_until, is_sample) VALUES
        (${q(bakkerId)}, 'offer', 'Weekdeal laat', '3+1 pistolet heel de week', now() + interval '4 days', false),
        (${q(bakkerId)}, 'offer', 'Weekdeal vroeg', '20% op rozijnenbrood', now() + interval '1 day', false);`,
    );

    // Seed 1 active today_deal + 1 tip for vakman directly in DB (should STAY HIDDEN because vakman modules are all OFF!)
    psql(
      `INSERT INTO public.posts (venue_id, type, title, body, starts_at, ends_at, valid_until, send_push, meta, is_sample) VALUES
        (${q(vakmanId)}, 'today_deal', 'Verborgen deal', 'Mag niet zichtbaar zijn', now(), now() + interval '2 hours', now() + interval '2 hours', false, '{}'::jsonb, false),
        (${q(vakmanId)}, 'tip', 'Verborgen tip', 'Mag niet zichtbaar zijn', NULL, NULL, NULL, false, '{"label_kind":"tip","ingredients":[]}'::jsonb, false);`,
    );
  });

  test.afterAll(async () => {
    const ids = [bakkerId, vakmanId].filter(Boolean);
    if (ids.length > 0) {
      const idList = ids.map(q).join(',');
      psql(
        `DELETE FROM public.notifications WHERE venue_id IN (${idList});
         DELETE FROM public.posts WHERE venue_id IN (${idList});
         DELETE FROM public.venue_settings WHERE venue_id IN (${idList});
         DELETE FROM public.venue_staff WHERE venue_id IN (${idList});
         DELETE FROM public.venue_events WHERE venue_id IN (${idList});
         DELETE FROM public.venues WHERE id IN (${idList});`,
      );
    }
    psql(`DELETE FROM auth.users WHERE email LIKE '%.${tag}@primo.test';`);
    await ownerCtx?.close();
    await customerCtx?.close();
  });

  test('Bakker Studio shows all 3 modules ON by default, creates Vandaag-deal & Recept, customer sees all 3 at 390px', async () => {
    await owner.goto(`/studio/${bakkerSlug}?tab=settings`, { waitUntil: 'networkidle' });
    await expect(owner.getByTestId('studio-modules-panel')).toBeVisible();
    await expect(owner.getByTestId('module-toggle-today_deal')).toBeChecked();
    await expect(owner.getByTestId('module-toggle-week_deals')).toBeChecked();
    await expect(owner.getByTestId('module-toggle-posts_tips')).toBeChecked();
    await assertNoHorizontalOverflow(owner, 'Studio Instellingen Modules 390px');
    await shot(owner, 'app-studio-modules-390.png');

    // Create a Vandaag-deal and a Recept on the Berichten tab
    await owner.goto(`/studio/${bakkerSlug}?tab=posts`, { waitUntil: 'networkidle' });
    await expect(owner.getByTestId('owner-today-deal-panel')).toBeVisible();
    await owner.getByTestId('today-deal-title').fill('2+1 verse croissants');
    await owner.getByTestId('today-deal-end-time').fill('23:59');
    await owner.getByTestId('today-deal-body').fill('Zolang de voorraad strekt.');
    await owner.getByTestId('today-deal-save').click();
    await expect(owner.getByTestId('owner-today-deal-active')).toBeVisible();

    await expect(owner.getByTestId('owner-tip-panel')).toBeVisible();
    await owner.getByTestId('tip-title-input').fill('Toast met vijgen');
    await owner.getByTestId('tip-body-input').fill('Rooster twee sneden desembrood kort.');
    await owner.getByTestId('tip-ingredients-input').fill('2 sneden desembrood\n2 verse vijgen');
    await expect(owner.getByTestId('tip-send-push')).not.toBeChecked();
    await owner.getByTestId('tip-save-btn').click();
    await expect(owner.getByTestId('owner-tip-panel')).toContainText('Toast met vijgen');

    // Customer opens /v/:bakkerSlug at 390px and sees all 3 modules
    await customer.goto(`/v/${bakkerSlug}`, { waitUntil: 'networkidle' });
    await expect(customer.getByTestId('hub-today-deal')).toBeVisible();
    await expect(customer.getByTestId('hub-today-deal-countdown')).toHaveText(/\d{2}:\d{2}:\d{2}/);
    await expect(customer.getByTestId('hub-week-deals')).toBeVisible();
    const weekCards = customer.getByTestId('hub-week-deal-card');
    await expect(weekCards).toHaveCount(2);
    await expect(weekCards.nth(0)).toContainText('Weekdeal vroeg');
    await expect(weekCards.nth(1)).toContainText('Weekdeal laat');
    await expect(customer.getByTestId('hub-tips-section')).toBeVisible();
    await expect(customer.getByTestId('hub-tip-card').first()).toContainText('Toast met vijgen');
    await expect(customer.getByTestId('hub-tip-ingredients')).toContainText('2 sneden desembrood');
    await assertNoHorizontalOverflow(customer, 'Bakker hub 390px');
    await shot(customer, 'app-bakker-hub-390.png');
  });

  test('Vakman has all 3 modules OFF by default and shows zero empty module blocks at 390px', async () => {
    await customer.goto(`/v/${vakmanSlug}`, { waitUntil: 'networkidle' });
    await expect(customer.getByTestId('hub-name')).toBeVisible();
    await expect(customer.getByTestId('hub-today-deal')).toHaveCount(0);
    await expect(customer.getByTestId('hub-week-deals')).toHaveCount(0);
    await expect(customer.getByTestId('hub-tips-section')).toHaveCount(0);
    await expect(customer.locator('body')).not.toContainText('Verborgen deal');
    await expect(customer.locator('body')).not.toContainText('Verborgen tip');
    await assertNoHorizontalOverflow(customer, 'Vakman hub 390px');
  });

  test('Toggling today_deal OFF in Studio hides it immediately on /v/:bakkerSlug', async () => {
    await owner.goto(`/studio/${bakkerSlug}?tab=settings`, { waitUntil: 'networkidle' });
    await owner.getByTestId('module-toggle-today_deal').uncheck();
    await expect(owner.getByTestId('module-toggle-today_deal')).not.toBeChecked();
    await owner.waitForTimeout(400);

    await customer.goto(`/v/${bakkerSlug}`, { waitUntil: 'networkidle' });
    await expect(customer.getByTestId('hub-today-deal')).toHaveCount(0);
    await expect(customer.getByTestId('hub-week-deals')).toBeVisible();
    await expect(customer.getByTestId('hub-tips-section')).toBeVisible();
  });

  test('Emblem upload (SVG -> 512x512 PNG < 150 KB) appears in /me, and removing restores neutral monogram', async () => {
    await owner.goto(`/studio/${bakkerSlug}?tab=settings`, { waitUntil: 'networkidle' });
    await expect(owner.getByTestId('studio-emblem-panel')).toBeVisible();

    const svgPayload = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="24" fill="#B5562B"/><circle cx="64" cy="64" r="36" fill="#FFCB21"/></svg>',
      'utf8',
    );

    await owner.getByTestId('emblem-file-input').setInputFiles({
      name: 'bakker-emblem.svg',
      mimeType: 'image/svg+xml',
      buffer: svgPayload,
    });

    await expect(owner.getByTestId('emblem-own-confirm')).toBeVisible();
    await owner.getByTestId('emblem-own-confirm').check();
    await owner.getByTestId('emblem-save-btn').click();
    await expect(owner.getByTestId('emblem-remove-btn')).toBeVisible();

    // Verify emblem appears on /me
    await owner.goto('/me', { waitUntil: 'networkidle' });
    const bakkerCard = owner.getByTestId('me-venue-card').filter({ hasText: `Bakkerij ${tag}` });
    await expect(bakkerCard.getByTestId('venue-emblem')).toBeVisible();
    await shot(owner, 'app-me-emblem-390.png');

    // Remove emblem -> verify /me returns to neutral monogram
    await owner.goto(`/studio/${bakkerSlug}?tab=settings`, { waitUntil: 'networkidle' });
    await owner.getByTestId('emblem-remove-btn').click();
    await expect(owner.getByTestId('emblem-remove-btn')).toHaveCount(0);

    await owner.goto('/me', { waitUntil: 'networkidle' });
    const bakkerCardAfter = owner.getByTestId('me-venue-card').filter({ hasText: `Bakkerij ${tag}` });
    await expect(bakkerCardAfter.getByTestId('venue-monogram')).toBeVisible();
    await expect(bakkerCardAfter.getByTestId('venue-emblem')).toHaveCount(0);
  });

  test('Capture demo 390px reference screenshot for side-by-side comparison', async () => {
    if (!shotsDir) return;
    await customer.goto('/demo/index.html', { waitUntil: 'networkidle' });
    await shot(customer, 'demo-hub-390.png');
  });
});
