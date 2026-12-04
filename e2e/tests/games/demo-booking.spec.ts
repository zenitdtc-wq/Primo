import { test, expect, Page } from '@playwright/test';
import path from 'path';

// Reserveren: veel soorten (tafel, groep, quiz, huren, afspraak, sessie, aan huis, meerdere dagen, plaatsbezoek), wachtlijst, verzetten, instellingen, glans.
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
async function book(page: Page) { await js(page, '[data-act=menu]'); await js(page, '.menu [data-sec="1"]'); await js(page, '.menu [data-act=book]'); }
const firstFree = (page: Page, sel: string) => page.evaluate((s) => { const b = [...document.querySelectorAll(s)].find((x) => !(x as HTMLButtonElement).disabled && !(x as HTMLElement).dataset[Object.keys((x as HTMLElement).dataset)[0]]!.endsWith('|vol')) as HTMLElement; b.click(); return b.textContent; }, sel);

test('R1 · Tafel: 14 dagen, maandag dicht, uren per lunch en avond, vol is niet te kiezen, opmerking komt mee', async ({ page }) => {
  const errors = await boot(page); await book(page);
  await expect(page.locator('.dday')).toHaveCount(14);
  expect(await page.locator('.dday[disabled]').count()).toBeGreaterThanOrEqual(2);
  await expect(page.locator('.sgrp')).toHaveCount(2);
  await firstFree(page, '.dday'); await firstFree(page, '[data-bt]');
  await js(page, '[data-bwh=Terras]');
  await page.fill('#bname', 'Lotte'); await page.fill('#bnote', 'verjaardag');
  await js(page, '[data-act=bookGo]');
  await expect(page.locator('.okmsg')).toContainText('Gereserveerd');
  await js(page, '[data-act=mybook]');
  await expect(page.locator('.dc')).toContainText('Terras · verjaardag');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/bk-mijn.png' });
  expect(errors).toEqual([]);
});

test('R2 · Groep of feest is een aanvraag: uitbater keurt goed, klant krijgt bericht', async ({ page }) => {
  const errors = await boot(page); await book(page);
  await js(page, '[data-bkk=groep]');
  await js(page, '[data-act=bkGo]');
  await expect(page.locator('#err')).toContainText('Nog nodig');
  await firstFree(page, '.dday'); await js(page, '[data-bk="part:Avond"]'); await js(page, '[data-bkx="Zaal boven"]');
  await expect(page.locator('.stp b')).toHaveText('12');
  await js(page, '[data-act=bkGo]');
  await expect(page.locator('.okmsg')).toContainText('Aanvraag verstuurd');
  await page.evaluate(() => (document.getElementById('vO') as HTMLElement).click());
  await js(page, '[data-act=menu]'); await js(page, '.menu [data-sec="3"]'); await js(page, '.menu [data-act=agenda]');
  await js(page, '[data-bkok]');
  await expect(page.locator('.toast')).toContainText('Goedgekeurd');
  expect(errors).toEqual([]);
});

test('R3 · Alle manieren: afspraak met eerste vrije plek, sessie met wachtlijst, aan huis met postcode, meerdere dagen, plaatsbezoek', async ({ page }) => {
  const errors = await boot(page); await book(page);
  await js(page, '[data-act=bookall]');
  await expect(page.locator('.bkrow')).toHaveCount(9);
  if (SHOTS) await page.screenshot({ path: SHOTS + '/bk-alle.png' });
  // afspraak
  await js(page, '[data-bkk=afspraak]'); await js(page, '[data-bk="svc:Knippen heren"]'); await js(page, '[data-bk="staff:Lien"]');
  await js(page, '[data-act=bkFirst]'); await js(page, '[data-bk="recur:Elke 4 weken"]');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/bk-afspraak.png' });
  await js(page, '[data-act=bkGo]'); await expect(page.locator('.okmsg')).toContainText('Bevestigd');
  // sessie
  await js(page, '.dc [data-act=mybook]'); await js(page, '.dc [data-act=book]'); await js(page, '[data-act=bookall]'); await js(page, '[data-bkk=sessie]');
  await firstFree(page, '.dday'); await js(page, '.bksvc'); await js(page, '[data-act=bkGo]');
  await expect(page.locator('.okmsg')).toContainText(/Bevestigd|wachtlijst/);
  // aan huis
  await js(page, '.dc [data-act=mybook]'); await js(page, '.dc [data-act=book]'); await js(page, '[data-act=bookall]'); await js(page, '[data-bkk=aanhuis]');
  await page.fill('#bkzip', '9000'); await js(page, '[data-act=bkZip]');
  await expect(page.locator('.dc')).toContainText('buiten ons werkgebied');
  await page.fill('#bkzip', '2300'); await js(page, '[data-act=bkZip]');
  const enabled = await page.evaluate(() => [...document.querySelectorAll('.dday')].filter((x) => !(x as HTMLButtonElement).disabled).map((x) => x.textContent));
  expect(enabled.every((t) => /di|do|Vandaag|Morgen/.test(t!))).toBe(true);
  // meerdere dagen
  await js(page, '[data-act=close]'); await js(page, '[data-act=menu]'); await js(page, '.menu [data-sec="1"]'); await js(page, '.menu [data-act=mybook]'); await js(page, '.dc [data-act=book]'); await js(page, '[data-act=bookall]'); await js(page, '[data-bkk=meerdaags]');
  await firstFree(page, '.dday'); await js(page, '[data-act=bkNp]'); await js(page, '[data-act=bkGo]');
  await expect(page.locator('.dc')).toContainText('4 nacht');
  // plaatsbezoek
  await js(page, '.dc [data-act=mybook]'); await js(page, '.dc [data-act=book]'); await js(page, '[data-act=bookall]'); await js(page, '[data-bkk=offerte]');
  await page.fill('#bkdesc', 'Drie stopcontacten bijzetten'); await firstFree(page, '.dday'); await js(page, '[data-bk="part:Na 17u"]');
  await js(page, '[data-act=bkGo]'); await expect(page.locator('.okmsg')).toContainText('Aanvraag verstuurd');
  await js(page, '[data-act=mybook]');
  expect(await page.locator('.dc .row').count()).toBeGreaterThanOrEqual(4);
  expect(errors).toEqual([]);
});

test('R4 · Verzetten en annuleren vanuit Mijn reservaties; huren telt stuks', async ({ page }) => {
  const errors = await boot(page); await book(page);
  await js(page, '[data-bkk=verhuur]'); await js(page, '[data-act=bkGo]');
  await expect(page.locator('#err')).toContainText('materiaal');
  await js(page, '[data-bki="Statafel:1:8"]'); await js(page, '[data-bki="Statafel:1:8"]');
  await firstFree(page, '.dday'); await js(page, '[data-act=bkGo]');
  await expect(page.locator('.dc')).toContainText('2× Statafel');
  await js(page, '[data-act=mybook]'); await js(page, '[data-bkmove]');
  await expect(page.locator('.dday[aria-pressed=true]')).toHaveCount(0);
  await firstFree(page, '.dday'); await js(page, '[data-act=bkGo]');
  await js(page, '[data-act=mybook]'); await expect(page.locator('.dc .row')).toHaveCount(1);
  await js(page, '[data-bkdel]'); await expect(page.locator('.toast')).toContainText('Geannuleerd');
  expect(errors).toEqual([]);
});

test('R5 · Uitbater stelt reserveren in; glans willekeurig, rustig of uit', async ({ page }) => {
  const errors = await boot(page);
  await page.evaluate(() => (document.getElementById('vO') as HTMLElement).click());
  await js(page, '[data-act=menu]'); await js(page, '.menu [data-sec="3"]'); await js(page, '.menu [data-act=bookset]');
  await js(page, '[data-bks="canc:48 uur"]'); await js(page, '[data-act=bksetSave]');
  await expect(page.locator('.toast')).toContainText('Opgeslagen');
  await look(page, 'strak');
  await expect(page.locator('#ph')).toHaveAttribute('data-glare', 'random');
  const ds = await page.evaluate(() => [...document.querySelectorAll('.go,.here,.pb')].map((e) => (e as HTMLElement).style.getPropertyValue('--gd')));
  expect(new Set(ds).size).toBeGreaterThan(1);
  await js(page, '[data-act=menu]'); await js(page, '.menu [data-sec="1"]'); await js(page, '.menu [data-act=theme]');
  await js(page, '.opt[data-glare=off]');
  await expect(page.locator('#ph')).not.toHaveAttribute('data-glare', /.+/);
  await js(page, '#vC'); await book(page);
  await expect(page.locator('.dc')).toContainText('48 uur');
  expect(errors).toEqual([]);
});
