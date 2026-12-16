import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const TARGET = process.env.TARGET || 'demo';

/**
 * Generates a neutral, rights-free 240x240 synthetic studio portrait PNG buffer in pure Node
 * (no real person, no external asset): warm softly-lit portrait silhouette with hair, brows,
 * eyes, nose shading, smile, and collared shirt against a calm studio backdrop.
 */
function buildNeutralPortraitPngBuffer(): Buffer {
  const zlib = require('node:zlib') as typeof import('node:zlib');
  const w = 240;
  const h = 240;
  const raw = Buffer.alloc((w * 4 + 1) * h);

  const cx = w * 0.5;
  const headCy = h * 0.43;
  const headRx = w * 0.22;
  const headRy = h * 0.26;

  for (let y = 0; y < h; y += 1) {
    const rowStart = y * (w * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < w; x += 1) {
      const px = rowStart + 1 + x * 4;

      // Soft studio backdrop gradient
      const bgGrad = (y / h) * 20;
      let r = 226 - bgGrad;
      let g = 224 - bgGrad * 0.9;
      let b = 216 - bgGrad * 0.8;

      // Shoulders / jacket
      const shDx = (x - cx) / (w * 0.4);
      const shDy = (y - h * 0.96) / (h * 0.34);
      if (shDx * shDx + shDy * shDy < 1) {
        const fold = Math.sin((x - cx) * 0.08) * 14;
        r = 62 + fold;
        g = 86 + fold;
        b = 128 + fold;
      }

      // Neck
      if (Math.abs(x - cx) < w * 0.075 && y >= h * 0.62 && y <= h * 0.78) {
        const shade = (x - cx) / (w * 0.08);
        r = 198 + shade * 18;
        g = 152 + shade * 15;
        b = 122 + shade * 12;
      }

      // Hair crown & sides behind face
      const hairDx = (x - cx) / (headRx * 1.15);
      const hairDy = (y - (headCy - h * 0.05)) / (headRy * 1.12);
      if (hairDx * hairDx + hairDy * hairDy < 1 && y < headCy + headRy * 0.38) {
        const wave = Math.sin(x * 0.12 + y * 0.05) * 12;
        r = 46 + wave;
        g = 34 + wave;
        b = 28 + wave;
      }

      // Face oval with 3D directional lighting (left highlight -> right shadow)
      const fDx = (x - cx) / headRx;
      const fDy = (y - headCy) / headRy;
      const faceDist = fDx * fDx + fDy * fDy;
      if (faceDist < 1) {
        const light = Math.max(-1, Math.min(1, -fDx * 0.65 - fDy * 0.35));
        const rim = Math.sqrt(faceDist);
        r = 212 + light * 36 - rim * 24;
        g = 166 + light * 32 - rim * 22;
        b = 136 + light * 26 - rim * 20;

        // Nose bridge highlight + shadow
        if (Math.abs(x - cx) < 4.5 && y > headCy - 4 && y < headCy + 16) {
          r += 16;
          g += 14;
          b += 12;
        }
        if (x > cx + 4 && x < cx + 10 && y > headCy - 2 && y < headCy + 16) {
          r -= 24;
          g -= 22;
          b -= 18;
        }
      }

      // Forehead fringe
      const bangDx = (x - (cx - 4)) / (headRx * 1.05);
      const bangDy = (y - (headCy - headRy * 0.72)) / (headRy * 0.42);
      if (bangDx * bangDx + bangDy * bangDy < 1) {
        r = 42;
        g = 30;
        b = 26;
      }

      // Eyebrows
      const browY = headCy - 12;
      if (
        Math.abs(y - browY) < 2.6 &&
        ((x > cx - 28 && x < cx - 10) || (x > cx + 10 && x < cx + 28))
      ) {
        r = 38;
        g = 28;
        b = 24;
      }

      // Eyes (whites + dark pupils)
      const eyeY = headCy - 3;
      const leftEyeD = Math.hypot(x - (cx - 19), y - eyeY);
      const rightEyeD = Math.hypot(x - (cx + 19), y - eyeY);
      if (leftEyeD < 6.5 || rightEyeD < 6.5) {
        r = 248;
        g = 246;
        b = 242;
      }
      if (leftEyeD < 3.8 || rightEyeD < 3.8) {
        r = 22;
        g = 24;
        b = 36;
      }

      // Smiling mouth
      const mDx = (x - cx) / 18;
      const smileArc = headCy + 22 + (1 - mDx * mDx) * 6;
      if (Math.abs(mDx) <= 1 && Math.abs(y - smileArc) < 3.2) {
        r = 166;
        g = 56;
        b = 64;
      }

      raw[px] = Math.max(0, Math.min(255, Math.round(r)));
      raw[px + 1] = Math.max(0, Math.min(255, Math.round(g)));
      raw[px + 2] = Math.max(0, Math.min(255, Math.round(b)));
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
  ihdr[8] = 8;
  ihdr[9] = 6;

  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test.describe('P07d2 — Pop Art 4 styles x color variants (real app)', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const shotsDir = process.env.P07D2_SHOTS_DIR || '';

  test('picks Pop Art in 2 steps (style -> color), edits Stripverhaal bubble, retains photo in session across save, applies to media, and renders 4-vak on Over ons', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const portraitPng = buildNeutralPortraitPngBuffer();
    const mediaPhotoPath = path.resolve(__dirname, '../../design/photo_tests/origineel.jpg');
    const hasOrigineel = fs.existsSync(mediaPhotoPath);

    const venueId = '00000000-0000-4000-8000-00000000d721';
    const ownerId = '00000000-0000-4000-8000-00000000d720';
    const storedFiles = new Map<string, { body: Buffer; contentType: string }>();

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

    const storedPosts: Array<Record<string, unknown>> = [];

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
      slug: 'bar-p07d2',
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

    await page.route('**/*', async (route) => {
      const url = route.request().url();
      const method = route.request().method();

      if (!url.includes('/rest/v1/') && !url.includes('/auth/v1/') && !url.includes('/storage/v1/')) {
        await route.continue();
        return;
      }

      if (url.includes('/auth/v1/user')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fakeUser) });
        return;
      }

      if (url.includes('/storage/v1/object/public/venue-media/')) {
        const key = url.split('/storage/v1/object/public/venue-media/')[1] ?? '';
        const stored = storedFiles.get(key);
        if (stored) {
          await route.fulfill({ status: 200, contentType: stored.contentType, body: stored.body });
        } else {
          await route.fulfill({ status: 200, contentType: 'image/png', body: portraitPng });
        }
        return;
      }

      if (url.includes('/storage/v1/object/venue-media/')) {
        const key = url.split('/storage/v1/object/venue-media/')[1] ?? '';
        const rawBuf = route.request().postDataBuffer() ?? portraitPng;
        const reqCt = route.request().headers()['content-type'] || 'image/webp';
        let bodyBuf = rawBuf;
        let resolvedCt = reqCt;
        if (reqCt.includes('multipart/form-data')) {
          const boundaryMatch = /boundary=([^\s;]+)/i.exec(reqCt);
          const boundary = boundaryMatch ? boundaryMatch[1]!.replace(/^"|"$/g, '') : '';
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
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(storedHost) });
        return;
      }

      if (url.includes('/rest/v1/rpc/create_post') && method === 'POST') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        const newPost = {
          id: `post-${Date.now()}`,
          venue_id: venueId,
          type: body.p_type ?? 'offer',
          title: body.p_title ?? '',
          body: body.p_body ?? '',
          image_url: body.p_image_url ?? null,
          valid_until: null,
          is_sample: false,
          created_at: new Date().toISOString(),
        };
        storedPosts.unshift(newPost);
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(newPost) });
        return;
      }

      if (url.includes('/rest/v1/venues')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(venueRow) });
        return;
      }
      if (url.includes('/rest/v1/venue_staff')) {
        const isSingle = (route.request().headers()['accept'] || '').includes('vnd.pgrst.object');
        const staffRow = { venue_id: venueId, user_id: ownerId, role: 'owner', display_name: 'Rita', active: true };
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? staffRow : [staffRow]) });
        return;
      }
      if (url.includes('/rest/v1/venue_hosts')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(storedHost) });
        return;
      }
      if (url.includes('/rest/v1/posts')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(storedPosts) });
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
          body: JSON.stringify({ slug: 'cafe', name_nl: 'Café · Brasserie', name_en: 'Café · Brasserie', tone: 'normal', extra_capabilities: [] }),
        });
        return;
      }
      if (url.includes('/rest/v1/venue_live')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ crowd_level: 1, bubble: 'Gezellig druk!' }) });
        return;
      }
      if (url.includes('/rest/v1/profiles')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: ownerId, display_name: 'Rita', locale: 'nl-BE' }) });
        return;
      }

      const isSingle = (route.request().headers()['accept'] || '').includes('vnd.pgrst.object');
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(isSingle ? null : []) });
    });

    if (shotsDir) {
      fs.mkdirSync(shotsDir, { recursive: true });
    }

    // 1. Open Studio -> Over mij -> Pop art -> upload neutral portrait
    await page.goto(`${base}/studio/bar-p07d2`, { waitUntil: 'networkidle' });
    await page.getByTestId('studio-tab-host').click();
    await expect(page.getByTestId('studio-host-panel')).toBeVisible();

    await page.getByTestId('host-avatar-mode-photo-popart').click();
    await page.getByTestId('host-photo-input').setInputFiles({
      name: 'neutral-portrait.png',
      mimeType: 'image/png',
      buffer: portraitPng,
    });

    // Step 1 (4 styles) & Step 2 (5 colors) visible
    await expect(page.getByTestId('photo-popart-style-kleurblokken')).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('photo-popart-style-stripverhaal')).toBeVisible();
    await expect(page.getByTestId('photo-popart-style-poster')).toBeVisible();
    await expect(page.getByTestId('photo-popart-style-neon')).toBeVisible();
    await expect(page.getByTestId('photo-popart-variant-0')).toBeVisible();
    await expect(page.getByTestId('photo-popart-variant-4')).toBeVisible();

    if (shotsDir) {
      await page.getByTestId('photo-popart-style-kleurblokken').scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(shotsDir, 'p07d2-style-kleurblokken-390.png'), fullPage: false });
    }

    // Switch to Stripverhaal -> edit bubble text
    await page.getByTestId('photo-popart-style-stripverhaal').click();
    const bubbleInput = page.getByTestId('photo-popart-bubble-input');
    await expect(bubbleInput).toBeVisible();
    await expect(bubbleInput).toHaveValue('HALLO!');
    await bubbleInput.fill('WELKOM!');
    await page.getByTestId('photo-popart-variant-0').click();

    if (shotsDir) {
      await page.getByTestId('photo-popart-variant-4').scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(shotsDir, 'p07d2-style-stripverhaal-390.png'), fullPage: false });
    }

    // Switch to Poster
    await page.getByTestId('photo-popart-style-poster').click();
    await page.getByTestId('photo-popart-variant-0').click();
    if (shotsDir) {
      await page.getByTestId('photo-popart-style-poster').scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(shotsDir, 'p07d2-style-poster-390.png'), fullPage: false });
    }

    // Switch to Neon
    await page.getByTestId('photo-popart-style-neon').click();
    await page.getByTestId('photo-popart-variant-0').click();
    if (shotsDir) {
      await page.getByTestId('photo-popart-style-neon').scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(shotsDir, 'p07d2-style-neon-390.png'), fullPage: false });
    }

    // Enable 4-vak + confirm own photo + Save (Neon)
    await page.getByTestId('host-photo-popart-grid-toggle').check();
    await page.getByTestId('photo-own-confirm').check();
    await page.getByTestId('story-save').click();
    await expect(page.getByTestId('host-save-feedback')).toBeVisible();
    expect(storedFiles.size).toBe(2);

    // Session retention: switch to Stripverhaal + Look variant WITHOUT re-uploading and save again!
    await expect(page.getByTestId('photo-popart-style-stripverhaal')).toBeVisible();
    await page.getByTestId('photo-popart-style-stripverhaal').click();
    await expect(page.getByTestId('photo-popart-bubble-input')).toHaveValue('WELKOM!');
    await page.getByTestId('photo-popart-variant-4').click();
    await page.getByTestId('story-save').click();
    await expect(page.getByTestId('host-save-feedback')).toBeVisible();
    expect(storedFiles.size).toBe(4);

    // 2. Media upload (Nieuws & acties) using design/photo_tests/origineel.jpg + Pop art Poster
    await page.getByTestId('studio-tab-posts').click();
    await expect(page.getByTestId('studio-posts-panel')).toBeVisible();
    await page.getByTestId('post-type-select').selectOption('offer');
    await page.getByTestId('post-title-input').fill('Vers worstenbroodje');
    await page.locator('[data-testid="studio-posts-panel"] textarea').fill('Warm uit de oven vandaag!');

    if (hasOrigineel) {
      await page.getByTestId('post-photo-input').setInputFiles(mediaPhotoPath);
    } else {
      await page.getByTestId('post-photo-input').setInputFiles({
        name: 'media.png',
        mimeType: 'image/png',
        buffer: portraitPng,
      });
    }

    await expect(page.getByTestId('photo-filter-popart')).toBeVisible({ timeout: 20000 });
    await page.getByTestId('photo-filter-popart').click();
    await page.getByTestId('photo-popart-style-poster').click();
    await page.getByTestId('photo-popart-variant-1').click();

    if (shotsDir) {
      await page.getByTestId('photo-popart-style-poster').scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(shotsDir, 'p07d2-media-poster-390.png'), fullPage: false });
    }

    await page.getByTestId('photo-own-confirm').check();
    await page.getByTestId('post-submit').click();
    await expect(page.getByText('Vers worstenbroodje')).toBeVisible();

    // 3. Customer Hub -> Reel photo with scrim + Over ons 4-vak of chosen style
    await page.goto(`${base}/v/bar-p07d2`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('reel-slide-photo')).toBeVisible();
    if (shotsDir) {
      await page.getByTestId('reel-slide-photo').scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(shotsDir, 'p07d2-hub-reel-popart-390.png'), fullPage: false });
    }

    await page.getByTestId('page-tab-about').click();
    await expect(page.getByTestId('host-popart-grid')).toBeVisible();
    if (shotsDir) {
      await page.getByTestId('host-popart-grid').scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(shotsDir, 'p07d2-hub-about-4vak-390.png'), fullPage: false });
    }
  });
});
