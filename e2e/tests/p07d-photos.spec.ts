import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const TARGET = process.env.TARGET || 'demo';

/**
 * Generates a real valid 96x96 PNG buffer in pure Node (no external fixtures needed)
 * depicting a warm portrait-like circle with contrasting dark features on a calm background.
 */
function buildSyntheticPngBuffer(): Buffer {
  // Minimal valid PNG generator using Node's built-in zlib
  const zlib = require('node:zlib') as typeof import('node:zlib');
  const w = 96;
  const h = 96;
  const raw = Buffer.alloc((w * 4 + 1) * h);

  for (let y = 0; y < h; y += 1) {
    const rowStart = y * (w * 4 + 1);
    raw[rowStart] = 0; // filter byte None
    for (let x = 0; x < w; x += 1) {
      const px = rowStart + 1 + x * 4;
      const dist = Math.hypot(x - 48, y - 48);
      let r = 232;
      let g = 228;
      let b = 220;
      if (dist < 30) {
        const shade = (x - 18) / 60;
        r = Math.min(255, Math.max(0, Math.round(165 + shade * 80)));
        g = Math.min(255, Math.max(0, Math.round(120 + shade * 70)));
        b = Math.min(255, Math.max(0, Math.round(92 + shade * 55)));
      }
      if (Math.hypot(x - 38, y - 42) < 4 || Math.hypot(x - 58, y - 42) < 4) {
        r = 20;
        g = 22;
        b = 38;
      }
      if (Math.abs(y - 60) < 3 && Math.abs(x - 48) < 10) {
        r = 160;
        g = 48;
        b = 58;
      }
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Buffer): number => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) {
      c = crcTable[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const typeBuf = Buffer.from(type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test.describe('P07d — Photo upload, Filter A+ & Pop Art (real app)', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const shotsDir = process.env.P07D_SHOTS_DIR || '';

  test('uploads photos with Filter A+ & Pop Art (4 variants + 4-vak), enforces own-photo check, makes zero external model CDN requests, and renders in Customer Hub reel & Over ons', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const pngBuffer = buildSyntheticPngBuffer();

    const venueId = '00000000-0000-4000-8000-00000000d701';
    const ownerId = '00000000-0000-4000-8000-00000000d700';
    const storedFiles = new Map<string, { body: Buffer; contentType: string }>();
    const externalModelRequests: string[] = [];

    let storedHost: Record<string, unknown> = {
      venue_id: venueId,
      name: 'Rita',
      role: 'de bazin',
      since: 'Achter de toog sinds 1987',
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
      published: true,
    };

    const storedPosts: Array<Record<string, unknown>> = [
      {
        id: 'post-color-1',
        venue_id: venueId,
        type: 'offer',
        title: 'Kleurrijke actie zonder foto',
        body: 'Blijft altijd een kleurrijke slide uit het Look-palet.',
        image_url: null,
        valid_until: null,
        is_sample: false,
        created_at: '2026-12-16T08:00:00.000Z',
      },
    ];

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
        for (const key of ['sb-127-auth-token', 'sb-localhost-auth-token']) {
          window.localStorage.setItem(key, JSON.stringify(session));
        }
      },
      { user: fakeUser, token: accessToken },
    );

    const venueRow = {
      id: venueId,
      slug: 'bar-p07d',
      name: 'Café De Kroon',
      category_id: '00000000-0000-4000-8000-00000000d7c1',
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
      tagline: 'Je vaste plek aan de Grote Markt.',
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

    page.on('request', (req) => {
      const u = req.url();
      if (
        u.includes('jsdelivr.net') ||
        u.includes('storage.googleapis.com') ||
        u.includes('unpkg.com')
      ) {
        externalModelRequests.push(u);
      }
    });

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

      if (url.includes('/storage/v1/object/public/venue-media/')) {
        const key = url.split('/storage/v1/object/public/venue-media/')[1] ?? '';
        const stored = storedFiles.get(key);
        if (stored) {
          await route.fulfill({
            status: 200,
            contentType: stored.contentType,
            body: stored.body,
          });
        } else {
          await route.fulfill({ status: 200, contentType: 'image/png', body: pngBuffer });
        }
        return;
      }

      if (url.includes('/storage/v1/object/venue-media/')) {
        const key = url.split('/storage/v1/object/venue-media/')[1] ?? '';
        const rawBuf = route.request().postDataBuffer() ?? pngBuffer;
        const reqCt = route.request().headers()['content-type'] || 'image/webp';
        let bodyBuf = rawBuf;
        let resolvedCt = reqCt;
        if (reqCt.includes('multipart/form-data')) {
          const boundaryMatch = /boundary=([^\s;]+)/i.exec(reqCt);
          const boundary = boundaryMatch ? boundaryMatch[1]!.replace(/^"|"$/g, '') : '';
          const sep = Buffer.from('\r\n\r\n');
          // Find the file part (contains RIFF...WEBP or JPEG/PNG header after headers)
          const riffIdx = rawBuf.indexOf(Buffer.from('RIFF'));
          const jpegIdx = rawBuf.indexOf(Buffer.from([0xff, 0xd8, 0xff]));
          const pngIdx = rawBuf.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
          let startIdx = -1;
          if (riffIdx >= 0) {
            startIdx = riffIdx;
            resolvedCt = 'image/webp';
          } else if (jpegIdx >= 0) {
            startIdx = jpegIdx;
            resolvedCt = 'image/jpeg';
          } else if (pngIdx >= 0) {
            startIdx = pngIdx;
            resolvedCt = 'image/png';
          } else {
            const firstHdr = rawBuf.indexOf(sep);
            if (firstHdr >= 0) startIdx = firstHdr + sep.length;
          }
          if (startIdx >= 0) {
            const endMarker = boundary ? Buffer.from(`\r\n--${boundary}`) : Buffer.from('\r\n--');
            const endIdx = rawBuf.indexOf(endMarker, startIdx);
            bodyBuf = endIdx > startIdx ? rawBuf.subarray(startIdx, endIdx) : rawBuf.subarray(startIdx);
          }
        }
        storedFiles.set(key, { body: Buffer.from(bodyBuf), contentType: resolvedCt });
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ Key: `venue-media/${key}` }),
        });
        return;
      }

      if (url.includes('/rest/v1/rpc/save_venue_host') && method === 'POST') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        storedHost = {
          ...storedHost,
          name: body.p_name ?? storedHost.name,
          avatar_mode: body.p_avatar_mode ?? storedHost.avatar_mode,
          avatar_url: body.p_avatar_url ?? null,
          avatar_popart_grid_url: body.p_avatar_popart_grid_url ?? null,
          show_popart_grid: Boolean(body.p_show_popart_grid),
        };
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(storedHost),
        });
        return;
      }

      if (url.includes('/rest/v1/rpc/create_post') && method === 'POST') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        const newPost = {
          id: `post-${Date.now()}`,
          venue_id: venueId,
          type: body.p_type ?? 'update',
          title: body.p_title ?? '',
          body: body.p_body ?? '',
          image_url: body.p_image_url ?? null,
          valid_until: null,
          is_sample: false,
          created_at: new Date().toISOString(),
        };
        storedPosts.unshift(newPost);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(newPost),
        });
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

      if (url.includes('/rest/v1/venue_staff')) {
        const isSingle = (route.request().headers()['accept'] || '').includes('vnd.pgrst.object');
        const staffRow = { venue_id: venueId, user_id: ownerId, role: 'owner', display_name: 'Rita', active: true };
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(isSingle ? staffRow : [staffRow]),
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

      if (url.includes('/rest/v1/posts')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(storedPosts),
        });
        return;
      }

      if (url.includes('/rest/v1/venue_settings')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            look: { scheme: 'mango', glare: 'calm', background: 'foto', edges: 'off', motifs: true },
            booking: { reservations_enabled: true, order_collect_enabled: true },
            checkin: { session_hours: 3 },
          }),
        });
        return;
      }

      if (url.includes('/rest/v1/categories')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            slug: 'cafe',
            name_nl: 'Café · Brasserie',
            name_en: 'Café · Brasserie',
            tone: 'normal',
            extra_capabilities: [],
          }),
        });
        return;
      }

      if (url.includes('/rest/v1/loyalty_programs')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ stamps_required: 10, reward_text: 'Gratis koffie' }),
        });
        return;
      }

      if (url.includes('/rest/v1/opening_hours')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            { id: 'oh-1', venue_id: venueId, weekday: 1, opens: '10:00', closes: '23:00' },
          ]),
        });
        return;
      }

      if (url.includes('/rest/v1/venue_live')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ crowd_level: 1, bubble: 'Gezellig druk!' }),
        });
        return;
      }

      if (url.includes('/rest/v1/profiles')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ id: ownerId, display_name: 'Rita', locale: 'nl-BE' }),
        });
        return;
      }

      // Default empty array/null for remaining tables & RPCs
      const isSingle = (route.request().headers()['accept'] || '').includes('vnd.pgrst.object');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(isSingle ? null : []),
      });
    });

    // 1. Studio "Over mij" -> Pop Art 4 variants + 4-vak + mandatory own-photo checkbox
    await page.goto(`${base}/studio/bar-p07d`, { waitUntil: 'networkidle' });
    await page.getByTestId('studio-tab-host').click();
    await expect(page.getByTestId('studio-host-panel')).toBeVisible();

    await page.getByTestId('host-avatar-mode-photo-popart').click();
    await page.getByTestId('host-photo-input').setInputFiles({
      name: 'rita-portrait.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });

    await expect(page.getByTestId('photo-filter-popart')).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('photo-filter-cartoon')).toBeVisible();
    await expect(page.getByTestId('photo-filter-none')).toBeVisible();
    await expect(page.getByTestId('photo-popart-variant-0')).toBeVisible();
    await expect(page.getByTestId('photo-popart-variant-3')).toBeVisible();

    // Tap variant 1 + check 4-vak toggle
    await page.getByTestId('photo-popart-variant-1').click();
    await page.getByTestId('host-photo-popart-grid-toggle').check();

    // Confirm saving is blocked before checking own-photo checkbox
    await page.getByTestId('story-save').click();
    expect(storedFiles.size).toBe(0);

    if (shotsDir) {
      fs.mkdirSync(shotsDir, { recursive: true });
      await page.getByTestId('host-photo-compare').scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(shotsDir, 'p07d-studio-host-popart-390.png'), fullPage: false });
    }

    // Tick own-photo confirmation and save
    await page.getByTestId('photo-own-confirm').check();
    await page.getByTestId('story-save').click();
    await expect(page.getByTestId('host-save-feedback')).toBeVisible();
    expect(storedFiles.size).toBe(2); // chosen avatar + 4-vak grid

    // 2. Studio "Nieuws & acties" -> Primeur with Filter A+ photo
    await page.getByTestId('studio-tab-posts').click();
    await expect(page.getByTestId('studio-posts-panel')).toBeVisible();
    await page.getByTestId('post-type-select').selectOption('primeur');
    await page.getByTestId('post-title-input').fill('Nieuwe Lente Tripel');
    await page.locator('[data-testid="studio-posts-panel"] textarea').fill('Vers van het vat dit weekend!');
    await page.getByTestId('post-photo-input').setInputFiles({
      name: 'tripel.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });

    await expect(page.getByTestId('photo-filter-cartoon')).toBeVisible({ timeout: 20000 });
    await page.getByTestId('photo-filter-cartoon').click();
    await page.getByTestId('photo-own-confirm').check();

    if (shotsDir) {
      await page.getByTestId('host-photo-compare').scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(shotsDir, 'p07d-studio-posts-filter-390.png'), fullPage: false });
    }

    await page.getByTestId('post-submit').click();
    await expect(page.getByText('Nieuwe Lente Tripel')).toBeVisible();
    expect(storedPosts[0]?.type).toBe('primeur');
    expect(String(storedPosts[0]?.image_url || '')).toContain(`/venue-media/${venueId}/`);

    // 3. Customer Hub -> Reel with photo slide + colorful fallback slide, and Over ons with Pop Art 4-vak
    await page.goto(`${base}/v/bar-p07d`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('reel-slide-photo')).toBeVisible();
    await expect(page.getByText('Kleurrijke actie zonder foto')).toBeVisible();

    if (shotsDir) {
      await page.screenshot({ path: path.join(shotsDir, 'p07d-hub-reel-photo-390.png'), fullPage: true });
    }

    await page.getByTestId('page-tab-about').click();
    await expect(page.getByTestId('host-popart-grid')).toBeVisible();

    if (shotsDir) {
      await page.screenshot({ path: path.join(shotsDir, 'p07d-hub-about-popart-390.png'), fullPage: false });
    }

    // Zero external CDN requests for MediaPipe WASM or model weights!
    expect(externalModelRequests).toEqual([]);
  });

  test('captures 390px reference screenshots from public/demo/index.html for side-by-side comparison', async ({
    page,
  }) => {
    test.skip(!shotsDir, 'Only runs when P07D_SHOTS_DIR is set');
    await page.setViewportSize({ width: 390, height: 844 });
    fs.mkdirSync(shotsDir, { recursive: true });

    await page.goto(`${base}/demo/index.html`, { waitUntil: 'networkidle' });
    // Dismiss spotlight popup if shown
    const popClose = page.locator('.pop .x, .pop button[data-act="popClose"]').first();
    if (await popClose.isVisible({ timeout: 1500 }).catch(() => false)) {
      await popClose.click();
    }
    await page.waitForTimeout(300);
    // Scroll reel into view so the 390px comparison clearly shows the demo reel
    const demoReel = page.locator('.rl').first();
    if (await demoReel.isVisible({ timeout: 1500 }).catch(() => false)) {
      await demoReel.scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
    }
    await page.screenshot({ path: path.join(shotsDir, 'demo-hub-reel-390.png'), fullPage: false });

    // Switch to Over ons tab in demo
    const aboutTab = page.locator('.pswitch button', { hasText: /Over ons/i }).first();
    if (await aboutTab.isVisible({ timeout: 1500 }).catch(() => false)) {
      await aboutTab.click();
      await page.waitForTimeout(300);
      const demoAboutMe = page.locator('.aboutme').first();
      if (await demoAboutMe.isVisible({ timeout: 1500 }).catch(() => false)) {
        await demoAboutMe.scrollIntoViewIfNeeded();
        await page.waitForTimeout(200);
      }
      await page.screenshot({ path: path.join(shotsDir, 'demo-hub-about-390.png'), fullPage: false });
    }
  });
});
