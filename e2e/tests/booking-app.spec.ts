import { test, expect } from '@playwright/test';

const TARGET = process.env.TARGET || 'demo';

/**
 * Phase 04 — E2E R1–R5 against the real Primo app (§5.0, §5.1, §5.2).
 * Runs when TARGET=app with PRIMO_URL, PRIMO_VENUE (horeca), PRIMO_APPOINTMENT_VENUE (optional),
 * OWNER_STATE, and CUSTOMER_STATE set.
 */
test.describe('Phase 04 — R1–R5 shared booking experience (real app)', () => {
  test.describe.configure({ mode: 'serial' });
  test.skip(TARGET !== 'app', 'Runs against the real app when TARGET=app');

  const base = process.env.PRIMO_URL || '';
  const horecaSlug = process.env.PRIMO_VENUE || 'cafe-de-linde';
  const appointmentSlug = process.env.PRIMO_APPOINTMENT_VENUE || 'salon-velours';

  test('R1 · Tafel: 14-day strip, grouped Lunch/Avond slots, place preference & note in Mijn reservaties', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      storageState: process.env.CUSTOMER_STATE,
      viewport: { width: 390, height: 844 },
    });
    const page = await ctx.newPage();
    await page.goto(`/v/${horecaSlug}`);
    await page.getByTestId('hub-cta-primary').click();

    const strip = page.getByTestId('booking-day-strip');
    await expect(strip).toBeVisible();
    await expect(strip.locator('button')).toHaveCount(14);
    await expect(page.getByTestId('booking-slot-grid')).toBeVisible();

    await page.getByTestId('book-name').fill('Lotte R1');
    await page.getByRole('button', { name: /Terras/i }).click();
    await page.getByTestId('book-submit').click();

    await expect(page.getByRole('status')).toContainText(/bevestigd|aanvraag/i);
    await expect(page.getByText(/personen · Terras/).first()).toBeVisible();
    await ctx.close();
  });

  test('R2 · Groep of feest is a request: never confirmed until owner approves', async ({
    browser,
  }) => {
    const custCtx = await browser.newContext({
      baseURL: base,
      storageState: process.env.CUSTOMER_STATE,
      viewport: { width: 390, height: 844 },
    });
    const ownerCtx = await browser.newContext({
      baseURL: base,
      storageState: process.env.OWNER_STATE,
      viewport: { width: 390, height: 844 },
    });

    const cp = await custCtx.newPage();
    const op = await ownerCtx.newPage();

    const groupName = `Groep R2 ${Date.now()}`;
    await cp.goto(`/v/${horecaSlug}`);
    await cp.getByTestId('hub-cta-primary').click();
    await cp.getByTestId('booking-kind-group').click();
    await cp.getByTestId('book-name').fill(groupName);
    await cp.getByTestId('book-submit').click();
    await expect(cp.getByRole('status')).toContainText(/aanvraag/i);

    await op.goto(`/studio/${horecaSlug}`);
    const row = op.getByTestId('booking-row').filter({ hasText: groupName });
    await expect(row).toBeVisible({ timeout: 10_000 });
    const confirmedBefore = await cp.getByText(/^Bevestigd$/).count();
    await row.getByTestId('booking-approve').click();

    await expect(cp.getByText(/^Bevestigd$/)).toHaveCount(confirmedBefore + 1, { timeout: 10_000 });
    await custCtx.close();
    await ownerCtx.close();
  });

  test('R3 · Afspraak: service, staff / first available, first free slot button & extra fields', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      storageState: process.env.CUSTOMER_STATE,
      viewport: { width: 390, height: 844 },
    });
    const page = await ctx.newPage();
    await page.goto(`/v/${appointmentSlug}`);
    await page.getByTestId('hub-cta-primary').click();

    await expect(page.getByTestId('booking-service-select')).toBeVisible();
    await page.getByTestId('booking-first-free').click();
    await expect(page.getByRole('status')).toContainText(/eerste vrije plek/i);
    await page.getByTestId('book-name').fill('Sanne R3');
    await page.getByTestId('book-submit').click();
    await expect(page.getByRole('status')).toContainText(/bevestigd|aanvraag/i);
    await ctx.close();
  });

  test('R4 · Verzetten never leaves two bookings, and Annuleren cancels cleanly', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      baseURL: base,
      storageState: process.env.CUSTOMER_STATE,
      viewport: { width: 390, height: 844 },
    });
    const page = await ctx.newPage();
    await page.goto(`/v/${horecaSlug}`);
    await page.getByTestId('hub-cta-primary').click();
    await expect(page.getByTestId('book-submit')).toBeEnabled();

    const initialCount = await page.getByTestId('booking-reschedule').count();
    await page.getByTestId('book-name').fill('Verzet R4');
    await page.getByTestId('book-submit').click();
    await expect(page.getByRole('status')).toContainText(/bevestigd|aanvraag/i);
    await expect(page.getByTestId('booking-reschedule')).toHaveCount(initialCount + 1);

    const beforeCount = initialCount + 1;
    await page.getByTestId('booking-reschedule').first().click();
    // Pick a different available slot when rescheduling (actual time move)
    await page.getByTestId('booking-slot-grid').getByRole('radio').nth(4).click();
    await page.getByTestId('book-submit').click();
    await expect(page.getByRole('status')).toContainText(/verzet/i);
    await expect(page.getByTestId('booking-reschedule')).toHaveCount(beforeCount);

    await page.getByTestId('booking-cancel').first().click();
    await expect(page.getByRole('status').filter({ hasText: /geannuleerd/i })).toBeVisible();
    await ctx.close();
  });

  test('R5 · Owner updates Reserveren instellen (48h cancel window) and customer sees it live', async ({
    browser,
  }) => {
    const ownerCtx = await browser.newContext({
      baseURL: base,
      storageState: process.env.OWNER_STATE,
      viewport: { width: 390, height: 844 },
    });
    const custCtx = await browser.newContext({
      baseURL: base,
      storageState: process.env.CUSTOMER_STATE,
      viewport: { width: 390, height: 844 },
    });

    const op = await ownerCtx.newPage();
    const cp = await custCtx.newPage();

    await op.goto(`/studio/${horecaSlug}`);
    await op.getByRole('tab', { name: /Reserveren instellen/i }).click();
    await op.getByTestId('settings-cancel-hours-48').click();
    await op.getByTestId('settings-save').click();
    await expect(op.getByRole('status')).toContainText(/opgeslagen/i);

    await cp.goto(`/v/${horecaSlug}`);
    await cp.getByTestId('hub-cta-primary').click();
    await expect(cp.getByText(/48 uur/).first()).toBeVisible({ timeout: 10_000 });
    await ownerCtx.close();
    await custCtx.close();
  });

  test('R6 · 90-day window: open "Kies een datum", jump 2 months ahead, 1 day_availability call, book last Saturday', async ({
    browser,
  }) => {
    const ownerCtx = await browser.newContext({
      baseURL: base,
      storageState: process.env.OWNER_STATE,
      viewport: { width: 390, height: 844 },
    });
    const custCtx = await browser.newContext({
      baseURL: base,
      storageState: process.env.CUSTOMER_STATE,
      viewport: { width: 390, height: 844 },
    });

    const op = await ownerCtx.newPage();
    const cp = await custCtx.newPage();

    // 1. Owner sets 90-day booking window in Reserveren instellen
    await op.goto(`/studio/${horecaSlug}`);
    await op.getByRole('tab', { name: /Reserveren instellen/i }).click();
    await op.getByTestId('settings-window-90').click();
    await op.getByTestId('settings-save').click();
    await expect(op.getByRole('status')).toContainText(/opgeslagen/i);

    // 2. Customer opens "Kies een datum" and jumps two months ahead
    const dayAvailRequests: string[] = [];
    cp.on('request', (req) => {
      if (req.method() === 'POST' && req.url().includes('/rpc/day_availability')) {
        dayAvailRequests.push(req.url());
      }
    });

    await cp.goto(`/v/${horecaSlug}`);
    await cp.getByTestId('hub-cta-primary').click();
    await cp.getByTestId('booking-pick-date-open').click();
    await expect(cp.getByTestId('booking-month-calendar')).toBeVisible();
    await expect(cp.getByTestId('booking-month-next')).toBeEnabled();

    const callsAfterMonth0 = dayAvailRequests.length;
    expect(callsAfterMonth0).toBe(1);

    await cp.getByTestId('booking-month-next').click();
    await expect.poll(() => dayAvailRequests.length).toBe(2);
    await cp.getByTestId('booking-month-next').click();
    await expect.poll(() => dayAvailRequests.length).toBe(3);

    // 3. Find the last Saturday of month +2 within 90 days
    const todayYmd = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Brussels',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const [curY, curM, curD] = todayYmd.split('-').map(Number);
    const maxYmd = new Date(Date.UTC(curY!, curM! - 1, curD! + 90)).toISOString().slice(0, 10);
    const totalM = curY! * 12 + (curM! - 1) + 2;
    const targetY = Math.floor(totalM / 12);
    const targetM = (totalM % 12) + 1;
    const lastDom = new Date(Date.UTC(targetY, targetM, 0)).getUTCDate();
    let targetSat = '';
    for (let d = lastDom; d >= 1; d -= 1) {
      const ymd = `${String(targetY).padStart(4, '0')}-${String(targetM).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (ymd <= maxYmd && new Date(`${ymd}T12:00:00Z`).getUTCDay() === 6) {
        targetSat = ymd;
        break;
      }
    }
    expect(targetSat).toBeTruthy();

    const satCell = cp.getByTestId(`booking-cal-day-${targetSat}`);
    await expect(satCell).toBeEnabled();
    await expect(satCell.locator('.primo-avail-dot')).toBeVisible();

    // Pick that Saturday -> returns to slot list and books
    await satCell.click();
    await expect(cp.getByTestId('booking-month-calendar')).toBeHidden();
    await expect(cp.getByTestId('booking-selected-far-date')).toBeVisible();

    await cp.getByTestId('book-name').fill('Zaterdag R6');
    await expect(cp.getByTestId('book-submit')).toBeEnabled();
    await cp.getByTestId('book-submit').click();
    await expect(cp.getByRole('status')).toContainText(/bevestigd|aanvraag/i);

    await ownerCtx.close();
    await custCtx.close();
  });
});
