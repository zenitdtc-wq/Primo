import { test, expect } from '@playwright/test';

const TARGET = process.env.TARGET || 'demo';

const VIEWPORTS_5B = [
  { name: 'phone-360', width: 360, height: 740 },
  { name: 'tablet-portrait-768', width: 768, height: 1024 },
  { name: 'tablet-landscape-1024', width: 1024, height: 768 },
  { name: 'laptop-1280', width: 1280, height: 800 },
  { name: 'desktop-1920', width: 1920, height: 1080 },
] as const;

const ROUTES_TO_CHECK = ['/', '/gsm', '/login', '/sectoren', '/v/cafe-de-linde'] as const;

test.describe('Phase 05b — Front page, responsive 5 sizes, focal crop & zero third-party requests', () => {
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || 'http://127.0.0.1:4173';
  const shotsDir = process.env.SHOTS_5B_DIR || '';

  test('All 5 §11.3 viewports have zero horizontal scroll and zero cut-off buttons across key screens', async ({
    browser,
  }) => {
    for (const vp of VIEWPORTS_5B) {
      const ctx = await browser.newContext({
        baseURL: base,
        viewport: { width: vp.width, height: vp.height },
        reducedMotion: 'reduce',
      });
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));

      for (const route of ROUTES_TO_CHECK) {
        await page.goto(route, { waitUntil: 'networkidle' });

        const check = await page.evaluate(() => {
          const docW = document.documentElement.clientWidth;
          const scrollW = document.documentElement.scrollWidth;
          const clippedButtons: string[] = [];

          document.querySelectorAll<HTMLElement>('button, a.primo-btn, a.primo-lp-btn').forEach((el) => {
            const style = getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) return;
            if (r.left < -2 || r.right > docW + 2) {
              clippedButtons.push(`${el.textContent?.trim().slice(0, 30) || el.tagName} (${Math.round(r.left)}..${Math.round(r.right)} > ${docW})`);
            }
          });

          return { overflow: scrollW - docW, clippedButtons };
        });

        expect(check.overflow, `${route} at ${vp.name} horizontal overflow`).toBeLessThanOrEqual(1);
        expect(check.clippedButtons, `${route} at ${vp.name} clipped buttons`).toEqual([]);

        if (shotsDir && (route === '/' || route === '/v/cafe-de-linde' || route === '/gsm')) {
          const slug = route === '/' ? 'landing' : route.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
          await page.screenshot({
            path: `${shotsDir}/${slug}-${vp.name}.png`,
            fullPage: false,
          });
        }
      }

      expect(errors, `page errors at ${vp.name}`).toEqual([]);
      await ctx.close();
    }
  });

  test('Reduced motion shows still hero and no intro; normal visit shows intro once per session without blocking HTML', async ({
    browser,
  }) => {
    // 1. Reduced motion -> no intro overlay at all
    const rmCtx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const rmPage = await rmCtx.newPage();
    await rmPage.goto('/', { waitUntil: 'networkidle' });
    await expect(rmPage.getByTestId('landing-intro')).toHaveCount(0);
    await expect(rmPage.getByRole('heading', { level: 1 })).toContainText(
      'Hét platform waar klanten en ondernemers elkaar op het juiste moment ontdekken',
    );
    const heroMetrics = await rmPage.evaluate(async () => {
      await document.fonts.ready;
      const h1 = document.querySelector<HTMLElement>('.primo-lp-hero h1');
      if (!h1) return { lines: 99, overflow: 99 };
      const rect = h1.getBoundingClientRect();
      const lh = parseFloat(getComputedStyle(h1).lineHeight);
      return {
        lines: Math.round(rect.height / lh),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    expect(heroMetrics.lines, 'Hero H1 at 390px must wrap to <= 4 lines').toBeLessThanOrEqual(4);
    expect(heroMetrics.overflow, '390px horizontal overflow').toBeLessThanOrEqual(1);
    await expect(rmPage.getByTestId('landing-customers-section')).toBeVisible();
    await expect(rmPage.locator('#zaken h2').first()).toContainText('Jouw zaak, jouw eigen app.');
    await rmCtx.close();

    // 2. Normal motion -> intro shows once, underlying HTML is already present, second load skips intro
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'no-preference',
    });
    const page = await ctx.newPage();
    const externalRequests: string[] = [];
    const baseOrigin = new URL(base).origin;
    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('http://') || url.startsWith('https://')) {
        if (new URL(url).origin !== baseOrigin) {
          externalRequests.push(url);
        }
      }
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    // Underlying prerendered H1 is already in DOM before intro ends
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);

    const skipBtn = page.getByTestId('landing-intro-skip');
    if (await skipBtn.isVisible().catch(() => false)) {
      await skipBtn.click();
    }
    await expect(page.getByTestId('landing-intro')).toHaveCount(0, { timeout: 6000 });

    // Reload in same session -> intro must NOT reappear
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('landing-intro')).toHaveCount(0);

    // Zero third-party requests before consent (§17.2)
    expect(externalRequests, 'Zero third-party network requests on /').toEqual([]);
    await ctx.close();
  });

  test('?demo={slug} personalises hero card and zero [PLACEHOLDER] / {token} text appears anywhere', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();

    await page.goto('/?demo=cafe-de-linde', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('landing-hero-card')).toContainText('Café De Linde');

    const bodyText = await page.evaluate(() => document.body.innerText);
    expect(bodyText).not.toMatch(/\[[A-Z_]{2,}\]/);
    expect(bodyText).not.toMatch(/\{[a-zA-Z_][a-zA-Z0-9_]*\}/);

    await page.goto('/?demo=non-existent-slug', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('landing-hero-card')).toContainText('Jouw bakkerij');
    await ctx.close();
  });

  test('Changing cover focal point visibly changes crop on phone (360) and laptop (1280)', async ({
    browser,
  }) => {
    for (const vp of [
      { name: 'phone', width: 360, height: 740 },
      { name: 'laptop', width: 1280, height: 800 },
    ]) {
      const ctx = await browser.newContext({
        baseURL: base,
        viewport: { width: vp.width, height: vp.height },
        reducedMotion: 'reduce',
      });
      const page = await ctx.newPage();

      await page.goto('/v/cafe-de-linde?demoCover=1&fx=0.1&fy=0.1', { waitUntil: 'networkidle' });
      const coverImg = page.getByTestId('hub-cover-img');
      await expect(coverImg).toBeVisible();
      const posA = await coverImg.evaluate((el) => getComputedStyle(el).objectPosition);
      const shotA = await page.getByTestId('hub-cover').screenshot();

      await page.goto('/v/cafe-de-linde?demoCover=1&fx=0.9&fy=0.9', { waitUntil: 'networkidle' });
      await expect(coverImg).toBeVisible();
      const posB = await coverImg.evaluate((el) => getComputedStyle(el).objectPosition);
      const shotB = await page.getByTestId('hub-cover').screenshot();

      expect(posA).toBe('10% 10%');
      expect(posB).toBe('90% 90%');
      expect(Buffer.compare(shotA, shotB), `Cover crop pixels must differ on ${vp.name}`).not.toBe(0);

      if (shotsDir) {
        await page.screenshot({ path: `${shotsDir}/focal-${vp.name}.png`, fullPage: false });
      }
      await ctx.close();
    }
  });

  test('DESIGN_STANDARD §7 — 320px narrow phone check & 3 category phone screenshots', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      viewport: { width: 320, height: 667 },
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();

    for (const route of ['/', '/gsm', '/sectoren/cafe', '/sectoren/elektricien', '/sectoren/nagelstudio']) {
      await page.goto(route, { waitUntil: 'networkidle' });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${route} zero overflow at 320px`).toBeLessThanOrEqual(1);
    }

    if (shotsDir) {
      await page.setViewportSize({ width: 390, height: 844 });
      for (const [slug, route] of [
        ['cat-cafe', '/sectoren/cafe'],
        ['cat-elektricien', '/sectoren/elektricien'],
        ['cat-nagelstudio', '/sectoren/nagelstudio'],
      ]) {
        await page.goto(route, { waitUntil: 'networkidle' });
        await page.screenshot({ path: `${shotsDir}/${slug}-390.png`, fullPage: false });
      }
    }

    await ctx.close();
  });
});
