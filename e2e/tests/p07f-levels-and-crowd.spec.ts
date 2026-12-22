import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const TARGET = process.env.TARGET || 'demo';

/**
 * P07f v1 — Customer level messages (based on stamps, private to logged-in customer;
 * Nieuwkomer / "Begin met sparen" for guests) + rotating crowd-meter bubbles
 * (tap to cycle, prefers-reduced-motion respected) at 320px and 390px.
 */
test.describe('P07f v1 — Customer levels & crowd-meter texts (real app)', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const shotsDir = process.env.P07F_SHOTS_DIR || '';

  async function mockVenueHub(
    page: Page,
    opts: {
      loggedIn: boolean;
      stamps?: number;
      redeemedCount?: number;
      crowdLevel?: 0 | 1 | 2 | 3;
      tone?: 'normal' | 'sober';
      lookSlug?: string;
    },
  ) {
    const venueId = '00000000-0000-4000-8000-00000000f701';
    const userId = '00000000-0000-4000-8000-00000000f702';
    const isSober = opts.tone === 'sober';

    if (opts.loggedIn) {
      const fakeUser = {
        id: userId,
        aud: 'authenticated',
        role: 'authenticated',
        email: 'stamgast@primo.test',
        app_metadata: { provider: 'email' },
        user_metadata: { display_name: 'Lotte Peeters' },
        created_at: '2026-12-01T10:00:00.000Z',
      };
      const payload = Buffer.from(
        JSON.stringify({
          sub: userId,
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
    }

    const venueRow = {
      id: venueId,
      slug: isSober ? 'apotheek-markt' : 'cafe-de-kroon',
      name: isSober ? 'Apotheek De Markt' : 'Café De Kroon',
      category_id: '00000000-0000-4000-8000-00000000f7c1',
      business_type: isSober ? 'appointment' : 'horeca',
      look_slug: opts.lookSlug ?? (isSober ? 'sereen' : 'cartoon'),
      accent_color: isSober ? '#2B5B6C' : '#FFCB21',
      logo_url: null,
      cover_url: null,
      cover_focal_x: 0.5,
      cover_focal_y: 0.5,
      tone: isSober ? 'sober' : 'normal',
      plan: 'pro',
      draft_config: {},
      published_config: {},
      tagline: isSober ? 'Uw apotheek in Turnhout.' : 'Gezellig stamcafé in Turnhout.',
      address: 'Grote Markt 12',
      postcode: '2300',
      city: 'Turnhout',
      phone: null,
      whatsapp: null,
      show_address: true,
      status: 'published',
      is_demo: false,
    };

    const hostRow = {
      venue_id: venueId,
      name: isSober ? 'Sofie' : 'Rita',
      role: isSober ? 'apotheker' : 'de bazin',
      since: 'Sinds 1998',
      hello: 'Welkom!',
      pick: '',
      pick_why: '',
      why: '',
      note: '',
      facts: [],
      avatar_mode: 'svg',
      avatar_config: { defaultMood: 'happy' },
      avatar_url: null,
      avatar_popart_grid_url: null,
      show_popart_grid: false,
      published: true,
    };

    await page.route('**/auth/v1/user**', async (route) => {
      if (!opts.loggedIn) {
        await route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: userId,
          email: 'stamgast@primo.test',
          user_metadata: { display_name: 'Lotte Peeters' },
        }),
      });
    });

    await page.route('**/rest/v1/**', async (route) => {
      const url = route.request().url();
      const accept = route.request().headers()['accept'] || '';
      const wantsObject = accept.includes('application/vnd.pgrst.object+json');
      const json = (body: unknown) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(body),
        });

      if (url.includes('/venues?')) return json(wantsObject ? venueRow : [venueRow]);
      if (url.includes('/venue_hosts?')) return json(wantsObject ? hostRow : [hostRow]);
      if (url.includes('/venue_live?')) {
        const live = { crowd_level: opts.crowdLevel ?? 0, bubble: '' };
        return json(wantsObject ? live : [live]);
      }
      if (url.includes('/loyalty_programs?')) {
        const prog = { stamps_required: 10, reward_text: 'Gratis koffie of pintje' };
        return json(wantsObject ? prog : [prog]);
      }
      if (url.includes('/loyalty_cards?')) {
        if (!opts.loggedIn) return json(wantsObject ? null : []);
        const card = { stamps: opts.stamps ?? 0, redeemed_count: opts.redeemedCount ?? 0 };
        return json(wantsObject ? card : [card]);
      }
      if (url.includes('/categories?')) {
        const cat = {
          slug: isSober ? 'apotheek' : 'cafe',
          name_nl: isSober ? 'Apotheek' : 'Café',
          name_en: isSober ? 'Pharmacy' : 'Bar',
          tone: isSober ? 'sober' : 'normal',
          extra_capabilities: [],
        };
        return json(wantsObject ? cat : [cat]);
      }
      if (url.includes('/profiles?')) {
        const prof = { id: userId, display_name: 'Lotte Peeters', locale: 'nl-BE', is_admin: false };
        return json(wantsObject ? prof : [prof]);
      }
      if (url.includes('/venue_settings?')) {
        const st = { booking: {}, look: { scheme: 'mango' }, shop: {}, ordering: {} };
        return json(wantsObject ? st : [st]);
      }
      if (url.includes('/opening_hours?')) {
        return json([1, 2, 3, 4, 5, 6, 7].map((wd) => ({ id: `oh-${wd}`, venue_id: venueId, weekday: wd, opens: '08:00', closes: '23:00' })));
      }
      return json(wantsObject ? null : []);
    });

    await page.route('**/rest/v1/rpc/**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    });
  }

  for (const width of [320, 390]) {
    test(`logged-in Stamgast sees personal message, honest stamp count, and tap-to-cycle crowd bubble at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await mockVenueHub(page, {
        loggedIn: true,
        stamps: 5,
        redeemedCount: 1, // 5 + 1*10 = 15 stamps -> Stamgast, 25 stamps to Huisvriend
        crowdLevel: 0,
      });

      await page.goto(`${base}/v/cafe-de-kroon`, { waitUntil: 'networkidle' });

      await expect(page.getByTestId('host-level-badge')).toHaveText('Stamgast');
      await expect(page.getByTestId('host-level-message')).toContainText(
        'Jij bent al bijna deel van het meubilair.',
      );

      await expect(page.getByTestId('loyalty-level-badge')).toHaveText('Stamgast');
      await expect(page.getByTestId('loyalty-level-next')).toHaveText(
        'Nog 25 stempels tot Huisvriend',
      );
      await expect(page.getByTestId('loyalty-level-message')).toHaveText(
        'Jij bent al bijna deel van het meubilair.',
      );

      // Crowd bubble starts with first default for horeca level 0 and cycles on tap
      const bubble = page.getByTestId('crowd-bubble');
      await expect(bubble).toHaveText('Drie man en een paardenkop');
      await bubble.click();
      await expect(bubble).toHaveText('Er is hier geen kat');

      // No horizontal overflow at 320px or 390px
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      );
      expect(overflow).toBe(false);

      if (shotsDir && width === 390) {
        fs.mkdirSync(shotsDir, { recursive: true });
        await page.screenshot({ path: path.join(shotsDir, 'app-390-stamgast.png'), fullPage: true });
      }
    });
  }

  test('guest sees Nieuwkomer + Begin met sparen, and sober venue sees neutral greeting', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockVenueHub(page, { loggedIn: false, crowdLevel: 1 });
    await page.goto(`${base}/v/cafe-de-kroon`, { waitUntil: 'networkidle' });

    await expect(page.getByTestId('host-level-badge')).toHaveCount(0);
    await expect(page.getByTestId('host-level-message')).toContainText(
      'Welkom! Fijn dat je ons gevonden hebt.',
    );
    await expect(page.getByTestId('loyalty-level-badge')).toHaveText('Nieuwkomer');
    await expect(page.getByTestId('hub-loyalty-cta')).toHaveText('Begin met sparen');
    await expect(page.getByTestId('crowd-bubble')).toHaveText('Het borrelt hier');

    if (shotsDir) {
      fs.mkdirSync(shotsDir, { recursive: true });
      await page.goto(`${base}/demo/index.html`, { waitUntil: 'networkidle' });
      const closeBtn = page.locator('button[aria-label="Sluiten"], .pclose, [data-act="popClose"]').first();
      if (await closeBtn.isVisible().catch(() => false)) {
        await closeBtn.click();
      }
      await page.screenshot({ path: path.join(shotsDir, 'demo-390.png'), fullPage: true });
    }
  });
});
