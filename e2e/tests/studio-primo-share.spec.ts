import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const TARGET = process.env.TARGET || 'demo';

/**
 * Studio -> Primo-code owner share controls QA on the real Primo app:
 * - Owner sees "Deel via WhatsApp", "Kopieer link" (+ "Gekopieerd"), and "Download QR (PNG)"
 * - Staff and Viewer do NOT see those share controls
 * - 390px phone screenshot with zero horizontal overflow
 */
test.describe('Studio Primo-code share controls (role gating + 390px visual QA)', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const shotsDir = process.env.SHARE_SHOTS_DIR || '';

  async function mockStudioSession(page: Page, role: 'owner' | 'staff' | 'viewer') {
    const fakeUser = {
      id: '00000000-0000-4000-8000-000000000099',
      aud: 'authenticated',
      role: 'authenticated',
      email: `${role}@example.com`,
      app_metadata: { provider: 'email' },
      user_metadata: { display_name: `Test ${role}` },
      created_at: '2026-12-01T10:00:00.000Z',
    };
    const fakeSession = {
      access_token: 'fake-access-token',
      refresh_token: 'fake-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: fakeUser,
    };

    // Intercept Supabase Auth & PostgREST endpoints cleanly (no live DB calls)
    await page.route('**/*.supabase.co/**', async (route) => {
      const url = route.request().url();
      const accept = route.request().headers()['accept'] || '';
      const isSingle = accept.includes('vnd.pgrst.object+json');
      const json = (body: unknown) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(body),
        });

      if (url.includes('/auth/v1/user')) {
        return json(fakeUser);
      }
      if (url.includes('/auth/v1/factors')) {
        return json({ all: [], totp: [], phone: [] });
      }
      if (url.includes('/rest/v1/profiles')) {
        return json({
          id: fakeUser.id,
          display_name: `Test ${role}`,
          phone: null,
          birth_date: null,
          birth_date_locked: false,
          locale: 'nl-BE',
          is_admin: false,
        });
      }
      if (url.includes('/rest/v1/venues')) {
        return json({
          id: '11111111-1111-4111-8111-111111111199',
          name: 'Bakkerij De Zon',
          slug: 'bakkerij-de-zon',
          category_id: null,
          business_type: 'shop',
          look_slug: 'markt',
          accent_color: '#C98B2B',
          cover_url: null,
          cover_focal_x: 0.5,
          cover_focal_y: 0.5,
          tagline: 'Vers zuurdesembrood en patisserie.',
          tone: 'normal',
          plan: 'pro',
          draft_config: {},
          published_config: {},
          primo_code: '7K4Q2M',
          created_at: '2026-12-01T10:00:00.000Z',
        });
      }
      if (url.includes('/rest/v1/venue_staff')) {
        const member = {
          venue_id: '11111111-1111-4111-8111-111111111199',
          user_id: fakeUser.id,
          role,
          display_name: `Test ${role}`,
          active: true,
        };
        return json(isSingle ? member : [member]);
      }
      if (url.includes('/rest/v1/welcome_packs')) {
        return json({
          status: 'delivered',
          delivery_method: 'hand',
          delivered_at: '2026-12-02T10:00:00.000Z',
          reorder_requested_at: null,
        });
      }
      if (url.includes('/rest/v1/venue_settings')) {
        return json({
          booking: {},
          checkin: { session_hours: 3, checkin_via_code_paused: false, table_numbers_enabled: false },
          look: {},
          shop: {},
          ordering: {},
        });
      }
      if (url.includes('/rest/v1/venue_live')) {
        return json({ crowd_level: 1, bubble: '' });
      }
      if (url.includes('/rest/v1/rpc/')) {
        return json([]);
      }
      return json(isSingle ? null : []);
    });

    // Seed localStorage auth token before app boots
    await page.addInitScript((sessionData) => {
      localStorage.setItem(
        'sb-rwjqiouoltgaxpnubito-auth-token',
        JSON.stringify(sessionData),
      );
    }, fakeSession);
  }

  test('owner sees WhatsApp, Copy ("Gekopieerd"), and QR PNG download buttons + 390px screenshot', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await ctx.newPage();
    await mockStudioSession(page, 'owner');

    await page.goto('/studio/bakkerij-de-zon', { waitUntil: 'networkidle' });
    await page.getByTestId('studio-tab-primo-code').click();

    await expect(page.getByTestId('studio-primo-code-panel')).toBeVisible();
    await expect(page.getByTestId('primo-share-section')).toBeVisible();
    await expect(page.getByTestId('primo-share-whatsapp')).toBeVisible();
    await expect(page.getByTestId('primo-copy-link')).toBeVisible();
    await expect(page.getByTestId('primo-download-qr-png')).toBeVisible();
    await expect(page.getByTestId('primo-permanent-url')).toContainText(
      'https://primoapp.org/q/7K4Q2M',
    );

    // Copy link -> "Gekopieerd"
    await page.getByTestId('primo-copy-link').click();
    await expect(page.getByTestId('primo-copy-feedback')).toContainText('Gekopieerd');

    // Download QR (PNG) triggers real PNG download
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('primo-download-qr-png').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('primo-bakkerij-de-zon-qr.png');

    // Zero horizontal overflow at 390px
    const overflow390 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow390).toBeLessThanOrEqual(2);

    if (shotsDir) {
      fs.mkdirSync(shotsDir, { recursive: true });
      await page.getByTestId('primo-share-section').scrollIntoViewIfNeeded();
      await page.screenshot({
        path: path.join(shotsDir, 'studio-primo-share-390px.png'),
        fullPage: false,
      });
    }

    await ctx.close();
  });

  for (const role of ['staff', 'viewer'] as const) {
    test(`${role} does NOT see share buttons in Studio -> Primo-code`, async ({ browser }) => {
      const ctx = await browser.newContext({
        baseURL: base,
        viewport: { width: 390, height: 844 },
      });
      const page = await ctx.newPage();
      await mockStudioSession(page, role);

      await page.goto('/studio/bakkerij-de-zon', { waitUntil: 'networkidle' });
      await page.getByTestId('studio-tab-primo-code').click();

      await expect(page.getByTestId('studio-primo-code-panel')).toBeVisible();
      await expect(page.getByTestId('primo-share-section')).toHaveCount(0);
      await expect(page.getByTestId('primo-share-whatsapp')).toHaveCount(0);
      await expect(page.getByTestId('primo-copy-link')).toHaveCount(0);
      await expect(page.getByTestId('primo-download-qr-png')).toHaveCount(0);

      await ctx.close();
    });
  }
});
