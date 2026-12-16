import { test, expect } from '@playwright/test';

const TARGET = process.env.TARGET || 'demo';

/**
 * P07b — Customer Hub (/v/:slug) demo-parity Playwright verification (TARGET=app).
 * Verifies kopbalk, Nu-default tabs, swipeable reel, colored stamp card (guest P14),
 * crowd gauge, sheet-based Booking/Order, Look parity, and 0px overflow at 320px & 390px.
 */
test.describe('P07b — Customer Hub demo structure & components (real app)', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const venueSlug = process.env.PRIMO_VENUE || 'cafe-de-linde';

  test('renders kopbalk, Nu default tab, crowd gauge, swipeable reel, colored stamp card, and opens booking/order in sheets with zero overflow', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
    });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    await page.goto(`/v/${venueSlug}?look=cartoon`, { waitUntil: 'networkidle' });

    // 1. Kopbalk
    await expect(page.getByTestId('header')).toBeVisible();
    await expect(page.getByTestId('header-status')).toBeVisible();
    await expect(page.getByTestId('inbox-bell')).toBeVisible();
    await expect(page.getByTestId('primo-button')).toBeVisible();

    // 2. Tabs Over ons / Nu (Nu = default)
    await expect(page.getByTestId('page-tab-now')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('page-tab-about')).toHaveAttribute('aria-selected', 'false');

    // 3. Crowd gauge
    await expect(page.getByTestId('hub-crowd-gauge')).toBeVisible();

    // 4. Swipeable "In de kijker" reel
    await expect(page.getByTestId('hub-reel')).toBeVisible();
    await expect(page.getByTestId('reel-slide-title').first()).toBeVisible();

    // 5. Colored Stamp Card ("Begin met sparen" for guest, opens sheet instead of login wall)
    const stampCard = page.getByTestId('hub-stamp-card');
    await expect(stampCard).toBeVisible();
    const stampBg = await stampCard.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(stampBg).not.toBe('rgb(255, 255, 255)');
    await expect(page.getByTestId('hub-loyalty-cta')).toContainText(/Begin met sparen|Bekijk kaart/i);
    await page.getByTestId('hub-loyalty-cta').click();
    await expect(page.getByTestId('drawer-stamps-panel')).toBeVisible();
    await page.getByTestId('detail-close').click();

    // 6. Booking & Order open in sheet (not inline on main page)
    await expect(page.getByTestId('book-name')).toHaveCount(0);
    await page.getByTestId('hub-cta-primary').click();
    await expect(page.getByTestId('detail')).toBeVisible();
    await page.getByTestId('detail-close').click();

    // 7. Grouped PRIMO menu
    await page.getByTestId('primo-button').click();
    await expect(page.getByTestId('menu-item-hours')).toBeVisible();
    await page.getByTestId('menu-item-hours').click();
    await expect(page.getByTestId('detail')).toBeVisible();
    await page.getByTestId('detail-close').click();

    // 8. Over ons tab
    await page.getByTestId('page-tab-about').click();
    await expect(page.getByTestId('page-about')).toBeVisible();
    await page.getByTestId('page-tab-now').click();

    // 9. Zero horizontal overflow on 390px and 320px
    const overflow390 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow390).toBeLessThanOrEqual(1);

    await page.setViewportSize({ width: 320, height: 668 });
    const overflow320 = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow320).toBeLessThanOrEqual(1);

    // 10. Second Look (Wabi — Rust 3D) renders cleanly without cartoon outlines
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/v/${venueSlug}?look=wabi`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('hub-root')).toHaveAttribute('data-look', 'wabi');
    await expect(page.getByTestId('hub-root')).toHaveAttribute('data-no-cartoon', 'true');
    await expect(page.getByTestId('hub-crowd-gauge')).toBeVisible();
    await expect(page.getByTestId('hub-reel')).toBeVisible();
    await expect(page.getByTestId('hub-stamp-card')).toBeVisible();

    expect(errors).toEqual([]);
    await ctx.close();
  });
});
