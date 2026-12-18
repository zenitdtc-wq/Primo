import { test, expect, wire, within, TARGET } from '../support/fixture';

// Uitbater → klant. Each test: the owner changes one thing, the customer must see it in time.

test.describe('Uitbater → klant', () => {
  test(wire('W01').title, async ({ owner, customer }) => {
    const { ms } = wire('W01');
    await owner.saveSpotlight({ name: 'DJ Nora', time: '21:00' });
    await within(ms, async () => (await customer.popupText())?.toLowerCase().includes('dj nora') ?? false, 'pop-up shows DJ Nora');
    await customer.declinePopup();
    await within(ms, async () => /dj nora/i.test(await customer.nowText()), 'reel or tile shows DJ Nora');
    await within(ms, async () => (await customer.portalTexts()).some((p) => /dj nora/i.test(p)), 'portal shows DJ Nora');
  });

  test(wire('W02').title, async ({ owner, customer }) => {
    const { ms } = wire('W02');
    await owner.endSpotlight();
    await within(ms, async () => !(await customer.reelTitles()).some((t) => /vanavond/i.test(t)), 'reel has no "Vanavond" slide');
    await within(ms, async () => (await customer.popupText()) === null, 'no spotlight pop-up');
    await within(ms, async () => !(await customer.portalTexts()).some((p) => /dj ruben/i.test(p)), 'no spotlight portal item');
  });

  test(wire('W03').title, async ({ owner, customer }) => {
    const { ms } = wire('W03');
    await owner.saveSpotlight({ name: 'DJ Ruben', links: ['https://www.youtube.com/watch?v=test123'] });
    await within(ms, async () => (await customer.artistText('DJ Ruben')).includes('YouTube'), 'artist page lists the YouTube link');
  });

  test(wire('W04').title, async ({ owner, customer }) => {
    const { ms } = wire('W04');
    await owner.setReelKind('promo', false);
    await within(ms, async () => !(await customer.reelTitles()).some((t) => /herfstbier/i.test(t)), 'promo slide gone from the reel');
    await owner.setReelKind('promo', true);
    await within(ms, async () => (await customer.reelTitles()).some((t) => /herfstbier/i.test(t)), 'promo slide back');
  });

  test(wire('W05').title, async ({ owner, customer }) => {
    const { ms } = wire('W05');
    await owner.startPromo({ product: 'Cappuccino', kind: 'pct', pct: 20 });
    await within(ms, async () => (await customer.orderScreenText()).includes('-20%'), 'sticker -20% on Cappuccino');
  });

  test(wire('W05').title + ' (nieuw product getypt)', async ({ owner, customer }) => {
    const { ms } = wire('W05');
    await owner.startPromo({ product: 'Winterbier', kind: 'price', price: 3.5, regularPrice: 4.8 });
    await within(ms, async () => /Winterbier[\s\S]*3,50/.test(await customer.orderScreenText()), 'Winterbier on the menu at its introductory price');
  });

  test(wire('W06').title, async ({ owner, customer }) => {
    const { ms } = wire('W06');
    await owner.editPromo('Herfstbier', { kind: 'pct', pct: 10 });
    await within(ms, async () => { const t = await customer.orderScreenText(); return t.includes('-10%') && !t.includes('2+1 GRATIS'); }, 'Herfstbier shows -10% instead of 2+1');
  });

  test(wire('W07').title, async ({ owner, customer }) => {
    const { ms } = wire('W07');
    await owner.stopPromo('Herfstbier');
    await within(ms, async () => !(await customer.orderScreenText()).includes('2+1'), 'no 2+1 sticker anywhere in Bestellen');
    await within(ms, async () => !(await customer.reelTitles()).some((t) => /herfstbier/i.test(t)), 'promo slide gone');
  });

  test(wire('W08').title, async ({ owner, customer }) => {
    const { ms } = wire('W08');
    await owner.addProduct('Warme chocomelk', 3.8);
    await owner.setPrice('Cappuccino', 3.5);
    await owner.removeProduct('Croque monsieur');
    await within(ms, async () => {
      const t = await customer.orderScreenText();
      return t.includes('Warme chocomelk') && /Cappuccino[\s\S]*3,50/.test(t) && !t.includes('Croque monsieur');
    }, 'menu shows the added, re-priced and removed products');
  });

  test(wire('W09').title, async ({ owner, customer }) => {
    const { ms } = wire('W09');
    await owner.sendLive({ text: 'Verse soep van de dag', minutes: 60 });
    await within(ms, async () => (await customer.portalTexts()).some((p) => /verse soep/i.test(p)), 'live moment in the portal');
    await within(ms, async () => /verse soep/i.test(await customer.inboxText()), 'live moment in the inbox');
  });

  test(wire('W10').title, async ({ owner, customer }) => {
    const { ms } = wire('W10');
    await owner.sendLive({ text: 'Verse soep van de dag' });
    await owner.editLive('Nog 5 kommen soep');
    await within(ms, async () => (await customer.portalTexts()).some((p) => /nog 5 kommen/i.test(p)), 'portal shows the edited text');
    const inbox = await customer.inboxText();
    expect((inbox.match(/Live:/g) || []).length, 'editing must not send a second notification').toBe(1);
  });

  test(wire('W11').title, async ({ owner, customer }) => {
    const { ms } = wire('W11');
    await owner.sendLive({ text: 'Terras is open' });
    await owner.stopLive();
    await within(ms, async () => !(await customer.portalTexts()).some((p) => /terras is open/i.test(p)), 'live moment gone from the portal');
  });

  test(wire('W12').title, async ({ owner, customer }) => {
    const { ms } = wire('W12');
    await owner.addPortal({ title: 'Quiz vrijdag', text: 'Schrijf je ploeg in aan de toog.' });
    await within(ms, async () => (await customer.portalTexts()).some((p) => /quiz vrijdag/i.test(p)), 'portal message shown');
    await owner.removePortal('Quiz vrijdag');
    await within(ms, async () => !(await customer.portalTexts()).some((p) => /quiz vrijdag/i.test(p)), 'portal message gone');
  });

  test(wire('W13').title, async ({ owner, customer }) => {
    const { ms } = wire('W13');
    await owner.addGig({ name: 'Lisa Jazz Trio', date: '2027-01-10', time: '21:00' });
    await within(ms, async () => (await customer.eventsText()).includes('Lisa Jazz Trio'), 'gig in the customer agenda');
    await within(ms, async () => /nieuw optreden/i.test(await customer.inboxText()), 'new-event notification');
  });

  test(wire('W14').title, async ({ owner, customer }) => {
    const { ms } = wire('W14');
    await customer.rsvp('The Kempen Blues Band');
    await owner.moveGig('The Kempen Blues Band', { time: '21:30' });
    await within(ms, async () => (await customer.eventsText()).includes('21u30'), 'new time in the agenda');
    await within(ms, async () => /gewijzigd/i.test(await customer.inboxText()), 'message to people who said Ik kom');
  });

  test(wire('W15').title, async ({ owner, customer }) => {
    const { ms } = wire('W15');
    await owner.cancelGig('The Kempen Blues Band', 'Zanger ziek');
    await within(ms, async () => { const t = await customer.eventsText(); return t.includes('Afgelast') && t.includes('Zanger ziek'); }, 'struck through with reason');
    await owner.uncancelGig('The Kempen Blues Band');
    await within(ms, async () => !(await customer.eventsText()).includes('Afgelast'), 'back on after Toch doorgaan');
  });

  test(wire('W16').title, async ({ owner, customer }) => {
    const { ms } = wire('W16');
    await owner.addGig({ name: 'Open mic', date: '2027-02-05', time: '20:00' });
    await owner.deleteGig('Open mic');
    await within(ms, async () => !(await customer.eventsText()).includes('Open mic'), 'gig gone from the agenda');
  });

  test(wire('W17').title, async ({ owner, customer }) => {
    const { ms } = wire('W17');
    await owner.setCrowd(3);
    await within(ms, async () => (await customer.nowText()).includes('Vol'), 'gauge shows Vol');
  });

  test(wire('W18').title, async ({ owner, customer }) => {
    const { ms } = wire('W18');
    await owner.saveStory('Sinds 1987 de huiskamer van de Grote Markt. Nu ook met warme wafels.');
    await owner.toggleFeature('Wifi');
    await within(ms, async () => { const t = await customer.aboutText(); return t.includes('warme wafels') && t.includes('Wifi'); }, 'story and feature on Over ons');
  });

  test(wire('W19').title, async ({ owner, customer }) => {
    const { ms } = wire('W19');
    await owner.saveContact({ phone: '014 99 99 99' });
    await within(ms, async () => (await customer.aboutText()).includes('014 99 99 99'), 'phone on Over ons');
  });

  test(wire('W20').title, async ({ owner, customer }) => {
    const { ms } = wire('W20');
    await owner.setScheme('lagune');
    await within(ms, async () => (await customer.headerBackground()) === 'rgb(0, 166, 166)', 'customer header in Lagune');
  });

  test(wire('W21').title, async ({ owner, customer }) => {
    const { ms } = wire('W21');
    // A new act, so the customer has not said no to it yet (X on a pop-up is a "no" for that act, W46)
    await owner.saveSpotlight({ name: 'DJ Nora' });
    await owner.setPopupTexts({ title: 'Vanavond feest!', sticker: 'Gratis inkom', button: 'Ik ben erbij' });
    await within(ms, async () => (await customer.popupText())?.toLowerCase().includes('ik ben erbij') ?? false, 'pop-up with the new texts');
  });

  test(wire('W22').title, async ({ owner, customer }) => {
    const { ms } = wire('W22');
    await owner.setOrdering({ preorder: true });
    await within(ms, async () => (await customer.orderScreenText()).includes('Vooraf, afhalen'), 'pre-order mode offered');
    await owner.setOrdering({ preorder: false });
    await within(ms, async () => !(await customer.orderScreenText()).includes('Vooraf, afhalen'), 'pre-order mode gone');
  });

  test(wire('W23').title, async ({ owner, customer }) => {
    const { ms } = wire('W23');
    await owner.setChatMode('off');
    await within(ms, async () => /geen chat/i.test(await customer.chatAvailableText()), 'chat switched off for the customer');
  });

  test(wire('W24').title, async ({ owner, customer }) => {
    const { ms } = wire('W24');
    await owner.createInvite({ name: 'Voetbalploeg', gift: 'Gratis wafel bij je eerste bezoek' });
    await within(ms, async () => /wafel/i.test(await customer.inviteLandingText()), 'invite page shows the gift');
    await owner.stopInvite('Voetbalploeg');
    await within(ms, async () => /afgelopen/i.test(await customer.inviteLandingText()), 'stopped invite says it has ended');
  });

  test(wire('W25').title, async ({ owner, customer }) => {
    const { ms } = wire('W25');
    await owner.setBookingCancelHours(48);
    await within(ms, async () => /48\s*uur/i.test(await customer.bookingScreenText()), 'customer sees 48h cancellation window');
  });

  test(wire('W26').title, async ({ owner, customer }) => {
    test.fixme(TARGET === 'demo' || !process.env.PRIMO_SHOP_VENUE, 'Phase 06 shop catalog wire runs against a seeded shop venue (TARGET=app + PRIMO_SHOP_VENUE)');
    const { ms } = wire('W26');
    await owner.addProduct('Kastanjehoning 450g', 9.5);
    await within(ms, async () => (await customer.shopCatalogText()).includes('Kastanjehoning 450g'), 'customer sees added shop product');
  });

  test(wire('W27').title, async ({ owner, customer }) => {
    test.fixme(TARGET === 'demo' || !process.env.PRIMO_SHOP_VENUE, 'Phase 06 shop delivery settings wire runs against a seeded shop venue (TARGET=app + PRIMO_SHOP_VENUE)');
    const { ms } = wire('W27');
    await owner.saveShopDelivery({ postcodes: '2300, 2340', minOrderEur: 25, feeEur: 3.5, orderBefore: '16:00' });
    await within(ms, async () => /16:00/i.test(await customer.shopCatalogText()), 'customer sees updated order-before time and delivery settings');
  });

  test(wire('W64').title, async ({ owner, customer }) => {
    test.fixme(TARGET === 'demo', 'Server fan-out to the follower inbox: not in the demo (local stack: e2e/tests/p10-push-reach.spec.ts)');
    const { ms } = wire('W64');
    const title = `Actie ${Date.now().toString(36)}`;
    await owner.publishPost({ type: 'offer', title, body: '2 koffie voor 1' });
    await within(ms, async () => (await customer.inboxText()).includes(`Nieuwe actie: ${title}`), 'follower inbox shows the new offer');
  });
});
