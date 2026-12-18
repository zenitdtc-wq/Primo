import { Browser, Page } from '@playwright/test';
import path from 'path';
import { Drivers, Owner, Customer } from './driver';

/**
 * Drives demo/cafe.html. The demo is one page with a Klant/Uitbater switch and shared state,
 * so "owner" and "customer" are the same page in two views. The real app uses two browser
 * contexts (see appDriver.ts); the tests are the same.
 */
export async function demoDrivers(browser: Browser): Promise<Drivers> {
  const context = await browser.newContext({ viewport: { width: 400, height: 860 } });
  const page = await context.newPage();
  if (process.env.OFFLINE) {
    // Sandboxes without internet: serve the QR library locally and skip web fonts.
    await page.route('**/*', (r) => {
      const u = r.request().url();
      if (u.includes('qrcode-generator')) return r.fulfill({ path: require.resolve('qrcode-generator/qrcode.js'), contentType: 'application/javascript' });
      if (u.includes('jsqr')) return r.fulfill({ path: require.resolve('jsqr/dist/jsQR.js'), contentType: 'application/javascript' });
      if (u.includes('fonts.g')) return r.fulfill({ body: '', contentType: 'text/css' });
      return r.continue();
    });
  }
  await page.goto('file://' + path.resolve(__dirname, '../../demo/cafe.html'));
  await page.waitForTimeout(400);
  if (await page.locator('#pop.on').count()) await click(page, '[data-act=popX]');
  const d = new Demo(page);
  return { owner: d.owner, customer: d.customer, close: () => context.close() };
}

/** The demo calls ordering in the venue 'table' */
const DEMO_MODE = { counter: 'counter', venue: 'table', pickup: 'pickup' } as const;

async function click(p: Page, sel: string) {
  // Clicking through script avoids Playwright scrolling the sliding panels into view.
  const ok = await p.evaluate((s) => { const e = document.querySelector(s) as HTMLElement | null; if (!e) return false; e.click(); return true; }, sel);
  if (!ok) throw new Error('Not found in demo: ' + sel);
  await p.waitForTimeout(60);
}

class Demo {
  constructor(private p: Page) {}

  private async view(v: 'owner' | 'client') {
    await this.p.click(v === 'owner' ? '#vO' : '#vC');
    await this.p.waitForTimeout(80);
  }
  private async closeDetail() {
    await this.p.evaluate(() => { (document.querySelector('.dh [data-act=close]') as HTMLElement | null)?.click(); });
  }
  /** Opens a waterfall item by its data-act, in the given view */
  private async open(v: 'owner' | 'client', act: string) {
    await this.view(v);
    await this.closeDetail();
    await click(this.p, '[data-act=menu]');
    const n = await this.p.locator('.msec').count();
    for (let i = 0; i < n; i++) {
      if (await this.p.locator(`.menu [data-act=${act}]`).count()) break;
      await click(this.p, `[data-sec="${i}"]`);
    }
    await click(this.p, `.menu [data-act=${act}]`);
  }
  private text = (sel = '.dc') => this.p.locator(sel).first().innerText();
  private async rowIndex(sel: string, name: string) {
    const i = await this.p.evaluate(([s, n]) => [...document.querySelectorAll(s)].findIndex((b) => (b.closest('.row') as HTMLElement)?.innerText.includes(n)), [sel, name]);
    if (i < 0) throw new Error(`No row with "${name}" for ${sel}`);
    return i;
  }
  private async clickInRow(sel: string, name: string) {
    const i = await this.rowIndex(sel, name);
    await this.p.evaluate(([s, k]) => (document.querySelectorAll(s)[k as number] as HTMLElement).click(), [sel, i] as const);
    await this.p.waitForTimeout(60);
    return i;
  }

  owner: Owner = {
    saveSpotlight: async ({ name, time, links }) => {
      await this.open('owner', 'spot');
      await this.p.fill('#sp1', name);
      if (time) await this.p.fill('#sp2', time);
      if (links) await this.p.fill('#af4', links.join('\n'));
      await click(this.p, '[data-act=spotSave]');
    },
    endSpotlight: async () => { await this.open('owner', 'spot'); await click(this.p, '[data-act=spotOff]'); },
    setReelKind: async (kind, on) => {
      await this.open('owner', 'reel');
      const cur = await this.p.getAttribute(`[data-rk=${kind}]`, 'aria-pressed');
      if ((cur === 'true') !== on) await click(this.p, `[data-rk=${kind}]`);
    },
    startPromo: async ({ product, kind, pct, price, regularPrice }) => {
      await this.open('owner', 'promos');
      await this.p.fill('#pr1', product);
      await click(this.p, `[data-pk=${kind}]`);
      if (pct != null) await this.p.fill('#pr2', String(pct));
      if (price != null) await this.p.fill('#pr4', String(price));
      await click(this.p, '[data-act=promoSave]');
      if (await this.p.locator('#npp').count()) {
        await this.p.fill('#npp', String(regularPrice ?? 5));
        if (price != null && (await this.p.locator('#pr4').count())) await this.p.fill('#pr4', String(price));
        await click(this.p, '[data-act=promoSave]');
      }
    },
    editPromo: async (product, { kind, pct, price }) => {
      await this.open('owner', 'promos');
      await this.clickInRow('[data-pedit]', product);
      await click(this.p, `[data-pk=${kind}]`);
      if (pct != null) await this.p.fill('#pr2', String(pct));
      if (price != null) await this.p.fill('#pr4', String(price));
      await click(this.p, '[data-act=promoSave]');
    },
    stopPromo: async (product) => {
      await this.open('owner', 'promos');
      const i = await this.clickInRow('[data-pstop]', product);
      await click(this.p, `[data-pstopgo="${i}"]`);
    },
    addProduct: async (name, price) => {
      await this.open('owner', 'kaart');
      await this.p.fill('#kn', name); await this.p.fill('#kp', String(price));
      await click(this.p, '[data-act=kaartAdd]');
    },
    setPrice: async (name, price) => {
      await this.open('owner', 'kaart');
      const i = await this.rowIndex('[data-mp]', name);
      const input = this.p.locator('[data-mp]').nth(i);
      await input.fill(String(price)); await input.dispatchEvent('change');
    },
    removeProduct: async (name) => { await this.open('owner', 'kaart'); await this.clickInRow('[data-mrm]', name); },
    sendLive: async ({ text, minutes }) => {
      await this.open('owner', 'live');
      await this.p.fill('#lv1', text);
      if (minutes) await click(this.p, `[data-ld="${minutes}"]`);
      await click(this.p, '[data-act=liveGo]');
    },
    editLive: async (text) => {
      await this.open('owner', 'live');
      await click(this.p, '[data-ledit]');
      await this.p.fill('#lv1', text);
      await click(this.p, '[data-act=liveGo]');
    },
    stopLive: async () => {
      await this.open('owner', 'live');
      const i = await this.p.getAttribute('[data-lstop]', 'data-lstop');
      await click(this.p, '[data-lstop]'); await click(this.p, `[data-lstopgo="${i}"]`);
    },
    addPortal: async ({ title, text }) => {
      await this.open('owner', 'portals');
      await this.p.fill('#po1', title); await this.p.fill('#po2', text);
      await click(this.p, '[data-act=portalSave]');
    },
    removePortal: async (title) => { await this.open('owner', 'portals'); await this.clickInRow('[data-pdel]', title); },
    setCrowd: async (level) => {
      await this.view('owner'); await this.closeDetail();
      for (let k = 0; k < 4; k++) {
        const now = Number(await this.p.getAttribute('#gctl', 'aria-valuenow'));
        if (now === level) return;
        await this.p.focus('#gctl');
        await this.p.keyboard.press(now < level ? 'ArrowRight' : 'ArrowLeft');
        await this.p.waitForTimeout(60);
      }
    },
    setPopupTexts: async ({ title, sticker, button }) => {
      await this.open('owner', 'popups');
      await this.p.fill('#pt1', title); await this.p.fill('#pt2', sticker); await this.p.fill('#pt3', button);
      await click(this.p, '[data-act=popSave]');
    },
    createInvite: async ({ name, gift }) => {
      await this.open('owner', 'invite');
      await this.p.fill('#iv1', name);
      if (gift) await click(this.p, `[data-igift="${gift}"]`);
      await click(this.p, '[data-act=invSave]');
    },
    stopInvite: async (name) => { await this.open('owner', 'invite'); await this.clickInRow('[data-istop]', name); },
    inviteJoinedCount: async (name) => {
      await this.open('owner', 'invite');
      const i = await this.rowIndex('[data-iwa],[data-ires]', name);
      const t = await this.p.locator('[data-iwa],[data-ires]').nth(i).locator('xpath=ancestor::div[contains(@class,"row")]').innerText();
      return Number((t.match(/(\d+) klant geworden/) || [])[1] ?? -1);
    },
    // W64: the demo has no server fan-out to a follower inbox; the wire test is fixme on the demo.
    publishPost: async () => {
      throw new Error('publishPost: server fan-out is not in the demo');
    },
    addGig: async ({ name, date, time }) => {
      await this.open('owner', 'agenda');
      await this.p.fill('#ga1', name); await this.p.fill('#ga2', date); await this.p.fill('#ga3', time);
      await click(this.p, '[data-act=gigAdd]');
    },
    moveGig: async (name, { time }) => {
      await this.open('owner', 'agenda');
      await this.clickInRow('[data-gedit]', name);
      await this.p.fill('#ga3', time);
      await click(this.p, '[data-act=gigAdd]');
    },
    cancelGig: async (name, reason = '') => {
      await this.open('owner', 'agenda');
      const i = await this.clickInRow('[data-gcancel]', name);
      if (reason) await this.p.fill(`#gr-${i}`, reason);
      await click(this.p, `[data-gcgo="${i}"]`);
    },
    uncancelGig: async (name) => { await this.open('owner', 'agenda'); await this.clickInRow('[data-gundo]', name); },
    deleteGig: async (name) => {
      await this.open('owner', 'agenda');
      if (await this.p.evaluate((n) => [...document.querySelectorAll('[data-gcancel]')].some((b) => (b.closest('.row') as HTMLElement).innerText.includes(n)), name)) {
        await this.owner.cancelGig(name);
      }
      await this.clickInRow('[data-gdelg]', name);
    },
    agendaText: async () => { await this.open('owner', 'agenda'); return this.text(); },
    bookingsText: async () => { await this.open('owner', 'agenda'); return this.text(); },
    ordersText: async () => { await this.view('owner'); await this.closeDetail(); await click(this.p, '.tile[data-act=orders]'); return this.text(); },
    nowInsideText: async () => { await this.open('owner', 'zaakqr'); return this.text(); },
    chatsText: async () => { await this.view('owner'); await this.closeDetail(); await click(this.p, '.tile[data-act=ochat]'); return this.text(); },
    inboxText: async () => { await this.view('owner'); await this.closeDetail(); await click(this.p, '[data-act=inbox]'); return this.text(); },
    saveStory: async (text) => { await this.open('owner', 'aboutEd'); await this.p.fill('#st1', text); await click(this.p, '[data-act=storySave]'); },
    saveContact: async ({ phone }) => { await this.open('owner', 'practical'); await this.p.fill('#pa2', phone); await click(this.p, '[data-act=pracSave]'); },
    toggleFeature: async (name) => { await this.open('owner', 'features'); await click(this.p, `[data-feat="${name}"]`); },
    setScheme: async (name) => { await this.open('owner', 'skin'); await click(this.p, `[data-sch=${name}]`); },
    setOrdering: async ({ preorder, tableNumbers, sessionHours }) => {
      if (preorder != null) { await this.open('owner', 'settings'); await click(this.p, `[data-po="${preorder ? 1 : 0}"]`); }
      if (tableNumbers != null || sessionHours != null) {
        await this.open('owner', 'zaakqr');
        if (tableNumbers != null) await click(this.p, `[data-tn="${tableNumbers ? 1 : 0}"]`);
        if (sessionHours != null) await click(this.p, `[data-sh="${sessionHours}"]`);
      }
    },
    setChatMode: async (mode) => { await this.open('owner', 'settings'); await click(this.p, `[data-cm=${mode}]`); },
    setBookingCancelHours: async (hours) => {
      await this.open('owner', 'bookset');
      await click(this.p, `[data-bks="canc:${hours} uur"]`);
      await click(this.p, '[data-act=bksetSave]');
    },
    approveBooking: async (_name) => {
      await this.open('owner', 'agenda');
      await click(this.p, '[data-bkok]');
    },
    acceptPickupOrder: async () => { throw new Error('Pickup order queue not in demo'); },
    saveShopDelivery: async () => { throw new Error('Shop delivery settings run against the real app (TARGET=app)'); },
    markShopHoldReady: async () => { throw new Error('Shop holds run against the real app (TARGET=app)'); },
    shopHoldsText: async () => { throw new Error('Shop holds run against the real app (TARGET=app)'); },
    scanCode: async (code) => {
      await this.view('owner'); await this.closeDetail();
      await click(this.p, '.here[data-act=scan]');
      await this.p.fill('#sc1', code); await click(this.p, '[data-act=scanSubmit]');
    },
    acceptTicket: async () => { await click(this.p, '[data-act=tAccept]'); },
    refuseTicket: async () => { await click(this.p, '[data-act=tRefuse]'); },
    markReady: async (code) => { await this.owner.ordersText(); await this.clickInRow('[data-ready]', code); },
    markNotFound: async (code) => { await this.owner.ordersText(); await this.clickInRow('[data-nf]', code); },
    scanMemberAndGiveStamp: async (code) => { await this.owner.scanCode(code); await click(this.p, '[data-act=mStamp]'); },
  };

  customer: Customer = {
    nowText: async () => {
      await this.view('client'); await this.closeDetail();
      await click(this.p, '[data-pg="1"]'); await this.p.waitForTimeout(350);
      return (await this.p.locator('.vn').innerText()) + '\n' + (await this.p.locator('.pg').nth(1).innerText());
    },
    aboutText: async () => {
      await this.view('client'); await this.closeDetail();
      await click(this.p, '[data-pg="0"]'); await this.p.waitForTimeout(350);
      return this.p.locator('.pg').nth(0).innerText();
    },
    portalTexts: async () => {
      await this.customer.nowText();
      const nav = await this.p.locator('.pt .nav').innerText();
      const n = Number((nav.match(/\/(\d+)/) || [])[1] ?? 1);
      const out: string[] = [];
      for (let k = 0; k < n; k++) { out.push(await this.p.locator('.pt').innerText()); await click(this.p, '[data-act=pnext]'); }
      return out;
    },
    reelTitles: async () => { await this.customer.nowText(); return this.p.locator('.rl .sl .t').allInnerTexts(); },
    popupText: async () => {
      await this.view('client'); await this.closeDetail();
      await click(this.p, '[data-pg="1"]'); await this.p.waitForTimeout(400);
      return (await this.p.locator('#pop.on').count()) ? this.p.locator('#pop.on').innerText() : null;
    },
    declinePopup: async () => { await click(this.p, '[data-act=popX]'); },
    orderScreenText: async (mode) => { await this.open('client', 'order'); if (mode) await click(this.p, `[data-mode=${DEMO_MODE[mode]}]`); return this.text(); },
    order: async ({ items, mode = 'counter', where }) => {
      await this.open('client', 'order');
      await click(this.p, `[data-mode=${DEMO_MODE[mode]}]`);
      for (const [name, q] of Object.entries(items)) for (let k = 0; k < q; k++) await click(this.p, `[data-op="${name}"]`);
      if (where && (await this.p.locator('#wz').count())) await this.p.fill('#wz', where);
      await click(this.p, '[data-act=orderGo]');
      return (await this.p.locator('.dc h4').first().innerText()).trim();
    },
    orderStatusText: async () => { await this.open('client', 'code'); return this.text(); },
    eventsText: async () => { await this.open('client', 'events'); return this.text(); },
    artistText: async (name) => { await this.open('client', 'events'); await click(this.p, `[data-artist="${name}"]`); return this.text(); },
    rsvp: async (gigName) => { await this.open('client', 'events'); await this.clickInRow('[data-go]', gigName); },
    book: async ({ name, persons = 2 }) => {
      await this.open('client', 'book');
      while (Number(await this.p.locator('#bn').innerText()) < persons) await click(this.p, '[data-act=np]');
      await this.p.fill('#bname', name); await click(this.p, '[data-act=bookGo]');
    },
    bookGroup: async ({ name }) => {
      await this.open('client', 'book');
      await click(this.p, '[data-bkk=groep]');
      const firstOpen = await this.p.evaluate(() => {
        const b = [...document.querySelectorAll('.dday')].find((x) => !(x as HTMLButtonElement).disabled) as HTMLElement | undefined;
        b?.click();
        return Boolean(b);
      });
      if (firstOpen) {
        await click(this.p, '[data-bk="part:Avond"]');
        await click(this.p, '[data-bkx="Zaal boven"]');
      }
      if (await this.p.locator('#bname').count()) await this.p.fill('#bname', name);
      await click(this.p, '[data-act=bkGo]');
    },
    bookingScreenText: async () => { await this.open('client', 'book'); return this.text(); },
    myBookingsText: async () => { await this.open('client', 'mybook'); return this.text(); },
    cancelMyBooking: async () => { throw new Error('Customer booking cancel wire runs against the real app (TARGET=app)'); },
    orderPickup: async () => { throw new Error('Pickup order with age check not in demo'); },
    shopCatalogText: async () => { throw new Error('Shop catalog runs against the real app (TARGET=app)'); },
    requestShopHold: async () => { throw new Error('Shop holds run against the real app (TARGET=app)'); },
    shopHoldsText: async () => { throw new Error('Shop holds run against the real app (TARGET=app)'); },
    orderShopPickup: async () => { throw new Error('Shop orders run against the real app (TARGET=app)'); },
    checkIn: async () => { await this.view('client'); await this.closeDetail(); await click(this.p, '.here[data-act=checkin]'); await click(this.p, '[data-act=scanGo]'); },
    stillHere: async () => {
      if (await this.p.locator('.pop.on [data-act=stillHere]').count()) return click(this.p, '.pop.on [data-act=stillHere]');
      await this.view('client'); await this.closeDetail(); await click(this.p, '.here[data-act=checkin]'); await click(this.p, '.dc [data-act=stillHere]');
    },
    leave: async () => { await this.view('client'); await this.closeDetail(); await click(this.p, '.here[data-act=checkin]'); await click(this.p, '[data-act=leaveVenue]'); },
    expireSession: async () => { await this.view('client'); await this.closeDetail(); await click(this.p, '.here[data-act=checkin]'); await click(this.p, '[data-act=ffwd]'); },
    stillHerePromptVisible: async () => (await this.p.locator('.pop.on [data-act=stillHere]').count()) > 0,
    chat: async (text) => { await this.open('client', 'chat'); await this.p.fill('#ci', text); await click(this.p, '[data-act=chatGo]'); },
    inviteLandingText: async () => { await this.open('owner', 'invite'); await click(this.p, '[data-act=inviteLanding]'); return this.text(); },
    joinViaLatestInvite: async ({ name, email }) => {
      await this.open('owner', 'invite'); await click(this.p, '[data-act=inviteLanding]');
      await this.p.fill('#il1', name); await this.p.fill('#il2', email); await click(this.p, '[data-act=invJoin]');
    },
    addVenueByCode: async (code) => {
      await this.open('client', 'myvenues'); await click(this.p, '[data-act=scanVenue]');
      await this.p.fill('#sc1', code); await click(this.p, '[data-act=scanSubmit]');
      if (await this.p.locator('[data-addv]').count()) await click(this.p, '[data-addv]');
    },
    myVenuesText: async () => { await this.open('client', 'myvenues'); return this.text(); },
    removeVenue: async (name) => {
      await this.open('client', 'myvenues');
      const sl = await this.p.evaluate((n) => [...document.querySelectorAll('[data-rmv]')].find((b) => (b.closest('.row') as HTMLElement).innerText.includes(n))?.getAttribute('data-rmv'), name);
      if (!sl) throw new Error('Venue not in Mijn zaken: ' + name);
      await click(this.p, `[data-rmv="${sl}"]`); await click(this.p, `[data-rmgo="${sl}"]`);
    },
    stampsText: async () => { await this.open('client', 'stamps'); return this.text(); },
    inboxText: async () => { await this.view('client'); await this.closeDetail(); await click(this.p, '[data-act=inbox]'); return this.text(); },
    headerBackground: async () => { await this.view('client'); return this.p.evaluate(() => getComputedStyle(document.querySelector('.hdr')!).backgroundColor); },
    chatAvailableText: async () => { await this.open('client', 'chat'); return this.text(); },
  };
}
