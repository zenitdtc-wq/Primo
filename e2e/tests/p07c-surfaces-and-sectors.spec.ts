import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const TARGET = process.env.TARGET || 'demo';

/**
 * P07c Deel B — Oppervlakken ("mix"), scherven & schaduw, sectormotieven (Speels),
 * matglas-experiment (Rose Noir, Zen, Strak in wazig vs effen), Studio "Nieuw bericht",
 * en sector-knoppen (roasto broodjeszaak -> "Bestel & haal af" eerst).
 */
test.describe('P07c Deel B — Oppervlakken, motieven, matglas & sector-knoppen (real app)', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const shotsDir = process.env.P07C_B_SHOTS_DIR || '';

  async function mockVenue(
    page: Page,
    cfg: {
      slug: string;
      name: string;
      categorySlug: string;
      categoryNameNl: string;
      lookSlug: string;
      scheme?: string;
      background?: 'foto' | 'off';
      motifs?: boolean;
      tagline: string;
      host: Record<string, unknown>;
      products: Array<Record<string, unknown>>;
    },
  ) {
    const venueId =
      cfg.slug === 'moromat'
        ? '00000000-0000-4000-8000-00000000c801'
        : '00000000-0000-4000-8000-00000000c802';
    const ownerId = '00000000-0000-4000-8000-00000000c800';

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
      look_slug: cfg.lookSlug,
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
      if (!url.includes('/rest/v1/') && !url.includes('/auth/v1/')) {
        await route.continue();
        return;
      }
      if (url.includes('/auth/v1/user')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fakeUser) });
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
      if (url.includes('/rest/v1/venues')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(venueRow) });
        return;
      }
      if (url.includes('/rest/v1/venue_hosts')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cfg.host) });
        return;
      }
      if (url.includes('/rest/v1/venue_staff')) {
        const isSingle = route.request().headers()['accept']?.includes('vnd.pgrst.object+json');
        const staffRow = { venue_id: venueId, user_id: ownerId, role: 'owner', display_name: 'Owner', active: true };
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? staffRow : [staffRow]) });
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
            look: {
              look_slug: cfg.lookSlug,
              scheme: cfg.scheme ?? 'mango',
              background: cfg.background ?? 'foto',
              motifs: cfg.motifs ?? true,
            },
            shop: {},
            ordering: { preorder_enabled: true, min_lead_min: 15, max_per_slot: 8 },
            checkin: { session_hours: 3, checkin_via_code_paused: false, table_numbers_enabled: false },
          }),
        });
        return;
      }
      if (url.includes('/rest/v1/products')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cfg.products) });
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
          ]),
        });
        return;
      }
      if (url.includes('/rest/v1/venue_live')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ crowd_level: 1, bubble: 'Het borrelt hier' }) });
        return;
      }
      if (url.includes('/rest/v1/profiles')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: ownerId, display_name: 'Owner', is_admin: false }) });
        return;
      }
      if (url.includes('/rest/v1/rpc/')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
        return;
      }
      const isSingle = route.request().headers()['accept']?.includes('vnd.pgrst.object+json');
      await route.fulfill({ status: 200, contentType: 'application/json', body: isSingle ? 'null' : '[]' });
    });
  }

  test('verifies roasto broodjeszaak CTAs & motifs, Moromăt bar motifs & Studio Nieuw bericht, and matglas experiment (Rose Noir, Zen, Strak wazig vs effen)', async ({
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

    const roastoHost = {
      name: 'Lukas',
      role: 'de zaakvoerder',
      since: 'Elke ochtend vers sinds 2023',
      hello: 'Bestel je broodje vooraf, dan ligt het warm klaar.',
      pick: 'Broodje Pastrami Melt',
      pick_why: 'Traag gegaard met huisgemaakte mosterdmayonaise.',
      why: 'Een goede lunch hoeft niet lang te duren als het brood en de koffie kloppen.',
      note: 'Vanaf 11u30 liggen de warme focaccia’s uit de oven.',
      facts: ['Koffie gebrand in de Kempen.', 'Elke ochtend vers afgebakken zuurdesem.'],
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
    };

    const moromatHost = {
      name: 'Matei',
      role: 'de bartender',
      since: 'Achter de bar sinds 2024',
      hello: 'Zin in iets fris of een klassieker? Ik mix hem vers voor je.',
      pick: 'Smoked Negroni',
      pick_why: 'Met sinaasappelschil en eigen kruideninfusie.',
      why: 'Ik wou een plek waar iedereen zich meteen thuis voelt, met echte aandacht in elk glas.',
      note: 'Elke vrijdagavond draait er een nieuwe plaat op de draaitafel.',
      facts: ['Alle siropen maken we zelf.', 'Vijf eigen alcoholvrije cocktails op de kaart.'],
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
    };

    const sampleProduct = {
      id: 'p-1',
      venue_id: '00000000-0000-4000-8000-00000000c802',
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
    };

    // 1. roasto (broodjeszaak) — Bestel & haal af FIRST, NO table reservation button, broodjeszaak motifs, non-pure-white mix surface
    await mockVenue(page, {
      slug: 'roasto',
      name: 'roasto',
      categorySlug: 'broodjeszaak',
      categoryNameNl: 'Broodjeszaak',
      lookSlug: 'cartoon',
      scheme: 'mango',
      motifs: true,
      tagline: 'Krokante broodjes en specialty koffie in Turnhout.',
      host: roastoHost,
      products: [sampleProduct],
    });
    await page.goto('/v/roasto', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('hub-root')).toHaveAttribute('data-motifs', 'broodjeszaak');
    await expect(page.getByTestId('hub-cta-primary')).toContainText(/Bestel & haal af/i);
    await expect(page.getByTestId('hub-cta-secondary')).toHaveCount(0);
    await expect(page.getByTestId('sector-motif-sticker').first()).toHaveAttribute('data-motif', 'broodjeszaak');

    const tileBg = await page.getByTestId('hub-quick-actions').evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(tileBg).not.toBe('rgb(255, 255, 255)');

    if (shotsDir) {
      await page.screenshot({ path: path.join(shotsDir, 'roasto-nu.png'), fullPage: false });
      await page.getByTestId('page-tab-about').click();
      await expect(page.getByTestId('host-about-card')).toBeVisible();
      await page.screenshot({ path: path.join(shotsDir, 'roasto-overons.png'), fullPage: false });
    }

    // 2. Moromăt (bar-cocktailbar) — bar motifs, Reserveer een tafel + Bestel & haal af, Studio Nieuw bericht ribboned mix card
    await page.unroute('**/*');
    await mockVenue(page, {
      slug: 'moromat',
      name: 'Moromăt',
      categorySlug: 'bar-cocktailbar',
      categoryNameNl: 'Bar / cocktailbar',
      lookSlug: 'cartoon',
      scheme: 'pruim',
      motifs: true,
      tagline: 'Cocktails, vinyl en warme avonden in Turnhout.',
      host: moromatHost,
      products: [{ ...sampleProduct, name: 'Smoked Negroni', base_price_cents: 1200 }],
    });
    await page.goto('/v/moromat', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('hub-root')).toHaveAttribute('data-motifs', 'bar');
    await expect(page.getByTestId('hub-cta-primary')).toContainText(/Reserveer een tafel/i);
    await expect(page.getByTestId('hub-cta-secondary')).toContainText(/Bestel & haal af/i);

    if (shotsDir) {
      await page.screenshot({ path: path.join(shotsDir, 'moromat-nu.png'), fullPage: false });
      await page.getByTestId('page-tab-about').click();
      await expect(page.getByTestId('host-about-card')).toBeVisible();
      await page.screenshot({ path: path.join(shotsDir, 'moromat-overons.png'), fullPage: false });
    }

    // Studio "Nieuw bericht" mix surface + top shard ribbon (no pure white card on Cartoon pruim)
    await page.goto('/studio/moromat', { waitUntil: 'networkidle' });
    await page.getByTestId('studio-tab-posts').click();
    const postsPanel = page.getByTestId('studio-posts-panel');
    await expect(postsPanel).toBeVisible();
    const postsBg = await postsPanel.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(postsBg).not.toBe('rgb(255, 255, 255)');
    if (shotsDir) {
      await postsPanel.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(shotsDir, 'studio-nieuw-bericht.png'), fullPage: false });
    }

    // 3. Matglas-experiment: Rose Noir, Zen, Strak — BOTH wazig (foto) and effen (off) at 390px
    for (const lookSlug of ['rosenoir', 'zen', 'strak'] as const) {
      for (const bgMode of ['foto', 'off'] as const) {
        await page.unroute('**/*');
        await mockVenue(page, {
          slug: 'moromat',
          name: 'Moromăt',
          categorySlug: 'bar-cocktailbar',
          categoryNameNl: 'Bar / cocktailbar',
          lookSlug,
          background: bgMode,
          motifs: true,
          tagline: 'Cocktails, vinyl en warme avonden in Turnhout.',
          host: moromatHost,
          products: [{ ...sampleProduct, name: 'Smoked Negroni', base_price_cents: 1200 }],
        });
        await page.goto('/v/moromat', { waitUntil: 'networkidle' });
        const root = page.getByTestId('hub-root');
        await expect(root).toHaveAttribute('data-look', lookSlug);
        await expect(root).toHaveAttribute('data-no-cartoon', 'true');
        await expect(root).toHaveAttribute('data-motifs', 'off');
        await expect(root).toHaveAttribute('data-bg', bgMode);
        await expect(page.getByTestId('sector-motif-sticker')).toHaveCount(0);

        const backdrop = await page.getByTestId('hub-quick-actions').evaluate((el) => getComputedStyle(el).backdropFilter);
        if (bgMode === 'foto') {
          expect(backdrop).toContain('blur(');
        } else {
          expect(backdrop).toBe('none');
        }

        if (shotsDir) {
          await page.screenshot({
            path: path.join(shotsDir, `exp-${lookSlug}-${bgMode === 'foto' ? 'wazig' : 'effen'}.png`),
            fullPage: false,
          });
        }
      }
    }

    expect(errors).toEqual([]);
    await ctx.close();
  });
});
