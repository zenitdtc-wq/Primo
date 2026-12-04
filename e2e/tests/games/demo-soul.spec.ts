import { test, expect, Page } from '@playwright/test';
import path from 'path';

// Ziel: de mens achter de zaak (gastvrouw), spelen tegen een gast (NPC), proefperiode en plan, spelletjes vullen het scherm op gsm.
const DEMO = 'file://' + path.resolve(__dirname, '../../demo/cafe.html');
const js = (p: Page, sel: string) => p.evaluate((s) => (document.querySelector(s) as HTMLElement).click(), sel);
const SHOTS = process.env.SHOTS;
async function boot(page: Page, w = 400, h = 860) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/*', (r) => (/fonts\.g|qrcode|jsqr/.test(r.request().url()) ? r.fulfill({ body: '', contentType: 'text/plain' }) : r.continue()));
  await page.setViewportSize({ width: w, height: h });
  await page.goto(DEMO); await page.waitForTimeout(400);
  if (await page.locator('#pop.on').count()) await js(page, '[data-act=popX]');
  return errors;
}
async function games(page: Page) { await js(page, '[data-act=menu]'); await js(page, '.menu [data-act=games]'); await js(page, '[data-g=checkin]'); }

test('Z1 · Klant ziet Rita: persoonlijke begroeting, tip van het huis, kennismaking met briefje', async ({ page }) => {
  const errors = await boot(page);
  await expect(page.locator('.hcard')).toContainText('Rita');
  await expect(page.locator('.hcard')).toContainText('13 keer');
  await expect(page.locator('.hpick')).toContainText('Rita raadt aan');
  await expect(page.locator('.pg').first()).toContainText('Over mij · Rita');
  await expect(page.locator('.hnote')).toContainText('soep');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/soul-klant.png' });
  expect(errors).toEqual([]);
});

test('Z2 · Uitbater past "Jij achter de toog" aan: klant en spelletjes tonen de nieuwe naam', async ({ page }) => {
  const errors = await boot(page);
  await js(page, '#vO'); await js(page, '[data-act=menu]'); await js(page, '.menu [data-sec="0"]'); await js(page, '.menu [data-act=host]');
  await page.fill('#h1', 'Marc'); await page.fill('#h2', 'de baas'); await page.fill('#h5', 'Huisgemaakte soep');
  await js(page, '[data-act=hostSave]');
  await expect(page.locator('.toast')).toContainText('Marc');
  await js(page, '#vC');
  await expect(page.locator('.hcard')).toContainText('Marc');
  await expect(page.locator('.hpick')).toContainText('Huisgemaakte soep');
  await games(page); await js(page, '[data-g=play-pong]');
  await expect(page.locator('[data-g=vs-pong-3]')).toContainText('Marc, de baas');
  expect(errors).toEqual([]);
});

test('Z3 · Spelen tegen een gast: kiezen, de gast speelt zelf, revanche werkt', async ({ page }) => {
  test.setTimeout(60000);
  const errors = await boot(page); await games(page);
  await js(page, '[data-g=play-duel]');
  for (const l of [0, 1, 2, 3]) await expect(page.locator(`[data-g=vs-duel-${l}]`)).toHaveCount(1);
  if (SHOTS) await page.screenshot({ path: SHOTS + '/soul-vs.png' });
  await js(page, '[data-g=vs-duel-3]');
  await expect(page.locator('.gm .gpop')).toContainText('Rita wint', { timeout: 25000 });
  await expect(page.locator('.gm .gpop')).toContainText('Revanche');
  await js(page, '.gpop [data-g=again]');
  await expect(page.locator('.gm .gpop')).toHaveCount(0);
  await expect(page.locator('.gcv canvas')).toHaveCount(1);
  await js(page, '[data-g=hub]'); await js(page, '[data-g=play-pong]'); await js(page, '[data-g=vs-pong-1]'); await page.waitForTimeout(2500);
  await js(page, '[data-g=hub]'); await js(page, '[data-g=play-tell]'); await js(page, '[data-g=vs-tell-2]'); await page.waitForTimeout(2500);
  if (SHOTS) await page.screenshot({ path: SHOTS + '/soul-tell.png' });
  expect(errors).toEqual([]);
});

test('Z4 · Met z\'n twee blijft werken zoals vroeger (Strafrad)', async ({ page }) => {
  test.setTimeout(30000);
  const errors = await boot(page); await games(page);
  await js(page, '[data-g=play-duel]'); await js(page, '[data-g=vs-duel-0]');
  const b = (await page.locator('.gcv canvas').boundingBox())!;
  for (let i = 0; i < 3; i++) { await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.2); await page.waitForTimeout(1500); }
  await expect(page.locator('.gm')).toContainText('Strafrad', { timeout: 5000 });
  expect(errors).toEqual([]);
});

test('Z5 · Proefperiode: teller op de startpagina, plan kiezen tijdens de proef, founders-prijs', async ({ page }) => {
  const errors = await boot(page);
  await js(page, '#vO');
  await expect(page.locator('.trial')).toContainText('nog 23 van 30 dagen');
  await js(page, '.trial');
  await expect(page.locator('.won')).toContainText('Klanten in je cirkel');
  await expect(page.locator('.plan.rec')).toContainText('€29');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/soul-plan.png' });
  await js(page, '[data-act=planPick][data-p=pro]');
  await expect(page.locator('.toast')).toContainText('€29 vast voor 24 maanden');
  await js(page, '[data-act=close]');
  await expect(page.locator('.trial')).toContainText('founders-prijs');
  expect(errors).toEqual([]);
});

test('Z6 · Op een gsm vult een spel het hele scherm, ook als de pagina gescrold is', async ({ page }) => {
  const errors = await boot(page, 390, 664);
  await page.evaluate(() => window.scrollTo(0, 220));
  await games(page); await js(page, '[data-g=play-tell]'); await js(page, '[data-g=vs-tell-1]');
  const r = await page.locator('.gm').boundingBox();
  expect(r!.y).toBe(0); expect(Math.round(r!.height)).toBe(664);
  const c = await page.locator('.gcv canvas').boundingBox();
  expect(c!.y + c!.height).toBeLessThanOrEqual(664);
  await js(page, '[data-g=close]');
  expect(await page.evaluate(() => document.body.classList.contains('gm-on'))).toBe(false);
  expect(errors).toEqual([]);
});
