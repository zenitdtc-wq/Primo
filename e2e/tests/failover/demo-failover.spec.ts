import { test, expect, Page } from '@playwright/test';
import path from 'path';

/**
 * Failover tests on the café demo: what still works when a part around the app fails?
 * Each test breaks one thing (network library, fonts, camera, clipboard, pop-ups,
 * vibration, share sheet, sound, a bad photo) and checks that the core flow still works
 * and the person gets a clear message instead of a dead button or a script error.
 */
const DEMO = 'file://' + path.resolve(__dirname, '../../demo/cafe.html');
type Break = { qr?: boolean; fonts?: boolean; jsqr?: boolean };

async function open(page: Page, br: Break = {}, init?: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  if (init) await page.addInitScript(init);
  await page.route('**/*', (r) => {
    const u = r.request().url();
    if (u.includes('qrcode-generator')) return br.qr ? r.abort() : r.fulfill({ path: require.resolve('qrcode-generator/qrcode.js') });
    if (u.includes('jsqr')) return br.jsqr ? r.abort() : r.fulfill({ path: require.resolve('jsqr/dist/jsQR.js') });
    if (u.includes('fonts.g')) return br.fonts ? r.abort() : r.fulfill({ body: '', contentType: 'text/css' });
    return r.continue();
  });
  await page.setViewportSize({ width: 400, height: 860 });
  await page.goto(DEMO);
  await page.waitForTimeout(400);
  if (await page.locator('#pop.on').count()) await js(page, '[data-act=popX]');
  return errors;
}
const js = (p: Page, sel: string) => p.evaluate((s) => (document.querySelector(s) as HTMLElement).click(), sel);
async function menu(p: Page, view: 'vC' | 'vO', act: string) {
  await p.click('#' + view); await p.waitForTimeout(60);
  await p.evaluate(() => (document.querySelector('.dh [data-act=close]') as HTMLElement | null)?.click());
  await js(p, '[data-act=menu]');
  const n = await p.locator('.msec').count();
  for (let i = 0; i < n && !(await p.locator(`.menu [data-act=${act}]`).count()); i++) await js(p, `[data-sec="${i}"]`);
  await js(p, `.menu [data-act=${act}]`);
}
const toast = (p: Page) => p.locator('.toast.on').innerText();

test('F1 · QR-bibliotheek valt weg: bestelcode werkt nog met de 4 cijfers', async ({ page }) => {
  const errors = await open(page, { qr: true });
  await menu(page, 'vC', 'order');
  await js(page, '[data-op=Cappuccino]'); await js(page, '[data-act=orderGo]');
  const code = (await page.locator('.dc h4').first().innerText()).trim();
  expect(code).toMatch(/^\d{4}$/);
  await expect(page.locator('.dc')).toContainText(/zonder internet/i);
  await page.click('#vO'); await js(page, '.here[data-act=scan]');
  await page.fill('#sc1', code); await js(page, '[data-act=scanSubmit]'); await js(page, '[data-act=tAccept]');
  await menu(page, 'vC', 'code');
  await expect(page.locator('.dc')).toContainText('In de maak');
  expect(errors).toEqual([]);
});

test('F2 · Lettertypes laden niet: alles blijft leesbaar en klikbaar', async ({ page }) => {
  const errors = await open(page, { fonts: true });
  await menu(page, 'vC', 'events');
  await expect(page.locator('.dc')).toContainText('DJ Ruben');
  expect(errors).toEqual([]);
});

test('F3 · Camera geweigerd: scannen kan met de getypte code', async ({ page }) => {
  const errors = await open(page, {}, `navigator.mediaDevices && (navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied','NotAllowedError')));`);
  await page.click('#vC'); await js(page, '.here[data-act=checkin]'); await js(page, '.dc [data-act=scan]');
  await expect(page.locator('#camM')).toContainText(/camera/i);
  await page.fill('#sc1', 'PR 7K4Q 2M'); await js(page, '[data-act=scanSubmit]');
  await js(page, '[data-act=scanGo]');
  await expect(page.locator('.vn small')).toContainText('Je bent er');
  expect(errors).toEqual([]);
});

test('F4 · Scanner-bibliotheek valt weg: duidelijke boodschap, typen werkt', async ({ page, browser }) => {
  const errors = await open(page, { jsqr: true }, `
    delete window.BarcodeDetector;
    navigator.mediaDevices.getUserMedia = async () => { const c = document.createElement('canvas'); c.width = 64; c.height = 64; return c.captureStream(5); };`);
  await page.click('#vC'); await js(page, '.here[data-act=checkin]'); await js(page, '.dc [data-act=scan]');
  await expect(page.locator('#camM')).toContainText(/kon niet laden|tik de code/i, { timeout: 5000 });
  expect(errors).toEqual([]);
});

test('F5 · Klembord geweigerd: link blijft zichtbaar', async ({ page }) => {
  const errors = await open(page, {}, `Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) } });`);
  await menu(page, 'vC', 'share'); await js(page, '[data-act=copy]');
  await expect(page.locator('.toast.on')).toContainText(/primoapp\.org|lukte niet/i);
  expect(errors).toEqual([]);
});

test('F6 · Nieuw venster geblokkeerd (WhatsApp, links): melding met uitweg', async ({ page }) => {
  const errors = await open(page, {}, `window.open = () => null;`);
  await menu(page, 'vO', 'invite'); await js(page, '[data-iwa="0"]');
  expect(await toast(page)).toMatch(/kopieer/i);
  expect(errors).toEqual([]);
});

test('F7 · Geen trillen, geen deelmenu, geen geluid (zoals iPhone of oude toestellen): geen fouten', async ({ page }) => {
  const errors = await open(page, {}, `delete Navigator.prototype.vibrate; delete Navigator.prototype.share; window.AudioContext = undefined; window.webkitAudioContext = undefined;`);
  await menu(page, 'vO', 'sounds'); await js(page, '[data-snd=pop]');
  await menu(page, 'vO', 'invite'); await js(page, '[data-ishare="0"]');
  expect(await toast(page)).toMatch(/kopieer/i);
  await page.click('#vC'); await js(page, '.here[data-act=checkin]'); await js(page, '[data-act=scanGo]'); await js(page, '[data-act=ffwd]');
  await expect(page.locator('.pop.on [data-act=stillHere]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('F8 · Kapotte foto: duidelijke melding, de rest blijft staan', async ({ page }) => {
  const errors = await open(page);
  await menu(page, 'vO', 'gallery');
  await page.setInputFiles('#galIn', { name: 'kapot.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('geen foto') });
  await expect(page.locator('.toast.on')).toContainText(/niet gelezen/i);
  expect(errors).toEqual([]);
});

test('F9 · Herladen tijdens gebruik: wat blijft er over? (demo heeft geen server)', async ({ page }) => {
  await open(page);
  await menu(page, 'vC', 'order'); await js(page, '[data-op=Cappuccino]'); await js(page, '[data-act=orderGo]');
  await page.reload(); await page.waitForTimeout(400);
  if (await page.locator('#pop.on').count()) await js(page, '[data-act=popX]');
  await menu(page, 'vC', 'code');
  // Expected in the DEMO: everything is gone after a reload (state lives in memory).
  // In the APP this must survive (server state, WIRING.md rule 3): see docs/REDUNDANCY_REPORT.md.
  await expect(page.locator('.dc')).toContainText(/nog geen bestelling/i);
});
