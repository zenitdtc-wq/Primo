import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const TARGET = process.env.TARGET || 'demo';

/**
 * P04 — Geboortedatum via drie native <select> (Dag · Maand · Jaar).
 * Runs against the real Primo app with mocked Supabase HTTP routes (TARGET=app).
 */
test.describe('P04 — Geboortedatum via dag/maand/jaar (mocked Supabase)', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const shotsDir = process.env.BIRTHDATE_SHOTS_DIR || '';

  async function mockSupabaseProfile(page: Page) {
    let storedBirthDate: string | null = null;
    let birthDateLocked = false;
    const capturedPatches: Array<Record<string, unknown>> = [];

    const fakeUser = {
      id: '00000000-0000-4000-8000-000000000404',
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
      const req = route.request();
      const url = req.url();
      const method = req.method();
      const json = (body: unknown, status = 200) =>
        route.fulfill({
          status,
          contentType: 'application/json',
          body: JSON.stringify(body),
        });

      if (url.includes('/auth/v1/otp')) return json({});
      if (url.includes('/auth/v1/verify')) return json(fakeSession);
      if (url.includes('/auth/v1/user')) return json(fakeUser);
      if (url.includes('/auth/v1/factors')) return json({ all: [], totp: [], phone: [] });

      if (url.includes('/rest/v1/profiles')) {
        if (method === 'PATCH') {
          const body = req.postDataJSON() as Record<string, unknown>;
          capturedPatches.push(body);
          if (typeof body.birth_date === 'string' && !birthDateLocked) {
            storedBirthDate = body.birth_date;
            birthDateLocked = true;
          }
          return json({
            id: fakeUser.id,
            display_name: String(body.display_name ?? 'Sofie Klant'),
            phone: null,
            birth_date: storedBirthDate,
            birth_date_locked: birthDateLocked,
            locale: String(body.locale ?? 'nl-BE'),
            is_admin: false,
          });
        }
        return json({
          id: fakeUser.id,
          display_name: 'Sofie Klant',
          phone: null,
          birth_date: storedBirthDate,
          birth_date_locked: birthDateLocked,
          locale: 'nl-BE',
          is_admin: false,
        });
      }

      if (url.includes('/rest/v1/rpc/my_venues')) return json([]);
      if (url.includes('/rest/v1/')) return json([]);
      return json({});
    });

    return { capturedPatches };
  }

  test('Profile /me: 14/maart/1987 -> 1987-03-14, clearable, tap targets >= 44px, keyboard, 390px screenshot', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();
    const { capturedPatches } = await mockSupabaseProfile(page);

    // Sign in via mocked OTP flow -> lands on /me
    await page.goto('/login', { waitUntil: 'networkidle' });
    await page.getByTestId('auth-email-input').fill('klant@voorbeeld.be');
    await page.getByTestId('auth-send-code-btn').click();
    await page.getByTestId('auth-code-input').fill('12345678');
    await page.getByTestId('auth-verify-code-btn').click();
    await page.waitForURL('**/me', { timeout: 15_000 });

    const daySelect = page.getByTestId('birthdate-day');
    const monthSelect = page.getByTestId('birthdate-month');
    const yearSelect = page.getByTestId('birthdate-year');

    await expect(daySelect).toBeVisible();
    await expect(monthSelect).toBeVisible();
    await expect(yearSelect).toBeVisible();

    // Starts empty + shows optional explanation
    await expect(daySelect).toHaveValue('');
    await expect(monthSelect).toHaveValue('');
    await expect(yearSelect).toHaveValue('');
    await expect(page.getByTestId('birthdate-hint')).toContainText(
      'Alleen nodig voor aanbod met leeftijdsgrens (bv. alcohol).',
    );

    // Tap targets >= 44px
    for (const loc of [daySelect, monthSelect, yearSelect]) {
      const box = await loc.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }

    // Zero horizontal overflow at 390px
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(2);

    // Keyboard tab order: Day -> Month -> Year
    await daySelect.focus();
    await expect(daySelect).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(monthSelect).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(yearSelect).toBeFocused();

    if (shotsDir) {
      fs.mkdirSync(shotsDir, { recursive: true });
      await page.screenshot({
        path: path.join(shotsDir, 'birthdate-empty-390.png'),
        fullPage: false,
      });
    }

    // Select 14 / maart / 1987
    await daySelect.selectOption('14');
    await monthSelect.selectOption({ label: 'maart' });
    await yearSelect.selectOption('1987');

    // Clear ("Wissen") resets all three selects back to empty
    const clearBtn = page.getByTestId('birthdate-clear');
    await expect(clearBtn).toBeVisible();
    const clearBox = await clearBtn.boundingBox();
    expect(clearBox).not.toBeNull();
    expect(clearBox!.height).toBeGreaterThanOrEqual(44);
    await clearBtn.click();
    await expect(daySelect).toHaveValue('');
    await expect(monthSelect).toHaveValue('');
    await expect(yearSelect).toHaveValue('');
    await expect(clearBtn).toBeHidden();

    // Select 14 / maart / 1987 again, screenshot, and save
    await daySelect.selectOption('14');
    await monthSelect.selectOption({ label: 'maart' });
    await yearSelect.selectOption('1987');

    if (shotsDir) {
      await page.screenshot({
        path: path.join(shotsDir, 'birthdate-filled-390.png'),
        fullPage: false,
      });
    }

    await page.getByTestId('profile-save-btn').click();
    await expect(page.getByTestId('profile-status-banner')).toContainText('Opgeslagen.');

    expect(capturedPatches.length).toBeGreaterThanOrEqual(1);
    expect(capturedPatches[0]).toMatchObject({
      birth_date: '1987-03-14',
    });

    // After reload/refreshAuth, birth date is locked & preserved
    await expect(daySelect).toBeDisabled();
    await expect(monthSelect).toBeDisabled();
    await expect(yearSelect).toBeDisabled();
    await expect(daySelect).toHaveValue('14');
    await expect(monthSelect).toHaveValue('3');
    await expect(yearSelect).toHaveValue('1987');

    // Also capture demo reference screen at 390px when shotsDir is set (UI-regel comparison)
    if (shotsDir) {
      await page.goto('/demo/index.html', { waitUntil: 'networkidle' });
      await page.waitForTimeout(300);
      await page.screenshot({
        path: path.join(shotsDir, 'demo-reference-390.png'),
        fullPage: false,
      });
    }

    await ctx.close();
  });
});
