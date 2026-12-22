import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const TARGET = process.env.TARGET || 'demo';

const SAMPLE_GALLERY_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#f2d6a2"/><rect y="200" width="400" height="100" fill="#8b5a2b"/><circle cx="130" cy="145" r="46" fill="#ffcb21" stroke="#10142a" stroke-width="5"/><rect x="220" y="95" width="90" height="105" rx="12" fill="#c2361f" stroke="#10142a" stroke-width="5"/></svg>',
)}`;

test.describe('P07g — Full Over ons tab (demo parity + 390px demo-vs-app screenshots)', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const shotsDir = process.env.P07G_SHOTS_DIR || '';

  async function mockVenueHub(
    page: Page,
    cfg: {
      id: string;
      slug: string;
      name: string;
      businessType: 'horeca' | 'shop';
      categorySlug: string;
      categoryNameNl: string;
      lookSlug: string;
      tagline: string;
      bannerSticker: string;
      features: string[];
      address: string;
      phone: string;
      whatsapp: string;
      host: Record<string, unknown>;
      products: Array<Record<string, unknown>>;
      gallery: Array<Record<string, unknown>>;
      closures?: Array<Record<string, unknown>>;
    },
  ) {
    const venueRow = {
      id: cfg.id,
      slug: cfg.slug,
      name: cfg.name,
      category_id: `cat-${cfg.categorySlug}`,
      business_type: cfg.businessType,
      look_slug: cfg.lookSlug,
      accent_color: cfg.lookSlug === 'cartoon' ? '#FFCB21' : '#b5651d',
      logo_url: null,
      cover_url: null,
      cover_focal_x: 0.5,
      cover_focal_y: 0.5,
      tone: 'normal',
      plan: 'pro',
      draft_config: {},
      published_config: {},
      tagline: cfg.tagline,
      banner_sticker: cfg.bannerSticker,
      features: cfg.features,
      address: cfg.address,
      postcode: '2300',
      city: 'Turnhout',
      phone: cfg.phone,
      whatsapp: cfg.whatsapp,
      show_address: true,
      status: 'published',
      is_demo: false,
    };

    await page.route('**/rest/v1/**', async (route) => {
      const url = route.request().url();
      const accept = route.request().headers()['accept'] || '';
      const isObject = accept.includes('application/vnd.pgrst.object+json');
      const json = (body: unknown) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(body),
        });

      if (url.includes('/rest/v1/venues?')) return json(isObject ? venueRow : [venueRow]);
      if (url.includes('/rest/v1/categories?')) {
        const cat = {
          slug: cfg.categorySlug,
          name_nl: cfg.categoryNameNl,
          name_en: cfg.categoryNameNl,
          pitch_nl: '',
          pitch_en: '',
          tone: 'normal',
          extra_capabilities: [],
          extra_fields_schema: [],
          preorder_default: cfg.businessType === 'shop',
          adult_only: false,
        };
        return json(isObject ? cat : [cat]);
      }
      if (url.includes('/rest/v1/venue_hosts?')) return json(isObject ? cfg.host : [cfg.host]);
      if (url.includes('/rest/v1/venue_gallery_photos?')) return json(cfg.gallery);
      if (url.includes('/rest/v1/products?')) return json(cfg.products);
      if (url.includes('/rest/v1/opening_hours?')) {
        return json([
          { id: 'h1', venue_id: cfg.id, weekday: 1, opens: '10:00', closes: '23:00' },
          { id: 'h2', venue_id: cfg.id, weekday: 2, opens: '10:00', closes: '23:00' },
          { id: 'h3', venue_id: cfg.id, weekday: 3, opens: '10:00', closes: '23:00' },
          { id: 'h4', venue_id: cfg.id, weekday: 4, opens: '10:00', closes: '23:00' },
          { id: 'h5', venue_id: cfg.id, weekday: 5, opens: '10:00', closes: '01:00' },
          { id: 'h6', venue_id: cfg.id, weekday: 6, opens: '10:00', closes: '01:00' },
          { id: 'h0', venue_id: cfg.id, weekday: 0, opens: '11:00', closes: '22:00' },
        ]);
      }
      if (url.includes('/rest/v1/closures?')) return json(cfg.closures ?? []);
      if (url.includes('/rest/v1/venue_settings?')) {
        const s = {
          booking: { enabled: cfg.businessType === 'horeca' },
          look: { scheme: 'mango', motifs: true, background: 'off' },
          shop: { enabled: cfg.businessType === 'shop' },
          ordering: { enabled: true },
          adult_only_override: null,
        };
        return json(isObject ? s : [s]);
      }
      if (url.includes('/rest/v1/resources?')) {
        return json([{ id: 'r1', kind: 'table', capacity: 4, active: true }]);
      }
      if (url.includes('/rest/v1/rpc/')) return json([]);
      return json(isObject ? null : []);
    });
  }

  test('renders full Over ons tab for Café (Speels) and Bakker (Wabi) with 320/390px checks & demo-vs-app screenshots', async ({
    page,
  }) => {
    const cafeId = '00000000-0000-4000-8000-000000000701';
    await mockVenueHub(page, {
      id: cafeId,
      slug: 'moromat',
      name: 'Café Moromăt',
      businessType: 'horeca',
      categorySlug: 'cafe',
      categoryNameNl: 'Café',
      lookSlug: 'cartoon',
      tagline: 'Café op de Grote Markt',
      bannerSticker: 'Sinds 1987',
      features: ['speciaalbier', 'terras', 'live_muziek', 'rolstoeltoegankelijk', 'payconiq'],
      address: 'Grote Markt 1',
      phone: '014 00 00 00',
      whatsapp: '+32470112233',
      host: {
        name: 'Rita',
        role: 'de bazin',
        since: 'Achter de toog sinds 1987',
        hello: 'Zet je erbij, de eerste ronde is warm.',
        pick: 'Huisbier van het vat',
        pick_why: 'Gebrouwen op vijf kilometer van hier.',
        why: 'Al bijna veertig jaar een warme plek op de Grote Markt waar iedereen welkom is voor een goed glas en een babbel.',
        note: 'Elke vrijdagavond live muziek aan de toog.',
        facts: ['40 Belgische speciaalbieren', 'Verwarmd terras tot 22u', 'Elke maandag gesloten'],
        avatar_mode: 'svg',
        avatar_config: { defaultMood: 'happy' },
        avatar_url: null,
        avatar_popart_grid_url: null,
        show_popart_grid: false,
        published: true,
      },
      products: [
        { id: 'p1', venue_id: cafeId, name: 'Cappuccino', description: 'Vers gemalen', base_price_cents: 350, active: true },
        { id: 'p2', venue_id: cafeId, name: 'Tripel Karmeliet', description: 'Van het vat', base_price_cents: 480, active: true },
      ],
      gallery: [
        {
          id: 'g1',
          venue_id: cafeId,
          image_url: SAMPLE_GALLERY_SVG,
          storage_path: `${cafeId}/gallery-1.webp`,
          caption: 'Onze toog op vrijdagavond',
          sort_order: 0,
          has_people: false,
          people_consent_confirmed: false,
          created_at: '2026-12-22T10:00:00Z',
        },
      ],
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${base}/v/moromat`);
    await page.getByTestId('page-tab-about').click();
    await expect(page.getByTestId('page-about')).toBeVisible();

    // Verify all key Over ons elements
    await expect(page.getByTestId('about-hero-banner')).toBeVisible();
    await expect(page.getByTestId('about-sticker-burst')).toHaveText('Sinds 1987');
    await expect(page.getByTestId('about-host-quote')).toContainText('Zet je erbij');
    await expect(page.getByTestId('about-story-card')).toBeVisible();
    await expect(page.getByTestId('host-about-card')).toBeVisible();
    await expect(page.getByTestId('about-gallery-card')).toBeVisible();
    await expect(page.getByTestId('about-features-card')).toBeVisible();
    await expect(page.getByTestId('about-more-card')).toBeVisible();
    await expect(page.getByTestId('about-practical-card')).toBeVisible();
    await expect(page.getByTestId('about-counter-shelf')).toBeVisible();

    // Verify "Vraag het aan de zaak" appears on 0 search results
    await page.getByTestId('about-offering-search').fill('Onbestaand drankje');
    await expect(page.getByTestId('about-ask-venue-btn')).toBeVisible();
    await page.getByTestId('about-offering-search').fill('');

    // Verify 390px and 320px zero horizontal overflow
    const overflow390 = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    );
    expect(overflow390).toBe(true);

    if (shotsDir) {
      fs.mkdirSync(shotsDir, { recursive: true });
      await page.screenshot({
        path: path.join(shotsDir, 'app-cafe-over-ons-390.png'),
        fullPage: true,
      });
    }

    await page.setViewportSize({ width: 320, height: 740 });
    const overflow320 = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    );
    expect(overflow320).toBe(true);

    // Now test Bakkerij (Wabi refined Look): CounterShelf MUST be absent
    await page.unrouteAll();
    const bakkerId = '00000000-0000-4000-8000-000000000702';
    await mockVenueHub(page, {
      id: bakkerId,
      slug: 'bakkerij-mie',
      name: 'Bakkerij Mie',
      businessType: 'shop',
      categorySlug: 'bakker',
      categoryNameNl: 'Bakker',
      lookSlug: 'wabi',
      tagline: 'Ambachtelijke bakker in de Otterstraat',
      bannerSticker: 'Sinds 1994',
      features: ['desembrood', 'taarten_op_bestelling', 'ontbijtmanden', 'bancontact', 'payconiq'],
      address: 'Otterstraat 12',
      phone: '014 11 22 33',
      whatsapp: '+32470223344',
      host: {
        name: 'Mie',
        role: 'de bakkerin',
        since: 'Aan de oven sinds 1994',
        hello: 'Bestel je taart vooraf, dan staat hij klaar op jouw uur.',
        pick: 'Kerststronk mokka',
        pick_why: 'Met echte boterroom.',
        why: 'Sinds 1994 bakken we elke nacht ons brood met desem en tijd.',
        note: 'Op zaterdag extra warme croissants.',
        facts: ['Onze desem is ouder dan de winkel.'],
        avatar_mode: 'svg',
        avatar_config: { defaultMood: 'happy' },
        avatar_url: null,
        avatar_popart_grid_url: null,
        show_popart_grid: false,
        published: true,
      },
      products: [
        { id: 'b1', venue_id: bakkerId, name: 'Desembrood', description: 'Vers gebakken', base_price_cents: 420, active: true },
        { id: 'b2', venue_id: bakkerId, name: 'Pistolets (6 stuks)', description: 'Krokant', base_price_cents: 360, active: true },
      ],
      gallery: [
        {
          id: 'bg1',
          venue_id: bakkerId,
          image_url: SAMPLE_GALLERY_SVG,
          storage_path: `${bakkerId}/gallery-1.webp`,
          caption: 'Vers uit de oven',
          sort_order: 0,
          has_people: false,
          people_consent_confirmed: false,
          created_at: '2026-12-22T10:00:00Z',
        },
      ],
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${base}/v/bakkerij-mie`);
    await page.getByTestId('page-tab-about').click();
    await expect(page.getByTestId('page-about')).toBeVisible();
    await expect(page.getByTestId('about-counter-shelf')).toHaveCount(0);

    if (shotsDir) {
      await page.screenshot({
        path: path.join(shotsDir, 'app-bakker-over-ons-390.png'),
        fullPage: true,
      });

      // Capture matching 390px demo screenshots (Café De Kroon & Bakkerij Mie Over ons tab)
      await page.unrouteAll();
      await page.goto(`${base}/demo/index.html`);
      await page.waitForTimeout(300);
      // Dismiss initial spotlight popup if open, then select Over ons tab (data-pg="0")
      const closePop = page.locator('.pop .x, button[data-act="popClose"]').first();
      if (await closePop.isVisible().catch(() => false)) {
        await closePop.click();
      }
      await page.locator('button[data-pg="0"]').click();
      await page.waitForTimeout(300);
      await page.locator('.phone').screenshot({
        path: path.join(shotsDir, 'demo-cafe-over-ons-390.png'),
      });

      // Switch demo to Bakkerij Mie via PRIMO menu -> Over ons tab
      await page.locator('button[data-act="menu"]').click();
      await page.locator('button[data-mdemo="mie"]').click();
      await page.waitForTimeout(300);
      await page.locator('.phone').screenshot({
        path: path.join(shotsDir, 'demo-bakker-over-ons-390.png'),
      });
    }
  });
});
