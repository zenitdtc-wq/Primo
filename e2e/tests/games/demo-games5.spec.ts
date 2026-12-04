import { test, expect, Page } from '@playwright/test';
import path from 'path';

// Spelregels per spel (§16.7.24) en de droompagina-voorproef in de Primo-funnel (§16.7.26, docs/FUNNEL.md).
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

test('S20 · elk speelbaar spel heeft spelregels met een knipoog, op de kaart en in het spel', async ({ page }) => {
  const errors = await boot(page);
  await js(page, '[data-act=menu]'); await js(page, '.menu [data-act=games]'); await js(page, '[data-g=checkin]');
  const plays = await page.locator('.gml [data-g^=play-]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.g!.slice(5)));
  for (const id of plays) {
    if (id === 'table') continue;
    await expect(page.locator(`[data-g="rules-${id}"]`), 'regels voor ' + id).toHaveCount(1);
    await js(page, `[data-g="rules-${id}"]`);
    await expect(page.locator('.gpop .rlist li').first()).toBeVisible();
    await expect(page.locator('.gpop .rwink')).not.toBeEmpty();
    await js(page, '.gpop [data-g=popok]');
  }
  // the ? in the game header
  await js(page, '[data-g=play-gremlin]');
  await js(page, '.gmh [data-g=rules]');
  await expect(page.locator('.gpop')).toContainText('maagregels');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/rules.png' });
  expect(errors).toEqual([]);
});

test('S21 · droompagina: live voorproef met naam, vak en kleur; concept bewaren; terug via Info', async ({ page }) => {
  const errors = await boot(page);
  await js(page, '[data-act=menu]');
  const n = await page.locator('.msec').count();
  for (let i = 0; i < n && !(await page.locator('.menu [data-act=primo]').count()); i++) await js(page, `[data-sec="${i}"]`);
  await js(page, '.menu [data-act=primo]');
  await js(page, '[data-act=dreamOpen]');
  await js(page, '[data-g=dp-live]'); // no name yet
  await expect(page.locator('.gpop')).toHaveCount(0);
  await page.fill('#dn', 'Studio Lina'); await page.waitForTimeout(400);
  await js(page, '[data-g=dp-vak-1]');
  await expect(page.locator('.dphero')).toContainText('Studio Lina');
  await expect(page.locator('.dphero')).toContainText('Nagelstyliste');
  await expect(page.locator('.dpbar')).toContainText('primoapp.org/studio-lina');
  await js(page, '[data-g=dp-col-2f6fe0]');
  await expect(page.locator('.dprev')).toHaveAttribute('style', /#2f6fe0/);
  if (SHOTS) await page.screenshot({ path: SHOTS + '/dream.png' });
  // free vs paid is clear, and the paid button explains the first payment moment
  await expect(page.locator('.dpfree')).toContainText('Gratis');
  await expect(page.locator('.dpfree')).toContainText('boekingen');
  await js(page, '[data-g=dp-paid]');
  await expect(page.locator('.gpop')).toContainText('Je eerste klant');
  await expect(page.locator('.gpop')).toContainText('gratis');
  await expect(page.locator('.gpop')).not.toContainText('€');
  await js(page, '.gpop [data-g=popok]');
  await js(page, '[data-g=dp-save]');
  await js(page, '[data-g=dp-live]');
  await expect(page.locator('.gpop')).toContainText('Een stap dichterbij');
  await js(page, '.gpop [data-g=popok]'); await js(page, '[data-g=close]');
  await js(page, '[data-act=menu]');
  for (let i = 0; i < n && !(await page.locator('.menu [data-act=primo]').count()); i++) await js(page, `[data-sec="${i}"]`);
  await js(page, '.menu [data-act=primo]');
  await expect(page.locator('body')).toContainText('Studio Lina');
  await expect(page.locator('[data-act=dreamOpen]')).toContainText('Verder met mijn droompagina');
  expect(errors).toEqual([]);
});

test('S22 · Primo Start Junior (16–17): eigen sticker, voornaam, boeken pas vanaf 18', async ({ page }) => {
  const errors = await boot(page);
  await js(page, '[data-act=menu]');
  const n = await page.locator('.msec').count();
  for (let i = 0; i < n && !(await page.locator('.menu [data-act=primo]').count()); i++) await js(page, `[data-sec="${i}"]`);
  await js(page, '.menu [data-act=primo]'); await js(page, '[data-act=dreamOpen]');
  await js(page, '[data-g=dp-age-j]');
  await expect(page.locator('.okmsg.jr')).toContainText('ouder of voogd');
  await expect(page.locator('.dpst')).toContainText('Junior');
  await expect(page.locator('.dpfree')).toContainText('Vanaf 18');
  await js(page, '[data-g=dp-paid]');
  await expect(page.locator('.gpop')).toContainText('vanaf 18');
  await js(page, '.gpop [data-g=popok]');
  await page.fill('#dn', 'Lina'); await page.waitForTimeout(400);
  await js(page, '[data-g=dp-live]'); await expect(page.locator('.gpop')).toContainText('ouder of voogd');
  expect(errors).toEqual([]);
});

test('S23 · Ontdek je buurt: zoeken per vak, cadeau bij de bloemist, zaak uitnodigen als ze ontbreekt', async ({ page }) => {
  const errors = await boot(page);
  await js(page, '[data-act=menu]');
  const n = await page.locator('.msec').count();
  for (let i = 0; i < n && !(await page.locator('.menu [data-act=ontdek]').count()); i++) await js(page, `[data-sec="${i}"]`);
  await js(page, '.menu [data-act=ontdek]');
  await js(page, '[data-bcat=Bloemist]');
  await expect(page.locator('.bres')).toHaveCount(1); await expect(page.locator('.bres')).toContainText('Bloemist Roos');
  await expect(page.locator('[data-act=buurtGift]')).toHaveCount(1);
  await js(page, '[data-bcat=Bloemist]'); await js(page, '[data-bcat=Kapper]');
  await expect(page.locator('.dc, #dc').first()).toContainText('Nog geen kapper op Primo');
  await expect(page.locator('.binv')).toContainText('Jouw kapper nog niet op Primo?');
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/buurt.png' });
  await js(page, '[data-act=buurtInvite]');
  expect(errors).toEqual([]);
});
