import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const TARGET = process.env.TARGET || 'demo';

/**
 * P03 — Auth code fallback, 6–10 digit OTP, HTTP 500 messaging & 390px visual QA.
 * Runs against the real Primo app with mocked Supabase HTTP endpoints (no live DB/SMTP calls).
 */
test.describe('P03 — Auth code fallback & OTP (mocked Supabase)', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const shotsDir = process.env.AUTH_SHOTS_DIR || '';

  async function mockSupabaseAuth(
    page: Page,
    options: {
      otpStatus?: number;
      expectedToken?: string;
    } = {},
  ) {
    const otpStatus = options.otpStatus ?? 200;
    const expectedToken = options.expectedToken ?? '12345678';
    const capturedVerifyPayloads: Array<Record<string, unknown>> = [];

    const fakeUser = {
      id: '00000000-0000-4000-8000-000000000123',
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

      if (url.includes('/auth/v1/otp')) {
        if (otpStatus >= 500) {
          return json(
            {
              code: 'unexpected_failure',
              error_code: 'unexpected_failure',
              msg: 'Error sending magic link email',
              message: 'Error sending magic link email',
            },
            otpStatus,
          );
        }
        return json({});
      }

      if (url.includes('/auth/v1/verify')) {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        capturedVerifyPayloads.push(body);
        if (body.token === expectedToken) {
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

      if (url.includes('/auth/v1/token')) {
        return json(
          {
            code: 'validation_failed',
            error_code: 'validation_failed',
            msg: 'both auth code and code verifier should be non-empty',
            message: 'both auth code and code verifier should be non-empty',
          },
          400,
        );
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
        return json([]);
      }

      if (url.includes('/rest/v1/')) {
        return json([]);
      }

      return json({});
    });

    return { capturedVerifyPayloads };
  }

  test('Login screen: sends code, shows same-screen 8-digit code input + spam hint + 60s countdown, logs in', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();
    const { capturedVerifyPayloads } = await mockSupabaseAuth(page, {
      otpStatus: 200,
      expectedToken: '12345678',
    });

    await page.goto('/login', { waitUntil: 'networkidle' });
    await page.getByTestId('auth-email-input').fill('klant@voorbeeld.be');
    await page.getByTestId('auth-send-code-btn').click();

    await expect(page.getByTestId('auth-code-sent-banner')).toBeVisible();
    await expect(page.getByTestId('auth-spam-hint')).toContainText(
      'Niets gekregen? Kijk ook in je spam.',
    );
    await expect(page.getByTestId('auth-email-input')).toBeVisible();
    await expect(page.getByTestId('auth-code-input')).toBeVisible();
    await expect(page.getByTestId('auth-resend-code-btn')).toBeDisabled();
    await expect(page.getByTestId('auth-resend-code-btn')).toContainText(/Stuur een nieuwe code \(\d+s\)/);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(2);

    if (shotsDir) {
      fs.mkdirSync(shotsDir, { recursive: true });
      await page.screenshot({
        path: path.join(shotsDir, 'auth-a-code-sent-390.png'),
        fullPage: false,
      });
    }

    // Enter 8-digit code with space -> verifies full 8 digits and logs in
    await page.getByTestId('auth-code-input').fill('1234 5678');
    await expect(page.getByTestId('auth-code-input')).toHaveValue('12345678');
    await page.getByTestId('auth-verify-code-btn').click();

    await page.waitForURL('**/me', { timeout: 15_000 });
    expect(capturedVerifyPayloads[0]).toMatchObject({
      email: 'klant@voorbeeld.be',
      token: '12345678',
      type: 'email',
    });

    await ctx.close();
  });

  test('Callback screen: failed PKCE link in another browser strips ?code=, shows code fallback, logs in to next', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();
    const { capturedVerifyPayloads } = await mockSupabaseAuth(page, {
      otpStatus: 200,
      expectedToken: '87654321',
    });

    await page.goto('/auth/callback?code=fake-pkce-code&next=%2Fme', { waitUntil: 'networkidle' });

    await expect(page.getByTestId('auth-callback-error')).toContainText(
      'Deze link werkt niet in deze browser. Typ de code uit je mail hieronder, of open de link in de browser waar je hem aanvroeg.',
    );
    await expect(page.getByTestId('auth-email-input')).toBeVisible();
    await expect(page.getByTestId('auth-code-input')).toBeVisible();
    await expect(page.getByTestId('auth-resend-code-btn')).toHaveText('Stuur een nieuwe code');

    // ?code= must be stripped from the address bar
    expect(page.url()).not.toContain('code=');

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(2);

    if (shotsDir) {
      fs.mkdirSync(shotsDir, { recursive: true });
      await page.screenshot({
        path: path.join(shotsDir, 'auth-b-callback-fallback-390.png'),
        fullPage: false,
      });
    }

    await page.getByTestId('auth-email-input').fill('klant@voorbeeld.be');
    await page.getByTestId('auth-code-input').fill('87654321');
    await page.getByTestId('auth-verify-code-btn').click();

    await page.waitForURL('**/me', { timeout: 15_000 });
    expect(capturedVerifyPayloads[0]).toMatchObject({
      email: 'klant@voorbeeld.be',
      token: '87654321',
      type: 'email',
    });

    await ctx.close();
  });

  test('Login screen: HTTP 500 from /otp shows clear retry-in-a-minute error', async ({ browser }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();
    await mockSupabaseAuth(page, { otpStatus: 500 });

    await page.goto('/login', { waitUntil: 'networkidle' });
    await page.getByTestId('auth-email-input').fill('klant@voorbeeld.be');
    await page.getByTestId('auth-send-code-btn').click();

    await expect(page.getByTestId('auth-error-banner')).toContainText(
      'We konden je mail nu niet versturen. Probeer het over een minuut opnieuw.',
    );

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(2);

    if (shotsDir) {
      fs.mkdirSync(shotsDir, { recursive: true });
      await page.screenshot({
        path: path.join(shotsDir, 'auth-c-otp-500-390.png'),
        fullPage: false,
      });
    }

    await ctx.close();
  });
});
