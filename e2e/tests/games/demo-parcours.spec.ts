import { test, expect, Page } from '@playwright/test';
import path from 'path';

// Weekendparcours Turnhout (§16.7.25c): 4 parcours, detail, wandelroute, stempels als quest.
const DEMO = 'file://' + path.resolve(__dirname, '../../demo/cafe.html');
const js = (p: Page, sel: string) => p.evaluate((s) => (document.querySelector(s) as HTMLElement).click(), sel);
const SHOTS = process.env.SHOTS;
async function boot(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/*', (r) => (/fonts\.g|qrcode|jsqr/.test(r.request().url()) ? r.fulfill({ body: '', contentType: 'text/plain' }) : r.continue()));
  await page.setViewportSize({ width: 400, height: 860 });
  await page.goto(DEMO); await page.waitForTimeout(400);
  if (await page.locator('#pop.on').count()) await js(page, '[data-act=popX]');
  await js(page, '[data-act=menu]'); await js(page, '.menu [data-act=weekend]');
  return errors;
}

test('P1 · Weekendscherm toont 4 parcours bovenaan, eigen quests blijven apart', async ({ page }) => {
  const errors = await boot(page);
  for (const id of ['gezin', 'koppel', 'vrienden', 'zondag']) await expect(page.locator(`[data-g=pc-open-${id}]`)).toHaveCount(1);
  await expect(page.locator('[data-g^="qs-open-pc-"]')).toHaveCount(0);
  await expect(page.locator('[data-g=qs-open-kroon]')).toHaveCount(1);
  if (SHOTS) await page.screenshot({ path: SHOTS + '/parcours-lijst.png' });
  expect(errors).toEqual([]);
});

test('P2 · Parcours openen: stops, wandelroute te voet, eerlijke voetnoot', async ({ page }) => {
  const errors = await boot(page);
  await js(page, '[data-g=pc-open-koppel]');
  await expect(page.locator('.gm .rstop')).toHaveCount(7);
  await expect(page.locator('.gm .rstop').first()).toContainText('Aroma');
  const href = await page.locator('.gm a.ln').getAttribute('href');
  expect(href).toContain('travelmode=walking');
  expect(href).toContain('Turnhout');
  await expect(page.locator('.gm')).toContainText('nog niet op Primo');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/parcours-koppel.png' });
  await js(page, '[data-g=hub]');
  await expect(page.locator('[data-g=pc-open-gezin]')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('P3 · Start met stempels: alle stops inchecken, prijs in het portaal', async ({ page }) => {
  const errors = await boot(page);
  await js(page, '[data-g=pc-open-gezin]'); await js(page, '[data-g=pc-start-gezin]');
  for (let i = 0; i < 6; i++) {
    await js(page, '[data-g=qs-here]'); await js(page, '[data-g=qs-task]');
    if (i < 5) { await expect(page.locator('.gpop')).toContainText('Stempel'); await js(page, '.gpop [data-g=popok]'); }
  }
  await expect(page.locator('.gpop')).toContainText('Quest voltooid');
  await expect(page.locator('.gpop')).toContainText('parcoursbadge');
  await js(page, '.gpop [data-g=popok]');
  await js(page, '[data-g=hub]');
  await expect(page.locator('[data-g=pc-open-gezin]')).toContainText('Voltooid');
  expect(errors).toEqual([]);
});
