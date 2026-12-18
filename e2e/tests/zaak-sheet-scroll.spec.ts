import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const TARGET = process.env.TARGET || 'demo';
const BASE_URL = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
const SHOTS_DIR = process.env.ZAAK_SHEET_SHOTS_DIR || '';

function buildMockJwt(sub: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub,
      aud: 'authenticated',
      role: 'authenticated',
      aal: 'aal2',
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  ).toString('base64url');
  return `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${payload}.mock-sig`;
}

async function seedMockAuth(page: Page, userId: string, email: string) {
  const fakeUser = {
    id: userId,
    aud: 'authenticated',
    role: 'authenticated',
    email,
    app_metadata: { provider: 'email' },
    user_metadata: { display_name: 'Rita' },
    created_at: '2026-12-01T10:00:00.000Z',
  };
  const token = buildMockJwt(userId);
  await page.addInitScript(
    ({ user, accessToken }) => {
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
    },
    { user: fakeUser, accessToken: token },
  );
  return fakeUser;
}

interface ContrastCheck {
  ratio: number;
  fg: string;
  bg: string;
}

async function measureContrast(page: Page, selector: string, bgSelector?: string): Promise<ContrastCheck> {
  return page.evaluate(
    ({ sel, bgSel }) => {
      const parseRgb = (css: string): [number, number, number] | null => {
        const m = css.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
        if (!m) return null;
        return [Number(m[1]), Number(m[2]), Number(m[3])];
      };
      const parseAllColors = (css: string): Array<[number, number, number]> => {
        const out: Array<[number, number, number]> = [];
        const re = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/gi;
        let m: RegExpExecArray | null;
        while ((m = re.exec(css)) !== null) {
          const a = m[4] === undefined ? 1 : Number(m[4]);
          if (a > 0.1) out.push([Number(m[1]), Number(m[2]), Number(m[3])]);
        }
        return out;
      };
      const lum = ([r, g, b]: [number, number, number]): number => {
        const lin = (c: number) => {
          const s = c / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      };
      const ratio = (a: [number, number, number], b: [number, number, number]): number => {
        const l1 = lum(a);
        const l2 = lum(b);
        return Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
      };

      const el = document.querySelector(sel) as HTMLElement | null;
      if (!el) throw new Error(`Element not found: ${sel}`);
      const cs = getComputedStyle(el);
      const fg = parseRgb(cs.color);
      if (!fg) throw new Error(`Unparseable fg color: ${cs.color}`);

      const bgEl = bgSel ? (document.querySelector(bgSel) as HTMLElement | null) : el;
      if (!bgEl) throw new Error(`Bg element not found: ${bgSel}`);
      const bgCs = getComputedStyle(bgEl);
      let bgStops = parseAllColors(bgCs.backgroundColor);
      if (bgStops.length === 0 && bgCs.backgroundImage && bgCs.backgroundImage !== 'none') {
        bgStops = parseAllColors(bgCs.backgroundImage);
      }
      if (bgStops.length === 0) {
        let cur: HTMLElement | null = bgEl.parentElement;
        while (cur && bgStops.length === 0) {
          bgStops = parseAllColors(getComputedStyle(cur).backgroundColor);
          cur = cur.parentElement;
        }
      }
      const minRatio = Math.min(...bgStops.map((stop) => ratio(fg, stop)));
      return {
        ratio: minRatio,
        fg: cs.color,
        bg: bgCs.backgroundImage !== 'none' ? bgCs.backgroundImage : bgCs.backgroundColor,
      };
    },
    { sel: selector, bgSel: bgSelector },
  );
}

interface MockState {
  createdPosts: Array<Record<string, unknown>>;
  savedHosts: Array<Record<string, unknown>>;
  posts: Array<Record<string, unknown>>;
}

async function setupMockVenue(page: Page, lookSlug: string): Promise<MockState> {
  const venueId = '00000000-0000-4000-8000-00000000a501';
  const ownerId = '00000000-0000-4000-8000-00000000a500';
  const fakeUser = await seedMockAuth(page, ownerId, 'rita@primo.test');

  const state: MockState = {
    createdPosts: [],
    savedHosts: [],
    posts: [
      {
        id: 'post-existing-1',
        venue_id: venueId,
        type: 'offer',
        title: 'Bestaande weekactie',
        body: 'Elke donderdag 2de koffie aan halve prijs op het terras.',
        image_url: null,
        is_sample: false,
        created_at: '2026-12-16T09:00:00.000Z',
      },
      {
        id: 'post-existing-2',
        venue_id: venueId,
        type: 'update',
        title: 'Winterkaart online',
        body: 'Verse soep, warme chocomelk en huisgemaakte appeltaart.',
        image_url: null,
        is_sample: false,
        created_at: '2026-12-15T09:00:00.000Z',
      },
    ],
  };

  await page.route(/127\.0\.0\.1:54321|supabase\.co/, async (route) => {
    const req = route.request();
    const url = req.url();
    const isSingle = (req.headers()['accept'] || '').includes('vnd.pgrst.object');
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

    if (url.includes('/auth/v1/user')) return json(fakeUser);
    if (url.includes('/auth/v1/factors')) return json({ all: [], totp: [], phone: [] });
    if (url.includes('/rest/v1/profiles')) {
      return json({ id: ownerId, display_name: 'Rita', locale: 'nl-BE', is_admin: false });
    }
    if (url.includes('/rest/v1/venues')) {
      const v = {
        id: venueId,
        slug: 'cafe-kroon',
        name: 'Café De Kroon',
        category_id: null,
        business_type: 'horeca',
        look_slug: lookSlug,
        accent_color: null,
        tagline: 'Koffie, lunch en een glas op het terras.',
        tone: 'normal',
        plan: 'pro',
        status: 'published',
        primo_code: 'PRIMO-KROON',
        is_demo: false,
        created_at: '2026-12-01T10:00:00.000Z',
      };
      return json(isSingle ? v : [v]);
    }
    if (url.includes('/rest/v1/venue_staff')) {
      const s = {
        venue_id: venueId,
        user_id: ownerId,
        role: 'owner',
        display_name: 'Rita',
        active: true,
      };
      return json(isSingle ? s : [s]);
    }
    if (url.includes('/rest/v1/posts')) {
      return json(state.posts);
    }
    if (url.includes('/rest/v1/venue_hosts')) {
      return json({
        venue_id: venueId,
        name: 'Rita',
        role: 'de bazin',
        since: 'Sinds 1987',
        hello: 'Welkom!',
        pick: 'Kroon Tripel',
        pick_why: 'Fris van het vat.',
        why: 'Al generaties achter de toog.',
        note: 'Vrijdag verse soep.',
        facts: ['Kroon uit 1952'],
        avatar_mode: 'svg',
        avatar_config: { defaultMood: 'happy' },
        avatar_url: null,
        avatar_popart_grid_url: null,
        show_popart_grid: false,
        published: true,
      });
    }
    if (url.includes('/rest/v1/rpc/create_post')) {
      const payload = req.postDataJSON() as Record<string, unknown>;
      state.createdPosts.push(payload);
      state.posts.unshift({
        id: `post-new-${state.createdPosts.length}`,
        venue_id: venueId,
        type: String(payload.p_type ?? 'offer'),
        title: String(payload.p_title ?? ''),
        body: String(payload.p_body ?? ''),
        image_url: (payload.p_image_url as string | null) ?? null,
        is_sample: false,
        created_at: new Date().toISOString(),
      });
      return json({ id: `post-new-${state.createdPosts.length}` });
    }
    if (url.includes('/rest/v1/rpc/save_venue_host')) {
      const payload = req.postDataJSON() as Record<string, unknown>;
      state.savedHosts.push(payload);
      return json({ ok: true });
    }
    if (url.includes('/rest/v1/rpc/get_venue_bookings_with_meta')) {
      return json([]);
    }
    return json(isSingle ? null : []);
  });

  return state;
}

const VIEWPORTS = [
  { name: '320px', width: 320, height: 568 },
  { name: '390px', width: 390, height: 844 },
] as const;

const LOOKS = ['cartoon', 'rosenoir', 'strak'] as const;

test.describe('OwnerApp & Studio drawer scroll, sticky footer, Soort label, and AA contrast', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  for (const look of LOOKS) {
    for (const vp of VIEWPORTS) {
      test(`${look} @ ${vp.name}: Acties en nieuws sheet scrolls, sticky Plaatsen button visible & publishes, AA contrast passes`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        const state = await setupMockVenue(page, look);

        await page.goto(`${BASE_URL}/zaak/cafe-kroon?zaak=v2`, { waitUntil: 'networkidle' });
        await expect(page.getByTestId('owner-app-root')).toBeVisible();

        // Open "Acties en nieuws" sheet from the top PRIMO• menu (keeping window.scrollY === 0)
        await page.getByTestId('primo-button').click();
        await page.getByTestId('owner-menu-group-promotion').click();
        await page.getByTestId('menu-item-promos').click();
        await expect(page.getByTestId('owner-posts-drawer')).toBeVisible();

        // 1. First field label reads "Soort" (not "Status")
        const typeSelect = page.getByTestId('post-type-select');
        const typeFieldText = await typeSelect.locator('xpath=ancestor::label[1]').innerText();
        expect(typeFieldText).toContain('Soort');
        expect(typeFieldText).not.toContain('Status');

        // 2. Submit button is in sticky footer and visible within viewport WITHOUT scrolling page
        const submitBtn = page.getByTestId('post-submit');
        await expect(page.getByTestId('detail-footer')).toBeVisible();
        await expect(submitBtn).toBeVisible();

        const scrollAndBox = await page.evaluate(() => {
          const btn = document.querySelector('[data-testid="post-submit"]') as HTMLElement;
          const body = document.querySelector('.primo-drawer-body') as HTMLElement;
          const card = document.querySelector('[data-testid="owner-posts-drawer"]') as HTMLElement;
          const r = btn.getBoundingClientRect();
          const bodyCs = getComputedStyle(body);
          return {
            windowScrollY: window.scrollY,
            btnTop: r.top,
            btnBottom: r.bottom,
            btnHeight: r.height,
            vh: window.innerHeight,
            bodyOverflowY: bodyCs.overflowY,
            bodyScrollHeight: body.scrollHeight,
            bodyClientHeight: body.clientHeight,
            cardScrollHeight: card.scrollHeight,
            cardClientHeight: card.clientHeight,
          };
        });

        expect(scrollAndBox.windowScrollY).toBe(0);
        expect(scrollAndBox.btnTop).toBeGreaterThanOrEqual(0);
        expect(scrollAndBox.btnBottom).toBeLessThanOrEqual(scrollAndBox.vh + 1);
        expect(scrollAndBox.btnHeight).toBeGreaterThanOrEqual(44);
        expect(scrollAndBox.bodyOverflowY).toBe('auto');
        // Canonical flex-shrink: 0 fix ensures the ribboned card is NOT squished/clipped vertically
        expect(scrollAndBox.cardScrollHeight).toBeLessThanOrEqual(scrollAndBox.cardClientHeight + 2);
        expect(scrollAndBox.bodyScrollHeight).toBeGreaterThan(scrollAndBox.bodyClientHeight);

        // Verify the drawer body actually scrolls while sticky footer stays pinned
        const scrolledTop = await page.evaluate(() => {
          const body = document.querySelector('.primo-drawer-body') as HTMLElement;
          body.scrollTop = body.scrollHeight;
          return body.scrollTop;
        });
        expect(scrolledTop).toBeGreaterThan(0);

        const btnAfterScroll = await submitBtn.boundingBox();
        expect(btnAfterScroll).not.toBeNull();
        expect(btnAfterScroll!.y + btnAfterScroll!.height).toBeLessThanOrEqual(vp.height + 1);

        // Reset scroll to top before screenshot and form fill
        await page.evaluate(() => {
          const body = document.querySelector('.primo-drawer-body') as HTMLElement;
          body.scrollTop = 0;
        });

        // 3. AA contrast check for header heading, close button, and sticky submit button
        const headContrast = await measureContrast(page, '.primo-drawer-head h2', '.primo-drawer-head');
        expect(headContrast.ratio, `${look} header contrast`).toBeGreaterThanOrEqual(4.5);
        const closeContrast = await measureContrast(page, '[data-testid="detail-close"]');
        expect(closeContrast.ratio, `${look} close button contrast`).toBeGreaterThanOrEqual(4.5);
        const submitContrast = await measureContrast(page, '[data-testid="post-submit"]');
        expect(submitContrast.ratio, `${look} submit CTA contrast`).toBeGreaterThanOrEqual(4.5);

        if (SHOTS_DIR && vp.width === 390) {
          fs.mkdirSync(SHOTS_DIR, { recursive: true });
          await page.screenshot({ path: path.join(SHOTS_DIR, `app-promos-${look}-390.png`) });
        }

        // 4. Fill title + body and publish
        const newTitle = `Lenteactie ${look} ${vp.name}`;
        const newBody = 'Gratis koekje bij elke cappuccino deze week.';
        await page.getByTestId('post-title-input').fill(newTitle);
        await page.getByTestId('post-body-input').fill(newBody);
        await submitBtn.click();

        await expect.poll(() => state.createdPosts.length).toBe(1);
        expect(state.createdPosts[0]).toMatchObject({
          p_title: newTitle,
          p_body: newBody,
          p_type: 'offer',
        });
        await expect(page.getByTestId('owner-posts-drawer')).toContainText(newTitle);
      });

      test(`${look} @ ${vp.name}: Studio "Wie zit hier?" drawer scrolls without clipping & saves`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        const state = await setupMockVenue(page, look);

        await page.goto(`${BASE_URL}/studio/cafe-kroon`, { waitUntil: 'networkidle' });
        await expect(page.getByTestId('studio-root')).toBeVisible();

        // Open PRIMO• menu -> "Wie zit hier?" drawer
        await page.getByTestId('primo-button').click();
        await page.getByTestId('menu-item-host').click();
        await expect(page.getByTestId('studio-host-panel')).toBeVisible();

        // Verify ribboned card is NOT clipped and drawer body scrolls
        const metrics = await page.evaluate(() => {
          const body = document.querySelector('.primo-drawer-body') as HTMLElement;
          const card = document.querySelector('[data-testid="studio-host-panel"]') as HTMLElement;
          return {
            bodyOverflowY: getComputedStyle(body).overflowY,
            bodyScrollHeight: body.scrollHeight,
            bodyClientHeight: body.clientHeight,
            cardScrollHeight: card.scrollHeight,
            cardClientHeight: card.clientHeight,
          };
        });
        expect(metrics.bodyOverflowY).toBe('auto');
        expect(metrics.cardScrollHeight).toBeLessThanOrEqual(metrics.cardClientHeight + 2);
        expect(metrics.bodyScrollHeight).toBeGreaterThan(metrics.bodyClientHeight);

        // AA contrast check on Studio drawer header
        const headContrast = await measureContrast(page, '.primo-drawer-head h2', '.primo-drawer-head');
        expect(headContrast.ratio, `${look} Studio host drawer header contrast`).toBeGreaterThanOrEqual(4.5);

        // Scroll to bottom of drawer, edit host name, and save
        const nameInput = page.getByTestId('host-name');
        await nameInput.scrollIntoViewIfNeeded();
        await nameInput.fill('Rita De Kroon');

        const saveBtn = page.getByTestId('story-save');
        await saveBtn.scrollIntoViewIfNeeded();
        await expect(saveBtn).toBeVisible();
        await saveBtn.click();

        await expect.poll(() => state.savedHosts.length).toBe(1);
        expect(state.savedHosts[0]).toMatchObject({ p_name: 'Rita De Kroon' });
      });
    }
  }

  test('390px demo reference screenshot (public/demo/index.html promos sheet)', async ({ page }) => {
    test.skip(!SHOTS_DIR, 'Only runs when ZAAK_SHEET_SHOTS_DIR is set');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE_URL}/demo/index.html`, { waitUntil: 'networkidle' });

    // Switch demo to owner view ("Uitbater") and open Acties detail sheet via PRIMO menu
    await page.getByRole('button', { name: 'Uitbater' }).click();
    await page.locator('.pb').click();
    await page.locator('.msec', { hasText: 'Promotie' }).click();
    await page.locator('.mrow[data-act="promos"]').click();
    await expect(page.locator('.dw.on')).toBeVisible();
    await page.waitForTimeout(350);
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS_DIR, 'demo-promos-390.png') });
  });
});
