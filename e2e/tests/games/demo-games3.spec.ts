import { test, expect, Page } from '@playwright/test';
import path from 'path';

// Spelen deel 3 (§16.7.24) en Weekendplanner (§16.7.25): IJsblokjes in de menigte, De lastige klant (klant + uitbater), Wat doen we vandaag?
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
  return errors;
}
async function openGames(page: Page) {
  const errors = await boot(page);
  await js(page, '[data-act=menu]'); await js(page, '.menu [data-act=games]'); await js(page, '[data-g=checkin]');
  return errors;
}
const tapCanvas = async (page: Page, fx: number, fy: number) => {
  const b = (await page.locator('.gcv canvas').boundingBox())!;
  await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy);
};

test('S11 · IJsblokjes: worpen tellen af, het spel eindigt met een score', async ({ page }) => {
  const errors = await openGames(page);
  await js(page, '[data-g=play-crowd]'); await page.waitForTimeout(300);
  for (let i = 0; i < 20; i++) { await tapCanvas(page, 0.2 + (i % 5) * 0.15, 0.3 + (i % 3) * 0.12); await page.waitForTimeout(60); }
  if (SHOTS) await page.screenshot({ path: SHOTS + '/crowd.png' });
  await expect(page.locator('.gm .okmsg')).toContainText('punten', { timeout: 8000 });
  // the end is announced with the game pop-up (blurred backdrop, Opnieuw button)
  await expect(page.locator('.gm .gpop [data-g=play-crowd]')).toBeVisible();
  await js(page, '.gpop [data-g=popok]');
  await expect(page.locator('.gm .gpop')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('S12 · Lastige klant: projectiel kiezen, gooien, spel loopt zonder fouten', async ({ page }) => {
  const errors = await openGames(page);
  await js(page, '[data-g=play-lastig]');
  await expect(page.locator('.gm .ammo .grd')).toHaveCount(3);
  await js(page, '[data-g=lk-ei]'); await page.waitForTimeout(400);
  for (let i = 0; i < 8; i++) { await tapCanvas(page, 0.125 + (i % 4) * 0.25, 0.52); await page.waitForTimeout(250); }
  if (SHOTS) await page.screenshot({ path: SHOTS + '/lastig.png' });
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
});

test('S13 · Lastige klant voor de uitbater: Overzicht → Pauze opent het spel, terug sluit', async ({ page }) => {
  const errors = await boot(page);
  await page.click('#vO'); await page.waitForTimeout(150);
  await js(page, '[data-act=menu]');
  const n = await page.locator('.msec').count();
  for (let i = 0; i < n && !(await page.locator('.menu [data-act=lastigO]').count()); i++) await js(page, `[data-sec="${i}"]`);
  await js(page, '.menu [data-act=lastigO]');
  await expect(page.locator('.gm')).toContainText('Waarmee gooi je?');
  await js(page, '[data-g=hub]');
  await expect(page.locator('.gm')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('S14 · Weekendplanner: elke keuze geeft een plan; kinderen krijgen gezinsactiviteiten', async ({ page }) => {
  const errors = await boot(page);
  await js(page, '[data-act=menu]'); await js(page, '.menu [data-act=weekend]');
  const whos = ['k', 's', 'g', 'v'], whens = ['ochtend', 'middag', 'avond', 'dag'], ios = ['x', 'uit', 'in'], costs = ['0', '1', '2', '3'];
  const empty: string[] = [];
  for (const w of whos) for (const t of whens) for (const io of ios) for (const c of costs) {
    await js(page, `[data-g=wk-who-${w}]`); await js(page, `[data-g=wk-when-${t}]`); await js(page, `[data-g=wk-io-${io}]`); await js(page, `[data-g=wk-cost-${c}]`);
    await js(page, '[data-g=wkmake]');
    const stops = await page.locator('#wkplan .rstop').count();
    const want = t === 'dag' ? 3 : t === 'avond' ? 1 : 2;
    if (stops < want) empty.push(`${w}/${t}/${io}/${c}: ${stops}`);
  }
  expect(empty, 'combinaties met te weinig stops').toEqual([]);
  await js(page, '[data-g=wk-who-g]'); await js(page, '[data-g=wk-when-dag]'); await js(page, '[data-g=wk-io-x]'); await js(page, '[data-g=wk-cost-1]'); await js(page, '[data-g=wkmake]');
  await expect(page.locator('#wkplan')).not.toContainText('Wijnbar');
  await js(page, '[data-g=wkswap-0]');
  await js(page, '[data-g=wksurprise]');
  await expect(page.locator('#wkplan .rstop')).toHaveCount(3);
  if (SHOTS) await page.screenshot({ path: SHOTS + '/weekend.png', fullPage: false });
  expect(errors).toEqual([]);
});
