import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';

const TARGET = process.env.TARGET || 'demo';
const BASE_URL = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
const SHOTS_DIR = process.env.P21B_SHOTS_DIR || '';
const BASELINE_MOROM_T = path.resolve(__dirname, '__baselines__', 'v-morom-t-390.png');

const FROZEN_TIME = new Date('2026-12-24T10:00:00+01:00');
const VENUE_ID = '00000000-0000-4000-8000-00000000c801';
const OWNER_ID = '00000000-0000-4000-8000-00000000c800';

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

async function routeMockMoromT(page: Page) {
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
      return route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
    }
    if (url.includes('/auth/v1/factors')) return json({ all: [], totp: [], phone: [] });
    if (url.includes('/rest/v1/venues')) return json(MOROM_T_VENUE_ROW);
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
        look: { scheme: 'pruim', motifs: true, background: 'foto', glare: 'off', edges: 'off' },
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

test.describe('P21b — Front-page 3D hero illustration (<picture> straat-pin), CLS < 0.02 & /v/morom-t 0-pixel baseline', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  for (const vp of [
    { width: 390, height: 844 },
    { width: 1280, height: 800 },
  ] as const) {
    test(`Frontpage / at ${vp.width}px: <picture> WebP+JPG, #f5f0e6 card frame, 0 overflow, CLS < 0.02 & 0 axe contrast errors`, async ({
      browser,
    }) => {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        reducedMotion: 'reduce',
        locale: 'nl-BE',
      });
      const page = await ctx.newPage();

      await page.addInitScript(() => {
        window.sessionStorage.setItem('primoIntroSeen', '1');
        (window as unknown as { __p21bCls: number }).__p21bCls = 0;
        if (typeof PerformanceObserver !== 'undefined') {
          const po = new PerformanceObserver((list) => {
            for (const entry of list.getEntries() as Array<
              PerformanceEntry & { hadRecentInput?: boolean; value?: number }
            >) {
              if (!entry.hadRecentInput && typeof entry.value === 'number') {
                (window as unknown as { __p21bCls: number }).__p21bCls += entry.value;
              }
            }
          });
          po.observe({ type: 'layout-shift', buffered: true });
        }
      });

      await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });

      const heroVisual = page.getByTestId('landing-hero-visual');
      const heroPicture = page.getByTestId('landing-hero-picture');
      const heroImg = page.getByTestId('landing-hero-img');
      await expect(heroVisual).toBeVisible();
      await expect(heroPicture).toBeVisible();
      await expect(heroImg).toBeVisible();

      // Wait for image decode + fonts + settle frames so any layout shift is recorded
      const metrics = await page.evaluate(async () => {
        await document.fonts.ready;
        const img = document.querySelector<HTMLImageElement>('[data-testid="landing-hero-img"]')!;
        if (!img.complete) {
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error('hero img failed to load'));
          });
        }
        await img.decode().catch(() => undefined);
        await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
        await new Promise<void>((r) => setTimeout(r, 250));

        const card = document.querySelector<HTMLElement>('[data-testid="landing-hero-visual"]')!;
        const picture = document.querySelector<HTMLPictureElement>('[data-testid="landing-hero-picture"]')!;
        const source = picture.querySelector('source');
        const cs = getComputedStyle(card);
        const cardRect = card.getBoundingClientRect();
        const imgRect = img.getBoundingClientRect();
        const borderX = parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);

        return {
          cls: Number(((window as unknown as { __p21bCls: number }).__p21bCls ?? 0).toFixed(6)),
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          sourceSrcSet: source?.getAttribute('srcset') ?? null,
          sourceType: source?.getAttribute('type') ?? null,
          imgSrc: img.getAttribute('src'),
          currentSrc: img.currentSrc,
          widthAttr: img.getAttribute('width'),
          heightAttr: img.getAttribute('height'),
          loadingAttr: img.getAttribute('loading'),
          decodingAttr: img.getAttribute('decoding'),
          fetchPriorityAttr: img.getAttribute('fetchpriority'),
          altAttr: img.getAttribute('alt'),
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          cardBg: cs.backgroundColor,
          cardBorderWidth: cs.borderTopWidth,
          cardBoxShadow: cs.boxShadow,
          innerWidthDiff: Math.abs(imgRect.width - (cardRect.width - borderX)),
        };
      });

      console.log(`P21B_CLS_${vp.width}=${metrics.cls}`);

      expect(metrics.overflow, `horizontal overflow at ${vp.width}px`).toBeLessThanOrEqual(1);
      expect(metrics.cls, `CLS at ${vp.width}px`).toBeLessThan(0.02);
      expect(metrics.sourceSrcSet).toBe('/achtergrond/straat-pin.webp');
      expect(metrics.sourceType).toBe('image/webp');
      expect(metrics.imgSrc).toBe('/achtergrond/straat-pin.jpg');
      expect(metrics.currentSrc).toContain('/achtergrond/straat-pin.webp');
      expect(metrics.widthAttr).toBe('1200');
      expect(metrics.heightAttr).toBe('904');
      expect(metrics.loadingAttr).toBe('eager');
      expect(metrics.decodingAttr).toBe('async');
      expect(metrics.fetchPriorityAttr).toBeNull();
      expect(metrics.altAttr).toBe('Vier lokale zaken in een rij, met een Primo-pin boven het café');
      expect(metrics.naturalWidth).toBe(1200);
      expect(metrics.naturalHeight).toBe(904);
      expect(metrics.cardBg).toBe('rgb(245, 240, 230)');
      expect(metrics.cardBorderWidth).toBe('2px');
      expect(metrics.cardBoxShadow).toContain('4px 4px 0px');
      expect(metrics.innerWidthDiff).toBeLessThanOrEqual(1);

      if (SHOTS_DIR) {
        fs.mkdirSync(SHOTS_DIR, { recursive: true });
        await page.screenshot({
          path: path.join(SHOTS_DIR, `p21b-landing-${vp.width}.png`),
          fullPage: false,
        });
        await page.evaluate(() => {
          const el = document.querySelector('[data-testid="landing-hero-visual"]');
          el?.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
        });
        await page.waitForTimeout(100);
        const box = await heroVisual.boundingBox();
        if (box) {
          const clipX = Math.max(0, Math.floor(box.x - 12));
          const clipY = Math.max(0, Math.floor(box.y - 12));
          const clipW = Math.min(vp.width - clipX, Math.ceil(box.width + 24));
          const clipH = Math.min(vp.height - clipY, Math.ceil(box.height + 48));
          await page.screenshot({
            path: path.join(SHOTS_DIR, `p21b-hero-card-${vp.width}.png`),
            fullPage: false,
            clip: { x: clipX, y: clipY, width: clipW, height: clipH },
          });
        }
        await page.evaluate(() => window.scrollTo(0, 0));
      }

      // Check axe color-contrast on /
      const axeResults = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
      expect(axeResults.violations, `axe contrast violations at ${vp.width}px`).toEqual([]);

      // Switch to English and verify English alt parity
      await page.getByRole('button', { name: /Taal/i }).click();
      await expect(heroImg).toHaveAttribute(
        'alt',
        'Four local shops in a row, with a Primo pin above the café',
      );

      await ctx.close();
    });
  }

  test('/v/morom-t at 390px remains byte/pixel-identical (0 differing pixels) to baseline across Pro light, Pro dark & Speels', async ({
    browser,
  }) => {
    expect(fs.existsSync(BASELINE_MOROM_T), `Baseline missing: ${BASELINE_MOROM_T}`).toBe(true);

    for (const variant of [
      { label: 'pro-light', theme: 'pro', mode: 'light' },
      { label: 'pro-dark', theme: 'pro', mode: 'dark' },
      { label: 'speels', theme: 'speels', mode: 'light' },
    ] as const) {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion: 'reduce',
        locale: 'nl-BE',
        timezoneId: 'Europe/Brussels',
      });
      const page = await ctx.newPage();
      await page.clock.install({ time: FROZEN_TIME });
      await page.addInitScript(
        ({ theme, mode }) => {
          window.localStorage.setItem('primo:chrome-theme', theme);
          window.localStorage.setItem('primo:chrome-mode', mode);
        },
        { theme: variant.theme, mode: variant.mode },
      );
      await routeMockMoromT(page);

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
});
