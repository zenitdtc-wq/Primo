import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const TARGET = process.env.TARGET || 'demo';

function buildWorkshopPngBuffer(): Buffer {
  const w = 160;
  const h = 120;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y += 1) {
    const rowStart = y * (w * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < w; x += 1) {
      const px = rowStart + 1 + x * 4;
      const stripe = ((Math.floor(x / 20) + Math.floor(y / 20)) % 2) === 0;
      raw[px] = stripe ? 225 : 44;
      raw[px + 1] = stripe ? 148 : 68;
      raw[px + 2] = stripe ? 52 : 112;
      raw[px + 3] = 255;
    }
  }
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[i] = c >>> 0;
  }
  const crc32 = (buf: Buffer) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test.describe('P07d2 Part 2 — Three separate images, bg modes & Over mij finishing (390px)', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const shotsDir = process.env.P07D2_SHOTS_DIR || path.resolve('test-results');

  test('owner configures featured image with people consent, bg clarity mode + separate bg photo, and customer Over ons renders Sinds 2016 + title inside shard band', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    fs.mkdirSync(shotsDir, { recursive: true });

    const pngBuf = buildWorkshopPngBuffer();
    const venueId = '00000000-0000-4000-8000-00000000d731';
    const ownerId = '00000000-0000-4000-8000-00000000d730';
    const storedFiles = new Map<string, { body: Buffer; contentType: string }>();

    let storedLookSlug = 'cartoon';
    let storedCoverUrl: string | null = null;
    let storedLookSettings: Record<string, unknown> = {
      scheme: 'mango',
      glare: 'random',
      background: 'foto',
      bg_mode: 'sfeer',
      bg_image_url: null,
      bg_focal_x: 0.5,
      bg_focal_y: 0.5,
      edges: 'spin',
      motifs: true,
    };

    let storedHost: Record<string, unknown> = {
      venue_id: venueId,
      name: 'Rita',
      role: 'de bazin',
      since: '2016',
      hello: 'Zet je waar je wil, ik kom zo bij je.',
      pick: 'Kroon Tripel van het vat',
      pick_why: 'Altijd fris getapt.',
      why: 'Mijn ouders stonden hier al achter de toog. Ik bleef omdat ik niets liever doe.',
      note: 'Vrijdag verse soep!',
      facts: ['Kroon uit 1952.', 'Platenspeler op zondag.'],
      avatar_mode: 'svg',
      avatar_config: { defaultMood: 'happy' },
      avatar_url: null,
      avatar_popart_grid_url: null,
      show_popart_grid: false,
      feature_image_url: null,
      feature_image_mode: 'none',
      feature_layout: 'single',
      feature_caption: '',
      show_feature: false,
      feature_has_people: false,
      feature_consent_at: null,
      published: true,
    };

    const fakeUser = {
      id: ownerId,
      aud: 'authenticated',
      role: 'authenticated',
      email: 'owner@primo.test',
      app_metadata: { provider: 'email' },
      user_metadata: { display_name: 'Rita' },
      created_at: '2026-12-01T10:00:00.000Z',
    };
    const jwtPayload = Buffer.from(
      JSON.stringify({
        sub: ownerId,
        aud: 'authenticated',
        role: 'authenticated',
        aal: 'aal1',
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ).toString('base64url');
    const accessToken = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${jwtPayload}.mock-sig`;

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
        for (let i = 0; i < 2; i += 1) {
          window.localStorage.setItem('sb-127-auth-token', JSON.stringify(session));
          window.localStorage.setItem('sb-localhost-auth-token', JSON.stringify(session));
        }
      },
      { user: fakeUser, token: accessToken },
    );

    await page.route('**/auth/v1/**', async (route) => {
      const url = route.request().url();
      if (url.includes('/user')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fakeUser) });
        return;
      }
      if (url.includes('/token')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ access_token: accessToken, token_type: 'bearer', expires_in: 3600, user: fakeUser }),
        });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    await page.route('**/storage/v1/object/venue-media/**', async (route) => {
      const url = new URL(route.request().url());
      const storagePath = url.pathname.split('/venue-media/')[1] || '';
      const method = route.request().method();
      if (method === 'POST' || method === 'PUT') {
        const buf = route.request().postDataBuffer() ?? pngBuf;
        const ct = route.request().headers()['content-type'] || 'image/webp';
        storedFiles.set(storagePath, { body: buf, contentType: ct });
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ Key: `venue-media/${storagePath}` }),
        });
        return;
      }
      const entry = storedFiles.get(storagePath);
      await route.fulfill({
        status: 200,
        contentType: entry?.contentType || 'image/png',
        body: entry?.body || pngBuf,
      });
    });

    await page.route('**/storage/v1/object/public/venue-media/**', async (route) => {
      const url = new URL(route.request().url());
      const storagePath = url.pathname.split('/venue-media/')[1] || '';
      const entry = storedFiles.get(storagePath);
      await route.fulfill({
        status: 200,
        contentType: entry?.contentType || 'image/png',
        body: entry?.body || pngBuf,
      });
    });

    await page.route('**/rest/v1/**', async (route) => {
      const url = route.request().url();
      const method = route.request().method();
      const isSingle = (route.request().headers()['accept'] || '').includes('vnd.pgrst.object');

      if (url.includes('/rpc/save_venue_host') && method === 'POST') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        storedHost = {
          ...storedHost,
          name: body.p_name ?? storedHost.name,
          role: body.p_role ?? storedHost.role,
          since: body.p_since ?? storedHost.since,
          hello: body.p_hello ?? storedHost.hello,
          pick: body.p_pick ?? storedHost.pick,
          pick_why: body.p_pick_why ?? storedHost.pick_why,
          why: body.p_why ?? storedHost.why,
          note: body.p_note ?? storedHost.note,
          facts: body.p_facts ?? storedHost.facts,
          avatar_mode: body.p_avatar_mode ?? storedHost.avatar_mode,
          avatar_config: body.p_avatar_config ?? storedHost.avatar_config,
          avatar_url: body.p_avatar_url ?? null,
          avatar_popart_grid_url: body.p_avatar_popart_grid_url ?? null,
          show_popart_grid: Boolean(body.p_show_popart_grid),
          feature_image_url: body.p_feature_image_url ?? null,
          feature_image_mode: body.p_feature_image_mode ?? 'none',
          feature_layout: body.p_feature_layout ?? 'single',
          feature_caption: body.p_feature_caption ?? '',
          show_feature: Boolean(body.p_show_feature),
          feature_has_people: Boolean(body.p_feature_has_people),
          feature_consent_at: body.p_feature_people_consent ? new Date().toISOString() : null,
        };
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(storedHost) });
        return;
      }

      if (url.includes('/rpc/save_look') && method === 'POST') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        if (body.p_look_slug) storedLookSlug = String(body.p_look_slug);
        if (body.p_clear_cover) storedCoverUrl = null;
        else if (body.p_cover_url) storedCoverUrl = String(body.p_cover_url);
        storedLookSettings = {
          ...storedLookSettings,
          background: body.p_background ?? storedLookSettings.background,
          bg_mode: body.p_bg_mode ?? storedLookSettings.bg_mode,
          bg_image_url: body.p_clear_bg_image
            ? null
            : (body.p_bg_image_url ?? storedLookSettings.bg_image_url),
          bg_focal_x: body.p_bg_focal_x ?? storedLookSettings.bg_focal_x,
          bg_focal_y: body.p_bg_focal_y ?? storedLookSettings.bg_focal_y,
        };
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ venue_id: venueId, look_slug: storedLookSlug, ...storedLookSettings }),
        });
        return;
      }

      if (url.includes('/venues')) {
        const venueRow = {
          id: venueId,
          slug: 'bar-p07d2-part2',
          name: 'De Kroon',
          tagline: 'Gezellig dorpscafé op de Grote Markt',
          business_type: 'horeca',
          category_id: '00000000-0000-4000-8000-000000000001',
          address: 'Grote Markt 1, 2300 Turnhout',
          city: 'Turnhout',
          show_address: true,
          status: 'published',
          look_slug: storedLookSlug,
          accent_color: '#FFCB21',
          cover_url: storedCoverUrl,
          cover_focal_x: 0.5,
          cover_focal_y: 0.5,
          tone: 'normal',
          plan: 'pro',
          primo_code: 'KR01',
          is_demo: false,
          banner_sticker: 'Sinds 2016',
          features: ['speciaalbier', 'terras'],
        };
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(isSingle ? venueRow : [venueRow]),
        });
        return;
      }

      if (url.includes('/venue_staff')) {
        const row = { venue_id: venueId, user_id: ownerId, role: 'owner', active: true };
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(isSingle ? row : [row]),
        });
        return;
      }

      if (url.includes('/venue_hosts')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(isSingle ? storedHost : [storedHost]),
        });
        return;
      }

      if (url.includes('/venue_settings')) {
        const row = { venue_id: venueId, look: storedLookSettings, booking: {}, shop: {}, ordering: {} };
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(isSingle ? row : [row]),
        });
        return;
      }

      if (url.includes('/categories')) {
        const row = { id: '00000000-0000-4000-8000-000000000001', slug: 'cafe', name_nl: 'Café', name_en: 'Café', tone: 'normal', business_type: 'horeca' };
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(isSingle ? row : [row]),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(isSingle ? null : []),
      });
    });

    // 1. Capture demo reference Over ons at 390px for side-by-side comparison
    await page.goto(`${base}/demo/index.html`, { waitUntil: 'domcontentloaded' });
    const demoPop = page.locator('#pop.on button').first();
    if (await demoPop.isVisible({ timeout: 2000 }).catch(() => false)) {
      await demoPop.click();
      await page.waitForTimeout(200);
    }
    const demoOverOnsTab = page.locator('button, [role="tab"]', { hasText: /Over ons/i }).first();
    if (await demoOverOnsTab.isVisible().catch(() => false)) {
      await demoOverOnsTab.click();
      await page.waitForTimeout(250);
    }
    await page.screenshot({
      path: path.join(shotsDir, 'p07d2-part2-demo-over-ons-390.png'),
      fullPage: false,
    });

    // 2. Studio -> Over mij: configure separate featured image (Pop Art 4-vak + caption + people consent)
    await page.goto(`${base}/studio/bar-p07d2-part2`, { waitUntil: 'networkidle' });
    await page.getByTestId('studio-tab-host').click();
    await expect(page.getByTestId('studio-host-panel')).toBeVisible();
    await expect(page.getByTestId('host-images-section')).toBeVisible();
    await expect(page.getByTestId('host-feature-section')).toBeVisible();

    await page.getByTestId('host-since').fill('2016');
    await page.getByTestId('host-feature-input').setInputFiles({
      name: 'workshop-team.png',
      mimeType: 'image/png',
      buffer: pngBuf,
    });

    const featureSection = page.getByTestId('host-feature-section');
    await expect(featureSection.getByTestId('photo-filter-popart')).toBeVisible({ timeout: 20000 });
    await featureSection.getByTestId('photo-filter-popart').click();
    await featureSection.getByTestId('photo-own-confirm').check();
    await page.getByTestId('host-feature-layout-grid').click();
    await page.getByTestId('host-feature-caption').fill('Ons team in de werkplaats');
    await page.getByTestId('host-feature-has-people').check();
    await page.getByTestId('host-feature-people-consent').check();

    await page.getByTestId('story-save').click();
    await expect(page.getByTestId('host-save-feedback')).toBeVisible({ timeout: 20000 });

    // 3. Studio -> Look: switch to non-cartoon Look (strak), pick Duidelijk + separate bg photo (no Pop Art)
    await page.getByTestId('studio-tab-looks').click();
    await expect(page.getByTestId('studio-look-panel')).toBeVisible();

    await page.getByTestId('look-card-strak').click();
    await expect(page.getByTestId('look-bg-mode-sfeer')).toBeVisible();
    await expect(page.getByTestId('look-bg-mode-herkenbaar')).toBeVisible();
    await expect(page.getByTestId('look-bg-mode-duidelijk')).toBeVisible();
    await page.getByTestId('look-bg-mode-duidelijk').click();

    await page.getByTestId('look-bg-photo-input').setInputFiles({
      name: 'workshop-bg.png',
      mimeType: 'image/png',
      buffer: pngBuf,
    });
    const lookPanel = page.getByTestId('studio-look-panel');
    await expect(lookPanel.getByTestId('photo-filter-cartoon')).toBeVisible({ timeout: 20000 });
    await expect(lookPanel.getByTestId('photo-filter-popart')).toHaveCount(0);
    await lookPanel.getByTestId('photo-own-confirm').check();

    await page.screenshot({
      path: path.join(shotsDir, 'p07d2-part2-look-bg-modes-390.png'),
      fullPage: false,
    });

    await page.getByTestId('look-publish').click();
    await page.waitForTimeout(300);

    // 4. Customer Over ons at 390px: verify bg mode, featured image 4-vak + caption, "Sinds 2016", title in shard band
    await page.goto(`${base}/v/bar-p07d2-part2`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('hub-root')).toHaveAttribute('data-bg-mode', 'duidelijk', {
      timeout: 15000,
    });
    await page.getByTestId('page-tab-about').click();

    await expect(page.getByTestId('about-feature-card')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('host-popart-grid')).toBeVisible();
    await expect(page.getByTestId('about-feature-caption')).toContainText('Ons team in de werkplaats');
    await expect(page.getByTestId('host-about-since')).toContainText(/Sinds 2016|Since 2016/);

    const ribHeading = page.locator(
      '[data-testid="host-about-card"] .primo-demo-rib--titled .primo-demo-lbl--in-rib',
    );
    await expect(ribHeading).toBeVisible();

    await page.getByTestId('host-about-card').scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(shotsDir, 'p07d2-part2-app-over-ons-390.png'),
      fullPage: false,
    });
  });
});
