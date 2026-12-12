import { test, expect, wire, within, TARGET } from '../support/fixture';

// Personeel → klant, klant → uitbater, and the timed system wires.

test.describe('Personeel → klant', () => {
  test(wire('W30').title, async ({ owner, customer }) => {
    const { ms } = wire('W30');
    const before = await customer.stampsText();
    const code = await customer.order({ items: { Cappuccino: 1 } });
    await owner.scanCode(code);
    await owner.acceptTicket();
    await within(ms, async () => /in de maak/i.test(await customer.orderStatusText()), 'customer sees "In de maak"');
    expect(await customer.stampsText(), 'one stamp added').not.toBe(before);
  });

  test(wire('W31').title, async ({ owner, customer }) => {
    const { ms } = wire('W31');
    const code = await customer.order({ items: { Cappuccino: 1 } });
    await owner.scanCode(code); await owner.acceptTicket();
    await owner.markReady(code);
    await within(ms, async () => /klaar/i.test(await customer.orderStatusText()), 'customer sees "Klaar"');
    await within(ms, async () => /klaar aan de toog/i.test(await customer.inboxText()), 'ready notification');
  });

  test(wire('W32').title + ' (weigeren)', async ({ owner, customer }) => {
    const { ms } = wire('W32');
    const code = await customer.order({ items: { Cappuccino: 1 } });
    await owner.scanCode(code); await owner.refuseTicket();
    await within(ms, async () => /niet aangenomen/i.test(await customer.inboxText()), 'refusal message');
  });

  test(wire('W32').title + ' (niet gevonden)', async ({ owner, customer }) => {
    const { ms } = wire('W32');
    await customer.checkIn();
    const code = await customer.order({ items: { Herfstbier: 1 }, mode: 'venue', where: 'aan het raam' });
    await owner.markNotFound(code);
    await within(ms, async () => /niet vinden/i.test(await customer.inboxText()), 'not-found message');
  });

  test(wire('W33').title, async ({ owner, customer }) => {
    const { ms } = wire('W33');
    await owner.scanMemberAndGiveStamp('K7Q2');
    await within(ms, async () => /nog 2 stempels/i.test(await customer.stampsText()), 'stamp card goes from 7 to 8');
  });

  test(wire('W34').title, async ({ owner, customer }) => {
    const { ms } = wire('W34');
    await customer.bookGroup({ name: 'Team Feest', persons: 10 });
    await owner.approveBooking('Team Feest');
    await within(ms, async () => /bevestigd/i.test(await customer.myBookingsText()), 'approved group booking shows Bevestigd to customer');
  });

  test(wire('W35').title, async ({ owner, customer }) => {
    test.fixme(TARGET === 'demo' || !process.env.PRIMO_SHOP_VENUE, 'Phase 06 shop order status wire runs against a seeded shop venue (TARGET=app + PRIMO_SHOP_VENUE)');
    const { ms } = wire('W35');
    const code = await customer.orderShopPickup({ productName: 'Lavendelzeep' });
    await owner.acceptPickupOrder(code);
    await owner.markReady(code);
    await within(ms, async () => /klaar/i.test(await customer.shopCatalogText()), 'customer sees ready status on shop order');
  });

  test(wire('W36').title, async ({ owner, customer }) => {
    test.fixme(TARGET === 'demo' || !process.env.PRIMO_SHOP_VENUE, 'Phase 06 product hold ready wire runs against a seeded shop venue (TARGET=app + PRIMO_SHOP_VENUE)');
    const { ms } = wire('W36');
    await customer.requestShopHold('Lavendelzeep');
    await owner.markShopHoldReady('Lavendelzeep');
    await within(ms, async () => /ligt klaar/i.test(await customer.shopHoldsText()), 'customer sees "Je {product} ligt klaar"');
  });
});

test.describe('Klant → uitbater', () => {
  test(wire('W40').title, async ({ owner, customer }) => {
    const { ms } = wire('W40');
    await customer.book({ name: 'Lien', persons: 3 });
    await within(ms, async () => (await owner.bookingsText()).includes('Lien'), 'booking in the owner agenda');
  });

  test(wire('W41').title, async ({ owner, customer }) => {
    const { ms } = wire('W41');
    const code = await customer.order({ items: { Cappuccino: 2 } });
    await within(ms, async () => { const t = await owner.ordersText(); return t.includes(code) && /wacht op scan/i.test(t); }, 'order waits for the scan');
  });

  test(wire('W42').title, async ({ owner, customer }) => {
    const { ms } = wire('W42');
    expect(await customer.orderScreenText('venue'), 'without check-in only "Ik ben er"').toMatch(/kan als je er bent/i);
    await customer.checkIn();
    const code = await customer.order({ items: { Herfstbier: 1 }, mode: 'venue', where: 'aan het raam' });
    await within(ms, async () => { const t = await owner.ordersText(); return t.includes(code) && t.includes('aan het raam'); }, 'ticket with where-you-sit');
  });

  test(wire('W43').title, async ({ owner, customer }) => {
    const { ms } = wire('W43');
    await customer.checkIn();
    await within(ms, async () => (await owner.nowInsideText()).includes('Sam'), 'Sam in "Nu binnen"');
  });

  test(wire('W44').title, async ({ owner, customer }) => {
    const { ms } = wire('W44');
    await customer.checkIn();
    await customer.stillHere();
    await within(ms, async () => /1× verlengd/.test(await owner.nowInsideText()), 'owner sees the extension');
  });

  test(wire('W45').title, async ({ owner, customer }) => {
    const { ms } = wire('W45');
    await customer.checkIn();
    await customer.leave();
    await within(ms, async () => /niemand ingecheckt/i.test(await owner.nowInsideText()), 'customer gone from "Nu binnen"');
  });

  test(wire('W46').title, async ({ owner, customer }) => {
    const { ms } = wire('W46');
    await customer.rsvp('Kerstquiz');
    await within(ms, async () => /Kerstquiz[\s\S]*13 komen/.test(await owner.agendaText()), 'count goes from 12 to 13');
    const popup = await customer.popupText();
    if (popup) {
      await customer.declinePopup();
      expect(await customer.popupText(), 'declined pop-up does not come back').toBeNull();
    }
  });

  test(wire('W47').title, async ({ owner, customer }) => {
    const { ms } = wire('W47');
    await customer.chat('Mag mijn hond mee binnen?');
    await within(ms, async () => (await owner.chatsText()).includes('Mag mijn hond mee binnen?'), 'question in the owner chats');
  });

  test(wire('W48').title + ' (uitnodiging)', async ({ owner, customer }) => {
    const { ms } = wire('W48');
    const before = await owner.inviteJoinedCount('Vrienden van de zaak');
    await customer.joinViaLatestInvite({ name: 'Lien', email: 'lien@example.be' });
    await within(ms, async () => (await owner.inviteJoinedCount('Vrienden van de zaak')) === before + 1, 'invite counts one more customer');
    await within(ms, async () => (await customer.myVenuesText()).includes('Café De Kroon'), 'venue in Mijn zaken');
  });

  test(wire('W48').title + ' (Primo-code)', async ({ customer }) => {
    const { ms } = wire('W48');
    await customer.addVenueByCode('PR B4KM 3X');
    await within(ms, async () => (await customer.myVenuesText()).includes('Bakkerij Mie'), 'Bakkerij Mie added');
  });

  test(wire('W49').title, async ({ customer }) => {
    const { ms } = wire('W49');
    await customer.removeVenue("Frituur 't Hoekje");
    await within(ms, async () => !(await customer.myVenuesText()).includes("Frituur 't Hoekje"), 'venue removed');
    // Owner side (member gone from the list) is only in the app: the demo has no member list.
  });

  test(wire('W50').title, async () => {
    test.fixme(true, TARGET === 'demo' ? 'Needs a photo upload and the owner inbox "Foto\'s van klanten": not in the demo' : `Write this test in phase ${wire('W50').w.phase}`);
  });

  test(wire('W51').title, async ({ owner, customer }) => {
    test.fixme(TARGET === 'demo', 'Horeca order & collect with pickup slots and alcohol age check runs against the real app (TARGET=app)');
    const { ms } = wire('W51');
    const code = await customer.orderPickup({ items: { Cappuccino: 1 } });
    await within(ms, async () => (await owner.ordersText()).includes(code), 'pickup order arrives in owner order queue');
    await owner.acceptPickupOrder(code);
    await owner.markReady(code);
    await within(ms, async () => /klaar/i.test(await customer.orderScreenText()), 'customer sees ready status');
  });

  test(wire('W52').title, async ({ owner, customer }) => {
    test.fixme(TARGET === 'demo', 'Customer booking cancel/reschedule wire runs against the real app (TARGET=app)');
    const { ms } = wire('W52');
    await customer.book({ name: 'Annuleer Test', persons: 2 });
    await within(ms, async () => (await owner.bookingsText()).includes('Annuleer Test'), 'booking appears in owner agenda');
    await customer.cancelMyBooking();
    await within(ms, async () => /geannuleerd/i.test(await owner.bookingsText()), 'owner agenda reflects cancelled booking');
  });

  test(wire('W53').title, async ({ owner, customer }) => {
    test.fixme(TARGET === 'demo' || !process.env.PRIMO_SHOP_VENUE, 'Phase 06 shop order wire runs against a seeded shop venue (TARGET=app + PRIMO_SHOP_VENUE)');
    const { ms } = wire('W53');
    const code = await customer.orderShopPickup({ productName: 'Lavendelzeep' });
    await within(ms, async () => (await owner.ordersText()).includes(code), 'shop order arrives in owner day queue');
  });

  test(wire('W54').title, async ({ owner, customer }) => {
    test.fixme(TARGET === 'demo' || !process.env.PRIMO_SHOP_VENUE, 'Phase 06 product hold wire runs against a seeded shop venue (TARGET=app + PRIMO_SHOP_VENUE)');
    const { ms } = wire('W54');
    await customer.requestShopHold('Lavendelzeep');
    await within(ms, async () => /Lavendelzeep/i.test(await owner.shopHoldsText()), 'hold request arrives in owner holds queue');
  });
});

test.describe('Systeem', () => {
  test(wire('W60').title, async ({ customer }) => {
    const { ms } = wire('W60');
    await customer.checkIn();
    await customer.expireSession();
    await within(ms, () => customer.stillHerePromptVisible(), '"Ben je er nog?" shown');
    await customer.stillHere();
    await within(ms, async () => !(await customer.stillHerePromptVisible()), 'prompt gone after Ik ben er nog');
    expect(await customer.nowText()).toMatch(/je bent er · nog [23]u/i);
  });

  for (const id of ['W61', 'W62', 'W63']) {
    test(wire(id).title, async () => {
      test.fixme(true, TARGET === 'demo' ? 'Server job or app badge: not in the demo' : `Write this test in phase ${wire(id).w.phase}`);
    });
  }
});
