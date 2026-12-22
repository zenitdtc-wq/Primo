import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loginWithCode, psql } from './support/localStack';

const TARGET = process.env.TARGET || 'demo';
const LOCAL_STACK = process.env.PRIMO_LOCAL_STACK === '1';
const shotsDir = process.env.P15_SHOTS_DIR || '';

const q = (v: string) => `'${v.replace(/'/g, "''")}'`;

async function shot(page: Page, name: string) {
  if (!shotsDir) return;
  fs.mkdirSync(shotsDir, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shotsDir, name), fullPage: false });
}

async function newCtx(browser: Browser, base: string, width = 390, height = 844): Promise<BrowserContext> {
  return browser.newContext({ baseURL: base, viewport: { width, height }, reducedMotion: 'reduce' });
}

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(2);
}

test.describe('P15 Chat v1 — customer <-> venue (real app, local stack, 2 contexts)', () => {
  test.skip(TARGET !== 'app' || !LOCAL_STACK, 'Runs with TARGET=app and PRIMO_LOCAL_STACK=1 (local Supabase + Mailpit)');
  test.describe.configure({ mode: 'serial' });

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const tag = `p15e${Date.now().toString(36)}`;
  const slug = `${tag}-de-kroon`;
  const venueName = `De Kroon ${tag}`;
  let venueId = '';
  let ownerId = '';
  let customerId = '';
  let ownerCtx: BrowserContext;
  let customerCtx: BrowserContext;
  let owner: Page;
  let customer: Page;

  test.beforeAll(async ({ browser }) => {
    ownerCtx = await newCtx(browser, base);
    customerCtx = await newCtx(browser, base);
    owner = await ownerCtx.newPage();
    customer = await customerCtx.newPage();

    ownerId = await loginWithCode(owner, `rita.${tag}@primo.test`, '/me');
    customerId = await loginWithCode(customer, `lotte.${tag}@primo.test`, '/me');

    venueId = psql(
      `INSERT INTO public.venues (slug, name, business_type, look_slug, status, is_demo, category_id, phone, address, city, timezone)
       VALUES (${q(slug)}, ${q(venueName)}, 'horeca', 'cartoon', 'published', false,
               (SELECT id FROM public.categories WHERE slug = 'cafe' LIMIT 1),
               '014 00 00 00', 'Grote Markt 12', 'Turnhout', 'Europe/Brussels')
       RETURNING id;`,
    )
      .split('\n')[0]!
      .trim();

    psql(`
      INSERT INTO public.venue_staff (venue_id, user_id, role, display_name, active)
      VALUES (${q(venueId)}, ${q(ownerId)}, 'owner', 'Rita', true);

      INSERT INTO public.venue_settings (venue_id, chat)
      VALUES (
        ${q(venueId)},
        '{"mode":"open","hours_enabled":false,"hours_from":"10:00","hours_until":"17:00","auto_reply_text":"","quick_replies":["Zeker welkom! Tot straks."]}'::jsonb
      )
      ON CONFLICT (venue_id) DO UPDATE SET chat = EXCLUDED.chat;

      INSERT INTO public.products (venue_id, name, category, base_price_cents, active)
      VALUES (${q(venueId)}, 'Tripel Karmeliet', 'Speciaalbier', 450, true);
    `);
  });

  test.afterAll(async () => {
    if (venueId) {
      psql(`
        DELETE FROM public.notifications WHERE venue_id = ${q(venueId)};
        DELETE FROM public.conversations WHERE venue_id = ${q(venueId)};
        DELETE FROM public.chat_blocks WHERE venue_id = ${q(venueId)};
        DELETE FROM public.follows WHERE venue_id = ${q(venueId)};
        DELETE FROM public.products WHERE venue_id = ${q(venueId)};
        DELETE FROM public.venue_settings WHERE venue_id = ${q(venueId)};
        DELETE FROM public.venue_staff WHERE venue_id = ${q(venueId)};
        DELETE FROM public.venue_events WHERE venue_id = ${q(venueId)};
        DELETE FROM public.venues WHERE id = ${q(venueId)};
      `);
    }
    psql(`DELETE FROM auth.users WHERE email LIKE '%.${tag}@primo.test';`);
    await ownerCtx?.close();
    await customerCtx?.close();
  });

  test('P07g onAskVenue opens chat, asks display name once, shows FAQ first, sends without auto-following, and Rita replies live from /zaak', async () => {
    // 1. Customer opens Over ons -> searches unlisted item -> clicks "Vraag het aan de zaak"
    await customer.goto(`/v/${slug}`, { waitUntil: 'networkidle' });
    await customer.getByTestId('page-tab-about').click();
    await customer.getByTestId('about-offering-search').fill('glutenvrij bier');
    await customer.getByTestId('about-ask-venue-btn').click();

    // 2. First-time display name prompt: "Hoe mag de zaak je noemen?"
    const prompt = customer.getByTestId('chat-display-name-prompt');
    await expect(prompt).toBeVisible();
    await expect(prompt).toContainText('Hoe mag de zaak je noemen?');
    await customer.getByTestId('chat-display-name-input').fill('lotte@test.be');
    await customer.getByTestId('chat-display-name-save').click();
    await expect(customer.getByTestId('chat-name-error')).toBeVisible();

    await customer.getByTestId('chat-display-name-input').fill('Lotte');
    await customer.getByTestId('chat-display-name-save').click();

    // 3. FAQ-first & prefilled sticky composer
    await expect(customer.getByTestId('chat-faq-first')).toBeVisible();
    const chatInput = customer.getByTestId('chat-input');
    await expect(chatInput).toBeVisible();
    await expect(chatInput).toHaveValue(/glutenvrij bier/i);
    await assertNoHorizontalOverflow(customer);

    await customer.getByTestId('chat-send').click();
    await expect(customer.getByTestId('chat-msg-me').first()).toContainText('glutenvrij bier');

    // Decision (3): NO auto-follow on first message in open mode
    const followCount = psql(
      `SELECT count(*) FROM public.follows WHERE venue_id = ${q(venueId)} AND customer_id = ${q(customerId)};`,
    );
    expect(followCount).toBe('0');

    // 4. Rita opens /zaak/:slug, sees tile-chats unread count = 1, opens inbox, replies with quick reply
    await owner.goto(`/zaak/${slug}?zaak=v2`, { waitUntil: 'networkidle' });
    const chatsTile = owner.getByTestId('tile-chats');
    await expect(chatsTile).toBeVisible();
    await expect(chatsTile).toContainText('1');
    await chatsTile.click();

    const row = owner.getByTestId('owner-chat-row').first();
    await expect(row).toBeVisible();
    await expect(row).toContainText('Lotte');
    await expect(row).not.toContainText(`lotte.${tag}@primo.test`);
    await row.click();

    await expect(owner.getByTestId('owner-chat-msg-customer').first()).toContainText('glutenvrij bier');
    await owner.getByTestId('owner-chat-quick-reply').first().click();
    await owner.getByTestId('owner-chat-send').click();
    await expect(owner.getByTestId('owner-chat-msg-venue').first()).toContainText('Zeker welkom!');
    await shot(owner, 'p15-app-owner-chat.png');
    await assertNoHorizontalOverflow(owner);

    // 5. Lotte sees Rita's reply live + one-time follow offer
    await expect(customer.getByTestId('chat-msg-them').first()).toContainText('Zeker welkom!', {
      timeout: 15_000,
    });
    await expect(customer.getByTestId('chat-msg-them').first()).toContainText(`Rita · ${venueName}`);
    await expect(customer.getByTestId('chat-follow-offer')).toBeVisible();
    await shot(customer, 'p15-app-customer-chat.png');

    // 320px responsive check
    await customer.setViewportSize({ width: 320, height: 640 });
    await assertNoHorizontalOverflow(customer);
    await customer.setViewportSize({ width: 390, height: 844 });
  });

  test('outside chat hours triggers auto-reply, owner can block customer, and mode=off hides chat (W23)', async () => {
    // Configure chat hours outside current Brussels hour
    const nowBrusselsHour = Number(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Brussels',
        hour: '2-digit',
        hourCycle: 'h23',
      }).format(new Date()),
    );
    const fromH = String((nowBrusselsHour + 6) % 24).padStart(2, '0');
    const untilH = String((nowBrusselsHour + 7) % 24).padStart(2, '0');
    psql(`
      UPDATE public.venue_settings
      SET chat = jsonb_set(
        jsonb_set(
          jsonb_set(
            jsonb_set(chat, '{hours_enabled}', 'true'::jsonb),
            '{hours_from}', to_jsonb(${q(`${fromH}:00`)}::text)
          ),
          '{hours_until}', to_jsonb(${q(`${untilH}:00`)}::text)
        ),
        '{auto_reply_text}', '"We zijn even dicht, we antwoorden morgen!"'::jsonb
      )
      WHERE venue_id = ${q(venueId)};
    `);

    await customer.goto(`/v/${slug}?chat=1`, { waitUntil: 'networkidle' });
    await expect(customer.getByTestId('chat-outside-hours')).toBeVisible();
    await customer.getByTestId('chat-input').fill('Tot hoe laat is de keuken open?');
    await customer.getByTestId('chat-send').click();
    await expect(customer.getByTestId('chat-msg-auto').first()).toContainText(
      'We zijn even dicht, we antwoorden morgen!',
      { timeout: 10_000 },
    );

    // Owner opens Studio -> Messages -> blocks Lotte -> Lotte is refused
    await owner.goto(`/studio/${slug}?tab=messages`, { waitUntil: 'networkidle' });
    await owner.getByTestId('owner-chat-row').first().click();
    await owner.getByTestId('owner-chat-block-btn').click();
    await expect(owner.getByTestId('owner-chat-feedback')).toBeVisible();

    await customer.getByTestId('chat-input').fill('Nog een bericht na blokkade');
    await customer.getByTestId('chat-send').click();
    await expect(customer.getByTestId('chat-error-banner')).toBeVisible();

    // Owner switches chat mode to OFF via Studio Settings (W23)
    await owner.getByTestId('studio-tab-settings').click();
    await owner.getByTestId('chat-mode-off').click();
    await expect(owner.getByTestId('chat-settings-feedback')).toBeVisible();

    await customer.goto(`/v/${slug}?chat=1`, { waitUntil: 'networkidle' });
    await expect(customer.getByTestId('chat-off-panel')).toContainText(/geen chat/i);
  });

  test('captures 390px sales demo screenshots alongside app screenshots when P15_SHOTS_DIR is set', async ({ browser }) => {
    test.skip(!shotsDir, 'Only runs when P15_SHOTS_DIR is provided');
    const demoCtx = await newCtx(browser, base, 430, 920);
    const page = await demoCtx.newPage();
    await page.goto('/demo/index.html', { waitUntil: 'networkidle' });
    // Dismiss spotlight popup if shown
    const popX = page.locator('#ph [data-act="popX"]');
    if (await popX.isVisible().catch(() => false)) {
      await popX.click();
    }
    await page.locator('#ph [data-act="menu"]').click();
    await page.locator('#ph [data-sec="3"]').click();
    await page.locator('#ph [data-act="chat"]').click();
    await page.waitForTimeout(300);
    await page.locator('#ph').screenshot({ path: path.join(shotsDir, 'p15-demo-customer-chat.png') });

    await page.locator('#vO').click();
    await page.locator('#ph [data-act="ochat"]').click();
    await page.waitForTimeout(300);
    await page.locator('#ph').screenshot({ path: path.join(shotsDir, 'p15-demo-owner-chat.png') });
    await demoCtx.close();
  });
});
