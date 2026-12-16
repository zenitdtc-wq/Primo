import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const TARGET = process.env.TARGET || 'demo';

/**
 * P13 — Zaakgegevens bij het aanmaken van een zaak (met en zonder KBO tijdens proef),
 * Studio Instellingen + proefkaart met KBO-herinnering (dag 27), en 390px demo-vergelijking.
 */
test.describe('P13 — Zaakgegevens bij aanmaken (mocked Supabase)', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const shotsDir = process.env.P13_SHOTS_DIR || '';

  async function mockOnboardingAndStudio(
    page: Page,
    options?: {
      kboNumber?: string | null;
      trialDaysAgo?: number;
      aal?: 'aal1' | 'aal2';
      initialLegalName?: string | null;
    },
  ) {
    const capturedOnboarding: Array<Record<string, unknown>> = [];
    const capturedUpdates: Array<Record<string, unknown>> = [];
    const createdAt = new Date(
      Date.now() - (options?.trialDaysAgo ?? 26) * 86_400_000,
    ).toISOString();

    let storedVenue = {
      id: '00000000-0000-4000-8000-000000001301',
      slug: 'bakkerij-turnhout',
      name: 'Bakkerij Turnhout',
      category_id: '00000000-0000-4000-8000-00000000c001',
      business_type: 'horeca',
      look_slug: 'bistro',
      accent_color: '#E07A5F',
      cover_url: null,
      cover_focal_x: 0.5,
      cover_focal_y: 0.5,
      tagline: 'Vers uit Turnhout',
      tone: 'normal',
      plan: 'basis',
      draft_config: {},
      published_config: {},
      primo_code: '7K4Q2M',
      kbo_number: options?.kboNumber ?? null,
      kbo_status: 'unverified',
      pilot_status: 'pilot',
      is_demo: false,
      email: null as string | null,
      phone: null as string | null,
      whatsapp: null as string | null,
      address: null as string | null,
      postcode: null as string | null,
      city: 'Turnhout',
      created_at: createdAt,
    };

    let storedBilling = {
      primo_email: 'uitbater@turnhout.be',
      billing_email: null as string | null,
      legal_name: (options?.initialLegalName ?? null) as string | null,
      billing_address: null as string | null,
    };

    const fakeUser = {
      id: '00000000-0000-4000-8000-000000001300',
      aud: 'authenticated',
      role: 'authenticated',
      email: 'uitbater@turnhout.be',
      app_metadata: { provider: 'email' },
      user_metadata: { display_name: 'Rita Bakker' },
      created_at: createdAt,
    };

    const buildAccessToken = (aal: 'aal1' | 'aal2') => {
      const payload = Buffer.from(
        JSON.stringify({
          sub: fakeUser.id,
          aud: 'authenticated',
          role: 'authenticated',
          aal,
          exp: Math.floor(Date.now() / 1000) + 3600,
        }),
      ).toString('base64url');
      return `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${payload}.mock-sig`;
    };

    const fakeSession = {
      access_token: buildAccessToken(options?.aal ?? 'aal1'),
      refresh_token: 'mock-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: fakeUser,
    };

    const liveCafeCategory = {
      id: '00000000-0000-4000-8000-00000000c001',
      slug: 'cafe',
      name_nl: 'Café & brasserie',
      name_en: 'Café & brasserie',
      group_nl: 'Eten & drinken',
      group_en: 'Food & drinks',
      business_type: 'horeca',
      look_slug: 'bistro',
      accent_color: '#E07A5F',
      tone: 'normal',
      status: 'live',
      pitch_nl: 'Bestellen, reserveren en stamgasten in één knop.',
      pitch_en: 'Ordering, booking and regulars in one button.',
      attention_nl: null,
      attention_verified: true,
      starter_allowed: true,
      regulated: false,
      preorder_default: false,
      extra_capabilities: [],
      sort_order: 1,
    };

    await page.route('**/*.supabase.co/**', async (route) => {
      const req = route.request();
      const url = req.url();
      const json = (body: unknown, status = 200) =>
        route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

      if (url.includes('/auth/v1/otp')) return json({});
      if (url.includes('/auth/v1/verify')) return json(fakeSession);
      if (url.includes('/auth/v1/user')) return json(fakeUser);
      if (url.includes('/auth/v1/factors')) return json({ all: [], totp: [], phone: [] });

      if (url.includes('/rest/v1/profiles')) {
        return json({
          id: fakeUser.id,
          display_name: 'Rita Bakker',
          phone: null,
          birth_date: null,
          birth_date_locked: false,
          locale: 'nl-BE',
          is_admin: false,
        });
      }

      if (url.includes('/rest/v1/categories')) {
        return json([liveCafeCategory]);
      }

      if (url.includes('/rest/v1/rpc/my_venues')) {
        return json([]);
      }

      if (url.includes('/rest/v1/rpc/create_venue_onboarding')) {
        const payload = req.postDataJSON() as Record<string, unknown>;
        capturedOnboarding.push(payload);
        storedVenue = {
          ...storedVenue,
          name: String(payload.p_name ?? storedVenue.name),
          city: String(payload.p_city ?? storedVenue.city),
          kbo_number: payload.p_kbo_number ? String(payload.p_kbo_number) : null,
          email: payload.p_public_email ? String(payload.p_public_email) : null,
          phone: payload.p_phone ? String(payload.p_phone) : null,
          whatsapp: payload.p_whatsapp ? String(payload.p_whatsapp) : null,
        };
        storedBilling = {
          primo_email: String(payload.p_primo_email ?? fakeUser.email),
          billing_email: payload.p_billing_email ? String(payload.p_billing_email) : null,
          legal_name: payload.p_legal_name ? String(payload.p_legal_name) : null,
          billing_address: payload.p_billing_address ? String(payload.p_billing_address) : null,
        };
        return json({
          id: storedVenue.id,
          slug: storedVenue.slug,
          name: storedVenue.name,
          primo_code: storedVenue.primo_code,
          business_type: storedVenue.business_type,
          status: 'draft',
          kbo_filled: Boolean(storedVenue.kbo_number),
          existing: false,
        });
      }

      if (url.includes('/rest/v1/venues')) {
        return json(storedVenue);
      }

      if (url.includes('/rest/v1/venue_staff')) {
        if (url.includes('user_id=')) {
          return json({
            venue_id: storedVenue.id,
            user_id: fakeUser.id,
            role: 'owner',
            display_name: 'Rita Bakker',
            active: true,
          });
        }
        return json([]);
      }

      const buildBusinessDetailsResponse = () => ({
        venue_id: storedVenue.id,
        public_email: storedVenue.email,
        phone: storedVenue.phone,
        whatsapp: storedVenue.whatsapp,
        address: storedVenue.address,
        postcode: storedVenue.postcode,
        city: storedVenue.city,
        kbo_number: storedVenue.kbo_number,
        kbo_status: storedVenue.kbo_status,
        pilot_status: storedVenue.pilot_status,
        plan: storedVenue.plan,
        is_demo: false,
        created_at: storedVenue.created_at,
        can_view_billing: true,
        ...storedBilling,
      });

      if (url.includes('/rest/v1/rpc/get_venue_business_details')) {
        return json(buildBusinessDetailsResponse());
      }

      if (url.includes('/rest/v1/rpc/update_venue_business_details')) {
        const payload = req.postDataJSON() as Record<string, unknown>;
        capturedUpdates.push(payload);
        const normOpt = (val: unknown): string | null =>
          typeof val === 'string' && val.trim().length > 0 ? val.trim() : null;
        storedVenue = {
          ...storedVenue,
          email: normOpt(payload.p_public_email),
          phone: normOpt(payload.p_phone),
          whatsapp: normOpt(payload.p_whatsapp),
          address: normOpt(payload.p_address),
          postcode: normOpt(payload.p_postcode),
          city: normOpt(payload.p_city) ?? storedVenue.city,
          kbo_number: payload.p_update_billing
            ? normOpt(payload.p_kbo_number)
            : storedVenue.kbo_number,
        };
        if (payload.p_update_billing) {
          storedBilling = {
            primo_email: normOpt(payload.p_primo_email) ?? storedBilling.primo_email,
            billing_email: normOpt(payload.p_billing_email),
            legal_name: normOpt(payload.p_legal_name),
            billing_address: normOpt(payload.p_billing_address),
          };
        }
        return json(buildBusinessDetailsResponse());
      }

      if (url.includes('/rest/v1/rpc/')) {
        return json([]);
      }

      return json([]);
    });

    // Sign in via mocked OTP
    await page.goto('/login?next=%2Fsignup%3Fcategory%3Dcafe', { waitUntil: 'networkidle' });
    await page.getByTestId('auth-email-input').fill(fakeUser.email);
    await page.getByTestId('auth-send-code-btn').click();
    await page.getByTestId('auth-code-input').fill('12345678');
    await page.getByTestId('auth-verify-code-btn').click();
    await page.waitForURL('**/signup?category=cafe', { timeout: 15_000 });

    return { capturedOnboarding, capturedUpdates, buildAccessToken };
  }

  test('Create venue WITH KBO (BE0xxx.xxx.xxx) & separate billing email, 390px layout check', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();
    const { capturedOnboarding } = await mockOnboardingAndStudio(page, { trialDaysAgo: 5 });

    await expect(page.getByTestId('signup-onboarding-form')).toBeVisible();
    // Header CTA uses updated nl-BE label
    await expect(page.getByRole('link', { name: 'Start je Primo-zaak' })).toBeVisible();
    // KBO placeholder must be valid modulo-97 example
    await expect(page.getByTestId('signup-kbo')).toHaveAttribute('placeholder', 'BE0000.000.097');
    // Public email must be empty; Primo email prefilled with login email
    await expect(page.getByTestId('signup-public-email')).toHaveValue('');
    await expect(page.getByTestId('signup-primo-email')).toHaveValue('uitbater@turnhout.be');

    // Signup checkbox labels must match field label font-size and font-weight
    const typo = await page.evaluate(() => {
      const fieldLabel = document.querySelector('label[for="signup-business-name"]');
      const checkboxSelectors = [
        'label[for="signup-whatsapp-same"]',
        'label[for="signup-billing-email-toggle"]',
        'label[for="signup-kbo-later"]',
        'label[for="signup-starter-toggle"]',
      ];
      const fieldStyle = fieldLabel ? getComputedStyle(fieldLabel) : null;
      const checkboxes = checkboxSelectors.map((sel) => {
        const el = document.querySelector(sel);
        const st = el ? getComputedStyle(el) : null;
        return { sel, fontSize: st?.fontSize ?? null, fontWeight: st?.fontWeight ?? null };
      });
      return {
        fieldFontSize: fieldStyle?.fontSize ?? null,
        fieldFontWeight: fieldStyle?.fontWeight ?? null,
        checkboxes,
      };
    });
    expect(typo.fieldFontSize).toBe('14px');
    expect(typo.fieldFontWeight).toBe('600');
    for (const cb of typo.checkboxes) {
      expect(cb.fontSize, cb.sel).toBe(typo.fieldFontSize);
      expect(cb.fontWeight, cb.sel).toBe(typo.fieldFontWeight);
    }

    await page.getByTestId('signup-business-name').fill('Bakkerij Turnhout');
    await page.getByTestId('signup-city').fill('Turnhout');
    await page.getByTestId('signup-phone').fill('014 41 23 45');
    await page.getByTestId('signup-whatsapp-same').check();
    await page.getByTestId('signup-billing-email-toggle').check();
    await page.getByTestId('signup-billing-email').fill('factuur@turnhout.be');
    await page.getByTestId('signup-kbo').fill('BE0403.199.702');
    await page.getByTestId('signup-legal-name').fill('Bakkerij Turnhout BV');
    await page.getByTestId('signup-billing-address').fill('Grote Markt 1, 2300 Turnhout');

    // No horizontal overflow at 390px
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(2);

    if (shotsDir) {
      fs.mkdirSync(shotsDir, { recursive: true });
      await page.screenshot({ path: path.join(shotsDir, 'p13_signup_390px.png'), fullPage: true });
    }

    await page.getByTestId('signup-submit').click();
    await page.waitForURL('**/studio/bakkerij-turnhout', { timeout: 15_000 });

    expect(capturedOnboarding).toHaveLength(1);
    expect(capturedOnboarding[0]?.p_public_email).toBeNull();
    expect(capturedOnboarding[0]?.p_primo_email).toBe('uitbater@turnhout.be');
    expect(capturedOnboarding[0]?.p_billing_email).toBe('factuur@turnhout.be');
    expect(capturedOnboarding[0]?.p_kbo_number).toBe('0403.199.702');
    expect(capturedOnboarding[0]?.p_whatsapp).toBe('014 41 23 45');

    await ctx.close();
  });

  test('Create venue WITHOUT KBO ("later invullen") -> Studio shows day 27 KBO reminder -> opens Settings', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();
    const { capturedOnboarding } = await mockOnboardingAndStudio(page, {
      kboNumber: null,
      trialDaysAgo: 26, // day 27 of trial
    });

    await expect(page.getByTestId('signup-onboarding-form')).toBeVisible();
    await page.getByTestId('signup-business-name').fill('Koffiebar De Kempen');
    await page.getByTestId('signup-city').fill('Turnhout');
    await page.getByTestId('signup-kbo-later').check();
    await expect(page.getByTestId('signup-kbo')).toBeDisabled();

    await page.getByTestId('signup-submit').click();
    await page.waitForURL('**/studio/bakkerij-turnhout', { timeout: 15_000 });

    expect(capturedOnboarding).toHaveLength(1);
    expect(capturedOnboarding[0]?.p_kbo_number).toBeNull();

    // Studio shows trial banner with day 27 KBO reminder (no pop-up)
    await expect(page.getByTestId('studio-trial-kbo-banner')).toBeVisible();
    await expect(page.getByTestId('studio-trial-kbo-milestone-27')).toBeVisible();

    if (shotsDir) {
      fs.mkdirSync(shotsDir, { recursive: true });
      await page.screenshot({
        path: path.join(shotsDir, 'p13_studio_trial_reminder_390px.png'),
        fullPage: false,
      });
    }

    // Clicking CTA opens dedicated Studio "Gegevens" tab -> "Gegevens van je zaak"
    await page.getByTestId('studio-trial-kbo-cta').click();
    await expect(page.getByTestId('studio-tab-details')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('studio-business-details')).toBeVisible();
    await expect(page.getByTestId('studio-business-billing-readonly')).toBeVisible();

    if (shotsDir) {
      await page.screenshot({
        path: path.join(shotsDir, 'p13_studio_gegevens_tab_390px.png'),
        fullPage: true,
      });
      await page.getByTestId('studio-business-details').screenshot({
        path: path.join(shotsDir, 'p13_studio_settings_390px.png'),
      });
    }

    // "Reserveren instellen" tab must NOT contain StudioBusinessDetailsPanel anymore
    await page.getByTestId('studio-tab-settings').click();
    await expect(page.getByTestId('studio-business-details')).toHaveCount(0);

    // Clicking the dedicated "Gegevens" tab brings StudioBusinessDetailsPanel back
    await page.getByTestId('studio-tab-details').click();
    await expect(page.getByTestId('studio-business-details')).toBeVisible();

    // Also capture 390px reference screenshot from public/demo/index.html owner view (trial card)
    if (shotsDir) {
      const demoPage = await ctx.newPage();
      await demoPage.goto('/demo/index.html', { waitUntil: 'networkidle' });
      const ownerBtn = demoPage.locator('button', { hasText: /Uitbater|Zaak/i }).first();
      if (await ownerBtn.isVisible().catch(() => false)) {
        await ownerBtn.click();
        await demoPage.waitForTimeout(300);
      }
      await demoPage.screenshot({
        path: path.join(shotsDir, 'p13_demo_reference_390px.png'),
        fullPage: false,
      });
      await demoPage.close();
    }

    await ctx.close();
  });

  test('Studio Gegevens: clearing legal_name and saving shows "—" after reload (not old value)', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();
    const { capturedUpdates, buildAccessToken } = await mockOnboardingAndStudio(page, {
      kboNumber: '0403.199.702',
      trialDaysAgo: 5,
      aal: 'aal2',
      initialLegalName: 'Bakkerij Turnhout BV',
    });

    await page.goto('/studio/bakkerij-turnhout', { waitUntil: 'networkidle' });
    await page.getByTestId('studio-tab-details').click();
    await expect(page.getByTestId('studio-business-billing-form')).toBeVisible();
    await expect(page.getByTestId('studio-business-kbo')).toHaveAttribute('placeholder', 'BE0000.000.097');
    await expect(page.getByTestId('studio-business-legal-name')).toHaveValue('Bakkerij Turnhout BV');

    // Clear legal name and save
    await page.getByTestId('studio-business-legal-name').fill('');
    await page.getByTestId('studio-business-save').click();
    await expect(page.getByTestId('studio-business-saved')).toBeVisible();
    expect(capturedUpdates).toHaveLength(1);
    expect(capturedUpdates[0]?.p_legal_name).toBeNull();
    expect(capturedUpdates[0]?.p_update_billing).toBe(true);

    // Reload page (still aal2): input stays empty
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('studio-tab-details').click();
    await expect(page.getByTestId('studio-business-legal-name')).toHaveValue('');

    // Reload page in read-only (aal1) view: legal name displays "—" (not the old value)
    const aal1Token = buildAccessToken('aal1');
    await page.evaluate((token) => {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key && key.includes('auth-token')) {
          const raw = window.localStorage.getItem(key);
          if (raw) {
            const parsed = JSON.parse(raw) as Record<string, unknown>;
            parsed.access_token = token;
            window.localStorage.setItem(key, JSON.stringify(parsed));
          }
        }
      }
    }, aal1Token);

    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('studio-tab-details').click();
    await expect(page.getByTestId('studio-business-billing-readonly')).toBeVisible();
    await expect(page.getByTestId('studio-business-legal-name-value')).toHaveText('—');
    await expect(page.getByTestId('studio-business-billing-readonly')).not.toContainText(
      'Bakkerij Turnhout BV',
    );

    await ctx.close();
  });
});
