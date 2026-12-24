import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';

const TARGET = process.env.TARGET || 'demo';
const BASE_URL = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
const SHOTS_DIR = process.env.P21_SHOTS_DIR || '';
const BASELINE_MOROM_T = path.resolve(__dirname, '__baselines__', 'v-morom-t-390.png');

const FROZEN_TIME = new Date('2026-12-24T10:00:00+01:00');
const VENUE_ID = '00000000-0000-4000-8000-00000000c801';
const OWNER_ID = '00000000-0000-4000-8000-00000000c800';

function buildMockJwt(sub: string, aal: 'aal1' | 'aal2' = 'aal2'): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub,
      aud: 'authenticated',
      role: 'authenticated',
      aal,
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  ).toString('base64url');
  return `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${payload}.mock-sig`;
}

async function seedAuthAndTheme(
  page: Page,
  opts: { theme?: 'pro' | 'speels'; mode?: 'light' | 'dark'; authenticated?: boolean } = {},
) {
  const fakeUser = {
    id: OWNER_ID,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'matei@primo.test',
    app_metadata: { provider: 'email' },
    user_metadata: { display_name: 'Matei' },
    created_at: '2026-12-01T10:00:00.000Z',
  };
  const token = buildMockJwt(OWNER_ID, 'aal2');

  await page.addInitScript(
    ({ user, accessToken, theme, mode, authenticated }) => {
      if (authenticated) {
        const session = {
          access_token: accessToken,
          refresh_token: 'mock-refresh-token',
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          token_type: 'bearer',
          user,
        };
        for (const key of ['sb-127-auth-token', 'sb-localhost-auth-token']) {
          window.localStorage.setItem(key, JSON.stringify(session));
        }
      }
      if (theme) window.localStorage.setItem('primo:chrome-theme', theme);
      if (mode) window.localStorage.setItem('primo:chrome-mode', mode);
    },
    {
      user: fakeUser,
      accessToken: token,
      theme: opts.theme ?? null,
      mode: opts.mode ?? null,
      authenticated: opts.authenticated ?? true,
    },
  );

  return fakeUser;
}

const MOROM_T_VENUE_ROW = {
  id: VENUE_ID,
  slug: 'morom-t',
  name: 'Moromăt',
  category_id: '00000000-0000-4000-8000-00000000c8c1',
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
  tagline: 'Cocktails, vinyl en warme avonden in Turnhout.',
  banner_sticker: null,
  features: ['terras', 'cocktails'],
  address: 'Grote Markt 12',
  postcode: '2300',
  city: 'Turnhout',
  phone: '014 00 00 00',
  whatsapp: null,
  show_address: true,
  status: 'published',
  is_demo: false,
  primo_code: 'ZHJCZX',
  kbo_number: '0123456789',
  pilot_status: 'pilot',
  created_at: '2026-12-01T10:00:00.000Z',
};

const MOROM_T_HOST_ROW = {
  name: 'Matei',
  role: 'gastheer',
  since: 'Sinds 2024',
  hello: 'Welkom aan de toog.',
  pick: 'Smoked Negroni',
  pick_why: 'Met sinaasappelzeste.',
  why: 'Een warme cocktailbar in het hart van de stad.',
  note: 'Vrijdag vinylavond.',
  facts: ['Eigen siropen', 'Kleine kaart'],
  avatar_mode: 'svg',
  avatar_config: {
    skin: '#f2c7a5',
    hairStyle: 'short',
    hairColor: '#2a1d14',
    shirtColor: '#e0302a',
    eyebrows: 'normal',
    glasses: 'none',
    beard: 'none',
    mustache: 'none',
    earrings: 'none',
    collar: 'crew',
    defaultMood: 'happy',
  },
  avatar_url: null,
  published: true,
};

async function routeMockSupabase(
  page: Page,
  opts: {
    authenticated?: boolean;
    setStatusCalls?: Array<Record<string, unknown>>;
    lookSlug?: string;
    lookScheme?: string;
  } = {},
) {
  const authenticated = opts.authenticated ?? true;
  const venueRow = opts.lookSlug ? { ...MOROM_T_VENUE_ROW, look_slug: opts.lookSlug } : MOROM_T_VENUE_ROW;
  const lookScheme = opts.lookScheme ?? 'pruim';
  const fakeUser = {
    id: OWNER_ID,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'matei@primo.test',
    app_metadata: { provider: 'email' },
    user_metadata: { display_name: 'Matei' },
    created_at: '2026-12-01T10:00:00.000Z',
  };

  await page.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    if (/fonts\.googleapis|fonts\.gstatic/.test(url)) {
      await route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      return;
    }
    if (!url.includes('/rest/v1/') && !url.includes('/auth/v1/')) {
      await route.continue();
      return;
    }

    const isSingle = (req.headers()['accept'] || '').includes('vnd.pgrst.object');
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

    if (url.includes('/auth/v1/user')) {
      return authenticated
        ? json(fakeUser)
        : route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
    }
    if (url.includes('/auth/v1/factors')) return json({ all: [], totp: [], phone: [] });

    if (url.includes('/rest/v1/rpc/my_venues')) {
      return json([
        {
          venue_id: VENUE_ID,
          role: 'owner',
          name: 'Moromăt',
          slug: 'morom-t',
          primo_code: 'ZHJCZX',
          look_slug: 'cartoon',
          accent_color: '#FFCB21',
          status: 'published',
          pilot_status: 'pilot',
          sector_name_nl: 'Bar / cocktailbar',
          sector_name_en: 'Bar / cocktail bar',
          category_id: '00000000-0000-4000-8000-00000000c8c1',
          business_type: 'horeca',
          created_at: '2026-12-01T10:00:00.000Z',
        },
        {
          venue_id: '00000000-0000-4000-8000-00000000c802',
          role: 'owner',
          name: 'Mericho',
          slug: 'mericho',
          primo_code: 'K7AE4X',
          look_slug: 'bistro',
          accent_color: '#E07A5F',
          status: 'draft',
          pilot_status: 'pilot',
          sector_name_nl: 'Café',
          sector_name_en: 'Café',
          category_id: '00000000-0000-4000-8000-00000000c8c2',
          business_type: 'horeca',
          created_at: '2026-12-02T10:00:00.000Z',
        },
        {
          venue_id: '00000000-0000-4000-8000-00000000c803',
          role: 'owner',
          name: 'Kapsalon Retie',
          slug: 'kapsalon-retie',
          primo_code: 'TDGGVX',
          look_slug: 'salon',
          accent_color: '#A35D6A',
          status: 'draft',
          pilot_status: 'pilot',
          sector_name_nl: 'Kapper',
          sector_name_en: 'Hairdresser',
          category_id: '00000000-0000-4000-8000-00000000c8c3',
          business_type: 'appointment',
          created_at: '2026-12-03T10:00:00.000Z',
        },
      ]);
    }

    if (url.includes('/rest/v1/rpc/set_venue_status')) {
      const payload = req.postDataJSON() as Record<string, unknown>;
      opts.setStatusCalls?.push(payload);
      return json({ ok: true });
    }

    if (url.includes('/rest/v1/rpc/my_bookings_and_orders')) {
      return json({ bookings: [], orders: [] });
    }

    if (url.includes('/rest/v1/rpc/get_venue_bookings_with_meta')) {
      return json([
        {
          id: 'bk-1',
          venue_id: VENUE_ID,
          customer_id: null,
          customer_display_name: 'Lotte',
          customer_no_show_count: 0,
          kind: 'table',
          service_id: null,
          service_name: null,
          staff_id: null,
          staff_name: null,
          resource_id: null,
          resource_name: 'Tafel 2',
          series_id: null,
          series_remaining: null,
          start_at: '2026-12-24T18:30:00.000Z',
          end_at: '2026-12-24T20:00:00.000Z',
          party_size: 4,
          status: 'confirmed',
          notes: null,
          place_preference: null,
          wishes: [],
          is_group_request: false,
          duo_booking: false,
          recurrence_rule: null,
          extra_fields: {},
        },
      ]);
    }

    if (url.includes('/rest/v1/rpc/')) {
      return json([]);
    }

    if (url.includes('/rest/v1/profiles')) {
      return json({
        id: OWNER_ID,
        display_name: 'Matei',
        chat_display_name: 'Matei',
        phone: null,
        birth_date: null,
        birth_date_locked: false,
        locale: 'nl-BE',
        is_admin: false,
        push_enabled: true,
      });
    }

    if (url.includes('/rest/v1/venues')) {
      if (url.includes('id=in.')) {
        return json([
          { id: VENUE_ID, logo_url: null },
          { id: '00000000-0000-4000-8000-00000000c802', logo_url: null },
          { id: '00000000-0000-4000-8000-00000000c803', logo_url: null },
        ]);
      }
      return json(venueRow);
    }

    if (url.includes('/rest/v1/venue_hosts')) return json(MOROM_T_HOST_ROW);

    if (url.includes('/rest/v1/venue_staff')) {
      const row = { venue_id: VENUE_ID, user_id: OWNER_ID, role: 'owner', display_name: 'Matei', active: true };
      return json(isSingle ? row : [row]);
    }

    if (url.includes('/rest/v1/categories')) {
      const cat = {
        id: '00000000-0000-4000-8000-00000000c8c1',
        slug: 'bar-cocktailbar',
        name_nl: 'Bar / cocktailbar',
        name_en: 'Bar / cocktail bar',
        tone: 'normal',
        extra_capabilities: [],
        extra_fields_schema: {},
        preorder_default: 'option_off',
      };
      return json(isSingle ? cat : [cat]);
    }

    if (url.includes('/rest/v1/venue_settings')) {
      return json({
        booking: { enabled: true, table_reservations_enabled: true },
        checkin: { session_hours: 3 },
        look: { scheme: lookScheme, motifs: true, background: 'foto', glare: 'off', edges: 'off' },
        shop: {},
        ordering: { enabled: true, pickup_enabled: true },
        chat: { enabled: true, mode: 'open' },
      });
    }

    if (url.includes('/rest/v1/venue_live')) {
      return json({ crowd_level: 1, crowd_updated_at: '2026-12-24T10:00:00.000Z' });
    }

    if (url.includes('/rest/v1/products')) {
      return json([
        {
          id: 'p-1',
          venue_id: VENUE_ID,
          name: 'Smoked Negroni',
          description: 'Met sinaasappelzeste',
          image_url: null,
          category: 'Cocktails',
          base_price_cents: 1200,
          unit: 'piece',
          stock_mode: 'none',
          stock_qty: 0,
          allergens: [],
          age_restricted: '18',
          allow_prerequest: false,
          featured: true,
          is_sample: false,
          active: true,
          sort_order: 1,
        },
      ]);
    }

    if (url.includes('/rest/v1/posts')) {
      return json([
        {
          id: 'post-1',
          venue_id: VENUE_ID,
          type: 'offer',
          title: 'Kerstcocktail €8',
          body: 'Elke avond tot 31 december.',
          image_url: null,
          created_at: '2026-12-20T12:00:00.000Z',
        },
      ]);
    }

    if (url.includes('/rest/v1/opening_hours')) {
      return json([
        { id: 'oh-1', venue_id: VENUE_ID, weekday: 1, opens: '16:00', closes: '23:30' },
        { id: 'oh-2', venue_id: VENUE_ID, weekday: 2, opens: '16:00', closes: '23:30' },
        { id: 'oh-3', venue_id: VENUE_ID, weekday: 3, opens: '16:00', closes: '23:30' },
        { id: 'oh-4', venue_id: VENUE_ID, weekday: 4, opens: '16:00', closes: '23:30' },
        { id: 'oh-5', venue_id: VENUE_ID, weekday: 5, opens: '16:00', closes: '23:30' },
        { id: 'oh-6', venue_id: VENUE_ID, weekday: 6, opens: '16:00', closes: '23:30' },
        { id: 'oh-7', venue_id: VENUE_ID, weekday: 7, opens: '16:00', closes: '23:30' },
      ]);
    }

    return json(isSingle ? null : []);
  });
}

async function assertZeroAxeContrastErrors(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withRules(['color-contrast'])
    .analyze();
  const details = results.violations.map((v) => ({
    id: v.id,
    nodes: v.nodes.map((n) => ({
      target: n.target,
      html: n.html.slice(0, 140),
      summary: n.failureSummary,
    })),
  }));
  expect(details, `axe color-contrast violations on ${label}`).toEqual([]);
}

async function countDifferingPixels(page: Page, baselinePath: string, currentBuf: Buffer): Promise<number> {
  const baseB64 = fs.readFileSync(baselinePath).toString('base64');
  const curB64 = currentBuf.toString('base64');
  return page.evaluate(
    async ({ a, b }) => {
      const load = (src: string) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = `data:image/png;base64,${src}`;
        });
      const [imgA, imgB] = await Promise.all([load(a), load(b)]);
      if (imgA.width !== imgB.width || imgA.height !== imgB.height) return -1;
      const cA = document.createElement('canvas');
      const cB = document.createElement('canvas');
      cA.width = cB.width = imgA.width;
      cA.height = cB.height = imgA.height;
      const ctxA = cA.getContext('2d')!;
      const ctxB = cB.getContext('2d')!;
      ctxA.drawImage(imgA, 0, 0);
      ctxB.drawImage(imgB, 0, 0);
      const dA = ctxA.getImageData(0, 0, imgA.width, imgA.height).data;
      const dB = ctxB.getImageData(0, 0, imgB.width, imgB.height).data;
      let diff = 0;
      for (let i = 0; i < dA.length; i += 4) {
        if (dA[i] !== dB[i] || dA[i + 1] !== dB[i + 1] || dA[i + 2] !== dB[i + 2] || dA[i + 3] !== dB[i + 3]) {
          diff += 1;
        }
      }
      return diff;
    },
    { a: baseB64, b: curB64 },
  );
}

async function measureScrollPerf4xCpu(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  try {
    return await page.evaluate(async () => {
      const deltas: number[] = [];
      const maxScroll = Math.max(200, document.documentElement.scrollHeight - window.innerHeight);
      const steps = 36;
      let last = performance.now();
      for (let i = 1; i <= steps; i += 1) {
        const y = Math.round((maxScroll * (i <= steps / 2 ? i / (steps / 2) : (steps - i) / (steps / 2))));
        window.scrollTo(0, y);
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        const now = performance.now();
        deltas.push(now - last);
        last = now;
      }
      window.scrollTo(0, 0);
      const totalMs = deltas.reduce((s, d) => s + d, 0);
      const avgMs = totalMs / deltas.length;
      const fps = avgMs > 0 ? 1000 / avgMs : 60;
      const longFrames = deltas.filter((d) => d > 50).length;
      const maxMs = Math.max(...deltas);
      return {
        frames: deltas.length,
        fps: Number(fps.toFixed(1)),
        avgFrameMs: Number(avgMs.toFixed(1)),
        maxFrameMs: Number(maxMs.toFixed(1)),
        longFramesOver50ms: longFrames,
      };
    });
  } finally {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await cdp.detach();
  }
}

async function saveShot(page: Page, name: string) {
  if (!SHOTS_DIR) return;
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS_DIR, name), fullPage: false });
}

test.describe('P21 — Street backdrop, Pro glass theme, axe contrast, /v/morom-t diff & 4x CPU scroll perf', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  test('Frontpage / at 390px: street video, poster-only fallback (reduced-motion & saveData), B51 copy & 0 axe contrast errors', async ({
    browser,
  }) => {
    // 1. Normal motion -> video active
    const videoCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'no-preference',
    });
    const page = await videoCtx.newPage();
    await page.addInitScript(() => {
      window.sessionStorage.setItem('primoIntroSeen', '1');
    });
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('landing-street-bg')).toHaveAttribute('data-street-mode', 'video');
    await expect(page.getByTestId('landing-street-video')).toBeVisible();
    await saveShot(page, 'app-landing-street-390.png');

    // B51 copy verification
    await page.getByTestId('deck-card-3').click();
    const card3Text = await page.getByTestId('deck-card-3').innerText();
    expect(card3Text).not.toMatch(/kerstbrood|gericht/i);
    expect(card3Text).toMatch(/al je volgers/i);

    await assertZeroAxeContrastErrors(page, '/ (street video)');
    await videoCtx.close();

    // 2. Reduced motion -> poster-only fallback
    const rmCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const rmPage = await rmCtx.newPage();
    await rmPage.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await expect(rmPage.getByTestId('landing-street-bg')).toHaveAttribute('data-street-mode', 'poster');
    await expect(rmPage.getByTestId('landing-street-video')).toHaveCount(0);
    await assertZeroAxeContrastErrors(rmPage, '/ (poster fallback reduced-motion)');
    await saveShot(rmPage, 'app-landing-poster-390.png');
    await rmCtx.close();

    // 3. Save-Data -> poster-only fallback
    const sdCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'no-preference',
    });
    const sdPage = await sdCtx.newPage();
    await sdPage.addInitScript(() => {
      window.sessionStorage.setItem('primoIntroSeen', '1');
      Object.defineProperty(navigator, 'connection', {
        configurable: true,
        get: () => ({ saveData: true }),
      });
    });
    await sdPage.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await expect(sdPage.getByTestId('landing-street-bg')).toHaveAttribute('data-street-mode', 'poster');
    await expect(sdPage.getByTestId('landing-street-video')).toHaveCount(0);
    await sdCtx.close();
  });

  for (const variant of [
    { label: 'pro-light', theme: 'pro' as const, mode: 'light' as const },
    { label: 'pro-dark', theme: 'pro' as const, mode: 'dark' as const },
    { label: 'speels', theme: 'speels' as const, mode: 'light' as const },
  ]) {
    test(`390px ${variant.label}: Studio-home, Acties-sheet, Instellingen, /zaak, /me (with open ⋯ menu) + 0 axe contrast errors`, async ({
      browser,
    }) => {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion: 'reduce',
      });
      const page = await ctx.newPage();
      const setStatusCalls: Array<Record<string, unknown>> = [];
      await seedAuthAndTheme(page, { theme: variant.theme, mode: variant.mode, authenticated: true });
      await routeMockSupabase(page, {
        authenticated: true,
        setStatusCalls,
        lookSlug: variant.theme === 'speels' ? 'bistro' : 'cartoon',
        lookScheme: variant.theme === 'speels' ? 'mango' : 'pruim',
      });

      // 1. /me (Mijn account) + open ⋯ menu + offline confirm + theme persistence
      await page.goto(`${BASE_URL}/me`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('me-root')).toHaveAttribute('data-chrome-theme', variant.theme);
      // Strict isolation: <html> and <body> must never carry chrome theme attributes
      const globalLeak = await page.evaluate(() => ({
        htmlTheme: document.documentElement.getAttribute('data-chrome-theme'),
        bodyTheme: document.body.getAttribute('data-chrome-theme'),
      }));
      expect(globalLeak).toEqual({ htmlTheme: null, bodyTheme: null });

      // Open ⋯ menu on first card and verify z-index raise + no overlap/clip + no delete
      await page.getByTestId('me-venue-more-btn').first().click();
      const menu = page.getByTestId('me-venue-menu');
      await expect(menu).toBeVisible();
      expect(await menu.innerText()).not.toMatch(/verwijderen|delete/i);

      const menuStacking = await page.evaluate(() => {
        const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="me-venue-card"]'));
        const m = document.querySelector<HTMLElement>('[data-testid="me-venue-menu"]')!;
        const mr = m.getBoundingClientRect();
        const centerEl = document.elementFromPoint(mr.left + mr.width / 2, mr.top + mr.height / 2);
        return {
          z0: Number(getComputedStyle(cards[0]!).zIndex),
          z1: Number(getComputedStyle(cards[1]!).zIndex),
          menuInViewport: mr.left >= 0 && mr.right <= window.innerWidth + 1,
          hitMenu: Boolean(centerEl && m.contains(centerEl)),
        };
      });
      expect(menuStacking.z0).toBeGreaterThan(menuStacking.z1);
      expect(menuStacking.menuInViewport).toBe(true);
      expect(menuStacking.hitMenu).toBe(true);

      await saveShot(page, `app-me-${variant.label}-390.png`);
      await assertZeroAxeContrastErrors(page, `/me (${variant.label})`);

      // Verify "Zet offline" opens confirm step before calling RPC
      await page.getByTestId('me-venue-toggle-status').click();
      const confirm = page.getByTestId('me-venue-offline-confirm');
      await expect(confirm).toBeVisible();
      await expect(confirm).toContainText(
        'Zaak offline zetten? Klanten zien je zaak niet meer tot je ze weer online zet.',
      );
      expect(setStatusCalls.length).toBe(0);
      await page.getByTestId('me-venue-offline-confirm-cancel').click();
      await expect(confirm).toHaveCount(0);

      // 2. Studio-home
      await page.goto(`${BASE_URL}/studio/morom-t`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('studio-root')).toBeVisible();
      await saveShot(page, `app-studio-${variant.label}-390.png`);
      await assertZeroAxeContrastErrors(page, `/studio/morom-t home (${variant.label})`);

      // 3. Studio Instellingen tab
      await page.getByTestId('studio-tab-settings').click();
      await assertZeroAxeContrastErrors(page, `/studio/morom-t settings (${variant.label})`);

      // 4. /zaak + Acties sheet
      await page.goto(`${BASE_URL}/zaak/morom-t?zaak=v2`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('owner-app-root')).toBeVisible();
      await saveShot(page, `app-zaak-${variant.label}-390.png`);
      await assertZeroAxeContrastErrors(page, `/zaak/morom-t (${variant.label})`);

      await page.getByTestId('primo-button').click();
      await page.getByTestId('owner-menu-group-promotion').click();
      await page.getByTestId('menu-item-promos').click();
      await expect(page.getByTestId('owner-posts-drawer')).toBeVisible();
      await assertZeroAxeContrastErrors(page, `/zaak/morom-t Acties sheet (${variant.label})`);

      await ctx.close();
    });
  }

  test('Theme selection persists across full reload on /me and /studio', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await seedAuthAndTheme(page, { authenticated: true });
    await routeMockSupabase(page, { authenticated: true });

    await page.goto(`${BASE_URL}/me`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('me-root')).toHaveAttribute('data-chrome-theme', 'pro');

    await page.getByTestId('theme-mode-dark').click();
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('me-root')).toHaveAttribute('data-chrome-theme', 'pro');
    await expect(page.getByTestId('me-root')).toHaveAttribute('data-chrome-mode', 'dark');

    await page.getByTestId('theme-option-speels').click();
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('me-root')).toHaveAttribute('data-chrome-theme', 'speels');
    await ctx.close();
  });

  test('/v/morom-t at 390px is pixel-identical (0 differing pixels) to pre-P21 baseline across Pro light, Pro dark and Speels', async ({
    browser,
  }) => {
    expect(fs.existsSync(BASELINE_MOROM_T), `Baseline missing: ${BASELINE_MOROM_T}`).toBe(true);

    for (const variant of [
      { label: 'pro-light', theme: 'pro' as const, mode: 'light' as const },
      { label: 'pro-dark', theme: 'pro' as const, mode: 'dark' as const },
      { label: 'speels', theme: 'speels' as const, mode: 'light' as const },
    ]) {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion: 'reduce',
        locale: 'nl-BE',
        timezoneId: 'Europe/Brussels',
      });
      const page = await ctx.newPage();
      await page.clock.install({ time: FROZEN_TIME });
      await seedAuthAndTheme(page, { theme: variant.theme, mode: variant.mode, authenticated: false });
      await routeMockSupabase(page, { authenticated: false });

      await page.goto(`${BASE_URL}/v/morom-t`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('hub-root')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);

      const shotBuf = await page.screenshot({ fullPage: false });
      const diffPixels = await countDifferingPixels(page, BASELINE_MOROM_T, shotBuf);
      expect(diffPixels, `/v/morom-t differing pixels in ${variant.label}`).toBe(0);
      await ctx.close();
    }
  });

  test('Glass scroll performance at 390px under 4x CPU throttle (full blur 26px vs glass-lite blur 12px)', async ({
    browser,
  }) => {
    const report: Record<string, unknown> = {};

    for (const mode of ['full-blur26', 'lite-blur12'] as const) {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion: 'no-preference',
      });
      const page = await ctx.newPage();
      await page.addInitScript((isLite) => {
        Object.defineProperty(navigator, 'hardwareConcurrency', {
          configurable: true,
          get: () => (isLite ? 4 : 8),
        });
        Object.defineProperty(navigator, 'deviceMemory', {
          configurable: true,
          get: () => (isLite ? 4 : 8),
        });
      }, mode === 'lite-blur12');
      await seedAuthAndTheme(page, { theme: 'pro', mode: 'light', authenticated: true });
      await routeMockSupabase(page, { authenticated: true });

      await page.goto(`${BASE_URL}/me`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('me-root')).toHaveAttribute('data-chrome-theme', 'pro');
      if (mode === 'lite-blur12') {
        await expect(page.getByTestId('me-root')).toHaveAttribute('data-glass-lite', 'true');
      }
      report[`me_${mode}`] = await measureScrollPerf4xCpu(page);

      await page.goto(`${BASE_URL}/studio/morom-t`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('studio-root')).toBeVisible();
      report[`studio_${mode}`] = await measureScrollPerf4xCpu(page);

      await ctx.close();
    }

    console.log('P21_GLASS_PERF_4X_CPU=' + JSON.stringify(report));
    expect((report['me_full-blur26'] as { frames: number }).frames).toBeGreaterThan(20);
    expect((report['studio_lite-blur12'] as { frames: number }).frames).toBeGreaterThan(20);
  });

  test('Capture approved reference HTML screenshots (pro_look_studio.html & pro_look_account.html) at 390px', async ({
    browser,
  }) => {
    test.skip(!SHOTS_DIR, 'Only runs when P21_SHOTS_DIR is set');
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();

    for (const [name, relPath] of [
      ['ref-pro-studio', 'prompts/sessie16/ref/pro_look_studio.html'],
      ['ref-pro-account', 'prompts/sessie16/ref/pro_look_account.html'],
    ] as const) {
      const htmlPath = path.resolve(__dirname, '../..', relPath);
      const html = fs
        .readFileSync(htmlPath, 'utf8')
        .replace(/url\(\/achtergrond\/straat-poster\.jpg\)/g, `url(${BASE_URL}/achtergrond/straat-poster.jpg)`);
      await page.route(/fonts\.googleapis|fonts\.gstatic/, (r) =>
        r.fulfill({ status: 200, contentType: 'text/css', body: '' }),
      );
      await page.setContent(html, { waitUntil: 'networkidle' });
      await page.waitForTimeout(200);
      await saveShot(page, `${name}-light-390.png`);

      await page.evaluate(() => document.body.classList.add('dark'));
      await page.waitForTimeout(150);
      await saveShot(page, `${name}-dark-390.png`);
    }

    await ctx.close();
  });
});
