import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const TARGET = process.env.TARGET || 'demo';

/**
 * P03b — /auth/confirm with token_hash (cross-browser magic link + signup),
 * mailscanner protection button, redirect_to allowlist & error code-vangnet.
 * Runs against the real Primo app with mocked Supabase HTTP endpoints.
 */
test.describe('P03b — /auth/confirm token_hash (mocked Supabase)', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const shotsDir = process.env.AUTH_SHOTS_DIR || '';

  async function mockSupabaseConfirm(
    page: Page,
    options: {
      acceptTokenHash?: string | null;
      expectedOtpCode?: string;
      venues?: Array<Record<string, unknown>>;
    } = {},
  ) {
    const acceptTokenHash = options.acceptTokenHash === undefined ? 'x' : options.acceptTokenHash;
    const expectedOtpCode = options.expectedOtpCode ?? '123456';
    const venues = options.venues ?? [];
    const capturedVerifyPayloads: Array<Record<string, unknown>> = [];

    const fakeUser = {
      id: '00000000-0000-4000-8000-000000000456',
      aud: 'authenticated',
      role: 'authenticated',
      email: 'klant@voorbeeld.be',
      app_metadata: { provider: 'email' },
      user_metadata: { display_name: 'Sofie Klant' },
      created_at: '2026-12-01T10:00:00.000Z',
    };
    const fakeJwtPayload = Buffer.from(
      JSON.stringify({
        sub: fakeUser.id,
        aud: 'authenticated',
        role: 'authenticated',
        aal: 'aal1',
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ).toString('base64url');
    const fakeSession = {
      access_token: `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${fakeJwtPayload}.mock-sig`,
      refresh_token: 'mock-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: fakeUser,
    };

    await page.route('**/*.supabase.co/**', async (route) => {
      const url = route.request().url();
      const json = (body: unknown, status = 200) =>
        route.fulfill({
          status,
          contentType: 'application/json',
          body: JSON.stringify(body),
        });

      if (url.includes('/auth/v1/verify')) {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        capturedVerifyPayloads.push(body);

        if (typeof body.token_hash === 'string') {
          if (acceptTokenHash !== null && body.token_hash === acceptTokenHash) {
            return json(fakeSession);
          }
          return json(
            {
              code: 'otp_expired',
              error_code: 'otp_expired',
              msg: 'Email link is invalid or has expired',
              message: 'Email link is invalid or has expired',
            },
            403,
          );
        }

        if (body.token === expectedOtpCode) {
          return json(fakeSession);
        }
        return json(
          {
            code: 'otp_expired',
            error_code: 'otp_expired',
            msg: 'Token has expired or is invalid',
            message: 'Token has expired or is invalid',
          },
          403,
        );
      }

      if (url.includes('/auth/v1/otp')) {
        return json({});
      }

      if (url.includes('/auth/v1/user')) {
        return json(fakeUser);
      }

      if (url.includes('/auth/v1/factors')) {
        return json({ all: [], totp: [], phone: [] });
      }

      if (url.includes('/rest/v1/profiles')) {
        return json({
          id: fakeUser.id,
          display_name: 'Sofie Klant',
          phone: null,
          birth_date: null,
          birth_date_locked: false,
          locale: 'nl-BE',
          is_admin: false,
        });
      }

      if (url.includes('/rest/v1/rpc/my_venues')) {
        return json(venues);
      }

      if (url.includes('/rest/v1/')) {
        return json([]);
      }

      return json({});
    });

    return { capturedVerifyPayloads };
  }

  test('/auth/confirm?token_hash=x&type=email waits for button tap, verifies OTP, logs in, and strips query', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();
    const { capturedVerifyPayloads } = await mockSupabaseConfirm(page, {
      acceptTokenHash: 'x',
      venues: [],
    });

    await page.goto('/auth/confirm?token_hash=x&type=email', { waitUntil: 'networkidle' });

    const confirmBtn = page.getByTestId('auth-confirm-btn');
    await expect(confirmBtn).toBeVisible();
    await expect(confirmBtn).toHaveText('Inloggen bij Primo');

    // Mailscanner protection: no /auth/v1/verify request before user taps the button
    expect(capturedVerifyPayloads).toHaveLength(0);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(2);

    if (shotsDir) {
      fs.mkdirSync(shotsDir, { recursive: true });
      await page.screenshot({
        path: path.join(shotsDir, 'auth-confirm-ready-390.png'),
        fullPage: false,
      });
    }

    await confirmBtn.click();

    // Without next/redirect_to, customer with 0 venues lands on /me (normal post-login redirect)
    await page.waitForURL('**/me', { timeout: 15_000 });
    expect(page.url()).not.toContain('token_hash');
    expect(page.url()).not.toContain('type=');
    expect(capturedVerifyPayloads).toHaveLength(1);
    expect(capturedVerifyPayloads[0]).toMatchObject({
      token_hash: 'x',
      type: 'email',
    });

    // Verify Supabase session is persisted in localStorage
    const hasAuthToken = await page.evaluate(() =>
      Object.keys(window.localStorage).some(
        (k) => k.includes('auth-token') && Boolean(window.localStorage.getItem(k)),
      ),
    );
    expect(hasAuthToken).toBe(true);

    await ctx.close();
  });

  test('/auth/confirm?token_hash=signup-tok&type=signup sends type=signup and sends single-venue owner to /studio/:slug', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();
    const { capturedVerifyPayloads } = await mockSupabaseConfirm(page, {
      acceptTokenHash: 'signup-tok',
      venues: [
        {
          venue_id: '11111111-1111-4111-8111-111111111101',
          role: 'owner',
          name: 'Café De Linde',
          slug: 'cafe-de-linde',
          primo_code: 'LINDE1',
          look_slug: 'bistro',
          accent_color: '#E07A5F',
          status: 'published',
          pilot_status: 'pilot',
          sector_name_nl: 'Café',
          sector_name_en: 'Café',
          category_id: null,
          business_type: 'horeca',
          created_at: '2026-12-01T10:00:00.000Z',
        },
      ],
    });

    await page.goto('/auth/confirm?token_hash=signup-tok&type=signup', {
      waitUntil: 'networkidle',
    });

    expect(capturedVerifyPayloads).toHaveLength(0);
    await page.getByTestId('auth-confirm-btn').click();

    await page.waitForURL('**/studio/cafe-de-linde', { timeout: 15_000 });
    expect(page.url()).not.toContain('token_hash');
    expect(capturedVerifyPayloads[0]).toMatchObject({
      token_hash: 'signup-tok',
      type: 'signup',
    });

    await ctx.close();
  });

  test('/auth/confirm honors allowed redirect_to next path and blocks disallowed origins to /', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();
    await mockSupabaseConfirm(page, { acceptTokenHash: 'ok-hash', venues: [] });

    // 1) Allowed origin redirect_to with nested next=/me
    await page.goto(
      '/auth/confirm?token_hash=ok-hash&type=email&redirect_to=https%3A%2F%2Fprimoapp.org%2Fauth%2Fcallback%3Fnext%3D%252Fme',
      { waitUntil: 'networkidle' },
    );
    await page.getByTestId('auth-confirm-btn').click();
    await page.waitForURL('**/me', { timeout: 15_000 });
    expect(page.url()).not.toContain('redirect_to');

    // 2) Disallowed external origin redirect_to -> safe fallback to /
    await page.goto(
      '/auth/confirm?token_hash=ok-hash&type=magiclink&redirect_to=https%3A%2F%2Fevil.example%2Fphish',
      { waitUntil: 'networkidle' },
    );
    await page.getByTestId('auth-confirm-btn').click();
    await page.waitForURL((u) => u.pathname === '/' && u.search === '', { timeout: 15_000 });

    await ctx.close();
  });

  test('/auth/confirm shows error fallback with 123456 placeholder & resend button when link is expired/used', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();
    const { capturedVerifyPayloads } = await mockSupabaseConfirm(page, {
      acceptTokenHash: null,
      expectedOtpCode: '123456',
      venues: [],
    });

    await page.goto('/auth/confirm?token_hash=expired-hash&type=email&next=%2Fme', {
      waitUntil: 'networkidle',
    });
    await page.getByTestId('auth-confirm-btn').click();

    await expect(page.getByTestId('auth-confirm-error')).toHaveText(
      'Deze link is al gebruikt of verlopen. Vraag een nieuwe code aan.',
    );
    await expect(page.getByTestId('auth-resend-code-btn')).toHaveText('Stuur een nieuwe code');
    await expect(page.getByTestId('auth-code-input')).toHaveAttribute('placeholder', '123456');
    expect(page.url()).not.toContain('token_hash');

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(2);

    if (shotsDir) {
      fs.mkdirSync(shotsDir, { recursive: true });
      await page.screenshot({
        path: path.join(shotsDir, 'auth-confirm-error-390.png'),
        fullPage: false,
      });
    }

    await page.getByTestId('auth-email-input').fill('klant@voorbeeld.be');
    await page.getByTestId('auth-code-input').fill('123456');
    await page.getByTestId('auth-verify-code-btn').click();

    await page.waitForURL('**/me', { timeout: 15_000 });
    expect(capturedVerifyPayloads[1]).toMatchObject({
      email: 'klant@voorbeeld.be',
      token: '123456',
      type: 'email',
    });

    await ctx.close();
  });
});
