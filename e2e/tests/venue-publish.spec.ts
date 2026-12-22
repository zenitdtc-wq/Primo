import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const TARGET = process.env.TARGET || 'demo';
const LOCAL_STACK = process.env.PRIMO_LOCAL_STACK === '1';
const shotsDir = process.env.PUBLISH_SHOTS_DIR || '';
const tag = `pub${Date.now().toString(36)}`;

function psql(sql: string): string {
  return execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_primo', 'psql', '-q', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tA'],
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
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

/**
 * Signs in a real local Supabase user via GoTrue password grant and seeds
 * localStorage so the SPA boots authenticated on the local stack.
 */
async function signInLocalUser(page: Page, baseUrl: string, email: string, password: string) {
  const apiUrl = process.env.VITE_SUPABASE_URL || 'http://127.0.0.1:54321';
  const anonKey =
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_TEST_PUBLISHABLE_KEY ||
    'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';

  const res = await fetch(`${apiUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    throw new Error(`local signIn failed: ${res.status} ${await res.text()}`);
  }
  const session = (await res.json()) as Record<string, unknown>;
  const storageKey = `sb-127-auth-token`;

  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.evaluate(
    ({ key, value }) => {
      window.localStorage.setItem(key, JSON.stringify(value));
    },
    { key: storageKey, value: session },
  );
}

test.describe('Venue publish / unpublish workflow (real app, local stack)', () => {
  test.skip(
    TARGET !== 'app' || !LOCAL_STACK,
    'Runs with TARGET=app and PRIMO_LOCAL_STACK=1 (local Supabase)',
  );
  test.describe.configure({ mode: 'serial' });

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const ownerEmail = `owner-${tag}@example.test`;
  const ownerPassword = `Pw-${tag}-x9!`;
  let venueId = '';
  let venueSlug = '';
  let ownerId = '';

  test.beforeAll(async () => {
    const apiUrl = process.env.VITE_SUPABASE_URL || 'http://127.0.0.1:54321';
    const serviceKey =
      process.env.SUPABASE_TEST_SERVICE_ROLE_KEY ||
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';

    const userRes = await fetch(`${apiUrl}/auth/v1/admin/users`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: ownerEmail,
        password: ownerPassword,
        email_confirm: true,
        user_metadata: { display_name: 'Rita Test' },
      }),
    });
    const userJson = (await userRes.json()) as { id: string };
    ownerId = userJson.id;

    // Create a fresh draft venue owned by this user
    venueSlug = `cafe-${tag}`;
    venueId = psql(`
      WITH cat AS (SELECT id FROM public.categories WHERE slug = 'cafe' LIMIT 1),
      ins AS (
        INSERT INTO public.venues (slug, name, category_id, business_type, look_slug, city, status, pilot_status)
        SELECT '${venueSlug}', 'Café ${tag}', cat.id, 'horeca', 'cartoon', 'Turnhout', 'draft', 'pilot'
        FROM cat
        RETURNING id
      )
      INSERT INTO public.venue_staff (venue_id, user_id, role, display_name, active)
      SELECT ins.id, '${ownerId}'::uuid, 'owner', 'Rita Test', true
      FROM ins
      RETURNING venue_id::text;
    `);
  });

  test.afterAll(() => {
    if (venueId) {
      psql(`DELETE FROM public.venues WHERE id = '${venueId}'::uuid;`);
    }
    if (ownerId) {
      psql(`DELETE FROM auth.users WHERE id = '${ownerId}'::uuid;`);
    }
  });

  test('captures 390px demo reference screenshots when PUBLISH_SHOTS_DIR is set', async ({ page }) => {
    test.skip(!shotsDir, 'only when PUBLISH_SHOTS_DIR is set');
    const demo = 'file://' + path.resolve(__dirname, '../../public/demo/index.html');
    await page.route('**/*', (r) =>
      /fonts\.g|qrcode|jsqr/.test(r.request().url())
        ? r.fulfill({ body: '', contentType: 'text/plain' })
        : r.continue(),
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(demo);
    await page.waitForTimeout(450);
    // Close welcome popup if open
    await page.evaluate(() => {
      const btn = document.querySelector('[data-act=popX]') as HTMLElement | null;
      if (btn) btn.click();
    });
    await shot(page, 'demo-customer-390.png');
    // Switch to owner view in demo
    await page.evaluate(() => {
      const sw = document.querySelector('[data-act=asOwner], [data-mode=owner]') as HTMLElement | null;
      if (sw) sw.click();
    });
    await page.waitForTimeout(350);
    await shot(page, 'demo-owner-390.png');
  });

  test('anonymous visitor sees "Deze zaak is tijdelijk niet online" for draft venue, never "bestaat niet"', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${base}/v/${venueSlug}`);
    const offline = page.getByTestId('hub-venue-offline');
    await expect(offline).toBeVisible({ timeout: 15000 });
    await expect(offline).toContainText('Deze zaak is tijdelijk niet online');
    await expect(offline).not.toContainText('bestaat niet');
    await noOverflow(page);
    await shot(page, 'app-offline-390.png');
  });

  test('owner sees draft status badge, publish checklist in Studio and /zaak, preview banner on draft, and live page after publish', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInLocalUser(page, base, ownerEmail, ownerPassword);

    // 1. Studio header badge & trial checklist
    await page.goto(`${base}/studio/${venueSlug}`);
    const badge = page.getByTestId('studio-venue-status-badge');
    await expect(badge).toBeVisible({ timeout: 15000 });
    await expect(badge).toContainText('Nog niet online');
    await expect(page.getByTestId('studio-checklist-publish')).toBeVisible();
    await noOverflow(page);

    // Click checklist CTA -> Gegevens publish panel
    await page.getByTestId('studio-checklist-publish').click();
    await expect(page.getByTestId('studio-publish-panel')).toBeVisible();
    await expect(page.getByTestId('venue-publish-btn')).toBeDisabled();
    await expect(page.getByTestId('publish-checklist-opening-hours')).toHaveAttribute('data-ok', 'false');
    await noOverflow(page);
    await shot(page, 'app-studio-publish-390.png');

    // Acknowledge "Uren nog niet bekend" -> button enabled -> aal1 opens inline MfaGate
    await page.getByTestId('publish-hours-unknown-ack').check();
    await expect(page.getByTestId('venue-publish-btn')).toBeEnabled();
    await page.getByTestId('venue-publish-btn').click();
    await expect(page.getByTestId('venue-publish-mfa-gate')).toBeVisible();

    // 2. /zaak status badge + publish drawer
    await page.goto(`${base}/zaak/${venueSlug}?zaak=v2`);
    await expect(page.getByTestId('owner-app-status-badge')).toContainText('Nog niet online', {
      timeout: 15000,
    });
    await noOverflow(page);
    await shot(page, 'app-zaak-draft-390.png');
    await page.getByTestId('owner-app-open-publish').click();
    await expect(page.getByTestId('studio-publish-panel')).toBeVisible();
    await shot(page, 'app-zaak-publish-drawer-390.png');

    // 3. Owner preview banner works on draft venue
    await page.goto(`${base}/v/${venueSlug}?preview=owner`);
    await expect(page.getByTestId('hub-owner-preview-banner')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('hub-owner-preview-draft')).toBeVisible();
    await noOverflow(page);
    await shot(page, 'app-owner-preview-draft-390.png');

    // 4. Publish via set_venue_status (simulating verified aal2 session in DB) -> Studio shows Online, anon sees live page
    psql(`
      BEGIN;
      SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claims', jsonb_build_object(
        'sub', '${ownerId}',
        'role', 'authenticated',
        'aal', 'aal2'
      )::text, true);
      SELECT public.set_venue_status('${venueId}'::uuid, 'published', true);
      COMMIT;
    `);

    await page.goto(`${base}/studio/${venueSlug}?tab=details`);
    await expect(page.getByTestId('studio-venue-status-badge')).toContainText('Online', {
      timeout: 15000,
    });
    await expect(page.getByTestId('venue-unpublish-btn')).toBeVisible();
    await shot(page, 'app-studio-online-390.png');
  });

  test('anonymous visitor sees the live venue page once published', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${base}/v/${venueSlug}`);
    await expect(page.getByTestId('hub-venue-offline')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: `Café ${tag}` })).toBeVisible({ timeout: 15000 });
    await noOverflow(page);
    await shot(page, 'app-customer-published-390.png');
  });
});
