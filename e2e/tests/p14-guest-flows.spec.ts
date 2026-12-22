import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const TARGET = process.env.TARGET || 'demo';
const LOCAL_STACK = process.env.PRIMO_LOCAL_STACK === '1';

/**
 * P14 — Klanten zonder login (gastflows), against the REAL app on the LOCAL Supabase stack (never production):
 * build with VITE_SUPABASE_URL=http://127.0.0.1:54321 + local publishable key, `vite preview` on PRIMO_URL,
 * PRIMO_LOCAL_STACK=1. Uses `docker exec supabase_db_primo psql` for fixtures / the queued guest code mail and the
 * local Mailpit (http://localhost:54324) for the Supabase Auth login code.
 * P14_SHOTS_DIR=<dir> writes 390px screenshots (app) next to the sales demo (public/demo/index.html).
 */

const CAFE = '11111111-1111-4111-8111-111111111101';
const SLUG = 'cafe-de-linde';
const MAILPIT = process.env.MAILPIT_URL || 'http://localhost:54324';
const shotsDir = process.env.P14_SHOTS_DIR || '';
const tag = `e2e${Date.now().toString(36)}`;

function psql(sql: string): string {
  return execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_primo', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tA'],
    { input: sql, encoding: 'utf8' },
  ).trim();
}

async function shot(page: Page, name: string) {
  if (!shotsDir) return;
  fs.mkdirSync(shotsDir, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(shotsDir, name), fullPage: false });
}

async function noOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

async function openOrderDrawer(page: Page) {
  await page.getByTestId('primo-button').click();
  await page.getByTestId('menu-item-order').click();
  await expect(page.getByTestId('detail')).toBeVisible();
}

async function latestAuthCode(email: string): Promise<string> {
  for (let i = 0; i < 30; i += 1) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
    const data = (await res.json()) as { messages?: Array<{ Subject: string }> };
    const subject = data.messages?.[0]?.Subject ?? '';
    const m = /(\d{6})/.exec(subject);
    if (m) return m[1]!;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no login code mail for ${email}`);
}

test.describe('P14 — gastflows zonder login (real app, local stack)', () => {
  test.skip(TARGET !== 'app' || !LOCAL_STACK, 'Runs with TARGET=app and PRIMO_LOCAL_STACK=1 (local Supabase + Mailpit)');
  test.describe.configure({ mode: 'serial' });

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';

  test.beforeAll(() => {
    psql(`DELETE FROM public.rate_counters WHERE key LIKE 'guest:%'; DELETE FROM public.guest_blocks;`);
  });

  test.afterAll(() => {
    psql(
      `DELETE FROM public.orders WHERE guest_email LIKE '%@${tag}.test' OR customer_name LIKE '${tag}%';
       DELETE FROM public.bookings WHERE guest_email LIKE '%@${tag}.test' OR customer_name LIKE '${tag}%';
       DELETE FROM public.notifications WHERE recipient_email LIKE '%@${tag}.test';
       DELETE FROM auth.users WHERE email LIKE '%@${tag}.test';
       DELETE FROM public.rate_counters WHERE key LIKE 'guest:%';`,
    );
  });

  test('demo reference screenshots (390px) for the UI comparison', async ({ page }) => {
    test.skip(!shotsDir, 'only when P14_SHOTS_DIR is set');
    const demo = 'file://' + path.resolve(__dirname, '../../public/demo/index.html');
    await page.route('**/*', (r) => (/fonts\.g|qrcode|jsqr/.test(r.request().url()) ? r.fulfill({ body: '', contentType: 'text/plain' }) : r.continue()));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(demo);
    await page.waitForTimeout(500);
    await shot(page, 'demo-01-start.png');
    const clickJs = (sel: string) => page.evaluate((s) => (document.querySelector(s) as HTMLElement | null)?.click(), sel);
    if (await page.locator('#pop.on').count()) await clickJs('[data-act=popX]');
    await clickJs('[data-act=menu]');
    await clickJs('.menu [data-sec="1"]');
    await clickJs('.menu [data-act=book]');
    await page.waitForTimeout(400);
    await shot(page, 'demo-02-booking.png');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await shot(page, 'demo-03-booking-who.png');
  });

  test('reserveren zonder login: naam + e-mail, bevestiging met persoonlijke link, annuleren via de link', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const email = `lotte@${tag}.test`;

    await page.goto(`/v/${SLUG}`, { waitUntil: 'networkidle' });
    await page.getByTestId('hub-cta-primary').click();
    await expect(page.getByTestId('booking-slot-grid')).toBeVisible();
    await expect(page.getByTestId('guest-contact')).toBeVisible();
    await expect(page.getByTestId('guest-news-optin')).not.toBeChecked();
    await expect(page).not.toHaveURL(/\/login/);

    await page.getByTestId('book-name').fill(`${tag} Lotte`);
    await page.getByTestId('guest-email').fill(email);
    await page.getByTestId('guest-phone').fill('0470 12 34 56');
    await page.getByTestId('guest-contact').scrollIntoViewIfNeeded();
    await shot(page, 'app-02-booking-guest-form.png');
    await noOverflow(page);
    await page.getByTestId('book-submit').click();

    await expect(page.getByTestId('guest-booking-done')).toBeVisible();
    await page.getByTestId('guest-booking-done').scrollIntoViewIfNeeded();
    await shot(page, 'app-03-booking-done.png');

    // stored as guest, confirmation mail queued with personal link, phone normalised
    expect(psql(`SELECT customer_id IS NULL, guest_phone FROM public.bookings WHERE guest_email = '${email}';`)).toBe('t|+32470123456');
    expect(psql(`SELECT count(*) FROM public.notifications WHERE recipient_email = '${email}' AND template = 'booking.confirmed' AND payload ? 'secret_url';`)).toBe('1');

    await page.getByTestId('guest-booking-manage-link').click();
    await expect(page).toHaveURL(/\/reservatie\/[0-9a-f]{32}$/);
    await expect(page.getByTestId('guest-manage-status')).toHaveAttribute('data-status', 'confirmed');
    await shot(page, 'app-04-manage-booking.png');
    await noOverflow(page);

    await page.getByTestId('guest-manage-cancel').click();
    await page.getByTestId('guest-manage-cancel-confirm').click();
    await expect(page.getByTestId('guest-manage-status')).toHaveAttribute('data-status', 'cancelled');
    expect(psql(`SELECT status FROM public.bookings WHERE guest_email = '${email}';`)).toBe('cancelled');
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test('vooraf bestellen zonder login: e-mailcode (6 cijfers), afhaaluur, bestelling volgen', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const email = `sam@${tag}.test`;
    const tomorrow = psql(`SELECT to_char((now() AT TIME ZONE 'Europe/Brussels')::date + 1, 'YYYY-MM-DD');`);

    await page.goto(`/v/${SLUG}`, { waitUntil: 'networkidle' });
    await openOrderDrawer(page);
    await page.getByTestId('menu-plus').first().click();
    await page.getByTestId('order-mode-pickup').click();
    await page.locator('input[type="date"]').first().fill(tomorrow);
    await expect(page.getByTestId('order-pickup-slot')).not.toHaveValue('');
    await expect(page.getByTestId('guest-preorder')).toBeVisible();
    await expect(page.getByTestId('order-submit')).toBeDisabled();

    await page.getByTestId('guest-name').fill(`${tag} Sam`);
    await page.getByTestId('guest-email').fill(email);
    await page.getByTestId('guest-code-send').click();
    await expect(page.getByTestId('guest-code-sent')).toContainText(email);
    await page.getByTestId('guest-code-box').scrollIntoViewIfNeeded();
    await shot(page, 'app-05-preorder-code.png');

    // The code mail sits in the queue (notify-dispatch sends it via Resend in production).
    const code = psql(`SELECT payload ->> 'code' FROM public.notifications WHERE recipient_email = '${email}' AND template = 'guest.email_code' ORDER BY created_at DESC LIMIT 1;`);
    expect(code).toMatch(/^\d{6}$/);
    await page.getByTestId('guest-code-input').fill(code);
    await page.getByTestId('guest-code-verify').click();
    await expect(page.getByTestId('guest-code-verified')).toBeVisible();
    await expect(page.getByTestId('order-submit')).toBeEnabled();
    await page.getByTestId('order-submit').click();

    await expect(page.getByTestId('guest-order-done')).toBeVisible();
    await shot(page, 'app-06-preorder-done.png');
    expect(psql(`SELECT status || '|' || (customer_id IS NULL)::text FROM public.orders WHERE guest_email = '${email}';`)).toBe('placed|true');

    await page.getByTestId('guest-order-manage-link').click();
    await expect(page).toHaveURL(/\/bestelling\/[0-9a-f]{32}$/);
    await expect(page.getByTestId('guest-manage-status')).toHaveAttribute('data-status', 'placed');
    await shot(page, 'app-07-manage-order.png');
    await noOverflow(page);
    await ctx.close();
  });

  test('Bestelcode aan de toog: geen gegevens nodig', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto(`/v/${SLUG}`, { waitUntil: 'networkidle' });
    await openOrderDrawer(page);
    await page.getByTestId('menu-plus').first().click();
    await page.getByTestId('order-mode-counter').click();
    await expect(page.getByTestId('guest-counter-hint')).toBeVisible();
    await expect(page.getByTestId('guest-preorder')).toHaveCount(0);
    await page.getByTestId('order-submit').click();
    await expect(page.getByTestId('order-code-display')).toBeVisible();
    await expect(page.getByTestId('order-code')).toContainText(/\d{4}/);
    await ctx.close();
  });

  test('stempel bewaren vraagt e-mail → code → ingelogd → gastreservatie koppelen', async ({ browser }) => {
    const email = `claim@${tag}.test`;
    // Earlier guest booking with the same e-mail (no account yet)
    const start = psql(
      `SELECT to_char((((now() AT TIME ZONE 'Europe/Brussels')::date + 3 + time '18:00') AT TIME ZONE 'Europe/Brussels') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');`,
    );
    psql(
      `SELECT set_config('request.headers', '{"x-forwarded-for":"198.51.100.14"}', false);
       SET ROLE service_role;
       SELECT public.create_guest_booking(p_venue_id := '${CAFE}', p_kind := 'table', p_start_at := '${start}', p_party_size := 2,
         p_guest_name := '${tag} Claim', p_guest_email := '${email}') IS NOT NULL;`,
    );

    const ctx = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto(`/v/${SLUG}`, { waitUntil: 'networkidle' });
    await page.getByTestId('hub-loyalty-cta').click();
    await expect(page.getByTestId('drawer-stamps-panel')).toBeVisible();
    await expect(page.getByTestId('stamps-guest-signin')).toContainText('geen wachtwoord');
    await expect(page).not.toHaveURL(/\/login/);
    await page.getByTestId('stamps-guest-signin-email').fill(email);
    const ts = page.getByTestId('turnstile-widget');
    if (await ts.count()) {
      await expect(ts.first()).toHaveAttribute('data-turnstile-state', 'ready', { timeout: 20_000 });
    }
    await shot(page, 'app-08-stamp-invite.png');
    await page.getByTestId('stamps-guest-signin-send').click();

    const code = await latestAuthCode(email);
    await page.getByTestId('stamps-guest-signin-code').fill(code);
    await page.getByTestId('stamps-guest-signin-verify').click();
    // Signed in right here (no redirect): the stamp card now offers the personal member code.
    await expect(page.getByTestId('hub-my-code')).toBeVisible();
    await expect(page).not.toHaveURL(/\/login/);

    await expect(page.getByTestId('guest-claim-prompt')).toBeVisible({ timeout: 15_000 });
    await shot(page, 'app-09-claim-prompt.png');
    await page.getByTestId('guest-claim-accept').click();
    await expect(page.getByTestId('guest-claim-done')).toBeVisible();
    expect(
      psql(`SELECT (b.customer_id = u.id)::text FROM public.bookings b JOIN auth.users u ON lower(u.email) = '${email}' WHERE b.customer_name = '${tag} Claim';`),
    ).toBe('true');
    await ctx.close();
  });

  test('Primo-code scannen opent de pagina zonder automatische check-in', async ({ browser }) => {
    const code = psql(`SELECT primo_code FROM public.venues WHERE id = '${CAFE}';`);
    const before = psql(`SELECT count(*) FROM public.follows WHERE venue_id = '${CAFE}';`);
    const ctx = await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto(`/q/${code}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('primo-code-choice-sheet')).toBeVisible();
    await expect(page.getByTestId('primo-code-open-venue')).toBeVisible();
    await expect(page).not.toHaveURL(/\/login/);
    expect(psql(`SELECT count(*) FROM public.follows WHERE venue_id = '${CAFE}';`)).toBe(before);
    await ctx.close();
  });
});
