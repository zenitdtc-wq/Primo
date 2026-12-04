import { test, expect, Page } from '@playwright/test';
import path from 'path';

// Spelen deel 4: Toogdarts, Viltjestoren, quests (§16.7.25), quest-vragen van de uitbater, Primo-reclame (§16.7.26).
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
async function games(page: Page) { await js(page, '[data-act=menu]'); await js(page, '.menu [data-act=games]'); await js(page, '[data-g=checkin]'); }
const tap = async (page: Page, fx = 0.5, fy = 0.5) => { const b = (await page.locator('.gcv canvas').boundingBox())!; await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy); };

test('S15 · Toogdarts tegen Gremmie: 3 rondes, de computer gooit zelf, einde met pop-up', async ({ page }) => {
  test.setTimeout(90000);
  const errors = await boot(page); await games(page);
  await js(page, '[data-g=play-darts]'); await js(page, '[data-g=dt-npc-2]');
  for (let i = 0; i < 80 && !(await page.locator('.gm .gpop').count()); i++) { if (await page.locator('.gcv canvas').count()) await tap(page); await page.waitForTimeout(500); }
  if (SHOTS) await page.screenshot({ path: SHOTS + '/darts.png' });
  await expect(page.locator('.gm .gpop')).toHaveCount(1);
  await expect(page.locator('.gm .okmsg')).toContainText('Gremmie');
  expect(errors).toEqual([]);
});

test('S16 · Viltjestoren: tikken stapelt, misser eindigt met score', async ({ page }) => {
  test.setTimeout(60000);
  const errors = await boot(page); await games(page);
  await js(page, '[data-g=play-stack]'); await page.waitForTimeout(300);
  for (let i = 0; i < 60 && !(await page.locator('.gm .gpop').count()); i++) { await tap(page); await page.waitForTimeout(170 + (i % 5) * 90); }
  if (SHOTS) await page.screenshot({ path: SHOTS + '/stack.png' });
  await expect(page.locator('.gm .gpop')).toHaveCount(1, { timeout: 5000 });
  await expect(page.locator('.gm .okmsg')).toContainText('viltjes');
  expect(errors).toEqual([]);
});

test('S17 · De Kroon-quest: fout antwoord geeft tip, juiste antwoorden geven stempels, prijs in het portaal', async ({ page }) => {
  const errors = await boot(page);
  await js(page, '[data-act=menu]'); await js(page, '.menu [data-act=weekend]');
  await js(page, '[data-g=qs-open-kroon]');
  await js(page, '[data-g=qs-here]');
  await js(page, '[data-g=qs-ans-1]'); await js(page, '[data-g=qs-ans-2]');
  await expect(page.locator('#qserr')).toContainText('Tip');
  const right = [0, 1, 1, 1];
  for (let i = 0; i < 4; i++) { await js(page, `[data-g=qs-ans-${right[i]}]`); if (i < 3) { await expect(page.locator('.gpop')).toContainText('Stempel'); await js(page, '.gpop [data-g=popok]'); } }
  await expect(page.locator('.gpop')).toContainText('Quest voltooid');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/quest.png' });
  await js(page, '.gpop [data-g=popok]'); await js(page, '[data-g=hub]');
  await expect(page.locator('.gm')).toContainText('Voltooid');
  expect(errors).toEqual([]);
});

test('S18 · Uitbater wijzigt een quest-vraag: de klant krijgt de nieuwe vraag', async ({ page }) => {
  const errors = await boot(page);
  await page.click('#vO'); await page.waitForTimeout(150); await js(page, '[data-act=menu]');
  const n = await page.locator('.msec').count();
  for (let i = 0; i < n && !(await page.locator('.menu [data-act=questEd]').count()); i++) await js(page, `[data-sec="${i}"]`);
  await expect(page.locator('.oad')).toContainText('Primo, een stap dichterbij');
  await js(page, '.menu [data-act=questEd]');
  await page.fill('[data-qq="0"]', 'Welke kleur heeft de voordeur?');
  await page.fill('[data-qo="0-0"]', 'Groen'); await page.fill('[data-qo="0-1"]', 'Groen');
  await js(page, '[data-act=questSave]'); await expect(page.locator('#err')).toContainText('twee keer dezelfde');
  await page.fill('[data-qo="0-1"]', 'Rood'); await page.fill('[data-qo="0-2"]', 'Blauw');
  await page.check('input[name=qok0][value="1"]'); await js(page, '[data-act=questSave]');
  await js(page, '.dh [data-act=close]').catch(() => {});
  await page.click('#vC'); await page.waitForTimeout(150);
  await js(page, '[data-act=menu]'); await js(page, '.menu [data-act=weekend]'); await js(page, '[data-g=qs-open-kroon]'); await js(page, '[data-g=qs-here]');
  await expect(page.locator('.qs-q')).toContainText('Welke kleur heeft de voordeur?');
  await js(page, '[data-g=qs-ans-1]'); await expect(page.locator('.gpop')).toContainText('Stempel');
  expect(errors).toEqual([]);
});

test('S19 · Primo-reclame: pas na 2 overwinningen, gelabeld, geen prijzen, "Niet meer tonen" werkt', async ({ page }) => {
  test.setTimeout(90000);
  const errors = await boot(page); await games(page);
  // win twice at the coaster tower is not guaranteed, so use the quest finish + a stamp pop (both are "win" pop-ups)
  await js(page, '[data-g=close]');
  await js(page, '[data-act=menu]'); await js(page, '.menu [data-act=weekend]'); await js(page, '[data-g=qs-open-kroon]'); await js(page, '[data-g=qs-here]');
  await js(page, '[data-g=qs-ans-0]'); await expect(page.locator('.gpop')).toContainText('Stempel');
  await js(page, '.gpop [data-g=popok]');
  await expect(page.locator('.gpop')).toHaveCount(0); // first win: no ad
  await js(page, '[data-g=qs-ans-1]'); await js(page, '.gpop [data-g=popok]');
  await expect(page.locator('.gpop.promo')).toHaveCount(1);
  await expect(page.locator('.gpop.promo .adtag')).toContainText('Reclame van Primo');
  await expect(page.locator('.gpop.promo')).not.toContainText('€');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/promo.png' });
  await js(page, '.gpop [data-g=pr-off]');
  await js(page, '[data-g=qs-ans-1]'); await js(page, '.gpop [data-g=popok]');
  await js(page, '[data-g=qs-ans-1]'); await js(page, '.gpop [data-g=popok]');
  await expect(page.locator('.gpop.promo')).toHaveCount(0);
  // the information stays reachable under Info
  await js(page, '[data-g=close]'); await js(page, '[data-act=menu]');
  const n = await page.locator('.msec').count();
  for (let i = 0; i < n && !(await page.locator('.menu [data-act=primo]').count()); i++) await js(page, `[data-sec="${i}"]`);
  await js(page, '.menu [data-act=primo]');
  await expect(page.locator('.prcard')).toContainText('Primo Start');
  expect(errors).toEqual([]);
});
