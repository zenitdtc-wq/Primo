import { test, expect, Page } from '@playwright/test';
import path from 'path';

// Spelen (§16.7.24) on the café demo: lock, the three table games, the forfeit wheel and the date cards.
const DEMO = 'file://' + path.resolve(__dirname, '../../demo/cafe.html');
const js = (p: Page, sel: string) => p.evaluate((s) => (document.querySelector(s) as HTMLElement).click(), sel);

async function openGames(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/*', (r) => (/fonts\.g|qrcode|jsqr/.test(r.request().url()) ? r.fulfill({ body: '', contentType: 'text/plain' }) : r.continue()));
  await page.setViewportSize({ width: 400, height: 860 });
  await page.goto(DEMO); await page.waitForTimeout(400);
  if (await page.locator('#pop.on').count()) await js(page, '[data-act=popX]');
  await js(page, '[data-act=menu]'); await js(page, '.menu [data-act=games]');
  return errors;
}
const canvasTap = async (page: Page, fy: number) => {
  const b = (await page.locator('.gcv canvas').boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height * fy);
};

test('S1 · zonder check-in zijn de spellen op slot', async ({ page }) => {
  await openGames(page);
  await expect(page.locator('.gm')).toContainText('Spelen werkt als je in de zaak bent');
  await expect(page.locator('[data-g=play-pong]')).toBeDisabled();
  await js(page, '[data-g=checkin]');
  await expect(page.locator('[data-g=play-pong]')).toBeEnabled();
});

test('S2 · Wie trekt eerst? te vroeg tikken geeft de ander het punt', async ({ page }) => {
  const errors = await openGames(page);
  await js(page, '[data-g=demo]'); await js(page, '[data-g=play-duel]'); await js(page, '[data-g=vs-duel-0]'); await page.waitForTimeout(200);
  // Tapping right after each round starts is always too early (the wait is at least 1.5 s),
  // so every point goes to the other side: the top player must win.
  for (let i = 0; i < 8 && !(await page.locator('.gm .okmsg').count()); i++) { await canvasTap(page, 0.85); await page.waitForTimeout(1450); }
  await expect(page.locator('.gm')).toContainText('Bovenkant wint!');
  expect(errors).toEqual([]);
});

test('S3 · Pong en Willem Tell starten en lopen zonder fouten', async ({ page }) => {
  const errors = await openGames(page);
  await js(page, '[data-g=demo]'); await js(page, '[data-g=play-pong]'); await js(page, '[data-g=vs-pong-0]'); await page.waitForTimeout(1500);
  await js(page, '[data-g=hub]'); await js(page, '[data-g=play-tell]'); await js(page, '[data-g=vs-tell-0]'); await page.waitForTimeout(400);
  for (let i = 0; i < 6; i++) { await canvasTap(page, i < 3 ? 0.85 : 0.15); await page.waitForTimeout(900); }
  await expect(page.locator('.gm')).toContainText(/wint!|gelijk/, { timeout: 5000 });
  expect(errors).toEqual([]);
});

test('S4 · Strafrad landt op wat de wijzer toont en weigert alcohol', async ({ page }) => {
  await openGames(page);
  await js(page, '[data-g=demo]'); await js(page, '[data-g=play-duel]'); await js(page, '[data-g=vs-duel-0]');
  for (let i = 0; i < 8 && !(await page.locator('.gm .okmsg').count()); i++) { await canvasTap(page, 0.85); await page.waitForTimeout(1450); }
  await js(page, '[data-g=spin]'); await page.waitForTimeout(2700);
  const res = await page.locator('#wres').innerText();
  const on = await page.locator('.wlist li.on').innerText();
  expect(res).toContain(on);
  await page.fill('#ff', 'Verliezer drinkt een shot'); await js(page, '[data-g=addf]');
  await expect(page.locator('#fferr')).toContainText('alcohol');
});

test('S5 · Date-kaarten: volgende pas na een paar seconden', async ({ page }) => {
  await openGames(page);
  await js(page, '[data-g=tab-date]'); await js(page, '[data-g=demo]'); await js(page, '[data-g=date-0]');
  await expect(page.locator('#dn')).toBeDisabled();
  const q1 = await page.locator('.dcard p').innerText();
  await expect(page.locator('#dn')).toBeEnabled({ timeout: 6000 });
  await js(page, '#dn');
  expect(await page.locator('.dcard p').innerText()).not.toBe(q1);
});
