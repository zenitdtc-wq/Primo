import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const TARGET = process.env.TARGET || 'demo';

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const body = Buffer.concat([t, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crcBuf]);
}

function buildSyntheticPortraitPng(): Buffer {
  const w = 160;
  const h = 160;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y += 1) {
    const row = y * (w * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x += 1) {
      const px = row + 1 + x * 4;
      const dx = (x - w * 0.5) / (w * 0.28);
      const dy = (y - h * 0.44) / (h * 0.3);
      const inFace = dx * dx + dy * dy < 1;
      raw[px] = inFace ? 220 : 238;
      raw[px + 1] = inFace ? 175 : 230;
      raw[px + 2] = inFace ? 142 : 210;
      raw[px + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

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

async function seedMockAuth(page: Page, userId: string, email: string, aal: 'aal1' | 'aal2' = 'aal2') {
  const fakeUser = {
    id: userId,
    aud: 'authenticated',
    role: 'authenticated',
    email,
    app_metadata: { provider: 'email' },
    user_metadata: { display_name: 'Rita' },
    created_at: '2026-12-01T10:00:00.000Z',
  };
  const token = buildMockJwt(userId, aal);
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

test.describe('FIX1 — Openingsuren, vakantie, conflicten, 320px labels & demo-vergelijking', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const shotsDir = process.env.FIX1_SHOTS_DIR || '';

  test('320px & 390px: pop-art & photo labels stay 1 line with 0 horizontal overflow', async ({
    page,
  }) => {
    const venueId = '00000000-0000-4000-8000-00000000f101';
    const ownerId = '00000000-0000-4000-8000-00000000f100';
    const fakeUser = await seedMockAuth(page, ownerId, 'rita@primo.test', 'aal2');
    const portraitPng = buildSyntheticPortraitPng();

    await page.route(/127\.0\.0\.1:54321|supabase\.co/, async (route) => {
      const url = route.request().url();
      const isSingle = (route.request().headers()['accept'] || '').includes('vnd.pgrst.object');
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
          slug: 'cafe-fix1',
          name: 'Café De Linde',
          category_id: null,
          business_type: 'horeca',
          look_slug: 'cartoon',
          accent_color: '#FFCB21',
          tagline: '',
          tone: 'normal',
          plan: 'pro',
          status: 'published',
          is_demo: false,
          created_at: new Date(Date.now() - 5 * 86_400_000).toISOString(),
        };
        return json(isSingle ? v : [v]);
      }
      if (url.includes('/rest/v1/venue_staff')) {
        const s = { venue_id: venueId, user_id: ownerId, role: 'owner', display_name: 'Rita', active: true };
        return json(isSingle ? s : [s]);
      }
      if (url.includes('/rest/v1/venue_hosts')) {
        return json({ venue_id: venueId, name: 'Rita', avatar_mode: 'svg', published: true });
      }
      return json(isSingle ? null : []);
    });

    if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

    // Start at 320px (smallest supported phone width)
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(`${base}/studio/cafe-fix1`, { waitUntil: 'networkidle' });
    await page.getByTestId('studio-tab-host').click();
    await page.getByTestId('host-avatar-mode-photo-popart').click();
    await page.getByTestId('host-photo-input').setInputFiles({
      name: 'portrait.png',
      mimeType: 'image/png',
      buffer: portraitPng,
    });

    const styleIds = [
      { id: 'photo-popart-style-kleurblokken', text: 'Blokken' },
      { id: 'photo-popart-style-stripverhaal', text: 'Strip' },
      { id: 'photo-popart-style-poster', text: 'Poster' },
      { id: 'photo-popart-style-neon', text: 'Neon' },
    ];
    for (const s of styleIds) {
      await expect(page.getByTestId(s.id)).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId(s.id)).toContainText(s.text);
    }

    // Assert 0 horizontal page overflow and 1-line labels at 320px
    const metrics320 = await page.evaluate(() => {
      const docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const lbls = Array.from(document.querySelectorAll<HTMLElement>('.primo-popart-style-lbl')).map((el) => ({
        text: el.textContent?.trim() ?? '',
        height: el.getBoundingClientRect().height,
        overflowX: el.scrollWidth - el.clientWidth,
      }));
      const btns = Array.from(document.querySelectorAll<HTMLElement>('.primo-popart-style-btn')).map((el) => ({
        overflowX: el.scrollWidth - el.clientWidth,
      }));
      return { docOverflow, lbls, btns };
    });

    expect(metrics320.docOverflow).toBeLessThanOrEqual(1);
    expect(metrics320.lbls.length).toBe(4);
    for (const lbl of metrics320.lbls) {
      expect(lbl.height, `Label "${lbl.text}" must fit on 1 line at 320px`).toBeLessThanOrEqual(24);
      expect(lbl.overflowX, `Label "${lbl.text}" must not clip at 320px`).toBeLessThanOrEqual(1);
    }
    for (const btn of metrics320.btns) {
      expect(btn.overflowX).toBeLessThanOrEqual(1);
    }

    if (shotsDir) {
      await page.getByTestId('photo-popart-style-kleurblokken').scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(shotsDir, 'fix1-popart-320.png'), fullPage: false });
    }

    // Repeat at 390px
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(100);
    const docOverflow390 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(docOverflow390).toBeLessThanOrEqual(1);
    if (shotsDir) {
      await page.screenshot({ path: path.join(shotsDir, 'fix1-popart-390.png'), fullPage: false });
    }
  });

  test('390px: Studio Gegevens holds opening hours, vacation presets, conflict check & slogan', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const venueId = '00000000-0000-4000-8000-00000000f201';
    const ownerId = '00000000-0000-4000-8000-00000000f200';
    const fakeUser = await seedMockAuth(page, ownerId, 'rita@primo.test', 'aal2');
    const savedClosures: Array<Record<string, unknown>> = [];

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
      if (url.includes('/rest/v1/rpc/get_venue_business_details')) {
        return json({
          venue_id: venueId,
          tagline: '',
          email: 'hallo@delinde.be',
          phone: '014 41 23 45',
          whatsapp: '014 41 23 45',
          address: 'Grote Markt 12',
          postcode: '2300',
          city: 'Turnhout',
          kbo_number: null,
          kbo_status: 'unverified',
          primo_email: 'rita@primo.test',
          billing_email: null,
          legal_name: null,
          billing_address: null,
        });
      }
      if (url.includes('/rest/v1/rpc/check_closure_conflicts')) {
        return json({
          bookings: [
            {
              id: 'bk-1',
              start_at: '2026-12-26T18:00:00Z',
              end_at: '2026-12-26T20:00:00Z',
              customer_name: 'Jan Peeters',
              party_size: 4,
              service_name: null,
              kind: 'table',
              status: 'confirmed',
            },
          ],
          orders: [],
          total_conflicts: 1,
        });
      }
      if (url.includes('/rest/v1/rpc/save_closure')) {
        const body = req.postDataJSON() as Record<string, unknown>;
        savedClosures.push({
          id: 'cl-new-1',
          venue_id: venueId,
          date_from: body.p_date_from,
          date_to: body.p_date_to,
          reason: body.p_reason,
          repeat_yearly: body.p_repeat_yearly,
          kind: body.p_kind,
          opens: body.p_opens,
          closes: body.p_closes,
        });
        return json('cl-new-1');
      }
      if (url.includes('/rest/v1/closures')) {
        return json(savedClosures);
      }
      if (url.includes('/rest/v1/venues')) {
        const v = {
          id: venueId,
          slug: 'cafe-gegevens',
          name: 'Café De Linde',
          business_type: 'horeca',
          look_slug: 'cartoon',
          accent_color: '#FFCB21',
          tagline: '',
          tone: 'normal',
          plan: 'pro',
          status: 'published',
          is_demo: false,
          pilot_status: 'pilot',
          kbo_number: null,
          created_at: new Date(Date.now() - 5 * 86_400_000).toISOString(),
        };
        return json(isSingle ? v : [v]);
      }
      if (url.includes('/rest/v1/venue_staff')) {
        const s = { venue_id: venueId, user_id: ownerId, role: 'owner', display_name: 'Rita', active: true };
        return json(isSingle ? s : [s]);
      }
      return json(isSingle ? null : []);
    });

    if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

    await page.goto(`${base}/studio/cafe-gegevens?tab=details`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('studio-opening-hours-panel')).toBeVisible();
    await expect(page.getByTestId('studio-vacation-panel')).toBeVisible();
    await expect(page.getByTestId('studio-business-tagline')).toHaveAttribute('maxlength', '80');

    if (shotsDir) {
      await page.getByTestId('studio-opening-hours-panel').scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(shotsDir, 'fix1-studio-gegevens-390.png'), fullPage: false });
    }

    // Apply Kerstvakantie preset -> submit -> conflict warning appears -> confirm save
    await page.getByTestId('closure-preset-christmas').click();
    await expect(page.getByTestId('closure-repeat-yearly')).toBeChecked();
    await page.getByTestId('closure-submit').click();

    await expect(page.getByTestId('closure-conflicts-panel')).toBeVisible();
    await expect(page.getByTestId('closure-conflicts-panel')).toContainText('Jan Peeters');
    await expect(page.getByTestId('closure-conflicts-panel')).toContainText('nooit automatisch geannuleerd');

    if (shotsDir) {
      await page.getByTestId('closure-conflicts-panel').scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(shotsDir, 'fix1-studio-conflicts-390.png'), fullPage: false });
    }

    await page.getByTestId('closure-confirm-save').click();
    await expect(page.getByTestId('studio-closures-list')).toContainText('Kerstvakantie');
  });

  test('390px: Customer hub (owner preview, vacation banner, no-access) + demo side-by-side capture', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

    // 1. Capture public/demo/index.html at 390px (dismiss popup for clean hub + switch to Uitbater for Studio)
    await page.goto(`${base}/demo/index.html`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    const popupClose = page.locator('[data-testid="popup-close"], .pop-x, button[aria-label*="Sluit"]').first();
    if (await popupClose.isVisible().catch(() => false)) {
      await popupClose.click();
      await page.waitForTimeout(200);
    }
    if (shotsDir) {
      await page.screenshot({ path: path.join(shotsDir, 'demo-hub-390.png'), fullPage: false });
    }
    const uitbaterBtn = page.getByRole('button', { name: 'Uitbater' }).first();
    if (await uitbaterBtn.isVisible().catch(() => false)) {
      await uitbaterBtn.click();
      await page.waitForTimeout(250);
      if (shotsDir) {
        await page.screenshot({ path: path.join(shotsDir, 'demo-studio-390.png'), fullPage: false });
      }
    }

    // 2. Customer view with active vacation banner (no owner banner, empty tagline hidden)
    const todayYmd = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Brussels',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const nextWeekYmd = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Brussels',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(Date.now() + 7 * 86_400_000));

    await page.route(/127\.0\.0\.1:54321|supabase\.co/, async (route) => {
      const url = route.request().url();
      const isSingle = (route.request().headers()['accept'] || '').includes('vnd.pgrst.object');
      const json = (body: unknown) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

      if (url.includes('/rest/v1/venues')) {
        const v = {
          id: '00000000-0000-4000-8000-00000000f301',
          slug: 'bistro-vakantie',
          name: 'Café De Linde',
          business_type: 'horeca',
          look_slug: 'cartoon',
          accent_color: '#FFCB21',
          tagline: '',
          tone: 'normal',
          address: 'Grote Markt 12',
          postcode: '2300',
          city: 'Turnhout',
          show_address: true,
          is_demo: false,
        };
        return json(isSingle ? v : [v]);
      }
      if (url.includes('/rest/v1/opening_hours')) {
        return json([
          { id: 'oh-1', venue_id: '00000000-0000-4000-8000-00000000f301', weekday: 1, opens: '10:00', closes: '22:00' },
        ]);
      }
      if (url.includes('/rest/v1/closures')) {
        return json([
          {
            id: 'cl-active',
            venue_id: '00000000-0000-4000-8000-00000000f301',
            date_from: todayYmd,
            date_to: nextWeekYmd,
            reason: 'Kerstvakantie',
            repeat_yearly: true,
            kind: 'closed',
            opens: null,
            closes: null,
          },
        ]);
      }
      if (url.includes('/rest/v1/resources')) {
        return json([{ id: 'tbl-1', kind: 'table', capacity: 4, active: true }]);
      }
      if (url.includes('/rest/v1/venue_live')) {
        return json({ crowd_level: 1, bubble: 'Gezellig druk!' });
      }
      return json(isSingle ? null : []);
    });

    await page.goto(`${base}/v/bistro-vakantie`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('hub-vacation-banner')).toBeVisible();
    await expect(page.getByTestId('hub-vacation-banner')).toContainText('Met vakantie van');
    await expect(page.getByTestId('hub-owner-preview-banner')).toHaveCount(0);
    await expect(page.getByTestId('hub-tagline')).toHaveCount(0);

    if (shotsDir) {
      await page.screenshot({ path: path.join(shotsDir, 'fix1-hub-vacation-390.png'), fullPage: false });
    }

    // 3. Friendly no-access screen at 390px
    const wrongUserId = '00000000-0000-4000-8000-00000000f400';
    const wrongUser = await seedMockAuth(page, wrongUserId, 'prive@turnhout.be', 'aal1');
    await page.unrouteAll();
    await page.route(/127\.0\.0\.1:54321|supabase\.co/, async (route) => {
      const url = route.request().url();
      const isSingle = (route.request().headers()['accept'] || '').includes('vnd.pgrst.object');
      const json = (body: unknown) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

      if (url.includes('/auth/v1/user')) return json(wrongUser);
      if (url.includes('/rest/v1/profiles')) {
        return json({ id: wrongUserId, display_name: 'Prive', locale: 'nl-BE', is_admin: false });
      }
      if (url.includes('/rest/v1/venues')) {
        const v = {
          id: '00000000-0000-4000-8000-00000000f401',
          slug: 'andere-zaak',
          name: 'Bakkerij De Korenaar',
          business_type: 'shop',
          look_slug: 'markt',
          tagline: '',
          status: 'published',
          is_demo: false,
        };
        return json(isSingle ? v : [v]);
      }
      if (url.includes('/rest/v1/venue_staff')) {
        return json(isSingle ? null : []);
      }
      return json(isSingle ? null : []);
    });

    await page.goto(`${base}/studio/andere-zaak`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('studio-no-access')).toBeVisible();
    await expect(page.getByTestId('studio-no-access')).toContainText('prive@turnhout.be');
    await expect(page.getByTestId('studio-switch-account')).toBeVisible();

    if (shotsDir) {
      await page.screenshot({ path: path.join(shotsDir, 'fix1-studio-no-access-390.png'), fullPage: false });
    }
  });
});
