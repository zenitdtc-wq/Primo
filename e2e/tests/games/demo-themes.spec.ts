import { test, expect, Page } from '@playwright/test';
import path from 'path';

// Thema's (Strak, Rosso, Werf, Couture, Rose Noir, Champagne): te kiezen door de uitbater, alles verandert mee behalve de spelletjes.
const DEMO = 'file://' + path.resolve(__dirname, '../../demo/cafe.html');
const js = (p: Page, sel: string) => p.evaluate((s) => (document.querySelector(s) as HTMLElement).click(), sel);
const look = (p: Page, t: string) => p.evaluate((t) => { const m = () => document.querySelector('[data-act=menu]') as HTMLElement; if (!document.querySelector('.menu.on')) m().click(); (document.querySelector('.menu .mlc[data-mlook="' + t + '"]') as HTMLElement).click(); m().click(); }, t);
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

test('TH1 · Uitbater kiest een thema in Uitstraling › Thema, klant ziet het meteen', async ({ page }) => {
  const errors = await boot(page);
  await expect(page.locator('#ph')).not.toHaveAttribute('data-th', /.+/);
  await js(page, '#vO'); await js(page, '[data-act=menu]'); await js(page, '.menu [data-sec="1"]'); await js(page, '.menu [data-act=theme]');
  await expect(page.locator('.thc')).toHaveCount(10);
  await js(page, '.thc[data-th=couture]');
  await expect(page.locator('.toast')).toContainText('Couture');
  await expect(page.locator('#ph')).toHaveAttribute('data-th', 'couture');
  await js(page, '#vC');
  await expect(page.locator('#ph')).toHaveAttribute('data-th', 'couture');
  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.go,.here') as HTMLElement).backgroundColor);
  expect(bg).toBe('rgb(26, 26, 26)');
  expect(errors).toEqual([]);
});

test('TH2 · Geen cartoon in een thema: geen tekstrand, geen harde schaduw, eigen lettertype', async ({ page }) => {
  const errors = await boot(page);
  await look(page, 'strak');
  const r = await page.evaluate(() => { const h = document.querySelector('.here') as HTMLElement, c = getComputedStyle(h); const big = getComputedStyle(document.querySelector('.hbub p') as HTMLElement); return [c.boxShadow, (c as any).webkitTextStrokeWidth, c.fontFamily, big.fontFamily]; });
  expect(r[0]).toBe('none'); expect(r[1]).toBe('0px'); expect(r[2]).toContain('Archivo Narrow');
  expect(errors).toEqual([]);
});

test('TH3 · Spelletjes blijven cartoon, ook met een thema', async ({ page }) => {
  const errors = await boot(page);
  await look(page, 'rosenoir');
  await js(page, '[data-act=menu]'); await js(page, '.menu [data-act=games]'); await js(page, '[data-g=checkin]');
  const f = await page.evaluate(() => getComputedStyle(document.querySelector('.gm .gmh b') as HTMLElement).fontFamily);
  expect(f).not.toContain('Cormorant');
  expect(errors).toEqual([]);
});

test('TH4 · Elk thema toont pagina, voorkant en pop-up zonder fouten', async ({ page }) => {
  const errors = await boot(page);
  for (const th of ['strak', 'rosso', 'werf', 'couture', 'rosenoir', 'champagne', 'zen', 'wabi', 'matcha']) {
    await look(page, th);
    await js(page, '[data-pg="0"]'); await page.waitForTimeout(400);
    const h = await page.evaluate(() => (document.querySelector('.hero') as HTMLElement).getBoundingClientRect().height);
    expect(h).toBeGreaterThan(150);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/thema-${th}.png` });
  }
  await look(page, 'cartoon');
  await expect(page.locator('#ph')).not.toHaveAttribute('data-th', /.+/);
  expect(errors).toEqual([]);
});

test('TH5 · Reels en acties blijven in elke Look: zelfde slides, sticker zichtbaar, actie in de kaart', async ({ page }) => {
  const errors = await boot(page);
  const n0 = await page.locator('.sl').count();
  for (const th of ['strak', 'werf', 'couture', 'rosenoir']) {
    await look(page, th);
    await expect(page.locator('.sl')).toHaveCount(n0);
    const st = page.locator('.sl .stk').first();
    await expect(st).toBeVisible();
    expect((await st.boundingBox())!.height).toBeGreaterThan(14);
    const fill = await page.evaluate(() => getComputedStyle(document.querySelector('.sl .in svg rect') as Element).fill);
    expect(fill).not.toBe(await page.evaluate(() => getComputedStyle(document.querySelector('#ph') as Element).getPropertyValue('--t-surf2').trim()));
  }
  if (SHOTS) { await page.evaluate(() => { (document.querySelectorAll('.pg')[1] as HTMLElement).scrollTop = 520; }); await page.screenshot({ path: SHOTS + '/thema-reel.png' }); }
  await js(page, '[data-act=menu]'); await js(page, '.menu [data-sec="1"]'); await js(page, '.menu [data-act=order]');
  await expect(page.locator('.dc .pill.bad').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('TH6 · Achtergrondlagen: eigen foto wazig achteraan, doorschijnende laag erover, geen bewegende tekeningen; randen één tegelijk', async ({ page }) => {
  const errors = await boot(page);
  await look(page, 'werf');
  await expect(page.locator('#ph')).toHaveAttribute('data-bg', 'foto');
  await expect(page.locator('.bglay .bgph')).toHaveCount(1);
  await expect(page.locator('.bglay .veil')).toHaveCount(1);
  await expect(page.locator('.bglay canvas, .diorama')).toHaveCount(0);
  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.tile') as HTMLElement).backgroundColor);
  expect(bg).toMatch(/rgba|color\(/);
  await expect(page.locator('#ph')).toHaveAttribute('data-edge', 'spin');
  await expect(page.locator('.edge-on')).toHaveCount(1);
  const first = await page.evaluate(() => (document.querySelector('.edge-on') as HTMLElement).className);
  await page.waitForTimeout(5600);
  await expect(page.locator('.edge-on')).toHaveCount(1);
  const second = await page.evaluate(() => (document.querySelector('.edge-on') as HTMLElement).className);
  expect(second).not.toBe(first);
  await js(page, '#vO');
  await expect(page.locator('.bglay .veil')).toHaveCount(1);
  await js(page, '[data-act=menu]'); await js(page, '.menu [data-sec="1"]'); await js(page, '.menu [data-act=theme]');
  await expect(page.locator('.opt[data-scene]')).toHaveCount(2);
  await js(page, '.opt[data-edge=pulse]'); await expect(page.locator('#ph')).toHaveAttribute('data-edge', 'pulse');
  await js(page, '.opt[data-scene=off]'); await expect(page.locator('#ph')).not.toHaveAttribute('data-bg', /.+/);
  await js(page, '.opt[data-edge=off]'); await expect(page.locator('#ph')).not.toHaveAttribute('data-edge', /.+/);
  await look(page, 'cartoon'); await expect(page.locator('.bglay')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('TH7 · Over ons is in elke Look een introductiepagina: welkom, kerncijfers, over ons, over mij', async ({ page }) => {
  const errors = await boot(page);
  for (const th of ['cartoon', 'strak', 'werf', 'couture', 'rosenoir', 'zen', 'matcha']) {
    await look(page, th); await js(page, '[data-pg="0"]');
    const pg = page.locator('.pg').first();
    await expect(pg.locator('.intro h2')).toContainText('Welkom bij De Kroon');
    await expect(pg.locator('.facts3 > div')).toHaveCount(3);
    await expect(pg.locator('.intro [data-act=book]')).toHaveCount(1);
    await expect(pg).toContainText('Over ons');
    await expect(pg.locator('.aboutme')).toContainText('Over mij · Rita');
    await expect(pg.locator('.aboutme .amwhy')).toContainText('Mijn ouders');
  }
  await js(page, '#vO'); await js(page, '[data-act=menu]'); await js(page, '.menu [data-sec="0"]'); await js(page, '.menu [data-act=host]');
  await page.fill('#h8', 'Ik kook al dertig jaar voor de buurt.'); await js(page, '[data-act=hostSave]');
  await js(page, '#vC'); await js(page, '[data-pg="0"]');
  await expect(page.locator('.aboutme .amwhy')).toContainText('dertig jaar');
  expect(errors).toEqual([]);
});

test('TH8 · Look kiezen zit in het PRIMO-menu (klant en uitbater), de bovenbalk van de demo is leeg van Looks', async ({ page }) => {
  const errors = await boot(page);
  await expect(page.locator('#thSel')).toHaveCount(0);
  await js(page, '[data-act=menu]');
  await expect(page.locator('.menu .mlc')).toHaveCount(10);
  await expect(page.locator('.menu .mlook')).toContainText('Demo');
  await js(page, '.menu .mlc[data-mlook=rosenoir]');
  await expect(page.locator('#ph')).toHaveAttribute('data-th', 'rosenoir');
  await expect(page.locator('.menu.on')).toHaveCount(1);
  await js(page, '#vO'); await js(page, '[data-act=menu]');
  await expect(page.locator('.menu .mlook')).toContainText('Look van je zaak');
  await js(page, '.menu .mlc[data-mlook=cartoon]');
  await expect(page.locator('#ph')).not.toHaveAttribute('data-th', /.+/);
  expect(errors).toEqual([]);
});
