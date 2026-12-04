import { test, expect, Page, BrowserContext } from '@playwright/test';
import path from 'path';
import http from 'http';
import fs from 'fs';

// Speel samen aan tafel (§16.7.24, docs/GAMES.md §3b): twee tabbladen = twee gsm's (BroadcastChannel in de demo).
const FILE = path.resolve(__dirname, '../../demo/cafe.html');
let server: http.Server, URL = '';
test.beforeAll(async () => {
  server = http.createServer((_q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(fs.readFileSync(FILE)); });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  URL = 'http://127.0.0.1:' + (server.address() as any).port + '/';
});
test.afterAll(() => server.close());
const SHOTS = process.env.SHOTS;
const js = (p: Page, sel: string) => p.evaluate((s) => (document.querySelector(s) as HTMLElement).click(), sel);

async function phone(ctx: BrowserContext, errors: string[]) {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.route(/fonts\.g|qrcode|jsqr/, (r) => r.fulfill({ body: '', contentType: 'text/plain' }));
  await p.setViewportSize({ width: 400, height: 860 });
  await p.goto(URL); await p.waitForTimeout(300);
  if (await p.locator('#pop.on').count()) await js(p, '[data-act=popX]');
  await js(p, '[data-act=menu]'); await js(p, '.menu [data-act=games]'); await js(p, '[data-g=checkin]');
  await js(p, '[data-g=play-table]');
  await p.fill('#tbn', 'Speler' + Math.floor(Math.random() * 90 + 10));
  return p;
}
async function myTurn(p: Page) { return (await p.locator('.gm .tbturn').count()) > 0; }

test('T1 · host + speler in twee tabbladen + demo-speler: verborgen handen, beurten, einde op beide', async ({ browser }) => {
  const ctx = await browser.newContext(); const errors: string[] = [];
  const A = await phone(ctx, errors), B = await phone(ctx, errors);
  await A.fill('#tbn', 'Anna'); await js(A, '[data-g=tb-host]');
  const code = (await A.locator('.tbcode b').innerText()).trim();
  expect(code).toMatch(/^[A-Z]{4}$/);
  await B.fill('#tbn', 'Bram'); await B.fill('#tbj', code.toLowerCase()); await js(B, '[data-g=tb-join]');
  await expect(A.locator('.tbc')).toHaveCount(2);
  await expect(B.locator('.gm')).toContainText('Wachten tot Anna');
  await js(A, '[data-g=tb-bot]'); await expect(B.locator('.tbc')).toHaveCount(3);
  if (SHOTS) await A.screenshot({ path: SHOTS + '/table-lobby.png' });
  await js(A, '[data-g=tb-start]');
  await expect(B.locator('.gm .grr')).toContainText('Maagregels');
  // hidden hands: each phone shows its own 3 drinks, and they come from the host's state for that player only
  const hands = await Promise.all([A, B].map((p) => p.locator('[data-g^=tg-give-]').allInnerTexts()));
  expect(hands[0].length).toBe(3); expect(hands[1].length).toBe(3);
  // play until the game ends; only the phone whose turn it is can give
  for (let i = 0; i < 60; i++) {
    if (await A.locator('.gm .gpop').count() && await B.locator('.gm .gpop').count()) break;
    for (const p of [A, B]) {
      if (await p.locator('.gm .gpop').count()) continue;
      if (await myTurn(p)) {
        const other = p === A ? B : A;
        if (!(await other.locator('.gm .gpop').count())) expect(await other.locator('[data-g^=tg-give-]:not([disabled])').count()).toBe(0);
        if (await p.locator('[data-g=tg-skip]').count()) await js(p, '[data-g=tg-skip]'); else await js(p, '[data-g=tg-give-0]');
      }
    }
    await A.waitForTimeout(350);
  }
  if (SHOTS) { await A.screenshot({ path: SHOTS + '/table-A.png' }); await B.screenshot({ path: SHOTS + '/table-B.png' }); }
  await expect(A.locator('.gm .gpop')).toHaveCount(1, { timeout: 15000 });
  await expect(B.locator('.gm .gpop')).toHaveCount(1);
  // the host can start again; the other phone follows
  await js(A, '.gpop [data-g=popok]'); await js(A, '[data-g=tb-again]');
  await js(B, '.gpop [data-g=popok]');
  await expect(B.locator('.gm .grr')).toContainText('Maagregels');
  // host closes the table: the other phone is told
  await js(A, '[data-g=tb-leave]');
  await expect(B.locator('.gm')).toContainText('Start een tafel');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('T2 · verkeerde code geeft een duidelijke melding', async ({ browser }) => {
  const ctx = await browser.newContext(); const errors: string[] = [];
  const B = await phone(ctx, errors);
  await B.fill('#tbj', 'ZZZZ'); await js(B, '[data-g=tb-join]');
  await expect(B.locator('#tberr')).toContainText('Geen tafel gevonden', { timeout: 4000 });
  await B.fill('#tbj', 'AB'); await js(B, '[data-g=tb-join]');
  await expect(B.locator('#tberr')).toContainText('4 letters');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('T3 · Leugendetector aan tafel: 2 tabbladen + demo-speler, geheim stemmen, punten, uitslag', async ({ browser }) => {
  test.setTimeout(90000);
  const ctx = await browser.newContext(); const errors: string[] = [];
  const A = await phone(ctx, errors), B = await phone(ctx, errors);
  await js(A, '[data-g=tb-host]'); const code = (await A.locator('.tbcode b').innerText()).trim();
  await B.fill('#tbj', code); await js(B, '[data-g=tb-join]'); await expect(A.locator('.tbc')).toHaveCount(2);
  await js(A, '[data-g=tb-pick-lie]');
  await expect(A.locator('[data-g=tb-start]')).toBeDisabled();
  await js(A, '[data-g=tb-bot]'); await expect(A.locator('[data-g=tb-start]')).toBeEnabled();
  await js(A, '[data-g=tb-start]');
  for (const [p, lines] of [[A, ['Ik heb een kat', 'Ik woon in Turnhout', 'Ik ben astronaut']], [B, ['Ik speel gitaar', 'Ik ben 2 meter groot', 'Ik hou van friet']]] as const) {
    await expect(p.locator('#lz0')).toBeVisible();
    for (let i = 0; i < 3; i++) await p.fill('#lz' + i, lines[i]);
    await p.check('input[name=lzl][value="' + (p === A ? 2 : 1) + '"]'); await js(p, '[data-g=lz-send]');
  }
  // three tellers; each phone that is not the teller votes once
  for (let round = 0; round < 3; round++) {
    await expect(A.locator('.lie-h')).toContainText('vertelt', { timeout: 8000 });
    for (const p of [A, B]) { const btn = p.locator('[data-g=lv-0]:not([disabled])'); if (await btn.count()) await js(p, '[data-g=lv-0]'); }
    await expect(A.locator('[data-g=lz-next]')).toBeVisible({ timeout: 8000 });
    if (round === 0) await expect(B.locator('.gm .okmsg')).toContainText(/fopte|Niemand/);
    await js(A, '[data-g=lz-next]');
  }
  await expect(B.locator('.lie-h')).toContainText('Uitslag');
  if (process.env.SHOTS) await B.screenshot({ path: process.env.SHOTS + '/lie.png' });
  expect(errors).toEqual([]);
  await ctx.close();
});

test('T4 · naam is verplicht en staat bij iedereen', async ({ browser }) => {
  const ctx = await browser.newContext(); const errors: string[] = [];
  const A = await phone(ctx, errors);
  await A.fill('#tbn', ''); await js(A, '[data-g=tb-host]');
  await expect(A.locator('#tberr')).toContainText('Vul je naam in');
  await A.fill('#tbn', 'Anna'); await js(A, '[data-g=tb-host]');
  await expect(A.locator('.tbme')).toContainText('Anna');
  expect(errors).toEqual([]); await ctx.close();
});

test('T5 · Zelfde golflengte op twee gsm\'s: geheim kiezen, samen onthullen, einde met score', async ({ browser }) => {
  test.setTimeout(90000);
  const ctx = await browser.newContext(); const errors: string[] = [];
  const A = await phone(ctx, errors), B = await phone(ctx, errors);
  await A.fill('#tbn', 'Anna'); await js(A, '[data-g=tb-host]'); const code = (await A.locator('.tbcode b').innerText()).trim();
  await B.fill('#tbn', 'Bram'); await B.fill('#tbj', code); await js(B, '[data-g=tb-join]');
  await expect(A.locator('.tbc')).toHaveCount(2);
  await js(A, '[data-g=tb-pick-golf]'); await js(A, '[data-g=tb-start]');
  await expect(B.locator('.dhead')).toContainText('Anna'); await expect(B.locator('.dhead')).toContainText('Bram');
  for (let q = 0; q < 8; q++) {
    await expect(A.locator('.dprog')).toContainText('Vraag ' + (q + 1));
    await js(A, '[data-g=dd-ans-0]');
    await expect(A.locator('.gm .okmsg')).toContainText('Wachten op Bram');
    // B has not seen A's choice yet
    await expect(B.locator('.golfb.a')).toHaveCount(0);
    await js(B, '[data-g=dd-ans-' + (q % 2) + ']');
    await expect(A.locator('.dmatch')).toBeVisible();
    await expect(B.locator('.dmatch')).toContainText(q % 2 ? 'Tegenpolen' : 'Zelfde golflengte');
    await js(q % 2 ? B : A, '[data-g=dd-next]');
  }
  await expect(A.locator('.gm .gpop')).toContainText('50%'); await expect(B.locator('.gm .gpop')).toContainText('50%');
  if (process.env.SHOTS) await B.screenshot({ path: process.env.SHOTS + '/golf.png' });
  expect(errors).toEqual([]); await ctx.close();
});

test('T6 · Date-kaarten samen: om de beurt vragen, eigen vraag komt op de andere gsm', async ({ browser }) => {
  const ctx = await browser.newContext(); const errors: string[] = [];
  const A = await phone(ctx, errors), B = await phone(ctx, errors);
  await A.fill('#tbn', 'Anna'); await js(A, '[data-g=tb-host]'); const code = (await A.locator('.tbcode b').innerText()).trim();
  await B.fill('#tbn', 'Bram'); await B.fill('#tbj', code); await js(B, '[data-g=tb-join]');
  await expect(A.locator('.tbc')).toHaveCount(2);
  await js(A, '[data-g=tb-pick-kaart]'); await js(A, '[data-g=tb-start]');
  const asker = (await A.locator('[data-g=dd-next]').count()) ? A : B, other = asker === A ? B : A;
  await expect(other.locator('.gm .okmsg')).toContainText('stelt jou deze vraag');
  await js(asker, '[data-g=dd-next]');
  await expect(other.locator('[data-g=dd-next]')).toHaveCount(1); // turns swap
  await js(B, '.dcust summary'); await B.fill('#ddc', 'Wat is je mooiste herinnering aan deze stad?'); await js(B, '[data-g=dd-custom]');
  await expect(A.locator('.dcard')).toContainText('Wat is je mooiste herinnering aan deze stad?');
  await expect(A.locator('.dcard small')).toContainText('Bram vraagt');
  if (process.env.SHOTS) await A.screenshot({ path: process.env.SHOTS + '/dkaart.png' });
  expect(errors).toEqual([]); await ctx.close();
});
