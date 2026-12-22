import { describe, expect, it } from 'vitest';
import {
  crowdLabelFor,
  nowTiles,
  orderModes,
  popupFor,
  portalItems,
  priceLine,
  reelSlides,
  type VenuePublicState,
} from '@/logic/surfaces';

function makeState(overrides: Partial<VenuePublicState> = {}): VenuePublicState {
  return {
    venue: {
      id: '11111111-1111-4111-8111-111111111101',
      slug: 'cafe-de-linde',
      name: 'Café De Linde',
      tagline: 'Warm streekcafé aan de Grote Markt',
      address: 'Grote Markt 12',
      postcode: '2300',
      city: 'Turnhout',
      show_address: true,
      business_type: 'horeca',
      look_slug: 'bistro',
      accent_color: '#8B3A2A',
      primo_code: 'PR4K9M',
      is_demo: true,
    },
    crowd: {
      level: 1,
      label: 'Gezellig',
      bubble: 'Terras open',
      updated_at: '2026-12-05T10:00:00Z',
    },
    opening_hours: [{ weekday: 1, opens: '10:00', closes: '22:00' }],
    booking_settings: {},
    booking_windows: [],
    checkin_settings: {
      session_hours: 3,
      checkin_via_code_paused: false,
      table_numbers_enabled: false,
    },
    posts: [
      {
        id: 'post-1',
        type: 'update',
        title: 'Winterkaart staat klaar',
        body: 'Kom proeven van onze stoofvlees.',
        created_at: '2026-12-05T08:00:00Z',
      },
    ],
    products: [
      {
        id: 'prod-cap',
        name: 'Cappuccino',
        base_price_cents: 350,
        active: true,
      },
    ],
    services: [],
    loyalty_program: {
      stamps_required: 10,
      reward_text: 'Gratis koffie of streekbier',
    },
    spotlight: {
      id: 'spot-1',
      name: 'DJ Nora',
      time: '21:00',
      ended_at: null,
    },
    promos: [
      {
        id: 'promo-1',
        product_id: 'prod-cap',
        product_name: 'Cappuccino',
        kind: 'pct',
        pct: 20,
        sticker: '-20%',
        stopped_at: null,
      },
    ],
    live_moments: [
      {
        id: 'live-1',
        text: 'Verse soep van de dag',
        until: '2026-12-05T13:00:00Z',
        stopped_at: null,
      },
    ],
    portal_messages: [
      { id: 'pm-1', title: 'Quiz vrijdag', text: 'Schrijf je ploeg in.' },
      { id: 'pm-2', title: 'Zondag brunch', text: 'Reserveer op tijd.' },
      { id: 'pm-3', title: 'Nieuw streekbier', text: 'Op vat deze week.' },
      { id: 'pm-4', title: 'Extra vierde', text: 'Moet afgekapt worden (max 3).' },
    ],
    gigs: [
      { id: 'gig-1', name: 'Kempen Blues', date: '2026-12-12', time: '21:00', cancelled_at: null },
      { id: 'gig-2', name: 'Afgelast Duo', date: '2026-12-13', time: '20:00', cancelled_at: '2026-12-05T09:00:00Z' },
    ],
    features: ['Terras', 'Wifi'],
    gallery: [],
    story: 'Welkom in ons streekcafé.',
    reel_prefs: {},
    popup_texts: {},
    ordering: {
      counter: true,
      venue: true,
      preorder: true,
      paused_until: null,
    },
    server_time: '2026-12-05T10:30:00Z',
    ...overrides,
  };
}

describe('src/logic/surfaces.ts (pure single source of truth)', () => {
  it('reelSlides builds live, spotlight, active promos, active gigs, posts and respects reel_prefs', () => {
    const state = makeState();
    const all = reelSlides(state);
    expect(all.map((s) => s.kind)).toEqual(['live', 'spotlight', 'promo', 'gig', 'post']);
    expect(all[0]?.badge).toBe('LIVE');
    expect(all[1]?.title).toBe('DJ Nora');
    expect(all[3]?.badge).toBe('1'); // excludes cancelled gig

    // Disable live, promo and spotlight via reel_prefs (W04)
    const filtered = reelSlides(
      makeState({
        reel_prefs: { live: false, promo: false, spotlight: false },
      }),
    );
    expect(filtered.map((s) => s.kind)).toEqual(['gig', 'post']);

    // Falls back to crowd slide when nothing else is enabled
    const fallback = reelSlides(
      makeState({
        live_moments: [],
        spotlight: null,
        promos: [],
        gigs: [],
        posts: [],
      }),
    );
    expect(fallback).toHaveLength(1);
    expect(fallback[0]?.kind).toBe('crowd');
    expect(fallback[0]?.title).toBe('Gezellig');
  });

  it('portalItems includes active live moments, spotlight, welcome gift, max 3 portal messages and member loyalty', () => {
    const state = makeState();
    const items = portalItems(state, {
      userId: 'cust-1',
      stamps: 7,
      welcomeGiftLabel: 'Gratis wafel',
    });

    expect(items.filter((i) => i.kind === 'live')).toHaveLength(1);
    expect(items.filter((i) => i.kind === 'spotlight')).toHaveLength(1);
    expect(items.filter((i) => i.kind === 'welcome_gift')[0]?.body).toBe('Gratis wafel');
    expect(items.filter((i) => i.kind === 'message')).toHaveLength(3); // capped at 3
    expect(items.filter((i) => i.kind === 'loyalty')[0]?.body).toBe('Nog 3 stempels');

    // Expired or stopped live moment disappears (W11)
    const expired = portalItems(
      makeState({
        live_moments: [
          { id: 'lm-old', text: 'Verlopen', until: '2026-12-05T09:00:00Z' },
          { id: 'lm-stop', text: 'Gestopt', until: '2026-12-05T15:00:00Z', stopped_at: '2026-12-05T10:00:00Z' },
        ],
      }),
    );
    expect(expired.filter((i) => i.kind === 'live')).toHaveLength(0);
  });

  it('popupFor returns spotlight popup with custom texts and suppresses declined acts (W01/W21/W46)', () => {
    const state = makeState({
      popup_texts: { title: 'Vanavond feest!', sticker: 'Gratis inkom', button: 'Ik ben erbij' },
    });

    const popup = popupFor(state, { declinedSpotlightIds: [] });
    expect(popup).toEqual({
      id: 'spot-1',
      title: 'Vanavond feest!',
      body: 'DJ Nora · 21:00',
      sticker: 'Gratis inkom',
      buttonLabel: 'Ik ben erbij',
    });

    // Once customer clicks X (declined), never shown again for that spotlight id
    expect(popupFor(state, { declinedSpotlightIds: ['spot-1'] })).toBeNull();

    // Ended spotlight returns null (W02)
    expect(popupFor(makeState({ spotlight: { id: 'spot-1', name: 'DJ Nora', ended_at: '2026-12-05T10:15:00Z' } }))).toBeNull();
  });

  it('nowTiles computes crowd, spotlight, booking, horeca order, and loyalty tiles', () => {
    const state = makeState({ crowd: { level: 3, label: 'Vol', bubble: 'Gezellig druk', updated_at: '2026-12-05T10:00:00Z' } });
    const tiles = nowTiles(state, { stamps: 8 });
    expect(tiles.map((t) => t.id)).toEqual(['crowd', 'spotlight', 'booking', 'order', 'loyalty']);
    expect(tiles.find((t) => t.id === 'crowd')?.value).toBe('Vol');
    expect(tiles.find((t) => t.id === 'loyalty')?.detail).toBe('Nog 2 stempels');
    expect(crowdLabelFor(0)).toBe('Rustig');
    expect(crowdLabelFor(2)).toBe('Druk');
    expect(crowdLabelFor(3)).toBe('Vol');
  });

  it('orderModes gates venue ordering on active check-in and respects preorder pause (W22/W42)', () => {
    const state = makeState();
    const withoutCheckin = orderModes(state, { isCheckedIn: false });
    expect(withoutCheckin).toEqual({
      counter: true,
      venue: false,
      preorder: true,
      requiresCheckinForVenue: true,
      preorderPaused: false,
    });

    const checkedIn = orderModes(state, { isCheckedIn: true });
    expect(checkedIn.venue).toBe(true);
    expect(checkedIn.requiresCheckinForVenue).toBe(false);

    const paused = orderModes(
      makeState({
        ordering: { counter: true, venue: false, preorder: true, paused_until: '2026-12-05T12:00:00Z' },
      }),
      { isCheckedIn: false },
    );
    expect(paused.preorder).toBe(false);
    expect(paused.preorderPaused).toBe(true);
  });

  it('priceLine enforces 30-day Omnibus reference price, pct, fixed, 2+1, and ignores stopped promos', () => {
    const product = { id: 'p1', name: 'Herfstbier', base_price_cents: 500 };
    const now = '2026-12-05T10:30:00Z';

    // No promo
    expect(priceLine(product, [], [], now)).toEqual({
      displayPriceCents: 500,
      strikePriceCents: null,
      badgeText: null,
      promoId: null,
    });

    // Percentage promo with lower historical price within 30 days (Omnibus rule: reference = 400, not 500)
    const omnibusPct = priceLine(
      product,
      [{ id: 'pr1', product_id: 'p1', product_name: 'Herfstbier', kind: 'pct', pct: 25 }],
      [
        { price_cents: 400, recorded_at: '2026-11-20T10:00:00Z' }, // within 30d -> reference 400
        { price_cents: 300, recorded_at: '2026-10-01T10:00:00Z' }, // older than 30d -> ignored
      ],
      now,
    );
    expect(omnibusPct).toEqual({
      displayPriceCents: 300,
      strikePriceCents: 400,
      badgeText: '-25%',
      promoId: 'pr1',
    });

    // 2+1 promo
    const twoPlusOne = priceLine(
      product,
      [{ id: 'pr2', product_id: 'p1', product_name: 'Herfstbier', kind: 'two_plus_one' }],
      [],
      now,
    );
    expect(twoPlusOne.badgeText).toBe('2+1 GRATIS');
    expect(twoPlusOne.displayPriceCents).toBe(500);
    expect(twoPlusOne.strikePriceCents).toBeNull();

    // Fixed price promo
    const fixed = priceLine(
      product,
      [{ id: 'pr3', product_id: 'p1', product_name: 'Herfstbier', kind: 'fixed', price_cents: 350 }],
      [],
      now,
    );
    expect(fixed).toEqual({
      displayPriceCents: 350,
      strikePriceCents: 500,
      badgeText: 'ACTIE',
      promoId: 'pr3',
    });

    // Stopped promo is ignored (W07)
    const stopped = priceLine(
      product,
      [{ id: 'pr4', product_id: 'p1', product_name: 'Herfstbier', kind: 'pct', pct: 20, stopped_at: '2026-12-05T10:00:00Z' }],
      [],
      now,
    );
    expect(stopped.promoId).toBeNull();
    expect(stopped.displayPriceCents).toBe(500);
  });

  it('includes featured shop products ("In de kijker", max 5) in reelSlides and portalItems (Phase 06 §5.4)', () => {
    const state = makeState({
      products: [
        { id: 'p1', name: 'Kastanjehoning, 450 g', base_price_cents: 950, featured: true, active: true },
        { id: 'p2', name: 'Lavendelzeep', base_price_cents: 450, featured: true, active: true, is_sample: true },
        { id: 'p3', name: 'Groene thee', base_price_cents: 620, featured: false, active: true },
      ],
    });

    const slides = reelSlides(state);
    const featuredSlides = slides.filter((s) => s.kind === 'featured');
    expect(featuredSlides).toHaveLength(2);
    expect(featuredSlides[0]?.badge).toBe('In de kijker');
    expect(featuredSlides[1]?.badge).toBe('Voorbeeld');

    const portals = portalItems(state);
    const featuredPortal = portals.find((p) => p.kind === 'featured');
    expect(featuredPortal?.title).toBe('In de kijker');
    expect(featuredPortal?.body).toContain('Kastanjehoning');
  });
});
