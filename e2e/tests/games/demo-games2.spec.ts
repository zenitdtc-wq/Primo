import { test, expect, Page } from '@playwright/test';
import path from 'path';

// Spelen deel 2 (§16.7.24): Trakteer de Gremlin, Zoek het voorwerp (klant + uitbater), Primo Casanova, Een avond uit.
const DEMO = 'file://' + path.resolve(__dirname, '../../demo/cafe.html');
const js = (p: Page, sel: string) => p.evaluate((s) => (document.querySelector(s) as HTMLElement).click(), sel);
const SHOTS = process.env.SHOTS;

async function openGames(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/*', (r) => (/fonts\.g|qrcode|jsqr/.test(r.request().url()) ? r.fulfill({ body: '', contentType: 'text/plain' }) : r.continue()));
  await page.setViewportSize({ width: 400, height: 860 });
  await page.goto(DEMO); await page.waitForTimeout(400);
  if (await page.locator('#pop.on').count()) await js(page, '[data-act=popX]');
  await js(page, '[data-act=menu]'); await js(page, '.menu [data-act=games]');
  await js(page, '[data-g=checkin]');
  return errors;
}

test('S6 · Gremlin: drankjes geven, water helpt, overgeven = verliezer', async ({ page }) => {
  const errors = await openGames(page);
  await js(page, '[data-g=play-gremlin]'); await js(page, '[data-g=grn-2]'); await js(page, '[data-g=grstart]');
  await expect(page.locator('.gm .grr')).toContainText('Maagregels');
  await expect(page.locator('.gm .grs')).toBeVisible();
  await js(page, '[data-g=grgive-0]');
  const n1 = await page.locator('.grm b').innerText();
  expect(n1).toMatch(/Misselijk \d+\/10/);
  // water lowers the meter (or keeps it at 0) and is gone afterwards for that player
  await js(page, '[data-g=grgive-0]'); await js(page, '[data-g=grwater]');
  await expect(page.locator('.gm .okmsg')).toContainText('glas water');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/gremlin.png' });
  // keep feeding until it either pukes or everyone runs out
  for (let i = 0; i < 20; i++) {
    if (await page.locator('.gm .grs .puke, .gm .wheel, .gm .wlist').count()) break;
    const give = page.locator('[data-g^=grgive-]').first();
    if (await give.count()) await give.evaluate((e: HTMLElement) => e.click());
    else if (await page.locator('[data-g=grskip]').count()) await js(page, '[data-g=grskip]');
    else break;
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(1900);
  await expect(page.locator('.gm')).toContainText(/Iedereen|speler/i);
  expect(errors).toEqual([]);
});

test('S7 · Zoek het voorwerp: fout codewoord geweigerd, juist = prijs in portaal', async ({ page }) => {
  const errors = await openGames(page);
  await js(page, '[data-g=play-hunt]');
  await expect(page.locator('.gm .hunt')).toBeVisible();
  await page.fill('#hc', 'kerstman'); await js(page, '[data-g=hcheck]');
  await expect(page.locator('#hcerr')).toContainText('niet het codewoord');
  await page.fill('#hc', ' rudolf '); await js(page, '[data-g=hcheck]');
  await expect(page.locator('.gm')).toContainText('Gevonden in');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/hunt.png' });
  expect(await page.evaluate(() => (window as any).S?.portal?.[0]?.tag ?? document.body.innerText.includes('Gratis koffie'))).toBeTruthy();
  expect(errors).toEqual([]);
});

test('S8 · Casanova: 9 situaties, tip na elk antwoord, gouden regels op het einde', async ({ page }) => {
  const errors = await openGames(page);
  await js(page, '[data-g=tab-date]'); await js(page, '[data-g=play-casa]'); await js(page, '[data-g=cw-v]');
  for (let i = 0; i < 9; i++) {
    await js(page, '[data-g=ca-1]');
    await expect(page.locator('.gm .okmsg')).toBeVisible();
    await js(page, '[data-g=canext]');
  }
  await expect(page.locator('.gm')).toContainText('Primo Casanova');
  await expect(page.locator('.gm')).toContainText('27 / 27');
  await expect(page.locator('.gm')).toContainText('Nee is nee');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/casanova.png' });
  expect(errors).toEqual([]);
});

test('S9 · Een avond uit: 3 stops, budget € vermijdt €€€', async ({ page }) => {
  const errors = await openGames(page);
  await js(page, '[data-g=tab-date]'); await js(page, '[data-g=play-route]');
  await js(page, '[data-g=dr-when-avond]'); await js(page, '[data-g=dr-mood-eten]'); await js(page, '[data-g=dr-budget-€]');
  await js(page, '[data-g=drmake]');
  await expect(page.locator('.gm .rstop')).toHaveCount(3);
  await expect(page.locator('.gm .route')).not.toContainText('€€€');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/route.png' });
  expect(errors).toEqual([]);
});

test('S10 · Uitbater: voorwerp-codewoord wijzigen werkt door bij de klant', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/*', (r) => (/fonts\.g|qrcode|jsqr/.test(r.request().url()) ? r.fulfill({ body: '', contentType: 'text/plain' }) : r.continue()));
  await page.setViewportSize({ width: 400, height: 860 });
  await page.goto(DEMO); await page.waitForTimeout(400);
  if (await page.locator('#pop.on').count()) await js(page, '[data-act=popX]');
  await page.click('#vO'); await page.waitForTimeout(200);
  await js(page, '[data-act=menu]');
  const n = await page.locator('.msec').count();
  for (let i = 0; i < n && !(await page.locator('.menu [data-act=huntEd]').count()); i++) await js(page, `[data-sec="${i}"]`);
  await js(page, '.menu [data-act=huntEd]');
  await page.fill('#hu4', 'ab'); await js(page, '[data-act=huntSave]');
  await expect(page.locator('#err')).toContainText('minstens 3');
  await page.fill('#hu4', 'Barrel 7'); await js(page, '[data-act=huntSave]');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/hunt-owner.png' });
  await expect(page.locator('#hu4')).toHaveValue('Barrel 7');
  // the customer now needs the new code word; the old one is refused
  await page.evaluate(() => { (document.querySelector('.dh [data-act=close]') as HTMLElement | null)?.click(); });
  await page.click('#vC'); await page.waitForTimeout(150);
  await js(page, '[data-act=menu]'); await js(page, '.menu [data-act=games]'); await js(page, '[data-g=checkin]');
  await js(page, '[data-g=play-hunt]');
  await page.fill('#hc', 'rudolf'); await js(page, '[data-g=hcheck]');
  await expect(page.locator('#hcerr')).toContainText('niet het codewoord');
  await page.fill('#hc', 'barrel7'); await js(page, '[data-g=hcheck]');
  await expect(page.locator('.gm')).toContainText('Gevonden in');
  expect(errors).toEqual([]);
});

test('S6b · Gremlin: veel afwisseling, nooit twee keer hetzelfde drankje in een hand', async ({ page }) => {
  const errors = await openGames(page);
  await js(page, '[data-g=play-gremlin]'); await js(page, '[data-g=grn-3]'); await js(page, '[data-g=grstart]');
  const seen = new Set<string>();
  for (let t = 0; t < 12; t++) {
    if (await page.locator('.gm .gpop, .gm .wlist').count()) break;
    const names = await page.locator('[data-g^=grgive-]').allInnerTexts();
    expect(new Set(names).size, 'dubbel drankje in een hand: ' + names.join(', ')).toBe(names.length);
    names.forEach((n) => seen.add(n.trim()));
    if (!names.length) { if (await page.locator('[data-g=grskip]').count()) await js(page, '[data-g=grskip]'); continue; }
    await js(page, '[data-g=grgive-' + Math.min(t % 3, names.length - 1) + ']');
  }
  expect(seen.size, 'verschillende drankjes gezien: ' + [...seen].join(', ')).toBeGreaterThanOrEqual(8);
  expect(errors).toEqual([]);
});
