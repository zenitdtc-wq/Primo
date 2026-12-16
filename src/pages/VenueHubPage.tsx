import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useAuth } from '@/auth/AuthProvider';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsDateTime } from '@/lib/datetime';
import {
  formatPriceCents,
  mapBookingErrorToI18nKey,
  mergeBookingSettings,
  type BookableStaffRow,
  type BookingWaitlistRow,
  type BundleRow,
  type CustomerAddressRow,
  type CustomerSeriesRow,
  type OrderRow,
  type PortfolioItemRow,
  type ProductRow,
  type ProductVariantRow,
  type ServiceRow,
  type VenueBookingSettings,
  type VenueBookingWindowRow,
} from '@/lib/bookingCore';
import {
  buildAlgemeneWinkelDemoProducts,
  mergeShopSettings,
  type EuHealthClaimRow,
  type ProductHoldRow,
  type ShopSettings,
} from '@/lib/shopCore';
import {
  mergeOrderingSettings,
  type VenueOrderingSettings,
} from '@/lib/orderCode';
import { useVenueLiveSync } from '@/lib/useVenueLiveSync';
import { crowdLabelFor, type CrowdLevel } from '@/logic/surfaces';
import {
  DEFAULT_LOOK_SLUG,
  getLookBySlug,
  isValidLookSlug,
  resolveBusinessTypeCtas,
  resolveEffectiveLookSlug,
  STANDARD_LOOKS,
  type LookBackgroundMode,
  type LookEdgesMode,
  type LookGlareMode,
  type VenueLookSettings,
} from '@/lib/looks';
import { getLookReferenceSample } from '@/lib/lookReferenceSamples';
import type { CategoryTone } from '@/lib/categories';
import { LookProvider } from '@/components/looks/LookProvider';
import {
  LookHubRenderer,
  type HubInfoPart,
  type HubListRow,
  type HubPrimeurSummary,
} from '@/components/looks/LookHubRenderer';
import { VenueActionDrawer, VenueActionMenu, type DrawerMenuItem } from '@/components/VenueActionDrawer';
import { BookingFlow, type HubBookingSummary } from '@/components/booking/BookingFlow';
import { MyBookingsPanel } from '@/components/booking/MyBookingsPanel';
import { HorecaMenuAndOrder } from '@/components/horeca/HorecaMenuAndOrder';
import { ShopCatalogAndOrder } from '@/components/shop/ShopCatalogAndOrder';
import { PortfolioGallery } from '@/components/afspraak/PortfolioGallery';

interface VenueRow {
  id: string;
  slug: string;
  name: string;
  category_id?: string | null;
  business_type: string;
  look_slug: string;
  accent_color?: string | null;
  cover_url?: string | null;
  cover_focal_x?: number | null;
  cover_focal_y?: number | null;
  tone?: CategoryTone | null;
  plan?: string | null;
  draft_config?: Record<string, unknown> | null;
  published_config?: Record<string, unknown> | null;
  tagline: string;
  address: string | null;
  postcode: string | null;
  city: string | null;
  show_address: boolean;
  is_demo: boolean;
}

interface PostRow {
  id: string;
  type: 'update' | 'offer';
  title: string;
  body: string;
  valid_until: string | null;
  is_sample: boolean;
  created_at: string;
}

interface LoyaltyProgramRow {
  stamps_required: number;
  reward_text: string;
}

interface CategoryMetaRow {
  name_nl?: string;
  name_en?: string;
  tone?: CategoryTone;
  extra_capabilities?: string[];
  extra_fields_schema?: Record<string, unknown>;
  preorder_default?: string | null;
}

type HubDrawerMode = null | 'book' | 'order' | 'hold' | 'mybook' | 'stamps';

/**
 * Offline demo preview fixture (strictly labelled is_demo: true / "Voorbeeld")
 * used ONLY when Supabase env vars are not configured on local preview builds.
 */
function buildOfflineDemoFixture(slug: string): {
  venue: VenueRow;
  categoryLabel: string;
  posts: PostRow[];
  products: ProductRow[];
  program: LoyaltyProgramRow;
  shopSettings?: ShopSettings;
  orderingSettings?: VenueOrderingSettings;
} | null {
  if (slug === 'winkel-voorbeeld') {
    return {
      venue: {
        id: 'demo-winkel-voorbeeld',
        slug: 'winkel-voorbeeld',
        name: 'De Buurtwinkel (Voorbeeld)',
        business_type: 'shop',
        look_slug: 'markt',
        accent_color: '#C98B2B',
        cover_url: null,
        cover_focal_x: 0.5,
        cover_focal_y: 0.5,
        tone: 'normal',
        tagline: 'Handgemaakte zeep, kastanjehoning, losse thee en dagelijkse verzorging.',
        address: 'Gasthuisstraat 18',
        postcode: '2300',
        city: 'Turnhout',
        show_address: true,
        is_demo: true,
      },
      categoryLabel: 'Algemene winkel',
      posts: [
        {
          id: 'demo-shop-post-1',
          type: 'offer',
          title: 'Nieuw binnen: verse muntthee',
          body: 'Vraag vooraf aan of hou er een voor jou opzij (Voorbeeld)',
          valid_until: null,
          is_sample: true,
          created_at: '2026-12-10T09:00:00.000Z',
        },
      ],
      products: buildAlgemeneWinkelDemoProducts('demo-winkel-voorbeeld'),
      program: {
        stamps_required: 10,
        reward_text: 'Gratis handgemaakte zeep',
      },
      shopSettings: mergeShopSettings({
        pickup_enabled: true,
        delivery_enabled: true,
        delivery_postcodes: ['2300', '2340'],
        delivery_min_order_cents: 2000,
        delivery_fee_cents: 350,
        delivery_weekdays: [2, 4, 6],
        order_before_time: '16:00',
        hold_enabled: true,
        gift_message_enabled: true,
      }),
      orderingSettings: mergeOrderingSettings({ preorder_enabled: true, min_lead_min: 15, max_per_slot: 8 }),
    };
  }
  if (slug !== 'cafe-de-linde') return null;
  return {
    venue: {
      id: 'demo-cafe-de-linde',
      slug: 'cafe-de-linde',
      name: 'Café De Linde',
      business_type: 'horeca',
      look_slug: DEFAULT_LOOK_SLUG,
      accent_color: '#FFCB21',
      cover_url: null,
      cover_focal_x: 0.5,
      cover_focal_y: 0.5,
      tone: 'normal',
      tagline: 'Je vaste plek voor koffie, lunch en een glas op het terras.',
      address: 'Grote Markt 12',
      postcode: '2300',
      city: 'Turnhout',
      show_address: true,
      is_demo: true,
    },
    categoryLabel: 'Café · Brasserie',
    posts: [
      {
        id: 'demo-post-1',
        type: 'offer',
        title: 'Wintercocktail: Speculoos Sour',
        body: '28 van 40 willen proeven · nog 4 dagen',
        valid_until: null,
        is_sample: true,
        created_at: '2026-12-05T10:00:00.000Z',
      },
    ],
    products: [
      {
        id: 'demo-p1',
        venue_id: 'demo-cafe-de-linde',
        name: 'Croque De Linde',
        description: 'met huisgemaakte ham',
        image_url: null,
        category: 'Lunch',
        base_price_cents: 1350,
        unit: 'piece',
        stock_mode: 'none',
        stock_qty: 0,
        allergens: [],
        age_restricted: 'none',
        allow_prerequest: false,
        active: true,
        sort_order: 1,
      },
      {
        id: 'demo-p2',
        venue_id: 'demo-cafe-de-linde',
        name: 'Soep van de dag',
        description: 'met brood',
        image_url: null,
        category: 'Lunch',
        base_price_cents: 650,
        unit: 'piece',
        stock_mode: 'none',
        stock_qty: 0,
        allergens: [],
        age_restricted: 'none',
        allow_prerequest: false,
        active: true,
        sort_order: 2,
      },
      {
        id: 'demo-p3',
        venue_id: 'demo-cafe-de-linde',
        name: 'Kaaskroketten',
        description: '2 stuks, slaatje',
        image_url: null,
        category: 'Lunch',
        base_price_cents: 1400,
        unit: 'piece',
        stock_mode: 'none',
        stock_qty: 0,
        allergens: [],
        age_restricted: 'none',
        allow_prerequest: false,
        active: true,
        sort_order: 3,
      },
    ],
    program: {
      stamps_required: 10,
      reward_text: 'Gratis koffie of frisdrank',
    },
    orderingSettings: mergeOrderingSettings({ preorder_enabled: true, min_lead_min: 15, max_per_slot: 8 }),
  };
}

export function VenueHubPage() {
  const { slug = '' } = useParams();
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('invite');
  const queryLookParam = searchParams.get('look');
  const navigate = useNavigate();
  const intl = useIntl();
  const { locale } = useLocale();
  const { user, profile } = useAuth();
  const userId = user?.id ?? null;

  // Reference sample preview (/v/sample-<lookSlug>) for Step C visual parity QA (always labelled "Voorbeeld")
  const sampleLookMatch = slug.startsWith('sample-')
    ? STANDARD_LOOKS.find((l) => `sample-${l.slug}` === slug) ?? null
    : null;

  const [venue, setVenue] = useState<VenueRow | null>(null);
  const [lookSettings, setLookSettings] = useState<VenueLookSettings>({});
  const [settings, setSettings] = useState<VenueBookingSettings>(() =>
    mergeBookingSettings('horeca', null),
  );
  const [bookingWindows, setBookingWindows] = useState<VenueBookingWindowRow[]>([]);
  const [crowdLevel, setCrowdLevel] = useState<CrowdLevel>(1);
  const [crowdBubble, setCrowdBubble] = useState<string>('');
  const [pageView, setPageView] = useState<'now' | 'about'>('now');
  const [categorySchema, setCategorySchema] = useState<Record<string, unknown> | null>(null);
  const [categoryLabel, setCategoryLabel] = useState<string>('');
  const [categoryTone, setCategoryTone] = useState<CategoryTone>('normal');
  const [categoryCapabilities, setCategoryCapabilities] = useState<string[]>([]);
  const [shopSettings, setShopSettings] = useState<ShopSettings>(() => mergeShopSettings(null));
  const [orderingSettings, setOrderingSettings] = useState<VenueOrderingSettings>(() =>
    mergeOrderingSettings(null),
  );
  const [posts, setPosts] = useState<PostRow[]>([]);
  const [program, setProgram] = useState<LoyaltyProgramRow | null>(null);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [bookableStaff, setBookableStaff] = useState<BookableStaffRow[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [variants, setVariants] = useState<ProductVariantRow[]>([]);
  const [bundles, setBundles] = useState<BundleRow[]>([]);
  const [euClaims, setEuClaims] = useState<EuHealthClaimRow[]>([]);
  const [portfolio, setPortfolio] = useState<PortfolioItemRow[]>([]);
  const [hasOpeningHours, setHasOpeningHours] = useState(false);

  const [following, setFollowing] = useState(false);
  const [stamps, setStamps] = useState(0);
  const [myBookings, setMyBookings] = useState<HubBookingSummary[]>([]);
  const [myWaitlist, setMyWaitlist] = useState<BookingWaitlistRow[]>([]);
  const [mySeries, setMySeries] = useState<CustomerSeriesRow[]>([]);
  const [myOrders, setMyOrders] = useState<OrderRow[]>([]);
  const [myHolds, setMyHolds] = useState<ProductHoldRow[]>([]);
  const [myAddresses, setMyAddresses] = useState<CustomerAddressRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<HubDrawerMode>(null);
  const [reschedulingBooking, setReschedulingBooking] = useState<HubBookingSummary | null>(null);

  const loadHub = useCallback(async () => {
    if (!slug || sampleLookMatch) {
      setLoading(false);
      return;
    }

    if (!isSupabaseConfigured) {
      const demo = buildOfflineDemoFixture(slug);
      if (demo) {
        setVenue(demo.venue);
        setCategoryLabel(demo.categoryLabel);
        setPosts(demo.posts);
        setProducts(demo.products);
        setProgram(demo.program);
        if (demo.shopSettings) setShopSettings(demo.shopSettings);
        if (demo.orderingSettings) setOrderingSettings(demo.orderingSettings);
        setStamps(3);
        setHasOpeningHours(true);
      } else {
        setVenue(null);
      }
      setLoading(false);
      return;
    }

    const { data: venueData, error: venueErr } = await supabase
      .from('venues')
      .select(
        'id, slug, name, category_id, business_type, look_slug, accent_color, cover_url, cover_focal_x, cover_focal_y, tone, plan, draft_config, published_config, tagline, address, postcode, city, show_address, is_demo',
      )
      .eq('slug', slug)
      .maybeSingle();

    if (venueErr || !venueData) {
      const demo = buildOfflineDemoFixture(slug);
      if (demo) {
        setVenue(demo.venue);
        setCategoryLabel(demo.categoryLabel);
        setPosts(demo.posts);
        setProducts(demo.products);
        setProgram(demo.program);
        if (demo.shopSettings) setShopSettings(demo.shopSettings);
        if (demo.orderingSettings) setOrderingSettings(demo.orderingSettings);
        setStamps(3);
        setHasOpeningHours(true);
      } else {
        setVenue(null);
      }
      setLoading(false);
      return;
    }

    const v = venueData as VenueRow;
    setVenue(v);

    const [
      postsRes,
      progRes,
      servicesRes,
      hoursRes,
      settingsRes,
      productsRes,
      variantsRes,
      portfolioRes,
      staffRes,
      categoryRes,
      windowsRes,
      liveRes,
      bundlesRes,
      claimsRes,
    ] = await Promise.all([
      supabase
        .from('posts')
        .select('id, type, title, body, valid_until, is_sample, created_at')
        .eq('venue_id', v.id)
        .order('created_at', { ascending: false })
        .limit(20),
      supabase
        .from('loyalty_programs')
        .select('stamps_required, reward_text')
        .eq('venue_id', v.id)
        .eq('active', true)
        .maybeSingle(),
      supabase
        .from('services')
        .select(
          'id, venue_id, name, description, duration_min, buffer_min, price_cents, price_from, staff_ids, resource_type, location_mode, active, sort_order, extra_fields_schema',
        )
        .eq('venue_id', v.id)
        .eq('active', true)
        .order('sort_order', { ascending: true })
        .limit(20),
      supabase.from('opening_hours').select('id').eq('venue_id', v.id).limit(1),
      supabase.from('venue_settings').select('booking, look, shop, ordering').eq('venue_id', v.id).maybeSingle(),
      supabase
        .from('products')
        .select('*')
        .eq('venue_id', v.id)
        .eq('active', true)
        .order('sort_order', { ascending: true })
        .limit(50),
      supabase
        .from('product_variants')
        .select('id, product_id, venue_id, name, price_delta_cents, stock_qty, active, sort_order')
        .eq('venue_id', v.id)
        .eq('active', true)
        .order('sort_order', { ascending: true })
        .limit(100),
      supabase
        .from('venue_portfolio_items')
        .select(
          'id, venue_id, service_id, title, caption, before_image_url, after_image_url, before_focal_x, before_focal_y, after_focal_x, after_focal_y, consent_confirmed, is_sample, sort_order, active',
        )
        .eq('venue_id', v.id)
        .eq('active', true)
        .order('sort_order', { ascending: true })
        .limit(20),
      supabase.rpc('get_venue_bookable_staff', { p_venue_id: v.id }),
      v.category_id
        ? supabase
            .from('categories')
            .select('name_nl, name_en, tone, extra_capabilities, extra_fields_schema, preorder_default')
            .eq('id', v.category_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      supabase
        .from('venue_booking_windows')
        .select('id, venue_id, kind, max_days_ahead, min_lead_minutes')
        .eq('venue_id', v.id),
      supabase
        .from('venue_live')
        .select('crowd_level, bubble')
        .eq('venue_id', v.id)
        .maybeSingle(),
      supabase
        .from('bundles')
        .select('*, bundle_items(*)')
        .eq('venue_id', v.id)
        .eq('active', true)
        .order('sort_order', { ascending: true })
        .limit(20),
      supabase.from('eu_health_claims').select('*').order('sort_order', { ascending: true }),
    ]);

    setPosts((postsRes.data as PostRow[] | null) ?? []);
    setProgram((progRes.data as LoyaltyProgramRow | null) ?? null);
    setServices((servicesRes.data as ServiceRow[] | null) ?? []);
    setHasOpeningHours(((hoursRes.data as Array<{ id: string }> | null) ?? []).length > 0);
    const settingsRow = settingsRes.data as {
      booking?: Partial<VenueBookingSettings>;
      look?: VenueLookSettings;
      shop?: Partial<ShopSettings>;
      ordering?: Partial<VenueOrderingSettings>;
    } | null;
    const catRow = categoryRes.data as CategoryMetaRow | null;
    const caps = Array.isArray(catRow?.extra_capabilities) ? catRow.extra_capabilities : [];
    setCategoryCapabilities(caps);
    setSettings(mergeBookingSettings(v.business_type, settingsRow?.booking));
    setLookSettings(settingsRow?.look ?? {});
    setShopSettings(mergeShopSettings(settingsRow?.shop, caps));
    setOrderingSettings(mergeOrderingSettings(settingsRow?.ordering, catRow?.preorder_default));
    setProducts((productsRes.data as ProductRow[] | null) ?? []);
    setVariants((variantsRes.data as ProductVariantRow[] | null) ?? []);
    setBundles((bundlesRes.data as BundleRow[] | null) ?? []);
    setEuClaims((claimsRes.data as EuHealthClaimRow[] | null) ?? []);
    setPortfolio((portfolioRes.data as PortfolioItemRow[] | null) ?? []);
    setBookableStaff(Array.isArray(staffRes.data) ? (staffRes.data as BookableStaffRow[]) : []);

    setCategorySchema(catRow?.extra_fields_schema ?? null);
    setCategoryTone(catRow?.tone === 'sober' ? 'sober' : 'normal');
    if (catRow?.name_nl || catRow?.name_en) {
      setCategoryLabel(
        locale === 'en' && catRow.name_en?.trim() ? catRow.name_en : (catRow.name_nl ?? ''),
      );
    } else {
      setCategoryLabel('');
    }

    setBookingWindows(
      Array.isArray(windowsRes.data) ? (windowsRes.data as VenueBookingWindowRow[]) : [],
    );
    const liveRow = liveRes.data as { crowd_level?: number; bubble?: string } | null;
    if (liveRow && typeof liveRow.crowd_level === 'number') {
      setCrowdLevel(Math.max(0, Math.min(3, liveRow.crowd_level)) as CrowdLevel);
      setCrowdBubble(liveRow.bubble ?? '');
    }

    if (userId) {
      const [followRes, cardRes, bookingsRes, waitlistRes, seriesRes, ordersRes, holdsRes, addrRes] =
        await Promise.all([
          supabase
            .from('follows')
            .select('venue_id')
            .eq('venue_id', v.id)
            .eq('customer_id', userId)
            .maybeSingle(),
          supabase
            .from('loyalty_cards')
            .select('stamps')
            .eq('venue_id', v.id)
            .eq('customer_id', userId)
            .maybeSingle(),
          supabase
            .from('bookings')
            .select(
              'id, kind, service_id, staff_id, start_at, end_at, party_size, service_name, status, place_preference, notes, is_group_request',
            )
            .eq('venue_id', v.id)
            .eq('customer_id', userId)
            .order('start_at', { ascending: false })
            .limit(20),
          supabase
            .from('booking_waitlist')
            .select(
              'id, venue_id, customer_id, customer_name, kind, service_id, staff_id, preferred_date, preferred_slot_start, party_size, notes, status, created_at',
            )
            .eq('venue_id', v.id)
            .eq('customer_id', userId)
            .order('created_at', { ascending: false })
            .limit(20),
          supabase
            .from('customer_series')
            .select(
              'id, venue_id, customer_id, bundle_id, service_id, total_sessions, remaining_sessions, expires_at, status',
            )
            .eq('venue_id', v.id)
            .eq('customer_id', userId)
            .order('created_at', { ascending: false })
            .limit(20),
          supabase
            .from('orders')
            .select('*, order_items(*)')
            .eq('venue_id', v.id)
            .eq('customer_id', userId)
            .order('created_at', { ascending: false })
            .limit(20),
          supabase
            .from('product_holds')
            .select('*')
            .eq('venue_id', v.id)
            .eq('customer_id', userId)
            .order('created_at', { ascending: false })
            .limit(20),
          supabase
            .from('customer_addresses')
            .select('*')
            .eq('customer_id', userId)
            .order('created_at', { ascending: false })
            .limit(20),
        ]);

      setFollowing(Boolean(followRes.data));
      setStamps((cardRes.data as { stamps: number } | null)?.stamps ?? 0);
      setMyBookings((bookingsRes.data as HubBookingSummary[] | null) ?? []);
      setMyWaitlist((waitlistRes.data as BookingWaitlistRow[] | null) ?? []);
      setMySeries((seriesRes.data as CustomerSeriesRow[] | null) ?? []);
      setMyOrders((ordersRes.data as OrderRow[] | null) ?? []);
      setMyHolds((holdsRes.data as ProductHoldRow[] | null) ?? []);
      setMyAddresses((addrRes.data as CustomerAddressRow[] | null) ?? []);
    } else {
      setFollowing(false);
      setStamps(0);
      setMyBookings([]);
      setMyWaitlist([]);
      setMySeries([]);
      setMyOrders([]);
      setMyHolds([]);
      setMyAddresses([]);
    }

    setLoading(false);
  }, [slug, sampleLookMatch, userId, locale]);

  useEffect(() => {
    void loadHub();
  }, [loadHub]);

  // Live wiring for W20 (look), W25 (settings), W34 (booking status), W51 (order status)
  useVenueLiveSync(venue?.id, loadHub);

  const requireLogin = () => {
    if (!venue) return;
    navigate(
      `/login?next=${encodeURIComponent(`/v/${venue.slug}${inviteToken ? `?invite=${inviteToken}` : ''}`)}`,
    );
  };

  const handleToggleFollow = async () => {
    if (!venue) return;
    if (!user) {
      requireLogin();
      return;
    }

    setError(null);
    setFeedback(null);

    if (following) {
      const { error: err } = await supabase.rpc('unfollow_venue', { p_venue_id: venue.id });
      if (err) {
        setError(intl.formatMessage({ id: 'errors.generic' }));
        return;
      }
      setFollowing(false);
    } else {
      const { error: err } = await supabase.rpc('follow_venue', {
        p_venue_id: venue.id,
        p_invite_token: inviteToken,
      });
      if (err) {
        setError(intl.formatMessage({ id: 'errors.generic' }));
        return;
      }
      setFollowing(true);
    }
    await loadHub();
  };

  const handleCancelBooking = async (bookingId: string) => {
    setError(null);
    setFeedback(null);
    const { error: rpcErr } = await supabase.rpc('update_booking_status', {
      p_booking_id: bookingId,
      p_status: 'cancelled',
    });
    if (rpcErr) {
      setError(intl.formatMessage({ id: mapBookingErrorToI18nKey(rpcErr) }));
      return;
    }
    setFeedback(intl.formatMessage({ id: 'booking.cancelledFeedback' }));
    await loadHub();
  };

  const handleCancelWaitlist = async (waitlistId: string) => {
    const { error: rpcErr } = await supabase.rpc('cancel_booking_waitlist', {
      p_waitlist_id: waitlistId,
    });
    if (rpcErr) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    await loadHub();
  };

  const effectiveTone: CategoryTone =
    venue?.tone === 'sober' || categoryTone === 'sober' ? 'sober' : 'normal';
  const rawStarterPhase =
    typeof venue?.draft_config?.starter_phase === 'string'
      ? venue.draft_config.starter_phase
      : typeof venue?.published_config?.starter_phase === 'string'
        ? venue.published_config.starter_phase
        : null;
  const isStarter = Boolean(venue?.draft_config?.is_starter) || venue?.plan === 'start';

  const lookPolicy = {
    tone: effectiveTone,
    isStarter,
    starterPhase: rawStarterPhase,
  };

  const requestedLook =
    venue?.is_demo && queryLookParam && isValidLookSlug(queryLookParam)
      ? queryLookParam
      : (venue?.look_slug ?? DEFAULT_LOOK_SLUG);
  const demoCoverEnabled = !isSupabaseConfigured && Boolean(venue?.is_demo) && searchParams.get('demoCover') === '1';
  const effectiveCoverUrl = demoCoverEnabled ? '/media/painting.webp' : (venue?.cover_url ?? null);
  const queryFx = Number(searchParams.get('fx'));
  const queryFy = Number(searchParams.get('fy'));
  const effectiveFocalX =
    demoCoverEnabled && Number.isFinite(queryFx)
      ? Math.min(1, Math.max(0, queryFx))
      : (venue?.cover_focal_x ?? 0.5);
  const effectiveFocalY =
    demoCoverEnabled && Number.isFinite(queryFy)
      ? Math.min(1, Math.max(0, queryFy))
      : (venue?.cover_focal_y ?? 0.5);
  const effectiveLookSlug = resolveEffectiveLookSlug(requestedLook, lookPolicy);
  const activeLook = getLookBySlug(effectiveLookSlug);
  const showPrimeurs = activeLook.rules.showPrimeurs && effectiveTone !== 'sober';

  const isHoreca = venue?.business_type === 'horeca';
  const isShop = venue?.business_type === 'shop';
  const hasSecondaryAppointment =
    isShop && (categoryCapabilities.includes('appointment') || shopSettings.secondary_appointment_enabled);
  const venueAddress = venue
    ? [venue.address, venue.postcode, venue.city].filter(Boolean).join(', ')
    : '';

  const ctas = resolveBusinessTypeCtas(venue?.business_type, lookPolicy);
  const primaryCtaLabel = intl.formatMessage({ id: ctas.primaryKey });
  const secondaryCtaLabel = intl.formatMessage({ id: ctas.secondaryKey });

  // Sereen & sober venues hide primeurs, offers, stamp cards & countdowns (§14.3)
  const visiblePosts = showPrimeurs ? posts : posts.filter((p) => p.type !== 'offer');
  const visibleProgram = showPrimeurs ? program : null;
  const featuredOffer = showPrimeurs ? posts.find((p) => p.type === 'offer') ?? null : null;

  const primeurCard: HubPrimeurSummary | null = featuredOffer
    ? {
        kicker: intl.formatMessage({ id: 'mvp.postTypeOffer' }),
        title: featuredOffer.title,
        meta: featuredOffer.body,
        progressPct: venue?.is_demo ? 70 : null,
        ctaLabel: intl.formatMessage({ id: 'hub.offers' }),
        onCtaClick: () => setDrawer(isHoreca ? 'order' : 'book'),
      }
    : null;

  const inlineHorecaMenuShown =
    isHoreca &&
    isSupabaseConfigured &&
    drawer !== 'order' &&
    (settings.live_menu_enabled || settings.order_collect_enabled);

  const inlineShopCatalogShown = isShop && drawer !== 'order' && drawer !== 'hold';

  const summaryRows: HubListRow[] =
    inlineHorecaMenuShown || inlineShopCatalogShown
      ? []
      : isHoreca || isShop
        ? products.slice(0, 4).map((p) => ({
            id: p.id,
            name: p.name,
            subtitle: p.description || undefined,
            price: formatPriceCents(p.base_price_cents, locale),
          }))
        : services.slice(0, 4).map((s) => ({
            id: s.id,
            name: s.name,
            subtitle: `${s.duration_min} min`,
            price: s.price_cents > 0 ? formatPriceCents(s.price_cents, locale) : undefined,
          }));

  const infoParts: HubInfoPart[] = [];
  if (venue?.show_address && venueAddress) {
    infoParts.push({
      label: intl.formatMessage({ id: 'hub.contact' }),
      value: venueAddress,
    });
  }
  if (visibleProgram) {
    infoParts.push({
      label: intl.formatMessage({ id: 'hub.stampCard' }),
      value: intl.formatMessage(
        { id: 'hub.stamps' },
        { count: stamps, total: visibleProgram.stamps_required },
      ),
    });
  }

  const menuItems: DrawerMenuItem[] = [
    ...(!isShop || hasSecondaryAppointment
      ? [
          {
            id: 'book',
            labelId:
              venue?.business_type === 'appointment' || isShop
                ? 'mvp.bookingKindAppointment'
                : 'mvp.bookingKindTable',
          },
        ]
      : []),
    ...(isShop
      ? [
          { id: 'order', labelId: 'cta.shopOrder' },
          ...(shopSettings.hold_enabled ? [{ id: 'hold', labelId: 'shop.holdAction' }] : []),
        ]
      : []),
    ...(isHoreca && (settings.live_menu_enabled || settings.order_collect_enabled)
      ? [{ id: 'order', labelId: 'horeca.orderCollectTitle' }]
      : []),
    ...(!isShop || hasSecondaryAppointment ? [{ id: 'mybook', labelId: 'booking.mine' }] : []),
    ...(visibleProgram ? [{ id: 'stamps', labelId: 'hub.stampCard' }] : []),
  ];

  const bookingElement = venue && (
    <BookingFlow
      venue={venue}
      settings={settings}
      bookingWindows={bookingWindows}
      services={services}
      bookableStaff={bookableStaff}
      customerSeries={mySeries}
      categoryExtraFieldsSchema={categorySchema}
      hasOpeningHours={hasOpeningHours}
      userId={user?.id ?? null}
      defaultGuestName={profile?.display_name ?? ''}
      reschedulingBooking={reschedulingBooking}
      onCancelReschedule={() => setReschedulingBooking(null)}
      onRequireLogin={requireLogin}
      onSuccess={() => {
        setReschedulingBooking(null);
        void loadHub();
      }}
    />
  );

  const menuOrderElement = venue && isHoreca && (
    <HorecaMenuAndOrder
      venueId={venue.id}
      settings={settings}
      orderingSettings={orderingSettings}
      products={products}
      variants={variants}
      myOrders={myOrders}
      userId={user?.id ?? null}
      defaultCustomerName={profile?.display_name ?? ''}
      onRequireLogin={requireLogin}
      onOrderCreated={() => void loadHub()}
    />
  );

  const shopCatalogElement = venue && isShop && (
    <ShopCatalogAndOrder
      venueId={venue.id}
      shopSettings={shopSettings}
      orderingSettings={orderingSettings}
      products={products}
      variants={variants}
      bundles={bundles}
      euClaims={euClaims}
      services={services}
      hasSecondaryAppointment={hasSecondaryAppointment}
      myOrders={myOrders}
      myHolds={myHolds}
      myAddresses={myAddresses}
      userId={user?.id ?? null}
      defaultCustomerName={profile?.display_name ?? ''}
      filterHoldOnly={drawer === 'hold'}
      onRequireLogin={requireLogin}
      onOrderCreated={() => void loadHub()}
    />
  );

  const myBookingsElement = venue && (
    <MyBookingsPanel
      venueName={venue.name}
      venueSlug={venue.slug}
      venueAddress={venueAddress}
      freeCancelHours={settings.free_cancel_hours}
      bookings={myBookings}
      waitlist={myWaitlist}
      series={mySeries}
      onReschedule={(b) => {
        setReschedulingBooking(b);
        if (drawer === 'mybook') setDrawer('book');
      }}
      onCancelBooking={(id) => void handleCancelBooking(id)}
      onCancelWaitlist={(id) => void handleCancelWaitlist(id)}
    />
  );

  const resolvedBg: LookBackgroundMode = lookSettings.background === 'off' ? 'off' : 'foto';
  const resolvedEdges: LookEdgesMode =
    lookSettings.edges === 'pulse' || lookSettings.edges === 'off' ? lookSettings.edges : 'spin';
  const resolvedGlare: LookGlareMode =
    lookSettings.glare === 'calm' || lookSettings.glare === 'off' ? lookSettings.glare : 'random';

  if (sampleLookMatch) {
    const sample = getLookReferenceSample(sampleLookMatch.slug);
    return (
      <LookProvider
        lookSlug={sampleLookMatch.slug}
        policy={
          sampleLookMatch.slug === 'sereen'
            ? { tone: 'sober' }
            : sampleLookMatch.slug === 'start'
              ? { isStarter: true, starterPhase: 'idea' }
              : undefined
        }
      >
        <LookHubRenderer
          venueName={sample.name}
          categoryLabel={sample.categoryLabel}
          tagline={sample.tagline}
          isDemo
          hideHeader
          primaryCtaLabel={sample.ctaPrimary}
          secondaryCtaLabel={sample.ctaSecondary}
          primeur={sample.primeur}
          listTitle={sample.listTitle}
          listRows={sample.listRows}
          infoParts={sample.infoParts}
        />
      </LookProvider>
    );
  }

  return (
    <LookProvider
      lookSlug={effectiveLookSlug}
      accentColor={venue?.accent_color ?? null}
      scheme={lookSettings.scheme ?? null}
      coverUrl={effectiveCoverUrl}
      coverFocalX={effectiveFocalX}
      coverFocalY={effectiveFocalY}
      background={resolvedBg}
      edges={resolvedEdges}
      glare={resolvedGlare}
      policy={lookPolicy}
    >
      {loading ? (
        <div className="primo-hub-column" style={{ padding: 20 }}>
          <section className="primo-hub-card">
            <FormattedMessage id="common.loading" />
          </section>
        </div>
      ) : !venue ? (
        <div className="primo-hub-column" style={{ padding: 20 }}>
          <section className="primo-hub-card primo-stack">
            <h1 className="primo-hub-title">
              <FormattedMessage id="errors.notFound" />
            </h1>
            <Link to="/" className="primo-hub-btn primo-hub-btn--primary">
              <FormattedMessage id="mvp.backHome" />
            </Link>
          </section>
        </div>
      ) : (
        <>
          <LookHubRenderer
            venueName={venue.name}
            categoryLabel={
              categoryLabel ||
              intl.formatMessage({
                id: isHoreca ? 'mvp.bookingKindTable' : 'mvp.bookingKindAppointment',
              })
            }
            tagline={venue.tagline}
            coverUrl={effectiveCoverUrl}
            focalX={effectiveFocalX}
            focalY={effectiveFocalY}
            isDemo={venue.is_demo}
            pageView={pageView}
            headerLeft={
              <>
                {venue.name} · {crowdLabelFor(crowdLevel)}
              </>
            }
            headerRight={
              <>
                <div className="primo-hub-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    className="primo-hub-tab"
                    data-testid="page-tab-now"
                    aria-selected={pageView === 'now'}
                    onClick={() => setPageView('now')}
                  >
                    <FormattedMessage id="hub.tabNow" />
                  </button>
                  <button
                    type="button"
                    role="tab"
                    className="primo-hub-tab"
                    data-testid="page-tab-about"
                    aria-selected={pageView === 'about'}
                    onClick={() => setPageView('about')}
                  >
                    <FormattedMessage id="hub.tabAbout" />
                  </button>
                </div>
                <VenueActionMenu
                  items={menuItems}
                  onSelect={(id) => setDrawer(id as HubDrawerMode)}
                />
              </>
            }
            primaryCtaLabel={primaryCtaLabel}
            secondaryCtaLabel={secondaryCtaLabel}
            onPrimaryCta={() => setDrawer(isShop ? 'order' : 'book')}
            onSecondaryCta={() => setDrawer(isShop ? 'hold' : isHoreca ? 'order' : 'mybook')}
            primeur={primeurCard}
            listTitle={
              summaryRows.length > 0
                ? intl.formatMessage({
                    id: isHoreca ? 'horeca.menuTitle' : 'studio.services',
                  })
                : undefined
            }
            listRows={summaryRows}
            infoParts={infoParts}
            about={{
              since: venue.is_demo ? '2018' : '—',
              address: venue.show_address && venueAddress ? venueAddress : (venue.city ?? '—'),
              openToday: hasOpeningHours
                ? intl.formatMessage({ id: 'hub.openNow' })
                : intl.formatMessage({ id: 'hub.onlyAppointment' }),
              story: venue.tagline,
              ownerName: venue.name,
              ownerRole: categoryLabel || undefined,
            }}
            footerExtra={
              <Link to="/sectoren" style={{ color: 'var(--p-muted)' }}>
                <FormattedMessage id="sectors.title" />
              </Link>
            }
          >
            {/* Quick action bar: crowd badge, follow, Mijn code, Studio */}
            <section className="primo-hub-card primo-stack" data-testid="hub-quick-actions">
              <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }} data-testid="hub-crowd-gauge">
                <span className="primo-badge">{crowdLabelFor(crowdLevel)}</span>
                {crowdBubble && <span style={{ fontSize: 13 }}>{crowdBubble}</span>}
              </div>
              <div className="primo-row" style={{ gap: 8 }}>
                <button
                  type="button"
                  className={
                    following ? 'primo-btn primo-btn-secondary' : 'primo-btn primo-btn-primary'
                  }
                  onClick={handleToggleFollow}
                >
                  <FormattedMessage id={following ? 'hub.following' : 'hub.follow'} />
                </button>
                <Link
                  to={`/v/${venue.slug}/mijn-code`}
                  className="primo-btn primo-btn-secondary"
                  data-testid="hub-my-code"
                >
                  <FormattedMessage id="qr.myCode.title" />
                </Link>
                <Link to={`/studio/${venue.slug}`} className="primo-btn primo-btn-accent">
                  <FormattedMessage id="mvp.openStudio" />
                </Link>
              </div>
            </section>

            {feedback && (
              <div className="primo-banner primo-banner--ok" role="status">
                {feedback}
              </div>
            )}
            {error && (
              <div className="primo-banner primo-banner--err" role="alert">
                {error}
              </div>
            )}

            {/* Stamp card — hidden on Sereen / sober (§14.3) */}
            {visibleProgram && (
              <section className="primo-hub-card" data-testid="hub-stamp-card">
                <h2 className="primo-hub-section-title">
                  <FormattedMessage id="hub.stampCard" />
                </h2>
                <div className="primo-stack">
                  <div
                    className="primo-stamps"
                    aria-label={intl.formatMessage({ id: 'hub.stampCard' })}
                  >
                    {Array.from({ length: visibleProgram.stamps_required }, (_, idx) => {
                      const filled = idx < stamps;
                      return (
                        <div
                          key={idx}
                          className={
                            filled ? 'primo-stamp-dot primo-stamp-dot--filled' : 'primo-stamp-dot'
                          }
                        >
                          {filled ? '★' : idx + 1}
                        </div>
                      );
                    })}
                  </div>
                  <p style={{ margin: 0, fontWeight: 600 }}>
                    <FormattedMessage
                      id="hub.stamps"
                      values={{ count: stamps, total: visibleProgram.stamps_required }}
                    />{' '}
                    ·{' '}
                    <FormattedMessage
                      id="hub.reward"
                      values={{ reward: visibleProgram.reward_text }}
                    />
                  </p>
                </div>
              </section>
            )}

            {/* Shared §5.0 / §5.1 / §5.2 Booking Card (hidden on pure shops unless secondary appointment enabled) */}
            {drawer !== 'book' && isSupabaseConfigured && (!isShop || hasSecondaryAppointment) && (
              <section className="primo-hub-card">
                <h2 className="primo-hub-section-title">
                  <FormattedMessage
                    id={
                      venue.business_type === 'appointment' || isShop
                        ? 'mvp.bookingKindAppointment'
                        : 'mvp.bookingKindTable'
                    }
                  />
                </h2>
                {bookingElement}
                {drawer !== 'mybook' && myBookingsElement}
              </section>
            )}

            {/* Shop §5.4 Live Catalog, Holds, Cart & Checkout */}
            {inlineShopCatalogShown && (
              <section className="primo-hub-card" data-testid="hub-main-list">
                <h2 className="primo-hub-section-title">
                  <FormattedMessage id="cta.viewCatalog" />
                </h2>
                {shopCatalogElement}
              </section>
            )}

            {/* Horeca §5.1 Live Menu & Order & Collect */}
            {inlineHorecaMenuShown && (
              <section className="primo-hub-card" data-testid="hub-main-list">
                <h2 className="primo-hub-section-title">
                  <FormattedMessage
                    id={
                      settings.order_collect_enabled
                        ? 'horeca.orderCollectTitle'
                        : 'horeca.menuTitle'
                    }
                  />
                </h2>
                {menuOrderElement}
              </section>
            )}

            {/* Horeca §5.1 Safe-home partner link */}
            {isHoreca && settings.safe_home_partner_url.trim().length > 0 && (
              <section className="primo-hub-card">
                <h2 className="primo-hub-section-title">
                  <FormattedMessage id="horeca.safeHomeTitle" />
                </h2>
                <div className="primo-row" style={{ justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 14 }}>{settings.safe_home_partner_url}</span>
                  <a
                    href={
                      /^https?:\/\//i.test(settings.safe_home_partner_url)
                        ? settings.safe_home_partner_url
                        : `tel:${settings.safe_home_partner_url.replace(/\s+/g, '')}`
                    }
                    target={
                      /^https?:\/\//i.test(settings.safe_home_partner_url) ? '_blank' : undefined
                    }
                    rel="noopener noreferrer"
                    className="primo-btn primo-btn-secondary"
                  >
                    <FormattedMessage id="horeca.safeHomeLink" />
                  </a>
                </div>
              </section>
            )}

            {/* Afspraak §5.2 Before/After Portfolio Gallery */}
            {venue.business_type === 'appointment' && settings.portfolio_enabled && (
              <PortfolioGallery items={portfolio} />
            )}

            {/* News / Posts (offers filtered out on Sereen / sober) */}
            <section className="primo-hub-card" data-testid="hub-posts-card">
              <h2 className="primo-hub-section-title">
                <FormattedMessage id="hub.news" />
              </h2>
              {visiblePosts.length === 0 ? (
                <p style={{ margin: 0, color: 'var(--p-muted)' }}>
                  <FormattedMessage id="mvp.postsEmpty" />
                </p>
              ) : (
                <ul className="primo-list">
                  {visiblePosts.map((post) => (
                    <li key={post.id} className="primo-list-item primo-stack" style={{ gap: 6 }}>
                      <div className="primo-row" style={{ justifyContent: 'space-between' }}>
                        <strong>{post.title}</strong>
                        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--p-muted)' }}>
                          {post.is_sample ? (
                            <FormattedMessage id="mvp.demoBadge" />
                          ) : (
                            <FormattedMessage
                              id={
                                post.type === 'offer' ? 'mvp.postTypeOffer' : 'mvp.postTypeUpdate'
                              }
                            />
                          )}
                        </span>
                      </div>
                      <p style={{ margin: 0 }}>{post.body}</p>
                      {showPrimeurs && post.valid_until && (
                        <span style={{ fontSize: 13, color: 'var(--p-muted)' }}>
                          <FormattedMessage
                            id="hub.validUntil"
                            values={{ date: formatBrusselsDateTime(post.valid_until, locale) }}
                          />
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </LookHubRenderer>

          <VenueActionDrawer
            open={drawer !== null}
            title={
              <FormattedMessage
                id={
                  drawer === 'order'
                    ? isShop
                      ? 'cta.shopOrder'
                      : 'horeca.orderCollectTitle'
                    : drawer === 'hold'
                      ? 'shop.holdAction'
                      : drawer === 'mybook'
                        ? 'booking.mine'
                        : drawer === 'stamps'
                          ? 'hub.stampCard'
                          : venue.business_type === 'appointment' || isShop
                            ? 'mvp.bookingKindAppointment'
                            : 'mvp.bookingKindTable'
                }
              />
            }
            onClose={() => setDrawer(null)}
          >
            {drawer === 'book' && bookingElement}
            {drawer === 'order' && (isShop ? shopCatalogElement : menuOrderElement)}
            {drawer === 'hold' && shopCatalogElement}
            {drawer === 'mybook' && myBookingsElement}
            {drawer === 'stamps' && visibleProgram && (
              <div className="primo-stack" data-testid="drawer-stamps-panel">
                <div className="primo-stamps">
                  {Array.from({ length: visibleProgram.stamps_required }, (_, idx) => {
                    const filled = idx < stamps;
                    return (
                      <div
                        key={idx}
                        className={
                          filled ? 'primo-stamp-dot primo-stamp-dot--filled' : 'primo-stamp-dot'
                        }
                      >
                        {filled ? '★' : idx + 1}
                      </div>
                    );
                  })}
                </div>
                <p style={{ margin: 0, fontWeight: 700 }}>
                  <FormattedMessage
                    id="hub.stamps"
                    values={{ count: stamps, total: visibleProgram.stamps_required }}
                  />
                  {' · '}
                  <FormattedMessage
                    id="hub.stampsRemaining"
                    values={{ remaining: Math.max(0, visibleProgram.stamps_required - stamps) }}
                  />
                </p>
                <p style={{ margin: 0, fontSize: 14 }}>{visibleProgram.reward_text}</p>
              </div>
            )}
          </VenueActionDrawer>
        </>
      )}
    </LookProvider>
  );
}
