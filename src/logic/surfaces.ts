/**
 * Single source of truth for everything rendered on customer surfaces
 * AND the owner's "Bekijk als klant" preview (docs/WIRING.md §1 rule 4).
 *
 * Every function here is 100% pure and deterministic:
 *   reelSlides(state, member)
 *   portalItems(state, member)
 *   popupFor(state, member)
 *   nowTiles(state, member)
 *   orderModes(state, member)
 *   priceLine(product, promos, history)
 *
 * Never store computed reel/portal/popup/tile snapshots in their own tables.
 */

export type CrowdLevel = 0 | 1 | 2 | 3;

export const CROWD_LABELS_NL: Readonly<Record<CrowdLevel, string>> = {
  0: 'Rustig',
  1: 'Gezellig',
  2: 'Druk',
  3: 'Vol',
};

export interface PublicVenueInfo {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  address: string | null;
  postcode: string | null;
  city: string | null;
  show_address: boolean;
  business_type: string;
  look_slug: string;
  accent_color: string;
  cover_url?: string | null;
  cover_focal_x?: number;
  cover_focal_y?: number;
  tone?: 'normal' | 'sober';
  primo_code: string;
  is_demo: boolean;
}

export interface PublicLookSettings {
  slug: string;
  accent_color: string;
  scheme?: string | null;
  glare?: 'random' | 'calm' | 'off';
  background?: 'foto' | 'off';
  edges?: 'spin' | 'pulse' | 'off';
  premium?: boolean;
  no_cartoon?: boolean;
  show_primeurs?: boolean;
  starter_badge?: boolean;
}

export interface PublicSpotlightLink {
  platform: string;
  url: string;
}

export interface PublicSpotlight {
  id: string;
  name: string;
  title?: string;
  body?: string;
  image_url?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  time?: string | null;
  ended_at?: string | null;
  links?: PublicSpotlightLink[];
  going_count?: number;
  user_going?: boolean;
  sticker?: string | null;
  button_label?: string | null;
}

export interface PublicPromo {
  id: string;
  product_id?: string | null;
  product_name: string;
  kind: 'pct' | 'fixed' | 'two_plus_one' | 'bundle';
  pct?: number | null;
  price_cents?: number | null;
  sticker?: string | null;
  stopped_at?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
}

export interface PublicLiveMoment {
  id: string;
  title?: string;
  text: string;
  image_url?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  until: string;
  stopped_at?: string | null;
  cta_label?: string | null;
}

export interface PublicPortalMessage {
  id: string;
  title: string;
  text: string;
  cta_label?: string | null;
}

export interface PublicGig {
  id: string;
  name: string;
  date: string;
  time: string;
  cancelled_at?: string | null;
  cancel_reason?: string | null;
}

export interface PublicProduct {
  id: string;
  name: string;
  description?: string;
  image_url?: string | null;
  category?: string;
  base_price_cents: number;
  unit?: 'piece' | 'kg' | 'l' | 'pack';
  stock_mode?: 'none' | 'tracked';
  stock_qty?: number;
  allergens?: string[];
  age_restricted?: 'none' | '16' | '18';
  allow_prerequest?: boolean;
  product_kind?: 'general' | 'verzorging' | 'voeding' | 'supplement';
  supplement_claim_code?: string | null;
  featured?: boolean;
  made_to_order?: boolean;
  lead_time_days?: number;
  min_order_qty?: number;
  qty_step?: number;
  is_sample?: boolean;
  active?: boolean;
}

export interface PriceHistoryPoint {
  price_cents: number;
  recorded_at: string;
}

export interface PublicPost {
  id: string;
  type: 'update' | 'offer' | 'primeur' | 'spotlight' | 'live';
  title: string;
  body: string;
  image_url?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  stopped_at?: string | null;
  valid_until?: string | null;
  links?: PublicSpotlightLink[];
  is_sample?: boolean;
  created_at: string;
}

export interface VenuePublicState {
  venue: PublicVenueInfo;
  look?: PublicLookSettings;
  crowd: {
    level: CrowdLevel;
    label: string;
    bubble: string;
    updated_at: string;
  };
  opening_hours: Array<{ weekday: number; opens: string; closes: string }>;
  booking_settings: Record<string, unknown>;
  booking_windows: Array<{
    id?: string;
    venue_id?: string;
    kind: string | null;
    max_days_ahead: number;
    min_lead_minutes: number;
  }>;
  checkin_settings: {
    session_hours: number;
    checkin_via_code_paused: boolean;
    table_numbers_enabled: boolean;
  };
  posts: PublicPost[];
  products: PublicProduct[];
  services: Array<{
    id: string;
    name: string;
    duration_min: number;
    buffer_min: number;
    price_cents: number;
    price_from: boolean;
  }>;
  loyalty_program: {
    stamps_required: number;
    reward_text: string;
  } | null;
  spotlight: PublicSpotlight | null;
  promos: PublicPromo[];
  live_moments: PublicLiveMoment[];
  portal_messages: PublicPortalMessage[];
  gigs: PublicGig[];
  features: string[];
  gallery: string[];
  story: string;
  reel_prefs: Record<string, boolean>;
  popup_texts: {
    title?: string;
    sticker?: string;
    button?: string;
  };
  ordering: {
    counter: boolean;
    venue: boolean;
    preorder: boolean;
    paused_until?: string | null;
  };
  server_time: string;
}

export interface MemberSurfaceContext {
  userId?: string | null;
  isFollowing?: boolean;
  isCheckedIn?: boolean;
  stamps?: number;
  declinedSpotlightIds?: ReadonlyArray<string>;
  welcomeGiftLabel?: string | null;
}

export interface ReelSlide {
  id: string;
  kind: 'live' | 'spotlight' | 'promo' | 'featured' | 'gig' | 'post' | 'crowd';
  title: string;
  subtitle?: string;
  badge?: string;
  imageUrl?: string | null;
}

export interface PortalItem {
  id: string;
  kind: 'live' | 'spotlight' | 'featured' | 'welcome_gift' | 'message' | 'loyalty';
  title: string;
  body: string;
  ctaLabel?: string;
}

export interface PopupContent {
  id: string;
  title: string;
  body: string;
  sticker: string;
  buttonLabel: string;
}

export interface NowTile {
  id: string;
  kind: 'crowd' | 'spotlight' | 'booking' | 'order' | 'loyalty';
  title: string;
  value: string;
  detail?: string;
}

export interface ResolvedOrderModes {
  counter: boolean;
  venue: boolean;
  preorder: boolean;
  requiresCheckinForVenue: boolean;
  preorderPaused: boolean;
}

export interface ComputedPriceLine {
  displayPriceCents: number;
  strikePriceCents: number | null;
  badgeText: string | null;
  promoId: string | null;
}

function isFutureIso(iso: string | null | undefined, nowMs: number): boolean {
  if (!iso) return false;
  const ts = Date.parse(iso);
  return !Number.isNaN(ts) && ts > nowMs;
}

export function crowdLabelFor(level: number): string {
  if (level <= 0) return CROWD_LABELS_NL[0];
  if (level === 1) return CROWD_LABELS_NL[1];
  if (level === 2) return CROWD_LABELS_NL[2];
  return CROWD_LABELS_NL[3];
}

/**
 * Computes the ordered reel slides from VenuePublicState (never stored in a reel table).
 */
export function reelSlides(
  state: VenuePublicState,
  _member?: MemberSurfaceContext,
): ReelSlide[] {
  const prefs = state.reel_prefs ?? {};
  const showPrimeurs =
    state.look?.show_primeurs !== false &&
    state.venue.look_slug !== 'sereen' &&
    state.venue.tone !== 'sober';
  const enabled = (kind: string) => prefs[kind] !== false;
  const slides: ReelSlide[] = [];

  const nowMs = Date.parse(state.server_time || new Date().toISOString());

  if (showPrimeurs && enabled('live')) {
    for (const lm of state.live_moments ?? []) {
      if (lm.stopped_at) continue;
      if (!isFutureIso(lm.ends_at ?? lm.until, nowMs)) continue;
      slides.push({
        id: `live:${lm.id}`,
        kind: 'live',
        title: lm.title ?? lm.text,
        badge: 'LIVE',
        imageUrl: lm.image_url ?? null,
      });
    }
  }

  if (
    showPrimeurs &&
    state.spotlight &&
    !state.spotlight.ended_at &&
    (!state.spotlight.ends_at || isFutureIso(state.spotlight.ends_at, nowMs)) &&
    enabled('spotlight')
  ) {
    slides.push({
      id: `spotlight:${state.spotlight.id}`,
      kind: 'spotlight',
      title: state.spotlight.title ?? state.spotlight.name,
      subtitle: state.spotlight.time ?? undefined,
      badge: 'Vanavond',
      imageUrl: state.spotlight.image_url ?? null,
    });
  }

  if (showPrimeurs && enabled('promo')) {
    for (const promo of state.promos ?? []) {
      if (promo.stopped_at) continue;
      slides.push({
        id: `promo:${promo.id}`,
        kind: 'promo',
        title: promo.product_name,
        badge: promo.sticker ?? undefined,
      });
    }
  }

  // §5.4 Featured products ("In de kijker", max 5) computed directly from products
  if (showPrimeurs && enabled('featured')) {
    const featuredProducts = (state.products ?? [])
      .filter((p) => p.active !== false && p.featured === true)
      .slice(0, 5);
    for (const fp of featuredProducts) {
      slides.push({
        id: `featured:${fp.id}`,
        kind: 'featured',
        title: fp.name,
        subtitle: fp.description || undefined,
        badge: fp.is_sample ? 'Voorbeeld' : 'In de kijker',
        imageUrl: fp.image_url ?? null,
      });
    }
  }

  if (enabled('gig')) {
    const activeGigs = (state.gigs ?? []).filter((g) => !g.cancelled_at);
    if (activeGigs.length > 0) {
      slides.push({
        id: `gig:${activeGigs[0]!.id}`,
        kind: 'gig',
        title: activeGigs[0]!.name,
        subtitle: `${activeGigs[0]!.date} · ${activeGigs[0]!.time}`,
        badge: `${activeGigs.length}`,
      });
    }
  }

  if (enabled('post')) {
    const visiblePosts = (state.posts ?? []).filter(
      (post) => showPrimeurs || (post.type !== 'offer' && post.type !== 'primeur'),
    );
    for (const post of visiblePosts.slice(0, 3)) {
      slides.push({
        id: `post:${post.id}`,
        kind: 'post',
        title: post.title,
        subtitle: post.body,
        imageUrl: post.image_url ?? null,
      });
    }
  }

  if (slides.length === 0 && enabled('crowd')) {
    slides.push({
      id: `crowd:${state.venue.id}`,
      kind: 'crowd',
      title: crowdLabelFor(state.crowd.level),
      subtitle: state.crowd.bubble || state.venue.tagline,
    });
  }

  return slides;
}

/**
 * Computes the portal items shown on Nu (max 3 venue portal messages + live/spotlight/gift/loyalty).
 */
export function portalItems(
  state: VenuePublicState,
  member?: MemberSurfaceContext,
): PortalItem[] {
  const nowMs = Date.parse(state.server_time || new Date().toISOString());
  const items: PortalItem[] = [];

  for (const lm of state.live_moments ?? []) {
    if (lm.stopped_at) continue;
    if (!isFutureIso(lm.until, nowMs)) continue;
    items.push({
      id: `live:${lm.id}`,
      kind: 'live',
      title: 'Live',
      body: lm.text,
      ctaLabel: lm.cta_label ?? undefined,
    });
  }

  if (state.spotlight && !state.spotlight.ended_at) {
    items.push({
      id: `spotlight:${state.spotlight.id}`,
      kind: 'spotlight',
      title: 'Vanavond',
      body: state.spotlight.time
        ? `${state.spotlight.name} · ${state.spotlight.time}`
        : state.spotlight.name,
      ctaLabel: 'Info en muziek',
    });
  }

  if (member?.welcomeGiftLabel) {
    items.push({
      id: 'welcome-gift',
      kind: 'welcome_gift',
      title: 'Welkomstcadeau',
      body: member.welcomeGiftLabel,
    });
  }

  for (const msg of (state.portal_messages ?? []).slice(0, 3)) {
    items.push({
      id: `portal:${msg.id}`,
      kind: 'message',
      title: msg.title,
      body: msg.text,
      ctaLabel: msg.cta_label ?? undefined,
    });
  }

  const showPrimeurs =
    state.look?.show_primeurs !== false &&
    state.venue.look_slug !== 'sereen' &&
    state.venue.tone !== 'sober';

  if (showPrimeurs) {
    const featuredProducts = (state.products ?? [])
      .filter((p) => p.active !== false && p.featured === true)
      .slice(0, 5);
    if (featuredProducts.length > 0) {
      items.push({
        id: `featured:${state.venue.id}`,
        kind: 'featured',
        title: 'In de kijker',
        body: featuredProducts.map((p) => p.name).join(' · '),
        ctaLabel: 'Bekijk het assortiment',
      });
    }
  }

  if (showPrimeurs && state.loyalty_program && member?.userId) {
    const stamps = Math.max(0, member.stamps ?? 0);
    const remaining = Math.max(0, state.loyalty_program.stamps_required - stamps);
    items.push({
      id: `loyalty:${state.venue.id}`,
      kind: 'loyalty',
      title: state.loyalty_program.reward_text,
      body: remaining > 0 ? `Nog ${remaining} stempels` : 'Beloning klaar',
    });
  }

  return items;
}

/**
 * Computes the active spotlight popup for a member (suppressed once declined via X).
 */
export function popupFor(
  state: VenuePublicState,
  member?: MemberSurfaceContext,
): PopupContent | null {
  const spot = state.spotlight;
  if (!spot || spot.ended_at) return null;
  if (member?.declinedSpotlightIds?.includes(spot.id)) {
    return null;
  }

  return {
    id: spot.id,
    title: state.popup_texts?.title || 'Vanavond live!',
    body: spot.time ? `${spot.name} · ${spot.time}` : spot.name,
    sticker: state.popup_texts?.sticker || spot.sticker || 'LIVE',
    buttonLabel: state.popup_texts?.button || spot.button_label || 'Ik kom',
  };
}

/**
 * Computes the Nu screen tiles from VenuePublicState.
 */
export function nowTiles(
  state: VenuePublicState,
  member?: MemberSurfaceContext,
): NowTile[] {
  const tiles: NowTile[] = [
    {
      id: 'crowd',
      kind: 'crowd',
      title: 'Drukte',
      value: crowdLabelFor(state.crowd.level),
      detail: state.crowd.bubble || undefined,
    },
  ];

  if (state.spotlight && !state.spotlight.ended_at) {
    tiles.push({
      id: 'spotlight',
      kind: 'spotlight',
      title: 'Vanavond',
      value: state.spotlight.name,
      detail: state.spotlight.time ?? undefined,
    });
  }

  tiles.push({
    id: 'booking',
    kind: 'booking',
    title: state.venue.business_type === 'appointment' ? 'Afspraak' : 'Reserveren',
    value:
      state.services.length > 0
        ? `${state.services.length} diensten`
        : state.opening_hours.length > 0
          ? 'Open'
          : 'Op aanvraag',
  });

  if ((state.venue.business_type === 'horeca' || state.venue.business_type === 'shop') && state.products.length > 0) {
    tiles.push({
      id: 'order',
      kind: 'order',
      title: state.venue.business_type === 'shop' ? 'Assortiment & bestellen' : 'Kaart & bestellen',
      value: `${state.products.length} items`,
    });
  }

  const showPrimeurs =
    state.look?.show_primeurs !== false &&
    state.venue.look_slug !== 'sereen' &&
    state.venue.tone !== 'sober';

  if (showPrimeurs && state.loyalty_program) {
    const stamps = Math.max(0, member?.stamps ?? 0);
    const remaining = Math.max(0, state.loyalty_program.stamps_required - stamps);
    tiles.push({
      id: 'loyalty',
      kind: 'loyalty',
      title: 'Stempelkaart',
      value: `${stamps}/${state.loyalty_program.stamps_required}`,
      detail: remaining > 0 ? `Nog ${remaining} stempels` : state.loyalty_program.reward_text,
    });
  }

  return tiles;
}

/**
 * Computes which ordering modes are currently open to the customer (§16.7.18).
 */
export function orderModes(
  state: VenuePublicState,
  member?: MemberSurfaceContext,
): ResolvedOrderModes {
  const nowMs = Date.parse(state.server_time || new Date().toISOString());
  const paused = isFutureIso(state.ordering.paused_until, nowMs);
  const venueOrderAllowed = Boolean(state.ordering.venue);

  return {
    counter: Boolean(state.ordering.counter),
    venue: venueOrderAllowed && Boolean(member?.isCheckedIn),
    preorder: Boolean(state.ordering.preorder) && !paused,
    requiresCheckinForVenue: venueOrderAllowed && !member?.isCheckedIn,
    preorderPaused: paused,
  };
}

/**
 * Computes the customer-facing price line for a product in integer cents,
 * obeying EU Omnibus / §6.1 reference-price rules (strike price <= lowest 30-day historical price).
 */
export function priceLine(
  product: Pick<PublicProduct, 'id' | 'name' | 'base_price_cents'>,
  promos: ReadonlyArray<PublicPromo> = [],
  history: ReadonlyArray<PriceHistoryPoint> = [],
  nowIso: string = new Date().toISOString(),
): ComputedPriceLine {
  const baseCents = Math.max(0, Math.round(product.base_price_cents));
  const nowMs = Date.parse(nowIso);
  const thirtyDaysAgoMs = nowMs - 30 * 86_400_000;

  const activePromo = promos.find((p) => {
    if (p.stopped_at) return false;
    if (p.starts_at && Date.parse(p.starts_at) > nowMs) return false;
    if (p.ends_at && Date.parse(p.ends_at) < nowMs) return false;
    if (p.product_id && p.product_id === product.id) return true;
    return p.product_name.trim().toLowerCase() === product.name.trim().toLowerCase();
  });

  if (!activePromo) {
    return {
      displayPriceCents: baseCents,
      strikePriceCents: null,
      badgeText: null,
      promoId: null,
    };
  }

  // Reference price = lowest price in the last 30 days (including current base price)
  const recentPrices = history
    .filter((h) => {
      const ts = Date.parse(h.recorded_at);
      return !Number.isNaN(ts) && ts >= thirtyDaysAgoMs && ts <= nowMs;
    })
    .map((h) => Math.max(0, Math.round(h.price_cents)));
  const referenceCents = recentPrices.length > 0 ? Math.min(baseCents, ...recentPrices) : baseCents;

  if (activePromo.kind === 'two_plus_one') {
    return {
      displayPriceCents: baseCents,
      strikePriceCents: null,
      badgeText: activePromo.sticker || '2+1 GRATIS',
      promoId: activePromo.id,
    };
  }

  if (activePromo.kind === 'pct' && activePromo.pct && activePromo.pct > 0) {
    const clampedPct = Math.min(90, Math.max(1, Math.round(activePromo.pct)));
    const discounted = Math.max(0, Math.round((referenceCents * (100 - clampedPct)) / 100));
    return {
      displayPriceCents: discounted,
      strikePriceCents: discounted < referenceCents ? referenceCents : null,
      badgeText: activePromo.sticker || `-${clampedPct}%`,
      promoId: activePromo.id,
    };
  }

  if (activePromo.kind === 'fixed' && activePromo.price_cents != null) {
    const fixedCents = Math.max(0, Math.round(activePromo.price_cents));
    return {
      displayPriceCents: fixedCents,
      strikePriceCents: fixedCents < referenceCents ? referenceCents : null,
      badgeText: activePromo.sticker || 'ACTIE',
      promoId: activePromo.id,
    };
  }

  return {
    displayPriceCents: baseCents,
    strikePriceCents: null,
    badgeText: activePromo.sticker || null,
    promoId: activePromo.id,
  };
}
