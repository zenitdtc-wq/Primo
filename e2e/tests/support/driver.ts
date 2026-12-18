/**
 * The test "actors". Every wire test talks to these two interfaces only,
 * never to selectors. Two implementations exist:
 *   - demoDriver.ts: drives the clickable café demo (demo/cafe.html), runs today
 *   - appDriver.ts:  drives the real Primo app through the data-testid contract in tests/TESTIDS.md
 * Pick one with TARGET=demo (default) or TARGET=app.
 */
export type PromoKind = 'multi' | 'pct' | 'price';

export interface Owner {
  // Promotie
  saveSpotlight(o: { name: string; time?: string; links?: string[] }): Promise<void>;
  endSpotlight(): Promise<void>;
  setReelKind(kind: 'spot' | 'promo' | 'gigs' | 'me' | 'terras', on: boolean): Promise<void>;
  startPromo(o: { product: string; kind: PromoKind; pct?: number; price?: number; regularPrice?: number }): Promise<void>;
  editPromo(product: string, o: { kind: PromoKind; pct?: number; price?: number }): Promise<void>;
  stopPromo(product: string): Promise<void>;
  addProduct(name: string, price: number): Promise<void>;
  setPrice(name: string, price: number): Promise<void>;
  removeProduct(name: string): Promise<void>;
  sendLive(o: { text: string; minutes?: 60 | 180 | 'close' }): Promise<void>;
  editLive(text: string): Promise<void>;
  stopLive(): Promise<void>;
  addPortal(o: { title: string; text: string }): Promise<void>;
  removePortal(title: string): Promise<void>;
  setCrowd(level: 0 | 1 | 2 | 3): Promise<void>;
  setPopupTexts(o: { title: string; sticker: string; button: string }): Promise<void>;
  createInvite(o: { name: string; gift?: string }): Promise<void>;
  stopInvite(name: string): Promise<void>;
  inviteJoinedCount(name: string): Promise<number>;
  /** P10 (W64): publish an actie / primeur / nieuws post (Studio → Nieuws & acties). */
  publishPost(o: { type: 'offer' | 'primeur' | 'update'; title: string; body: string }): Promise<void>;
  // Organisatie
  addGig(o: { name: string; date: string; time: string }): Promise<void>;
  moveGig(name: string, o: { time: string }): Promise<void>;
  cancelGig(name: string, reason?: string): Promise<void>;
  uncancelGig(name: string): Promise<void>;
  deleteGig(name: string): Promise<void>;
  agendaText(): Promise<string>;
  bookingsText(): Promise<string>;
  ordersText(): Promise<string>;
  nowInsideText(): Promise<string>;
  chatsText(): Promise<string>;
  inboxText(): Promise<string>;
  // Mijn pagina / Uitstraling / Instellingen
  saveStory(text: string): Promise<void>;
  saveContact(o: { phone: string }): Promise<void>;
  toggleFeature(name: string): Promise<void>;
  setScheme(name: 'mango' | 'framboos' | 'lagune' | 'elektrisch' | 'pruim'): Promise<void>;
  setOrdering(o: { preorder?: boolean; tableNumbers?: boolean; sessionHours?: 2 | 3 | 4 }): Promise<void>;
  setChatMode(mode: 'off' | 'bookings' | 'open'): Promise<void>;
  setBookingCancelHours(hours: 2 | 24 | 48): Promise<void>;
  approveBooking(name: string): Promise<void>;
  acceptPickupOrder(code: string): Promise<void>;
  // Phase 06 Shop
  saveShopDelivery(o: { postcodes: string; minOrderEur?: number; feeEur?: number; orderBefore?: string }): Promise<void>;
  markShopHoldReady(productName: string): Promise<void>;
  shopHoldsText(): Promise<string>;
  // Staff at the counter
  scanCode(code: string): Promise<void>;
  acceptTicket(): Promise<void>;
  refuseTicket(): Promise<void>;
  markReady(code: string): Promise<void>;
  markNotFound(code: string): Promise<void>;
  scanMemberAndGiveStamp(memberCode: string): Promise<void>;
}

export interface Customer {
  nowText(): Promise<string>;
  aboutText(): Promise<string>;
  /** Text of every portal item, cycling through all of them */
  portalTexts(): Promise<string[]>;
  reelTitles(): Promise<string[]>;
  popupText(): Promise<string | null>;
  declinePopup(): Promise<void>;
  orderScreenText(mode?: 'counter' | 'venue' | 'pickup'): Promise<string>;
  /** Places an order and returns its 4-digit code */
  order(o: { items: Record<string, number>; mode?: 'counter' | 'venue' | 'pickup'; where?: string }): Promise<string>;
  orderStatusText(): Promise<string>;
  eventsText(): Promise<string>;
  artistText(name: string): Promise<string>;
  rsvp(gigName: string): Promise<void>;
  book(o: { name: string; persons?: number }): Promise<void>;
  bookGroup(o: { name: string; persons?: number }): Promise<void>;
  bookingScreenText(): Promise<string>;
  myBookingsText(): Promise<string>;
  cancelMyBooking(): Promise<void>;
  orderPickup(o: { items: Record<string, number>; confirmAge?: boolean }): Promise<string>;
  // Phase 06 Shop
  shopCatalogText(): Promise<string>;
  requestShopHold(productName: string): Promise<void>;
  shopHoldsText(): Promise<string>;
  orderShopPickup(o: { productName: string; qty?: number; confirmAge?: boolean }): Promise<string>;
  checkIn(): Promise<void>;
  stillHere(): Promise<void>;
  leave(): Promise<void>;
  /** Moves the session end into the past (demo/test hook) */
  expireSession(): Promise<void>;
  stillHerePromptVisible(): Promise<boolean>;
  chat(text: string): Promise<void>;
  inviteLandingText(): Promise<string>;
  joinViaLatestInvite(o: { name: string; email: string }): Promise<void>;
  addVenueByCode(code: string): Promise<void>;
  myVenuesText(): Promise<string>;
  removeVenue(name: string): Promise<void>;
  stampsText(): Promise<string>;
  inboxText(): Promise<string>;
  headerBackground(): Promise<string>;
  chatAvailableText(): Promise<string>;
}

export interface Drivers { owner: Owner; customer: Customer; close(): Promise<void>; }
