import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const TARGET = process.env.TARGET || 'demo';

/**
 * P07c (Deel A) — "De mens achter de zaak": Studio "Over mij" (avatar builder incl. lach mood,
 * client-side cartoonfilter side-by-side photo preview, story max 600 chars) + Customer Nu
 * (HostCard + HostPickCard) & Over ons (HostAboutCard at top before venue facts) + 390px screenshots.
 */
test.describe('P07c Deel A — De mens achter de zaak (real app)', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const shotsDir = process.env.P07C_SHOTS_DIR || '';

  async function mockVenueWithHost(
    page: Page,
    cfg: {
      slug: string;
      name: string;
      categorySlug: string;
      categoryNameNl: string;
      tagline: string;
      scheme: string;
      host: Record<string, unknown>;
      products: Array<Record<string, unknown>>;
    },
  ) {
    const venueId =
      cfg.slug === 'moromat'
        ? '00000000-0000-4000-8000-00000000c701'
        : '00000000-0000-4000-8000-00000000c702';
    const ownerId = '00000000-0000-4000-8000-00000000c700';
    let storedHost: Record<string, unknown> = { ...cfg.host };

    const fakeUser = {
      id: ownerId,
      aud: 'authenticated',
      role: 'authenticated',
      email: 'owner@primo.test',
      app_metadata: { provider: 'email' },
      user_metadata: { display_name: String(cfg.host.name || 'Owner') },
      created_at: '2026-12-01T10:00:00.000Z',
    };

    const payload = Buffer.from(
      JSON.stringify({
        sub: ownerId,
        aud: 'authenticated',
        role: 'authenticated',
        aal: 'aal1',
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ).toString('base64url');
    const accessToken = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${payload}.mock-sig`;

    await page.addInitScript(
      ({ user, token }) => {
        const session = {
          access_token: token,
          refresh_token: 'mock-refresh-token',
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          token_type: 'bearer',
          user,
        };
        for (const key of ['sb-127-auth-token', 'sb-localhost-auth-token']) {
          window.localStorage.setItem(key, JSON.stringify(session));
        }
      },
      { user: fakeUser, token: accessToken },
    );

    const venueRow = {
      id: venueId,
      slug: cfg.slug,
      name: cfg.name,
      category_id: `${venueId.slice(0, 34)}c1`,
      business_type: 'horeca',
      look_slug: 'cartoon',
      accent_color: '#FFCB21',
      logo_url: null,
      cover_url: null,
      cover_focal_x: 0.5,
      cover_focal_y: 0.5,
      tone: 'normal',
      plan: 'pro',
      draft_config: {},
      published_config: {},
      tagline: cfg.tagline,
      address: 'Grote Markt 12',
      postcode: '2300',
      city: 'Turnhout',
      phone: '014 00 00 00',
      whatsapp: null,
      show_address: true,
      is_demo: false,
      primo_code: '7K4Q2M',
      kbo_number: '0123456789',
      pilot_status: 'pilot',
      created_at: '2026-12-01T10:00:00.000Z',
    };

    await page.route('**/*', async (route) => {
      const url = route.request().url();
      const method = route.request().method();

      if (!url.includes('/rest/v1/') && !url.includes('/auth/v1/') && !url.includes('/storage/v1/')) {
        await route.continue();
        return;
      }

      if (url.includes('/auth/v1/user')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(fakeUser),
        });
        return;
      }

      if (url.includes('/auth/v1/token')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            access_token: accessToken,
            refresh_token: 'mock-refresh-token',
            expires_in: 3600,
            token_type: 'bearer',
            user: fakeUser,
          }),
        });
        return;
      }

      if (url.includes('/storage/v1/object/venue-media/')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ Key: `venue-media/${venueId}/host-avatar-mock.webp` }),
        });
        return;
      }

      if (url.includes('/rest/v1/rpc/save_venue_host') && method === 'POST') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        storedHost = {
          venue_id: venueId,
          name: body.p_name ?? '',
          role: body.p_role ?? '',
          since: body.p_since ?? '',
          hello: body.p_hello ?? '',
          pick: body.p_pick ?? '',
          pick_why: body.p_pick_why ?? '',
          why: body.p_why ?? '',
          note: body.p_note ?? '',
          facts: body.p_facts ?? [],
          avatar_mode: body.p_avatar_mode ?? 'svg',
          avatar_config: body.p_avatar_config ?? {},
          avatar_url: body.p_avatar_url ?? null,
          published: body.p_published ?? true,
        };
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(storedHost),
        });
        return;
      }

      if (url.includes('/rest/v1/rpc/get_venue_bookings_with_meta') || url.includes('/rest/v1/rpc/get_venue_bookable_staff')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
        return;
      }

      if (url.includes('/rest/v1/venues')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(venueRow),
        });
        return;
      }

      if (url.includes('/rest/v1/venue_hosts')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(storedHost),
        });
        return;
      }

      if (url.includes('/rest/v1/venue_staff')) {
        const isSingle = route.request().headers()['accept']?.includes('vnd.pgrst.object+json');
        const staffRow = {
          venue_id: venueId,
          user_id: ownerId,
          role: 'owner',
          display_name: String(storedHost.name || 'Owner'),
          active: true,
        };
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(isSingle ? staffRow : [staffRow]),
        });
        return;
      }

      if (url.includes('/rest/v1/categories')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            slug: cfg.categorySlug,
            name_nl: cfg.categoryNameNl,
            name_en: cfg.categoryNameNl,
            tone: 'normal',
            extra_capabilities: [],
            extra_fields_schema: {},
            preorder_default: cfg.categorySlug === 'broodjeszaak' ? 'on_timed' : 'option_off',
          }),
        });
        return;
      }

      if (url.includes('/rest/v1/venue_settings')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            booking: { order_collect_enabled: true, live_menu_enabled: true },
            look: { look_slug: 'cartoon', scheme: cfg.scheme, motifs: true },
            shop: {},
            ordering: { preorder_enabled: true, min_lead_min: 15, max_per_slot: 8 },
            checkin: { session_hours: 3, checkin_via_code_paused: false, table_numbers_enabled: false },
          }),
        });
        return;
      }

      if (url.includes('/rest/v1/products')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(cfg.products),
        });
        return;
      }

      if (url.includes('/rest/v1/loyalty_programs')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ stamps_required: 10, reward_text: 'Gratis drankje of koffie' }),
        });
        return;
      }

      if (url.includes('/rest/v1/opening_hours')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            { id: 'oh-1', venue_id: venueId, weekday: 1, opens: '09:00', closes: '18:00' },
            { id: 'oh-2', venue_id: venueId, weekday: 2, opens: '09:00', closes: '18:00' },
            { id: 'oh-3', venue_id: venueId, weekday: 3, opens: '09:00', closes: '18:00' },
          ]),
        });
        return;
      }

      if (url.includes('/rest/v1/venue_live')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ crowd_level: 1, bubble: 'Het borrelt hier' }),
        });
        return;
      }

      if (url.includes('/rest/v1/profiles')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ id: ownerId, display_name: String(storedHost.name || 'Owner'), is_admin: false }),
        });
        return;
      }

      const isSingle = route.request().headers()['accept']?.includes('vnd.pgrst.object+json');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: isSingle ? 'null' : '[]',
      });
    });
  }

  test('renders Moromăt (bar) & roasto (broodjeszaak) Nu, Over ons, and Studio "Over mij" with cartoonfilter preview and 390px screenshots', async ({
    browser,
  }) => {
    if (shotsDir) {
      fs.mkdirSync(shotsDir, { recursive: true });
    }

    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
    });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    // 1. Moromăt (bar-cocktailbar)
    await mockVenueWithHost(page, {
      slug: 'moromat',
      name: 'Moromăt',
      categorySlug: 'bar-cocktailbar',
      categoryNameNl: 'Bar / cocktailbar',
      tagline: 'Cocktails, vinyl en warme avonden in Turnhout.',
      scheme: 'pruim',
      host: {
        name: 'Matei',
        role: 'de bartender',
        since: 'Achter de bar sinds 2024',
        hello: 'Zin in iets fris of een klassieker? Ik mix hem vers voor je.',
        pick: 'Smoked Negroni',
        pick_why: 'Met sinaasappelschil en eigen kruideninfusie.',
        why: 'Ik wou een plek waar iedereen zich meteen thuis voelt, met echte aandacht in elk glas.',
        note: 'Elke vrijdagavond draait er een nieuwe plaat op de draaitafel.',
        facts: [
          'Alle siropen maken we zelf in kleine batches.',
          'Ook vijf eigen alcoholvrije cocktails op de kaart.',
          'Gezellige zithoek voor groepen tot 12 personen.',
        ],
        avatar_mode: 'svg',
        avatar_config: {
          skin: '#E2A87E',
          hairStyle: 'short',
          hairColor: '#1E1B18',
          greyStreaks: true,
          eyebrows: 'thick',
          beard: 'short',
          mustache: 'thin',
          glasses: 'round',
          earrings: 'none',
          shirtColor: '#10142A',
          collar: 'collar',
          defaultMood: 'lach',
        },
        avatar_url: null,
        published: true,
      },
      products: [
        {
          id: 'p-m1',
          venue_id: '00000000-0000-4000-8000-00000000c701',
          name: 'Smoked Negroni',
          description: 'met sinaasappelschil',
          image_url: null,
          category: 'Cocktails',
          base_price_cents: 1200,
          unit: 'piece',
          stock_mode: 'none',
          stock_qty: 0,
          allergens: [],
          age_restricted: '18',
          allow_prerequest: false,
          active: true,
          sort_order: 1,
        },
      ],
    });

    await page.goto('/v/moromat', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('host-card')).toBeVisible();
    await expect(page.getByTestId('host-card')).toContainText('Matei');
    await expect(page.getByTestId('host-card-avatar')).toHaveAttribute('data-mood', 'lach');
    await expect(page.getByTestId('host-pick-card')).toContainText('Matei raadt aan');
    await expect(page.getByTestId('host-pick-cta')).toBeVisible();

    if (shotsDir) {
      await page.screenshot({ path: path.join(shotsDir, 'app-moromat-nu.png'), fullPage: false });
    }

    await page.getByTestId('page-tab-about').click();
    await expect(page.getByTestId('host-about-card')).toBeVisible();
    await expect(page.getByTestId('host-about-story')).toContainText('echte aandacht in elk glas');
    await expect(page.getByTestId('host-about-note')).toContainText('nieuwe plaat');

    if (shotsDir) {
      await page.screenshot({ path: path.join(shotsDir, 'app-moromat-overons.png'), fullPage: false });
    }

    // Studio "Over mij" on Moromăt + verify avatar builder + client-side cartoonfilter side-by-side preview
    await page.goto('/studio/moromat', { waitUntil: 'networkidle' });
    await page.getByTestId('studio-tab-host').click();
    await expect(page.getByTestId('studio-host-panel')).toBeVisible();
    await expect(page.getByTestId('host-avatar-builder')).toBeVisible();
    await page.getByTestId('host-mood-lach').click();

    if (shotsDir) {
      await page.screenshot({ path: path.join(shotsDir, 'app-studio-overmij.png'), fullPage: false });
    }

    // Upload a tiny generated PNG and confirm side-by-side Original vs Cartoon preview renders
    await page.getByTestId('host-avatar-mode-photo-cartoon').click();
    await expect(page.getByTestId('host-photo-tip')).toContainText(
      'Egaal licht en een rustige achtergrond geven het mooiste resultaat.',
    );

    const pngBase64 = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 48;
      c.height = 48;
      const g = c.getContext('2d')!;
      g.fillStyle = '#f6e7d8';
      g.fillRect(0, 0, 48, 48);
      g.fillStyle = '#d98a5b';
      g.beginPath();
      g.arc(24, 24, 15, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#10142a';
      g.fillRect(17, 19, 4, 4);
      g.fillRect(27, 19, 4, 4);
      return c.toDataURL('image/png').split(',')[1]!;
    });

    await page.getByTestId('host-photo-input').setInputFiles({
      name: 'host-portrait.png',
      mimeType: 'image/png',
      buffer: Buffer.from(pngBase64, 'base64'),
    });
    await expect(page.getByTestId('host-photo-preview-original')).toBeVisible();
    await expect(page.getByTestId('host-photo-preview-cartoon')).toBeVisible();

    // Switch back to SVG and save
    await page.getByTestId('host-avatar-mode-svg').click();
    await page.getByTestId('story-save').click();
    await expect(page.getByTestId('host-save-feedback')).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    // 2. roasto (broodjeszaak)
    await page.unroute('**/*');
    await mockVenueWithHost(page, {
      slug: 'roasto',
      name: 'roasto',
      categorySlug: 'broodjeszaak',
      categoryNameNl: 'Broodjeszaak',
      tagline: 'Krokante broodjes en specialty koffie in Turnhout.',
      scheme: 'mango',
      host: {
        name: 'Lukas',
        role: 'de zaakvoerder',
        since: 'Elke ochtend vers sinds 2023',
        hello: 'Bestel je broodje vooraf, dan ligt het warm klaar.',
        pick: 'Broodje Pastrami Melt',
        pick_why: 'Traag gegaard met huisgemaakte mosterdmayonaise.',
        why: 'Een goede lunch hoeft niet lang te duren als het brood en de koffie kloppen.',
        note: 'Vanaf 11u30 liggen de warme focaccia’s uit de oven.',
        facts: [
          'Koffie gebrand in de Kempen.',
          'Elke ochtend vers afgebakken zuurdesem.',
        ],
        avatar_mode: 'svg',
        avatar_config: {
          skin: '#F2C29B',
          hairStyle: 'quiff',
          hairColor: '#7C4823',
          greyStreaks: false,
          eyebrows: 'normal',
          beard: 'stubble',
          mustache: 'none',
          glasses: 'none',
          earrings: 'none',
          shirtColor: '#0F6E56',
          collar: 'zip',
          defaultMood: 'happy',
        },
        avatar_url: null,
        published: true,
      },
      products: [
        {
          id: 'p-r1',
          venue_id: '00000000-0000-4000-8000-00000000c702',
          name: 'Broodje Pastrami Melt',
          description: 'met mosterdmayo en augurk',
          image_url: null,
          category: 'Broodjes',
          base_price_cents: 850,
          unit: 'piece',
          stock_mode: 'none',
          stock_qty: 0,
          allergens: ['gluten'],
          age_restricted: 'none',
          allow_prerequest: false,
          active: true,
          sort_order: 1,
        },
      ],
    });

    await page.goto('/v/roasto', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('host-card')).toContainText('Lukas');
    await expect(page.getByTestId('host-pick-card')).toContainText('Lukas raadt aan');

    if (shotsDir) {
      await page.screenshot({ path: path.join(shotsDir, 'app-roasto-nu.png'), fullPage: false });
    }

    await page.getByTestId('page-tab-about').click();
    await expect(page.getByTestId('host-about-card')).toContainText('Over mij · Lukas');

    if (shotsDir) {
      await page.screenshot({ path: path.join(shotsDir, 'app-roasto-overons.png'), fullPage: false });
    }

    // 3. Demo reference screenshots (public/demo/index.html) at 390px for side-by-side comparison
    if (shotsDir) {
      await page.unroute('**/*');
      await page.goto('/demo/index.html', { waitUntil: 'networkidle' });
      const phone = page.locator('.phone');
      await expect(phone).toBeVisible();
      const closePop = page.locator('[data-act="popX"]');
      if (await closePop.isVisible().catch(() => false)) {
        await closePop.click();
      }
      // Nu tab (contains hostCard + hostPick)
      await page.locator('[data-pg="1"]').click({ force: true });
      await page.waitForTimeout(350);
      if (await closePop.isVisible().catch(() => false)) {
        await closePop.click();
      }
      await phone.screenshot({ path: path.join(shotsDir, 'demo-nu.png') });
      // Over ons tab scrolled to hostAbout
      await page.locator('[data-pg="0"]').click({ force: true });
      await page.waitForTimeout(350);
      await page.locator('.aboutme').scrollIntoViewIfNeeded();
      await phone.screenshot({ path: path.join(shotsDir, 'demo-overons.png') });
    }

    expect(errors).toEqual([]);
    await ctx.close();
  });
});
