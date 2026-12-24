import { useCallback, useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { attachGuestContacts } from '@/lib/guest';
import {
  mergeBookingSettings,
  type BookingStatus,
  type BookingWaitlistRow,
  type BundleRow,
  type ClosureRow,
  type OpeningHourRow,
  type OrderRow,
  type PortfolioItemRow,
  type ProductRow,
  type ProductVariantRow,
  type ResourceRow,
  type ServiceRow,
  type StaffAbsenceRow,
  type StaffAvailabilityRow,
  type StaffMemberRow,
  type StudioBookingMetaRow,
  type VenueBookingSettings,
  type VenueBookingWindowRow,
} from '@/lib/bookingCore';
import {
  mergeShopSettings,
  type EuHealthClaimRow,
  type ProductHoldRow,
  type ProductKind,
  type ShopSettings,
} from '@/lib/shopCore';
import { mergeOrderingSettings, type VenueOrderingSettings } from '@/lib/orderCode';
import { fetchVenueChatUnreadCount, mergeChatSettings, type VenueChatSettings } from '@/lib/chat';
import { useVenueLiveSync } from '@/lib/useVenueLiveSync';
import type { CrowdLevel } from '@/logic/surfaces';
import {
  DEFAULT_LOOK_SLUG,
  isValidLookSlug,
  type VenueLookSettings,
} from '@/lib/looks';
import type { CategoryTone } from '@/lib/categories';
import {
  DEFAULT_HOST_AVATAR_CONFIG,
  normalizeHostProfile,
  type VenueHostProfile,
} from '@/lib/hostProfile';
import type {
  VenueCheckinSettings,
  VenueWelcomePackState,
} from '@/components/studio/StudioPrimoCodePanel';
import type { HubNotificationRow } from '@/components/hub/HubInboxSheet';

export interface OwnerStaffRow extends StaffMemberRow {
  venue_id: string;
}

export interface OwnerVenuePost {
  id: string;
  type: 'update' | 'offer' | 'primeur' | 'spotlight' | 'live';
  title: string;
  body: string;
  image_url?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  stopped_at?: string | null;
  valid_until?: string | null;
  links?: unknown;
  is_sample?: boolean;
  created_at: string;
}

export interface OwnerVenueRow {
  id: string;
  name: string;
  slug: string;
  category_id?: string | null;
  business_type?: string;
  look_slug?: string | null;
  accent_color?: string | null;
  logo_url?: string | null;
  cover_url?: string | null;
  cover_focal_x?: number | null;
  cover_focal_y?: number | null;
  tagline?: string | null;
  tone?: CategoryTone | null;
  plan?: string | null;
  draft_config?: Record<string, unknown> | null;
  published_config?: Record<string, unknown> | null;
  primo_code?: string | null;
  kbo_number?: string | null;
  status?: string | null;
  address?: string | null;
  postcode?: string | null;
  city?: string | null;
  hours_unknown_acknowledged?: boolean | null;
  pilot_status?: string | null;
  is_demo?: boolean | null;
  created_at?: string | null;
}

export interface OwnerVenueDataState {
  loading: boolean;
  venue: OwnerVenueRow | null;
  membership: OwnerStaffRow | null;
  settings: VenueBookingSettings;
  bookingWindows: VenueBookingWindowRow[];
  welcomePack: VenueWelcomePackState;
  checkinSettings: VenueCheckinSettings;
  crowdLevel: CrowdLevel;
  setCrowdLevel: (level: CrowdLevel) => void;
  crowdBubble: string;
  lookSettings: VenueLookSettings;
  hostProfile: VenueHostProfile | null;
  bookings: StudioBookingMetaRow[];
  waitlist: BookingWaitlistRow[];
  orders: OrderRow[];
  products: ProductRow[];
  productVariants: ProductVariantRow[];
  productHolds: ProductHoldRow[];
  euClaims: EuHealthClaimRow[];
  shopSettings: ShopSettings;
  orderingSettings: VenueOrderingSettings;
  chatSettings: VenueChatSettings;
  chatUnreadCount: number;
  setChatUnreadCount: (count: number) => void;
  categorySlug: string | null;
  categoryCapabilities: string[];
  supportedProductKinds: ProductKind[];
  services: ServiceRow[];
  bundles: BundleRow[];
  portfolio: PortfolioItemRow[];
  resources: ResourceRow[];
  openingHours: OpeningHourRow[];
  closures: ClosureRow[];
  staffAvailability: StaffAvailabilityRow[];
  staffAbsences: StaffAbsenceRow[];
  posts: OwnerVenuePost[];
  staffList: OwnerStaffRow[];
  notifications: HubNotificationRow[];
  reload: () => Promise<void>;
}

/**
 * Strictly-labelled offline preview fixture ("Voorbeeld", is_demo: true)
 * used ONLY when Supabase env vars are not configured in local preview builds.
 */
function buildOfflineOwnerDemoFixture(
  slug: string,
  queryLook?: string | null,
): {
  venue: OwnerVenueRow;
  membership: OwnerStaffRow;
  host: VenueHostProfile;
  bookings: StudioBookingMetaRow[];
  orders: OrderRow[];
  products: ProductRow[];
  posts: OwnerVenuePost[];
  resources: ResourceRow[];
  openingHours: OpeningHourRow[];
  notifications: HubNotificationRow[];
} | null {
  if (slug !== 'cafe-de-linde') return null;
  const lookSlug = queryLook && isValidLookSlug(queryLook) ? queryLook : DEFAULT_LOOK_SLUG;
  const todayIso = new Date().toISOString().slice(0, 10);
  const created7DaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  return {
    venue: {
      id: 'demo-cafe-de-linde',
      name: 'Café De Linde (Voorbeeld)',
      slug: 'cafe-de-linde',
      business_type: 'horeca',
      look_slug: lookSlug,
      accent_color: '#FFCB21',
      tagline: 'Je vaste plek voor koffie, lunch en een glas op het terras.',
      tone: 'normal',
      plan: 'pro',
      primo_code: '7K4Q2M',
      kbo_number: null,
      status: 'published',
      address: 'Grote Markt 12',
      postcode: '2300',
      city: 'Turnhout',
      hours_unknown_acknowledged: false,
      pilot_status: 'pilot',
      is_demo: true,
      created_at: created7DaysAgo,
    },
    membership: {
      venue_id: 'demo-cafe-de-linde',
      user_id: 'demo-owner',
      role: 'owner',
      display_name: 'Rita (Voorbeeld)',
      active: true,
    },
    host: {
      name: 'Rita',
      role: 'de bazin',
      since: 'Achter de toog sinds 1987',
      hello: 'Zet je waar je wil, ik kom zo bij je.',
      pick: 'Croque De Linde',
      pick_why: 'Met huisgemaakte ham en krokant brood.',
      why: 'Sinds 1987 de huiskamer op de Grote Markt.',
      note: 'Vrijdag zet ik zelf verse soep op het vuur.',
      facts: ['Op zondag draait de platenspeler.'],
      avatar_mode: 'svg',
      avatar_config: { ...DEFAULT_HOST_AVATAR_CONFIG },
      avatar_url: null,
      published: true,
    },
    bookings: [
      {
        id: 'demo-bk-1',
        venue_id: 'demo-cafe-de-linde',
        customer_id: null,
        customer_display_name: 'Lotte (Voorbeeld)',
        customer_no_show_count: 0,
        kind: 'table',
        service_id: null,
        service_name: null,
        staff_id: null,
        staff_name: null,
        resource_id: null,
        resource_name: 'Tafel 2',
        series_id: null,
        series_remaining: null,
        start_at: `${todayIso}T18:30:00.000Z`,
        end_at: `${todayIso}T20:00:00.000Z`,
        party_size: 4,
        status: 'confirmed',
        notes: null,
        place_preference: null,
        wishes: [],
        is_group_request: false,
        duo_booking: false,
        recurrence_rule: null,
        extra_fields: {},
      },
      {
        id: 'demo-bk-2',
        venue_id: 'demo-cafe-de-linde',
        customer_id: null,
        customer_display_name: 'Familie Peeters (Voorbeeld)',
        customer_no_show_count: 0,
        kind: 'table',
        service_id: null,
        service_name: null,
        staff_id: null,
        staff_name: null,
        resource_id: null,
        resource_name: 'Tafel 4',
        series_id: null,
        series_remaining: null,
        start_at: `${todayIso}T19:00:00.000Z`,
        end_at: `${todayIso}T21:00:00.000Z`,
        party_size: 6,
        status: 'confirmed',
        notes: null,
        place_preference: null,
        wishes: [],
        is_group_request: false,
        duo_booking: false,
        recurrence_rule: null,
        extra_fields: {},
      },
    ],
    orders: [
      {
        id: 'demo-ord-1',
        venue_id: 'demo-cafe-de-linde',
        customer_id: null,
        customer_name: 'Sam (Voorbeeld)',
        order_code: '4821',
        fulfilment: 'pickup',
        order_mode: 'pickup',
        slot_start: `${todayIso}T17:30:00.000Z`,
        slot_end: `${todayIso}T17:45:00.000Z`,
        total_cents: 1350,
        requires_age: 'none',
        age_confirmed: false,
        age_verified_at_pickup: false,
        status: 'accepted',
        notes: null,
        rejected_reason: null,
        created_at: `${todayIso}T16:15:00.000Z`,
        order_items: [],
      },
    ],
    products: [
      {
        id: 'demo-p-1',
        venue_id: 'demo-cafe-de-linde',
        name: 'Croque De Linde',
        description: 'Met huisgemaakte ham (Voorbeeld)',
        image_url: null,
        category: 'Lunch',
        base_price_cents: 1350,
        unit: 'piece',
        stock_mode: 'none',
        stock_qty: 0,
        allergens: [],
        age_restricted: 'none',
        allow_prerequest: false,
        featured: true,
        is_sample: true,
        active: true,
        sort_order: 1,
      },
    ],
    posts: [
      {
        id: 'demo-post-1',
        type: 'offer',
        title: 'Wintercocktail: Speculoos Sour',
        body: 'Nieuw deze week aan de toog (Voorbeeld)',
        image_url: null,
        is_sample: true,
        created_at: `${todayIso}T09:00:00.000Z`,
      },
      {
        id: 'demo-post-2',
        type: 'primeur',
        title: 'Vers getapt herfstbier',
        body: 'Zolang het vat strekt (Voorbeeld)',
        image_url: null,
        is_sample: true,
        created_at: `${todayIso}T08:00:00.000Z`,
      },
    ],
    resources: [
      {
        id: 'demo-res-1',
        venue_id: 'demo-cafe-de-linde',
        kind: 'table',
        name: 'Tafel 1',
        capacity: 4,
        active: true,
        rentable_to_starters: false,
        sort_order: 1,
      },
    ],
    openingHours: [1, 2, 3, 4, 5, 6].map((wd) => ({
      id: `demo-oh-${wd}`,
      venue_id: 'demo-cafe-de-linde',
      weekday: wd,
      opens: '10:00',
      closes: '23:00',
    })),
    notifications: [
      {
        id: 'demo-notif-1',
        template: 'booking.confirmed',
        payload: { message: 'Nieuwe reservatie: Familie Peeters, 6 pers. (Voorbeeld)' },
        created_at: `${todayIso}T10:00:00.000Z`,
      },
    ],
  };
}

/**
 * Shared owner venue loader for /zaak/:slug and /studio/:slug.
 * Enforces identical queries, RLS, and realtime sync (`useVenueLiveSync`).
 */
export function useOwnerVenueData(
  slug: string,
  userId: string | null,
  options?: { queryLook?: string | null },
): OwnerVenueDataState {
  const queryLook = options?.queryLook ?? null;

  const [loading, setLoading] = useState(true);
  const [venue, setVenue] = useState<OwnerVenueRow | null>(null);
  const [membership, setMembership] = useState<OwnerStaffRow | null>(null);
  const [settings, setSettings] = useState<VenueBookingSettings>(() =>
    mergeBookingSettings('horeca', null),
  );
  const [bookingWindows, setBookingWindows] = useState<VenueBookingWindowRow[]>([]);
  const [welcomePack, setWelcomePack] = useState<VenueWelcomePackState>({
    status: 'todo',
    delivery_method: null,
    delivered_at: null,
    reorder_requested_at: null,
  });
  const [checkinSettings, setCheckinSettings] = useState<VenueCheckinSettings>({
    session_hours: 3,
    checkin_via_code_paused: false,
    table_numbers_enabled: false,
  });
  const [crowdLevel, setCrowdLevel] = useState<CrowdLevel>(1);
  const [crowdBubble, setCrowdBubble] = useState<string>('');
  const [lookSettings, setLookSettings] = useState<VenueLookSettings>({});
  const [hostProfile, setHostProfile] = useState<VenueHostProfile | null>(null);
  const [bookings, setBookings] = useState<StudioBookingMetaRow[]>([]);
  const [waitlist, setWaitlist] = useState<BookingWaitlistRow[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [productVariants, setProductVariants] = useState<ProductVariantRow[]>([]);
  const [productHolds, setProductHolds] = useState<ProductHoldRow[]>([]);
  const [euClaims, setEuClaims] = useState<EuHealthClaimRow[]>([]);
  const [shopSettings, setShopSettings] = useState<ShopSettings>(() => mergeShopSettings(null));
  const [orderingSettings, setOrderingSettings] = useState<VenueOrderingSettings>(() =>
    mergeOrderingSettings(null),
  );
  const [chatSettings, setChatSettings] = useState<VenueChatSettings>(() => mergeChatSettings(null));
  const [chatUnreadCount, setChatUnreadCount] = useState(0);
  const [categorySlug, setCategorySlug] = useState<string | null>(null);
  const [categoryCapabilities, setCategoryCapabilities] = useState<string[]>([]);
  const [supportedProductKinds, setSupportedProductKinds] = useState<ProductKind[]>([]);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [bundles, setBundles] = useState<BundleRow[]>([]);
  const [portfolio, setPortfolio] = useState<PortfolioItemRow[]>([]);
  const [resources, setResources] = useState<ResourceRow[]>([]);
  const [openingHours, setOpeningHours] = useState<OpeningHourRow[]>([]);
  const [closures, setClosures] = useState<ClosureRow[]>([]);
  const [staffAvailability, setStaffAvailability] = useState<StaffAvailabilityRow[]>([]);
  const [staffAbsences, setStaffAbsences] = useState<StaffAbsenceRow[]>([]);
  const [posts, setPosts] = useState<OwnerVenuePost[]>([]);
  const [staffList, setStaffList] = useState<OwnerStaffRow[]>([]);
  const [notifications, setNotifications] = useState<HubNotificationRow[]>([]);

  const reload = useCallback(async () => {
    if (!slug) {
      setLoading(false);
      return;
    }

    if (!isSupabaseConfigured) {
      const demo = buildOfflineOwnerDemoFixture(slug, queryLook);
      if (demo) {
        setVenue(demo.venue);
        setMembership(demo.membership);
        setHostProfile(demo.host);
        setBookings(demo.bookings);
        setOrders(demo.orders);
        setProducts(demo.products);
        setPosts(demo.posts);
        setResources(demo.resources);
        setOpeningHours(demo.openingHours);
        setNotifications(demo.notifications);
        setCategorySlug('cafe');
        setCrowdLevel(1);
        setCrowdBubble('');
      } else {
        setVenue(null);
        setMembership(null);
      }
      setLoading(false);
      return;
    }

    if (!userId) {
      setLoading(false);
      return;
    }

    const { data: vData } = await supabase
      .from('venues')
      .select(
        'id, name, slug, category_id, business_type, look_slug, accent_color, logo_url, cover_url, cover_focal_x, cover_focal_y, tagline, tone, plan, draft_config, published_config, primo_code, kbo_number, status, address, postcode, city, hours_unknown_acknowledged, pilot_status, is_demo, created_at',
      )
      .eq('slug', slug)
      .maybeSingle();

    if (!vData) {
      setVenue(null);
      setMembership(null);
      setLoading(false);
      return;
    }

    const v = vData as OwnerVenueRow;
    setVenue(v);

    const { data: myStaff } = await supabase
      .from('venue_staff')
      .select('venue_id, user_id, role, display_name, active')
      .eq('venue_id', v.id)
      .eq('user_id', userId)
      .maybeSingle();

    const activeMember = myStaff && (myStaff as OwnerStaffRow).active ? (myStaff as OwnerStaffRow) : null;
    setMembership(activeMember);

    if (!activeMember) {
      setLoading(false);
      return;
    }

    const [
      metaBookingsRes,
      rawBookingsRes,
      postsRes,
      staffRes,
      settingsRes,
      waitlistRes,
      ordersRes,
      productsRes,
      servicesRes,
      bundlesRes,
      portfolioRes,
      resourcesRes,
      hoursRes,
      closuresRes,
      staffAvailRes,
      staffAbsRes,
      windowsRes,
      welcomePackRes,
      liveRes,
      variantsRes,
      holdsRes,
      claimsRes,
      categoryRes,
      hostRes,
      notifRes,
      chatUnreadRes,
    ] = await Promise.all([
      supabase.rpc('get_venue_bookings_with_meta', { p_venue_id: v.id, p_limit: 20, p_offset: 0 }),
      supabase
        .from('bookings')
        .select('id, customer_id, kind, start_at, end_at, party_size, service_name, status, notes')
        .eq('venue_id', v.id)
        .order('start_at', { ascending: false })
        .limit(20),
      supabase
        .from('posts')
        .select('id, type, title, body, image_url, starts_at, ends_at, stopped_at, valid_until, links, is_sample, created_at')
        .eq('venue_id', v.id)
        .order('created_at', { ascending: false })
        .limit(30),
      supabase
        .from('venue_staff')
        .select('venue_id, user_id, role, display_name, active')
        .eq('venue_id', v.id),
      supabase
        .from('venue_settings')
        .select('booking, checkin, look, shop, ordering, chat')
        .eq('venue_id', v.id)
        .maybeSingle(),
      supabase
        .from('booking_waitlist')
        .select('*')
        .eq('venue_id', v.id)
        .order('created_at', { ascending: false })
        .limit(20),
      supabase
        .from('orders')
        .select('*, order_items(*)')
        .eq('venue_id', v.id)
        .order('created_at', { ascending: false })
        .limit(50),
      supabase
        .from('products')
        .select('*')
        .eq('venue_id', v.id)
        .order('sort_order', { ascending: true })
        .limit(50),
      supabase
        .from('services')
        .select('*')
        .eq('venue_id', v.id)
        .order('sort_order', { ascending: true })
        .limit(20),
      supabase
        .from('bundles')
        .select('*, bundle_items(*)')
        .eq('venue_id', v.id)
        .eq('active', true)
        .order('sort_order', { ascending: true })
        .limit(20),
      supabase
        .from('venue_portfolio_items')
        .select('*')
        .eq('venue_id', v.id)
        .order('sort_order', { ascending: true })
        .limit(20),
      supabase
        .from('resources')
        .select('*')
        .eq('venue_id', v.id)
        .order('sort_order', { ascending: true })
        .limit(20),
      supabase
        .from('opening_hours')
        .select('*')
        .eq('venue_id', v.id)
        .order('weekday', { ascending: true }),
      supabase
        .from('closures')
        .select('*')
        .eq('venue_id', v.id)
        .order('date_from', { ascending: true })
        .limit(20),
      supabase.from('staff_availability').select('*').eq('venue_id', v.id).limit(50),
      supabase
        .from('staff_absences')
        .select('*')
        .eq('venue_id', v.id)
        .order('start_at', { ascending: false })
        .limit(20),
      supabase
        .from('venue_booking_windows')
        .select('id, venue_id, kind, max_days_ahead, min_lead_minutes')
        .eq('venue_id', v.id),
      supabase
        .from('welcome_packs')
        .select('status, delivery_method, delivered_at, reorder_requested_at')
        .eq('venue_id', v.id)
        .maybeSingle(),
      supabase
        .from('venue_live')
        .select('crowd_level, bubble')
        .eq('venue_id', v.id)
        .maybeSingle(),
      supabase
        .from('product_variants')
        .select('*')
        .eq('venue_id', v.id)
        .order('sort_order', { ascending: true })
        .limit(100),
      supabase
        .from('product_holds')
        .select('*')
        .eq('venue_id', v.id)
        .order('created_at', { ascending: false })
        .limit(50),
      supabase
        .from('eu_health_claims')
        .select('*')
        .order('sort_order', { ascending: true }),
      v.category_id
        ? supabase
            .from('categories')
            .select('slug, extra_capabilities, labels, preorder_default')
            .eq('id', v.category_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      supabase
        .from('venue_hosts')
        .select(
          'name, role, since, hello, pick, pick_why, why, note, facts, avatar_mode, avatar_config, avatar_url, avatar_popart_grid_url, show_popart_grid, published',
        )
        .eq('venue_id', v.id)
        .maybeSingle(),
      supabase
        .from('notifications')
        .select('id, template, payload, created_at, read_at')
        .eq('recipient_user_id', userId)
        .eq('venue_id', v.id)
        .eq('channel', 'in_app')
        .order('created_at', { ascending: false })
        .limit(20),
      fetchVenueChatUnreadCount(v.id),
    ]);

    if (!metaBookingsRes.error && Array.isArray(metaBookingsRes.data)) {
      // P14: guest e-mail/phone for guest bookings (bookings RLS: venue members only)
      setBookings(await attachGuestContacts(metaBookingsRes.data as StudioBookingMetaRow[]));
    } else {
      const fallbackRaw = (rawBookingsRes.data as Array<Record<string, unknown>> | null) ?? [];
      setBookings(
        fallbackRaw.map((r) => ({
          id: String(r.id),
          venue_id: v.id,
          customer_id: (r.customer_id as string | null) ?? null,
          customer_display_name: String(r.customer_name ?? ''),
          customer_no_show_count: 0,
          kind: (r.kind as StudioBookingMetaRow['kind']) ?? 'table',
          service_id: null,
          service_name: (r.service_name as string | null) ?? null,
          staff_id: null,
          staff_name: null,
          resource_id: null,
          resource_name: null,
          series_id: null,
          series_remaining: null,
          start_at: String(r.start_at),
          end_at: String(r.end_at ?? r.start_at),
          party_size: Number(r.party_size ?? 2),
          status: (r.status as BookingStatus) ?? 'requested',
          notes: (r.notes as string | null) ?? null,
          place_preference: null,
          wishes: [],
          is_group_request: false,
          duo_booking: false,
          recurrence_rule: null,
          extra_fields: {},
        })),
      );
    }

    setPosts((postsRes.data as OwnerVenuePost[] | null) ?? []);
    setStaffList(Array.isArray(staffRes.data) ? (staffRes.data as OwnerStaffRow[]) : []);

    const rawCheckin = (settingsRes.data as { checkin?: Partial<VenueCheckinSettings> } | null)
      ?.checkin;
    setCheckinSettings({
      session_hours: Number(rawCheckin?.session_hours ?? 3),
      checkin_via_code_paused: Boolean(rawCheckin?.checkin_via_code_paused ?? false),
      table_numbers_enabled: Boolean(rawCheckin?.table_numbers_enabled ?? false),
    });

    const rawLook = (settingsRes.data as { look?: VenueLookSettings } | null)?.look;
    setLookSettings(rawLook ?? {});

    const catMeta = categoryRes.data as {
      slug?: string;
      extra_capabilities?: string[];
      labels?: { product_kinds?: string[] };
      preorder_default?: string | null;
    } | null;
    const resolvedCatSlug = catMeta?.slug ?? null;
    setCategorySlug(resolvedCatSlug);
    setSettings(
      mergeBookingSettings(
        v.business_type ?? 'horeca',
        (settingsRes.data as { booking?: Partial<VenueBookingSettings> } | null)?.booking,
        resolvedCatSlug,
      ),
    );
    const caps = Array.isArray(catMeta?.extra_capabilities) ? catMeta.extra_capabilities : [];
    setCategoryCapabilities(caps);
    const kindsRaw = Array.isArray(catMeta?.labels?.product_kinds)
      ? (catMeta.labels.product_kinds.filter(
          (k) => k === 'verzorging' || k === 'voeding' || k === 'supplement' || k === 'general',
        ) as ProductKind[])
      : [];
    setSupportedProductKinds(kindsRaw);
    const rawShop = (settingsRes.data as { shop?: Partial<ShopSettings> } | null)?.shop;
    setShopSettings(mergeShopSettings(rawShop, caps));
    const rawOrdering = (settingsRes.data as { ordering?: Partial<VenueOrderingSettings> } | null)
      ?.ordering;
    setOrderingSettings(mergeOrderingSettings(rawOrdering, catMeta?.preorder_default));
    const rawChat = (settingsRes.data as { chat?: unknown } | null)?.chat;
    setChatSettings(mergeChatSettings(rawChat));
    setChatUnreadCount(chatUnreadRes);
    setProductVariants((variantsRes.data as ProductVariantRow[] | null) ?? []);
    setProductHolds((holdsRes.data as ProductHoldRow[] | null) ?? []);
    setEuClaims((claimsRes.data as EuHealthClaimRow[] | null) ?? []);
    setHostProfile(normalizeHostProfile(hostRes?.data ?? null));

    if (welcomePackRes.data) {
      const wp = welcomePackRes.data as VenueWelcomePackState;
      setWelcomePack({
        status: wp.status ?? 'todo',
        delivery_method: wp.delivery_method ?? null,
        delivered_at: wp.delivered_at ?? null,
        reorder_requested_at: wp.reorder_requested_at ?? null,
      });
    }

    const liveRow = liveRes.data as { crowd_level?: number; bubble?: string } | null;
    if (liveRow && typeof liveRow.crowd_level === 'number') {
      setCrowdLevel(Math.max(0, Math.min(3, liveRow.crowd_level)) as CrowdLevel);
      setCrowdBubble(liveRow.bubble ?? '');
    }

    setWaitlist((waitlistRes.data as BookingWaitlistRow[] | null) ?? []);
    setOrders((ordersRes.data as OrderRow[] | null) ?? []);
    setProducts((productsRes.data as ProductRow[] | null) ?? []);
    setServices((servicesRes.data as ServiceRow[] | null) ?? []);
    setBundles((bundlesRes.data as BundleRow[] | null) ?? []);
    setPortfolio((portfolioRes.data as PortfolioItemRow[] | null) ?? []);
    setResources((resourcesRes.data as ResourceRow[] | null) ?? []);
    setOpeningHours((hoursRes.data as OpeningHourRow[] | null) ?? []);
    setClosures((closuresRes.data as ClosureRow[] | null) ?? []);
    setStaffAvailability((staffAvailRes.data as StaffAvailabilityRow[] | null) ?? []);
    setBookingWindows(
      Array.isArray(windowsRes.data) ? (windowsRes.data as VenueBookingWindowRow[]) : [],
    );
    setStaffAbsences((staffAbsRes.data as StaffAbsenceRow[] | null) ?? []);
    setNotifications(
      Array.isArray(notifRes?.data) ? (notifRes.data as HubNotificationRow[]) : [],
    );
    setLoading(false);
  }, [slug, userId, queryLook]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useVenueLiveSync(venue?.id, reload);

  return {
    loading,
    venue,
    membership,
    settings,
    bookingWindows,
    welcomePack,
    checkinSettings,
    crowdLevel,
    setCrowdLevel,
    crowdBubble,
    lookSettings,
    hostProfile,
    bookings,
    waitlist,
    orders,
    products,
    productVariants,
    productHolds,
    euClaims,
    shopSettings,
    orderingSettings,
    chatSettings,
    chatUnreadCount,
    setChatUnreadCount,
    categorySlug,
    categoryCapabilities,
    supportedProductKinds,
    services,
    bundles,
    portfolio,
    resources,
    openingHours,
    closures,
    staffAvailability,
    staffAbsences,
    posts,
    staffList,
    notifications,
    reload,
  };
}
