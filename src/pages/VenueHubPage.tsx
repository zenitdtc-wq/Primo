import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useAuth } from '@/auth/AuthProvider';
import { useLocale } from '@/i18n/LocaleProvider';
import {
  formatPriceCents,
  mapBookingErrorToI18nKey,
  mergeBookingSettings,
  type BookableStaffRow,
  type BookingWaitlistRow,
  type BundleRow,
  type ClosureRow,
  type CustomerAddressRow,
  type CustomerSeriesRow,
  type OpeningHourRow,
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
import type { CrowdLevel } from '@/logic/surfaces';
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
import {
  buildWeeklyHoursDisplay,
  computeOpeningStatus,
  findActiveClosureForDate,
  findCustomHoursForDate,
  findUpcomingClosures,
  getBrusselsNowParts,
} from '@/lib/openingHoursStatus';
import { sanitizeCustomerTagline } from '@/lib/venueDetails';
import { resolveHubSections, type HubDrawerAction } from '@/lib/hubSections';
import { LookProvider } from '@/components/looks/LookProvider';
import {
  LookHubRenderer,
  type HubInfoPart,
  type HubListRow,
} from '@/components/looks/LookHubRenderer';
import { VenueActionDrawer, VenueActionMenu } from '@/components/VenueActionDrawer';
import { BookingFlow, type HubBookingSummary } from '@/components/booking/BookingFlow';
import { MyBookingsPanel } from '@/components/booking/MyBookingsPanel';
import { CustomerRecordsCard } from '@/components/booking/CustomerRecordsCard';
import type {
  CustomerBookingRecord,
  CustomerBookingsAndOrdersResult,
  CustomerOrderRecord,
} from '@/lib/venuePublish';
import { HorecaMenuAndOrder } from '@/components/horeca/HorecaMenuAndOrder';
import { ShopCatalogAndOrder } from '@/components/shop/ShopCatalogAndOrder';
import { crowdI18nKeyFor } from '@/components/hub/CrowdGauge';
import { HubTilesGrid, type HubSecondaryTile } from '@/components/hub/HubTilesGrid';
import { SpotlightReel, type HubReelSlide } from '@/components/hub/SpotlightReel';
import { LiveMomentBanner } from '@/components/hub/LiveMomentBanner';
import { SpotlightHeroCard } from '@/components/hub/SpotlightHeroCard';
import { TodayDealCard } from '@/components/hub/TodayDealCard';
import { WeekDealsStrip } from '@/components/hub/WeekDealsStrip';
import { TipsPostsSection } from '@/components/hub/TipsPostsSection';
import {
  isTodayDealActiveNow,
  mergeVenueModules,
  normalizeTipMeta,
  selectActiveWeekDeals,
  type VenueModulesConfig,
} from '@/lib/venueModules';
import {
  ARTIST_PLATFORM_META,
  extractDisplayHost,
  formatSpotlightSchedule,
  isTimedPostActiveNow,
  normalizeSpotlightLinks,
  type SpotlightAttendanceSummary,
} from '@/lib/spotlightLive';
import { LoyaltyPortalCard } from '@/components/hub/LoyaltyPortalCard';
import { VenueAboutTab } from '@/components/hub/VenueAboutTab';
import type { VenueGalleryPhotoRow } from '@/lib/venueAbout';
import { HostCard } from '@/components/hub/HostCard';
import { HostPickCard } from '@/components/hub/HostPickCard';
import { HubInboxSheet, type HubNotificationRow } from '@/components/hub/HubInboxSheet';
import { CustomerChatSheet } from '@/components/chat/CustomerChatSheet';
import {
  fetchVenueChatPublicInfo,
  normalizeChatPublicInfo,
  type VenueChatPublicInfo,
} from '@/lib/chat';
import { PushPermissionPrompt } from '@/components/push/PushPermissionPrompt';
import {
  isConfirmedAdult,
  isPushOfferSnoozed,
  readPushSupport,
  wasAdultAskShown,
  type PushSupport,
} from '@/lib/push/pushClient';
import { filterPostViewsToCount, shouldCountPostOpen, syncAppBadge } from '@/lib/push/appBadge';
import { AccountInvite } from '@/components/account/AccountInvite';
import { GUEST_CLAIMED_EVENT } from '@/components/account/GuestClaimPrompt';
import { guestBookingPath, guestRpc, isGuestToken, type GuestBookingView } from '@/lib/guest';
import { isNewAccountNeedingChatTurnstile } from '@/lib/turnstile';
import {
  DEFAULT_HOST_AVATAR_CONFIG,
  normalizeHostProfile,
  type VenueHostProfile,
} from '@/lib/hostProfile';
import {
  computeTotalStamps,
  resolveCrowdBubbleKeys,
  resolveCrowdSector,
  resolveCustomerLevel,
} from '@/lib/customerLevelsAndCrowd';

interface VenueRow {
  id: string;
  slug: string;
  name: string;
  category_id?: string | null;
  business_type: string;
  look_slug: string;
  accent_color?: string | null;
  logo_url?: string | null;
  cover_url?: string | null;
  cover_focal_x?: number | null;
  cover_focal_y?: number | null;
  tone?: CategoryTone | null;
  plan?: string | null;
  draft_config?: Record<string, unknown> | null;
  published_config?: Record<string, unknown> | null;
  tagline: string;
  banner_sticker?: string | null;
  features?: string[] | null;
  address: string | null;
  postcode: string | null;
  city: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  show_address: boolean;
  status?: string | null;
  is_demo: boolean;
}

interface PostRow {
  id: string;
  type: 'update' | 'offer' | 'primeur' | 'spotlight' | 'live' | 'today_deal' | 'tip';
  title: string;
  body: string;
  image_url?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  stopped_at?: string | null;
  links?: unknown;
  meta?: unknown;
  valid_until: string | null;
  is_sample: boolean;
  created_at: string;
}

interface LoyaltyProgramRow {
  stamps_required: number;
  reward_text: string;
}

interface CategoryMetaRow {
  slug?: string;
  name_nl?: string;
  name_en?: string;
  pitch_nl?: string | null;
  pitch_en?: string | null;
  tone?: CategoryTone;
  extra_capabilities?: string[];
  extra_fields_schema?: Record<string, unknown>;
  preorder_default?: string | null;
  adult_only?: boolean | null;
}

function formatYmdShort(ymd: string, locale: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'nl-BE', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(d);
}

type HubDrawerMode = null | 'book' | 'order' | 'hold' | 'mybook' | 'stamps' | 'chat' | 'inbox' | 'hours' | 'post';

/**
 * Offline demo preview fixture (strictly labelled is_demo: true / "Voorbeeld")
 * used ONLY when Supabase env vars are not configured on local preview builds.
 */
function buildOfflineDemoFixture(slug: string): {
  venue: VenueRow;
  categoryLabel: string;
  posts: PostRow[];
  products: ProductRow[];
  openingHours: OpeningHourRow[];
  program: LoyaltyProgramRow;
  host?: VenueHostProfile | null;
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
        logo_url: null,
        cover_url: null,
        cover_focal_x: 0.5,
        cover_focal_y: 0.5,
        tone: 'normal',
        tagline: 'Handgemaakte zeep, kastanjehoning, losse thee en dagelijkse verzorging.',
        address: 'Gasthuisstraat 18',
        postcode: '2300',
        city: 'Turnhout',
        phone: null,
        whatsapp: null,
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
      openingHours: [1, 2, 3, 4, 5, 6].map((wd) => ({
        id: `demo-shop-oh-${wd}`,
        venue_id: 'demo-winkel-voorbeeld',
        weekday: wd,
        opens: '09:00',
        closes: '18:00',
      })),
      program: {
        stamps_required: 10,
        reward_text: 'Gratis handgemaakte zeep',
      },
      host: {
        name: 'Sofie (Voorbeeld)',
        role: 'de winkelierster',
        since: 'In de winkel sinds 2015',
        hello: 'Zie je iets graag? Ik leg het voor je opzij tot zaterdag.',
        pick: 'Kastanjehoning van hier',
        pick_why: 'Van een imker uit de Kempen, twee kilometer van de winkel.',
        why: 'Ik wou een winkel waar je weet van wie je spullen komen. Elke maker ken ik bij naam.',
        note: 'Breng gerust je eigen potje mee voor het navulstation.',
        facts: [
          'Twaalf makers uit de Kempen leveren hier.',
          'De toonbank is gemaakt van oude wijnkisten.',
        ],
        avatar_mode: 'svg',
        avatar_config: {
          ...DEFAULT_HOST_AVATAR_CONFIG,
          hairStyle: 'wavy',
          hairColor: '#7C4823',
          shirtColor: '#0F6E56',
        },
        avatar_url: null,
        published: true,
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
      logo_url: null,
      cover_url: null,
      cover_focal_x: 0.5,
      cover_focal_y: 0.5,
      tone: 'normal',
      tagline: 'Je vaste plek voor koffie, lunch en een glas op het terras.',
      address: 'Grote Markt 12',
      postcode: '2300',
      city: 'Turnhout',
      phone: null,
      whatsapp: null,
      show_address: true,
      is_demo: true,
    },
    categoryLabel: 'Café · Brasserie',
    posts: [
      {
        id: 'demo-post-1',
        type: 'offer',
        title: 'Wintercocktail: Speculoos Sour',
        body: 'Nieuw deze week aan de toog (Voorbeeld)',
        valid_until: null,
        is_sample: true,
        created_at: '2026-12-05T10:00:00.000Z',
      },
      {
        id: 'demo-post-2',
        type: 'update',
        title: 'Terras open met dekentjes',
        body: 'Kom genieten van een warme choco of vers getapt herfstbier (Voorbeeld)',
        valid_until: null,
        is_sample: true,
        created_at: '2026-12-04T10:00:00.000Z',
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
    openingHours: [0, 1, 2, 3, 4, 5, 6].map((wd) => ({
      id: `demo-cafe-oh-${wd}`,
      venue_id: 'demo-cafe-de-linde',
      weekday: wd,
      opens: '10:00',
      closes: '23:00',
    })),
    program: {
      stamps_required: 10,
      reward_text: 'Gratis koffie of frisdrank',
    },
    host: {
      name: 'Rita (Voorbeeld)',
      role: 'de bazin',
      since: 'Achter de toog sinds 1987',
      hello: 'Zet je waar je wil, ik kom zo bij je.',
      pick: 'Croque De Linde',
      pick_why: 'Met huisgemaakte ham en krokant brood. Altijd vers gegrild.',
      why: 'Mijn ouders stonden hier al achter de toog. Ik bleef, omdat ik niets liever doe dan mensen een warme plek geven.',
      note: 'Vrijdag zet ik zelf verse soep op het vuur.',
      facts: [
        'Al sinds 1987 op de Grote Markt in Turnhout.',
        'Op zondag draait de platenspeler.',
      ],
      avatar_mode: 'svg',
      avatar_config: { ...DEFAULT_HOST_AVATAR_CONFIG },
      avatar_url: null,
      published: true,
    },
    orderingSettings: mergeOrderingSettings({ preorder_enabled: true, min_lead_min: 15, max_per_slot: 8 }),
  };
}

export function VenueHubPage() {
  const { slug = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const inviteToken = searchParams.get('invite');
  const queryLookParam = searchParams.get('look');
  const queryBgParam = searchParams.get('bg');
  const isOwnerPreviewParam = searchParams.get('preview') === 'owner';
  const previewFromParam = searchParams.get('from');
  const navigate = useNavigate();
  const location = useLocation();
  const intl = useIntl();
  const { locale } = useLocale();
  const { user, profile, myVenues = [], loading: authLoading, refreshAuth } = useAuth();
  const userId = user?.id ?? null;
  // P14: "Wijzig" on /reservatie/:token opens the booking flow here in guest-reschedule mode (token via router state, not URL).
  const routerGuestToken = (location.state as { guestRescheduleToken?: unknown } | null)?.guestRescheduleToken;
  const [guestRescheduleToken, setGuestRescheduleToken] = useState<string | null>(() =>
    typeof routerGuestToken === 'string' && isGuestToken(routerGuestToken) ? routerGuestToken : null,
  );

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
  const [categorySlug, setCategorySlug] = useState<string | null>(null);
  const [categoryLabel, setCategoryLabel] = useState<string>('');
  const [categoryTone, setCategoryTone] = useState<CategoryTone>('normal');
  const [categoryCapabilities, setCategoryCapabilities] = useState<string[]>([]);
  const [shopSettings, setShopSettings] = useState<ShopSettings>(() => mergeShopSettings(null));
  const [orderingSettings, setOrderingSettings] = useState<VenueOrderingSettings>(() =>
    mergeOrderingSettings(null),
  );
  const [venueModules, setVenueModules] = useState<VenueModulesConfig>(() => mergeVenueModules(null));
  const [posts, setPosts] = useState<PostRow[]>([]);
  const [program, setProgram] = useState<LoyaltyProgramRow | null>(null);
  const [host, setHost] = useState<VenueHostProfile | null>(null);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [bookableStaff, setBookableStaff] = useState<BookableStaffRow[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [variants, setVariants] = useState<ProductVariantRow[]>([]);
  const [bundles, setBundles] = useState<BundleRow[]>([]);
  const [euClaims, setEuClaims] = useState<EuHealthClaimRow[]>([]);
  const [portfolio, setPortfolio] = useState<PortfolioItemRow[]>([]);
  const [galleryPhotos, setGalleryPhotos] = useState<VenueGalleryPhotoRow[]>([]);
  const [openingHours, setOpeningHours] = useState<OpeningHourRow[]>([]);
  const [hasOpeningHours, setHasOpeningHours] = useState(false);
  const [closures, setClosures] = useState<ClosureRow[]>([]);
  const [activeTableCapacities, setActiveTableCapacities] = useState<number[]>([]);
  const [categoryPitches, setCategoryPitches] = useState<string[]>([]);

  const [isVenueStaff, setIsVenueStaff] = useState(false);
  const [following, setFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [stamps, setStamps] = useState(0);
  const [redeemedCount, setRedeemedCount] = useState(0);
  const [myBookings, setMyBookings] = useState<HubBookingSummary[]>([]);
  const [myWaitlist, setMyWaitlist] = useState<BookingWaitlistRow[]>([]);
  const [mySeries, setMySeries] = useState<CustomerSeriesRow[]>([]);
  const [myOrders, setMyOrders] = useState<OrderRow[]>([]);
  const [myHolds, setMyHolds] = useState<ProductHoldRow[]>([]);
  const [myAddresses, setMyAddresses] = useState<CustomerAddressRow[]>([]);
  const [notifications, setNotifications] = useState<HubNotificationRow[]>([]);
  // P10: per-venue "Meldingen" (follows.push_enabled), 18+ venue, push soft-ask and the post opened from a push.
  const [venueNotifyOn, setVenueNotifyOn] = useState(true);
  const [adultOnly, setAdultOnly] = useState(false);
  const [pushOffer, setPushOffer] = useState<{ support: PushSupport; needsAdultAsk: boolean } | null>(null);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [spotlightGoingCount, setSpotlightGoingCount] = useState(0);
  const [spotlightUserGoing, setSpotlightUserGoing] = useState(false);
  const [togglingSpotlightGoing, setTogglingSpotlightGoing] = useState(false);

  const [loading, setLoading] = useState(true);
  const loadSeqRef = useRef(0);
  const loadedSlugRef = useRef<string | null>(null);
  const pushOfferedSessionRef = useRef(false);
  const [venueOffline, setVenueOffline] = useState(false);
  const [offlineBookings, setOfflineBookings] = useState<CustomerBookingRecord[]>([]);
  const [offlineOrders, setOfflineOrders] = useState<CustomerOrderRecord[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<HubDrawerMode>(null);
  const [reschedulingBooking, setReschedulingBooking] = useState<HubBookingSummary | null>(null);
  const [chatInfo, setChatInfo] = useState<VenueChatPublicInfo>(() => normalizeChatPublicInfo(null));
  const [chatInitialThreadId, setChatInitialThreadId] = useState<string | null>(null);
  const [chatInitialBookingId, setChatInitialBookingId] = useState<string | null>(null);
  const [chatInitialOrderId, setChatInitialOrderId] = useState<string | null>(null);
  const [chatInitialPrefill, setChatInitialPrefill] = useState<string>('');
  const chatDeepLinkHandledRef = useRef(false);

  const loadHub = useCallback(async () => {
    if (!slug || sampleLookMatch) {
      loadedSlugRef.current = slug || null;
      setLoading(false);
      return;
    }

    // Wait for AuthProvider to finish resolving session so we never flash guest/unfollowed CTAs
    // before auth state (following, venue_staff, bookings) is known.
    if (isSupabaseConfigured && authLoading) {
      setLoading(true);
      return;
    }

    const seq = ++loadSeqRef.current;
    if (loadedSlugRef.current !== slug) {
      setLoading(true);
    }

    if (!isSupabaseConfigured) {
      const demo = buildOfflineDemoFixture(slug);
      if (seq !== loadSeqRef.current) return;
      if (demo) {
        setVenue(demo.venue);
        setCategoryLabel(demo.categoryLabel);
        setPosts(demo.posts);
        setProducts(demo.products);
        setOpeningHours(demo.openingHours);
        setHasOpeningHours(demo.openingHours.length > 0);
        setClosures([]);
        setActiveTableCapacities(demo.venue.business_type === 'horeca' ? [2, 4, 4, 6] : []);
        setProgram(demo.program);
        setHost(demo.host ?? null);
        if (demo.shopSettings) setShopSettings(demo.shopSettings);
        if (demo.orderingSettings) setOrderingSettings(demo.orderingSettings);
        setStamps(3);
      } else {
        setVenue(null);
      }
      loadedSlugRef.current = slug;
      setLoading(false);
      return;
    }

    const { data: venueData, error: venueErr } = await supabase
      .from('venues')
      .select(
        'id, slug, name, category_id, business_type, look_slug, accent_color, logo_url, cover_url, cover_focal_x, cover_focal_y, tone, plan, draft_config, published_config, tagline, banner_sticker, features, address, postcode, city, phone, whatsapp, show_address, status, is_demo',
      )
      .eq('slug', slug)
      .maybeSingle();

    if (seq !== loadSeqRef.current) return;

    if (venueErr || !venueData) {
      const demo = buildOfflineDemoFixture(slug);
      if (demo) {
        setVenueOffline(false);
        setOfflineBookings([]);
        setOfflineOrders([]);
        setVenue(demo.venue);
        setCategoryLabel(demo.categoryLabel);
        setPosts(demo.posts);
        setProducts(demo.products);
        setOpeningHours(demo.openingHours);
        setHasOpeningHours(demo.openingHours.length > 0);
        setClosures([]);
        setActiveTableCapacities(demo.venue.business_type === 'horeca' ? [2, 4, 4, 6] : []);
        setProgram(demo.program);
        setHost(demo.host ?? null);
        if (demo.shopSettings) setShopSettings(demo.shopSettings);
        if (demo.orderingSettings) setOrderingSettings(demo.orderingSettings);
        setStamps(3);
      } else {
        setVenue(null);
        const statusRes = await supabase.rpc('check_venue_public_status', { p_slug: slug });
        if (seq !== loadSeqRef.current) return;
        const statusState = (statusRes?.data as { state?: string } | null)?.state;
        const isOffline = statusState === 'offline';
        setVenueOffline(isOffline);
        if (isOffline && userId) {
          const recRes = await supabase.rpc('my_bookings_and_orders', { p_venue_slug: slug });
          if (seq !== loadSeqRef.current) return;
          const rec = recRes?.data as CustomerBookingsAndOrdersResult | null;
          setOfflineBookings(Array.isArray(rec?.bookings) ? rec.bookings : []);
          setOfflineOrders(Array.isArray(rec?.orders) ? rec.orders : []);
        } else {
          setOfflineBookings([]);
          setOfflineOrders([]);
        }
      }
      loadedSlugRef.current = slug;
      setLoading(false);
      return;
    }

    const v = venueData as VenueRow;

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
      hostRes,
      closuresRes,
      resourcesRes,
      galleryRes,
      chatPublicInfo,
    ] = await Promise.all([
      supabase
        .from('posts')
        .select('id, type, title, body, image_url, starts_at, ends_at, stopped_at, links, meta, valid_until, is_sample, created_at')
        .eq('venue_id', v.id)
        .order('created_at', { ascending: false })
        .limit(30),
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
      supabase
        .from('opening_hours')
        .select('id, venue_id, weekday, opens, closes')
        .eq('venue_id', v.id)
        .order('weekday', { ascending: true })
        .order('opens', { ascending: true }),
      supabase.from('venue_settings').select('booking, look, shop, ordering, adult_only_override, modules').eq('venue_id', v.id).maybeSingle(),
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
            .select(
              'slug, name_nl, name_en, pitch_nl, pitch_en, tone, extra_capabilities, extra_fields_schema, preorder_default, adult_only',
            )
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
      supabase
        .from('venue_hosts')
        .select(
          'name, role, since, hello, pick, pick_why, why, note, facts, avatar_mode, avatar_config, avatar_url, avatar_popart_grid_url, show_popart_grid, feature_image_url, feature_image_mode, feature_layout, feature_caption, show_feature, feature_has_people, feature_consent_at, published',
        )
        .eq('venue_id', v.id)
        .maybeSingle(),
      supabase
        .from('closures')
        .select('id, venue_id, date_from, date_to, reason, repeat_yearly, kind, opens, closes')
        .eq('venue_id', v.id)
        .order('date_from', { ascending: true }),
      supabase
        .from('resources')
        .select('id, kind, capacity, active')
        .eq('venue_id', v.id)
        .eq('active', true),
      supabase
        .from('venue_gallery_photos')
        .select('id, venue_id, image_url, storage_path, caption, sort_order, has_people, people_consent_confirmed, created_at')
        .eq('venue_id', v.id)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true })
        .limit(12),
      fetchVenueChatPublicInfo(v.id),
    ]);

    if (seq !== loadSeqRef.current) return;

    // Fetch user-specific state BEFORE committing venue + settings + CTAs so React renders
    // the exact final state (following, CTAs, staff preview) in one atomic commit without flashing.
    let userData: {
      following: boolean;
      venueNotifyOn: boolean;
      stamps: number;
      redeemedCount: number;
      myBookings: HubBookingSummary[];
      myWaitlist: BookingWaitlistRow[];
      mySeries: CustomerSeriesRow[];
      myOrders: OrderRow[];
      myHolds: ProductHoldRow[];
      myAddresses: CustomerAddressRow[];
      isVenueStaff: boolean;
      notifications: HubNotificationRow[];
    } | null = null;

    if (userId) {
      const [
        followRes,
        cardRes,
        bookingsRes,
        waitlistRes,
        seriesRes,
        ordersRes,
        holdsRes,
        addrRes,
        staffRoleRes,
        notifRes,
      ] = await Promise.all([
        supabase
          .from('follows')
          .select('venue_id, push_enabled')
          .eq('venue_id', v.id)
          .eq('customer_id', userId)
          .maybeSingle(),
        supabase
          .from('loyalty_cards')
          .select('stamps, redeemed_count')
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
        supabase
          .from('venue_staff')
          .select('role')
          .eq('venue_id', v.id)
          .eq('user_id', userId)
          .eq('active', true)
          .maybeSingle(),
        supabase
          .from('notifications')
          .select('id, template, payload, created_at, read_at')
          .eq('recipient_user_id', userId)
          .eq('venue_id', v.id)
          .eq('channel', 'in_app')
          .order('created_at', { ascending: false })
          .limit(20),
      ]);

      if (seq !== loadSeqRef.current) return;

      userData = {
        following: Boolean(followRes.data),
        venueNotifyOn: (followRes.data as { push_enabled?: boolean } | null)?.push_enabled !== false,
        stamps: (cardRes.data as { stamps: number; redeemed_count?: number } | null)?.stamps ?? 0,
        redeemedCount:
          (cardRes.data as { stamps: number; redeemed_count?: number } | null)?.redeemed_count ?? 0,
        myBookings: (bookingsRes.data as HubBookingSummary[] | null) ?? [],
        myWaitlist: (waitlistRes.data as BookingWaitlistRow[] | null) ?? [],
        mySeries: (seriesRes.data as CustomerSeriesRow[] | null) ?? [],
        myOrders: (ordersRes.data as OrderRow[] | null) ?? [],
        myHolds: (holdsRes.data as ProductHoldRow[] | null) ?? [],
        myAddresses: (addrRes.data as CustomerAddressRow[] | null) ?? [],
        isVenueStaff: Boolean(staffRoleRes.data),
        notifications: Array.isArray(notifRes.data) ? (notifRes.data as HubNotificationRow[]) : [],
      };
    }

    // Atomic state commit: venue + settings + products + services + user state all update together.
    setVenueOffline(false);
    setOfflineBookings([]);
    setOfflineOrders([]);
    setVenue(v);
    setPosts((postsRes.data as PostRow[] | null) ?? []);
    setProgram((progRes.data as LoyaltyProgramRow | null) ?? null);
    setServices((servicesRes.data as ServiceRow[] | null) ?? []);
    const rawHours = Array.isArray(hoursRes.data) ? (hoursRes.data as OpeningHourRow[]) : [];
    setHasOpeningHours(rawHours.length > 0);
    setOpeningHours(
      rawHours.filter((h) => typeof h.weekday === 'number' && typeof h.opens === 'string'),
    );
    setClosures(
      Array.isArray(closuresRes?.data)
        ? (closuresRes.data as ClosureRow[]).filter(
            (c) => typeof c.date_from === 'string' && typeof c.date_to === 'string',
          )
        : [],
    );
    const rawResources = Array.isArray(resourcesRes?.data)
      ? (resourcesRes.data as Array<{ kind?: string; capacity?: number; active?: boolean }>)
      : [];
    setActiveTableCapacities(
      rawResources
        .filter((r) => r.kind === 'table' && r.active !== false && typeof r.capacity === 'number' && r.capacity > 0)
        .map((r) => Number(r.capacity)),
    );
    const settingsRow = settingsRes.data as {
      booking?: Partial<VenueBookingSettings>;
      look?: VenueLookSettings;
      shop?: Partial<ShopSettings>;
      ordering?: Partial<VenueOrderingSettings>;
      adult_only_override?: boolean | null;
      modules?: unknown;
    } | null;
    const catRow = categoryRes.data as CategoryMetaRow | null;
    setAdultOnly(
      typeof settingsRow?.adult_only_override === 'boolean'
        ? settingsRow.adult_only_override
        : Boolean(catRow?.adult_only),
    );
    const resolvedCatSlug = catRow?.slug ?? null;
    setCategorySlug(resolvedCatSlug);
    setVenueModules(mergeVenueModules(settingsRow?.modules, resolvedCatSlug));
    const caps = Array.isArray(catRow?.extra_capabilities) ? catRow.extra_capabilities : [];
    setCategoryCapabilities(caps);
    setSettings(mergeBookingSettings(v.business_type, settingsRow?.booking, resolvedCatSlug));
    setLookSettings(settingsRow?.look ?? {});
    setShopSettings(mergeShopSettings(settingsRow?.shop, caps));
    setOrderingSettings(mergeOrderingSettings(settingsRow?.ordering, catRow?.preorder_default));
    setProducts((productsRes.data as ProductRow[] | null) ?? []);
    setVariants((variantsRes.data as ProductVariantRow[] | null) ?? []);
    setBundles((bundlesRes.data as BundleRow[] | null) ?? []);
    setEuClaims((claimsRes.data as EuHealthClaimRow[] | null) ?? []);
    setHost(normalizeHostProfile(hostRes?.data ?? null));
    setPortfolio((portfolioRes.data as PortfolioItemRow[] | null) ?? []);
    setGalleryPhotos((galleryRes.data as VenueGalleryPhotoRow[] | null) ?? []);
    setChatInfo(chatPublicInfo);
    setBookableStaff(Array.isArray(staffRes?.data) ? (staffRes.data as BookableStaffRow[]) : []);

    setCategorySchema(catRow?.extra_fields_schema ?? null);
    setCategoryTone(catRow?.tone === 'sober' ? 'sober' : 'normal');
    setCategoryPitches(
      [catRow?.pitch_nl, catRow?.pitch_en].filter((x): x is string => Boolean(x && x.trim())),
    );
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

    if (userData) {
      setFollowing(userData.following);
      setVenueNotifyOn(userData.venueNotifyOn);
      setStamps(userData.stamps);
      setRedeemedCount(userData.redeemedCount);
      setMyBookings(userData.myBookings);
      setMyWaitlist(userData.myWaitlist);
      setMySeries(userData.mySeries);
      setMyOrders(userData.myOrders);
      setMyHolds(userData.myHolds);
      setMyAddresses(userData.myAddresses);
      setIsVenueStaff(userData.isVenueStaff);
      setNotifications(userData.notifications);
    } else {
      setFollowing(false);
      setStamps(0);
      setRedeemedCount(0);
      setMyBookings([]);
      setMyWaitlist([]);
      setMySeries([]);
      setMyOrders([]);
      setMyHolds([]);
      setMyAddresses([]);
      setIsVenueStaff(false);
      setNotifications([]);
    }

    loadedSlugRef.current = slug;
    setLoading(false);
  }, [slug, sampleLookMatch, userId, authLoading, locale]);

  useEffect(() => {
    void loadHub();
  }, [loadHub]);

  // Live wiring for W17 (crowd), W20 (look), W25 (settings), W34 (booking status), W51 (order status)
  useVenueLiveSync(venue?.id, loadHub);

  // P14: after linking guest bookings/orders to the new account, reload "Mijn reservaties" & orders.
  useEffect(() => {
    const onClaimed = () => void loadHub();
    window.addEventListener(GUEST_CLAIMED_EVENT, onClaimed);
    return () => window.removeEventListener(GUEST_CLAIMED_EVENT, onClaimed);
  }, [loadHub]);

  // P14: guest reschedule via the personal link → load that booking and open the booking flow.
  useEffect(() => {
    if (!guestRescheduleToken || !venue || userId) return undefined;
    let cancelled = false;
    void (async () => {
      const { data } = await guestRpc<GuestBookingView | null>('guest_booking_by_token', {
        p_token: guestRescheduleToken,
      });
      if (cancelled) return;
      if (!data || !('id' in data) || data.venue.id !== venue.id || !data.can_change) {
        setGuestRescheduleToken(null);
        return;
      }
      setReschedulingBooking({
        id: data.id,
        kind: data.kind as HubBookingSummary['kind'],
        service_id: data.service_id,
        staff_id: data.staff_id,
        start_at: data.start_at,
        end_at: data.end_at,
        party_size: data.party_size,
        service_name: data.service_name,
        status: data.status as HubBookingSummary['status'],
        place_preference: data.place_preference,
        notes: data.notes,
        is_group_request: data.is_group_request,
      });
      setDrawer('book');
    })();
    return () => {
      cancelled = true;
    };
  }, [guestRescheduleToken, venue, userId]);

  const openChatDrawer = useCallback(
    (opts?: { threadId?: string | null; bookingId?: string | null; orderId?: string | null; prefill?: string }) => {
      setChatInitialThreadId(opts?.threadId ?? null);
      setChatInitialBookingId(opts?.bookingId ?? null);
      setChatInitialOrderId(opts?.orderId ?? null);
      setChatInitialPrefill(opts?.prefill ?? '');
      setDrawer('chat');
    },
    [],
  );

  // P15: deep-link /v/:slug?chat=1&thread=...&booking=...&order=...
  useEffect(() => {
    if (!venue || chatDeepLinkHandledRef.current) return;
    if (searchParams.get('chat') === '1' || searchParams.get('thread')) {
      chatDeepLinkHandledRef.current = true;
      openChatDrawer({
        threadId: searchParams.get('thread'),
        bookingId: searchParams.get('booking'),
        orderId: searchParams.get('order'),
      });
    }
  }, [venue, searchParams, openChatDrawer]);

  const requireLogin = () => {
    if (!venue) return;
    navigate(
      `/login?next=${encodeURIComponent(`/v/${venue.slug}${inviteToken ? `?invite=${inviteToken}` : ''}`)}`,
    );
  };

  const handleToggleFollow = async () => {
    if (!venue || followBusy) return;
    if (!user) {
      requireLogin();
      return;
    }

    setFollowBusy(true);
    setError(null);
    setFeedback(null);

    try {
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
        // P10: ask for push once after following, never on the first visit.
        void maybeOfferPush();
      }
      await loadHub();
    } finally {
      setFollowBusy(false);
    }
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
  const demoCoverEnabled =
    !isSupabaseConfigured && Boolean(venue?.is_demo) && searchParams.get('demoCover') === '1';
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

  // Opening status, closures & weekly hours computed in Europe/Brussels
  const todayYmd = useMemo(() => getBrusselsNowParts(new Date()).ymd, []);
  const openingStatus = useMemo(
    () => computeOpeningStatus(openingHours, locale, new Date(), closures),
    [openingHours, locale, closures],
  );
  const activeClosure = useMemo(
    () => findActiveClosureForDate(closures, todayYmd),
    [closures, todayYmd],
  );
  const todayCustomHours = useMemo(
    () => findCustomHoursForDate(closures, todayYmd),
    [closures, todayYmd],
  );
  const upcomingClosures = useMemo(
    () => findUpcomingClosures(closures, todayYmd, 30).slice(0, 3),
    [closures, todayYmd],
  );
  const weeklyHours = useMemo(
    () => buildWeeklyHoursDisplay(openingHours, locale),
    [openingHours, locale],
  );
  const cleanTagline = useMemo(
    () => sanitizeCustomerTagline(venue?.tagline, categoryPitches),
    [venue?.tagline, categoryPitches],
  );

  const openStatusLabel = activeClosure
    ? intl.formatMessage(
        { id: 'hub.vacationHeaderUntil' },
        { to: formatYmdShort(activeClosure.dateTo, locale) },
      )
    : openingStatus.hasHours
      ? openingStatus.isOpen && openingStatus.closesAt
        ? intl.formatMessage({ id: 'hub.openUntil' }, { time: openingStatus.closesAt })
        : openingStatus.opensAt
          ? intl.formatMessage({ id: 'hub.opensAt' }, { time: openingStatus.opensAt })
          : intl.formatMessage({ id: 'hub.closedNow' })
      : intl.formatMessage({ id: 'hub.hoursUnknown' });

  const exceptionalHoursText =
    todayCustomHours.length > 0
      ? todayCustomHours
          .map((h) => `${h.opens.slice(0, 5)}–${h.closes.slice(0, 5)}`)
          .join(', ')
      : null;

  const crowdLabelText = intl.formatMessage({ id: crowdI18nKeyFor(crowdLevel) });

  // Sereen & sober venues hide primeurs, offers, spotlight, live moments, stamp cards & countdowns (§14.3)
  const visiblePosts = useMemo(
    () =>
      posts.filter((p) => {
        if (
          !showPrimeurs &&
          (p.type === 'offer' ||
            p.type === 'primeur' ||
            p.type === 'spotlight' ||
            p.type === 'live' ||
            p.type === 'today_deal')
        ) {
          return false;
        }
        if (p.type === 'spotlight' || p.type === 'live') {
          return isTimedPostActiveNow(p, nowMs);
        }
        if (p.type === 'today_deal') {
          return venueModules.today_deal && isTodayDealActiveNow(p, nowMs);
        }
        if (p.type === 'tip') {
          return venueModules.posts_tips && !p.stopped_at;
        }
        return true;
      }),
    [posts, showPrimeurs, venueModules.today_deal, venueModules.posts_tips, nowMs],
  );
  const activeLiveMoment = useMemo(
    () => visiblePosts.find((p) => p.type === 'live') ?? null,
    [visiblePosts],
  );
  const activeSpotlight = useMemo(
    () => visiblePosts.find((p) => p.type === 'spotlight') ?? null,
    [visiblePosts],
  );
  const activeTodayDeal = useMemo(
    () => (showPrimeurs && venueModules.today_deal ? visiblePosts.find((p) => p.type === 'today_deal') ?? null : null),
    [visiblePosts, showPrimeurs, venueModules.today_deal],
  );
  const activeWeekDeals = useMemo(
    () => (showPrimeurs ? selectActiveWeekDeals(visiblePosts, venueModules.week_deals, nowMs) : []),
    [visiblePosts, showPrimeurs, venueModules.week_deals, nowMs],
  );
  const visibleTipPosts = useMemo(
    () => (venueModules.posts_tips ? visiblePosts.filter((p) => p.type === 'tip') : []),
    [visiblePosts, venueModules.posts_tips],
  );
  const visibleProgram = showPrimeurs ? program : null;

  // Dynamic favicon on /v/:slug when venue has an emblem and Look allows it (restored on unmount)
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const emblemUrl = venue?.logo_url?.trim();
    if (!emblemUrl || effectiveTone === 'sober') return undefined;
    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!iconLink) return undefined;
    const previousHref = iconLink.getAttribute('href') ?? '/icons/favicon-32.png';
    iconLink.setAttribute('href', emblemUrl);
    return () => {
      iconLink.setAttribute('href', previousHref);
    };
  }, [venue?.logo_url, effectiveTone]);

  // Auto-hide spotlight / live moment / today_deal immediately when ends_at passes
  useEffect(() => {
    const endTimes = [activeLiveMoment?.ends_at, activeSpotlight?.ends_at, activeTodayDeal?.ends_at]
      .filter((x): x is string => Boolean(x))
      .map((x) => Date.parse(x))
      .filter((ts) => !Number.isNaN(ts) && ts > Date.now());
    if (endTimes.length === 0) return;
    const soonest = Math.min(...endTimes);
    const delay = Math.min(soonest - Date.now() + 150, 2_147_483_000);
    const timer = window.setTimeout(() => setNowMs(Date.now()), Math.max(200, delay));
    return () => window.clearTimeout(timer);
  }, [activeLiveMoment?.ends_at, activeSpotlight?.ends_at, activeTodayDeal?.ends_at]);

  // Load public "Ik kom!" count + caller's own boolean (zero attendee identities)
  const activeSpotlightId = activeSpotlight?.id ?? null;
  useEffect(() => {
    if (!activeSpotlightId || !isSupabaseConfigured || venue?.is_demo) {
      setSpotlightGoingCount(0);
      setSpotlightUserGoing(false);
      return;
    }
    let cancelled = false;
    void supabase
      .rpc('get_spotlight_attendance_summary', { p_post_id: activeSpotlightId })
      .then(({ data }) => {
        if (cancelled || !data) return;
        const summary = data as SpotlightAttendanceSummary;
        setSpotlightGoingCount(Number(summary.count) || 0);
        setSpotlightUserGoing(Boolean(summary.user_going));
      });
    return () => {
      cancelled = true;
    };
  }, [activeSpotlightId, userId, venue?.is_demo]);

  const handleToggleSpotlightGoing = async (postId?: string) => {
    const targetId = postId ?? activeSpotlight?.id;
    if (!targetId) return;
    if (!userId) {
      requireLogin();
      return;
    }
    if (!isSupabaseConfigured || venue?.is_demo) {
      setSpotlightUserGoing((prev) => {
        setSpotlightGoingCount((c) => Math.max(0, c + (prev ? -1 : 1)));
        return !prev;
      });
      return;
    }
    setTogglingSpotlightGoing(true);
    setError(null);
    const { data, error: err } = await supabase.rpc('toggle_spotlight_attendance', {
      p_post_id: targetId,
    });
    setTogglingSpotlightGoing(false);
    if (err || !data) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    const res = data as { going?: boolean; count?: number };
    setSpotlightUserGoing(Boolean(res.going));
    setSpotlightGoingCount(Number(res.count) || 0);
  };

  const sections = useMemo(
    () =>
      resolveHubSections({
        businessType: venue?.business_type ?? 'horeca',
        categorySlug,
        tone: effectiveTone,
        showPrimeurs,
        bookingSettings: settings,
        shopSettings,
        hasSecondaryAppointment,
        hasLoyaltyProgram: Boolean(visibleProgram),
        hasProducts: products.length > 0,
        hasServices: services.length > 0,
        hasOpeningHours,
        canOpenStudio: isVenueStaff || Boolean(venue?.is_demo),
      }),
    [
      venue?.business_type,
      venue?.is_demo,
      categorySlug,
      effectiveTone,
      showPrimeurs,
      settings,
      shopSettings,
      hasSecondaryAppointment,
      visibleProgram,
      products.length,
      services.length,
      hasOpeningHours,
      isVenueStaff,
    ],
  );

  const ctas = resolveBusinessTypeCtas(venue?.business_type, lookPolicy);
  const primaryCtaLabel = intl.formatMessage({
    id:
      sections.primaryAction === 'order'
        ? isShop
          ? ctas.primaryKey
          : 'cta.horecaOrder'
        : sections.primaryAction === 'hours'
          ? sections.isSober
            ? ctas.primaryKey
            : 'hub.practical'
          : ctas.primaryKey,
  });
  const secondaryCtaLabel = sections.showSecondaryCta
    ? intl.formatMessage({
        id:
          sections.secondaryAction === 'hold'
            ? 'shop.holdAction'
            : sections.secondaryAction === 'book'
              ? 'cta.horecaReserve'
              : sections.secondaryAction === 'order'
                ? ctas.secondaryKey
                : sections.secondaryAction === 'mybook'
                  ? 'booking.mine'
                  : ctas.secondaryKey,
      })
    : undefined;

  const unreadCount = useMemo(() => notifications.filter((n) => !n.read_at).length, [notifications]);

  // P10: the installed app's icon badge equals the account-wide unread count (notifications.read_at).
  const refreshAppBadge = useCallback(async () => {
    if (!userId || !isSupabaseConfigured) return;
    const { data } = await supabase.rpc('unread_count');
    if (typeof data === 'number') syncAppBadge(data);
  }, [userId]);

  useEffect(() => {
    void refreshAppBadge();
  }, [refreshAppBadge, notifications]);

  const handleMarkAllRead = () => {
    if (!venue) return;
    const now = new Date().toISOString();
    setNotifications((rows) => rows.map((r) => (r.read_at ? r : { ...r, read_at: now })));
    if (userId && isSupabaseConfigured) {
      void supabase
        .rpc('mark_notifications_read', { p_venue_id: venue.id })
        .then(() => refreshAppBadge());
    }
  };

  const handleMuteVenue = async () => {
    if (!venue || !userId) return;
    const { error: err } = await supabase.rpc('set_venue_notifications', { p_venue_id: venue.id, p_enabled: false });
    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    setVenueNotifyOn(false);
  };

  const openPost = (postId: string) => {
    setSelectedPostId(postId);
    setDrawer('post');
  };

  // P10: "?via=push&post={id}" (tap on a push) opens that post; the open counts once per session (aggregate only).
  const deepLinkPostId = searchParams.get('post');
  const deepLinkViaPush = searchParams.get('via') === 'push';
  useEffect(() => {
    if (!deepLinkPostId || loading || !venue) return;
    if (!posts.some((p) => p.id === deepLinkPostId)) return;
    openPost(deepLinkPostId);
    if (deepLinkViaPush && isSupabaseConfigured && shouldCountPostOpen(deepLinkPostId)) {
      void supabase.rpc('record_post_open', { p_post_id: deepLinkPostId }).then(() => undefined);
    }
    const next = new URLSearchParams(searchParams);
    next.delete('post');
    next.delete('via');
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkPostId, deepLinkViaPush, loading, venue, posts]);

  // P10: "Z keer bekeken": posts shown on the venue page count once per browser per day (staff never count).
  useEffect(() => {
    if (loading || !venue || venue.is_demo || isVenueStaff || !isSupabaseConfigured) return;
    const ids = filterPostViewsToCount(visiblePosts.filter((p) => !p.is_sample).slice(0, 6).map((p) => p.id));
    // supabase-js builders are lazy: the request is only sent once .then() is called.
    if (ids.length > 0) void supabase.rpc('record_post_views', { p_post_ids: ids }).then(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, venue?.id, isVenueStaff, posts]);

  async function maybeOfferPush() {
    if (!userId || !venue || venue.is_demo || !isSupabaseConfigured) return;
    if (pushOfferedSessionRef.current) return;
    const support = await readPushSupport();
    const needsAdultAsk = adultOnly && !isConfirmedAdult(profile) && !wasAdultAskShown(userId);
    if ((support === 'ready' || support === 'needs-install') && !isPushOfferSnoozed()) {
      pushOfferedSessionRef.current = true;
      setPushOffer({ support, needsAdultAsk });
    } else if (support === 'subscribed' && needsAdultAsk) {
      pushOfferedSessionRef.current = true;
      setPushOffer({ support, needsAdultAsk });
    }
  }

  const selectedPost = selectedPostId ? posts.find((p) => p.id === selectedPostId) ?? null : null;

  // Build swipeable "In de kijker" slides from live moment, spotlight, primeurs, offers, featured products, and updates
  const reelSlides: HubReelSlide[] = useMemo(() => {
    if (!sections.showReel) return [];
    const out: HubReelSlide[] = [];

    if (activeLiveMoment) {
      out.push({
        id: `live:${activeLiveMoment.id}`,
        title: activeLiveMoment.title,
        caption: intl.formatMessage({ id: 'live.activeLabel' }),
        imageUrl: activeLiveMoment.image_url ?? null,
        badge: intl.formatMessage({ id: 'hub.reelBadgeLive' }),
        icon: 'bolt',
        onClick: () => openPost(activeLiveMoment.id),
      });
    }

    if (activeSpotlight) {
      out.push({
        id: `spotlight:${activeSpotlight.id}`,
        title: activeSpotlight.title,
        caption:
          formatSpotlightSchedule(activeSpotlight.starts_at, activeSpotlight.ends_at, locale) ||
          activeSpotlight.body,
        imageUrl: activeSpotlight.image_url ?? null,
        badge: intl.formatMessage({ id: 'hub.reelBadgeSpotlight' }),
        icon: 'music',
        onClick: () => openPost(activeSpotlight.id),
      });
    }

    for (const post of visiblePosts) {
      if (post.type === 'primeur') {
        out.push({
          id: `primeur:${post.id}`,
          title: post.title,
          caption: post.body,
          imageUrl: post.image_url ?? null,
          badge: post.is_sample
            ? intl.formatMessage({ id: 'mvp.demoBadge' })
            : intl.formatMessage({ id: 'hub.reelBadgePrimeur' }),
          icon: 'star',
          onClick: () => setDrawer(sections.canOrder ? 'order' : sections.canBook ? 'book' : 'hours'),
        });
      }
    }

    for (const post of visiblePosts) {
      if (post.type === 'offer') {
        out.push({
          id: `offer:${post.id}`,
          title: post.title,
          caption: post.body,
          imageUrl: post.image_url ?? null,
          badge: post.is_sample
            ? intl.formatMessage({ id: 'mvp.demoBadge' })
            : intl.formatMessage({ id: 'hub.reelBadgeOffer' }),
          icon: 'tag',
          onClick: () => setDrawer(sections.canOrder ? 'order' : sections.canBook ? 'book' : 'hours'),
        });
      }
    }

    const featuredProducts = products.filter((p) => p.featured).slice(0, 4);
    for (const fp of featuredProducts) {
      out.push({
        id: `featured:${fp.id}`,
        title: fp.name,
        caption: fp.description || formatPriceCents(fp.base_price_cents, locale),
        imageUrl: fp.image_url ?? null,
        badge: fp.is_sample
          ? intl.formatMessage({ id: 'mvp.demoBadge' })
          : intl.formatMessage({ id: 'hub.reelBadgeNew' }),
        icon: 'star',
        onClick: () => setDrawer(sections.canOrder ? 'order' : 'hours'),
      });
    }

    for (const post of visiblePosts) {
      if (post.type === 'update') {
        out.push({
          id: `update:${post.id}`,
          title: post.title,
          caption: post.body,
          imageUrl: post.image_url ?? null,
          badge: post.is_sample
            ? intl.formatMessage({ id: 'mvp.demoBadge' })
            : intl.formatMessage({ id: 'hub.reelBadgeNew' }),
          icon: 'spark',
          onClick: () => setDrawer(sections.canBook ? 'book' : sections.canOrder ? 'order' : 'hours'),
        });
      }
    }

    return out.slice(0, 6);
  }, [sections.showReel, sections.canOrder, sections.canBook, activeLiveMoment, activeSpotlight, visiblePosts, products, intl, locale]);

  // Right-hand Bento tiles beside CrowdGauge (only what the venue actually has enabled)
  const rightTiles: HubSecondaryTile[] = useMemo(() => {
    const list: HubSecondaryTile[] = [];
    if (sections.showStampCard && visibleProgram) {
      list.push({
        id: 'stamps',
        value: `${stamps}/${visibleProgram.stamps_required}`,
        label: intl.formatMessage({ id: 'hub.stampCard' }),
        tinted: true,
        onClick: () => setDrawer('stamps'),
      });
    }
    if (sections.canOrder && products.length > 0) {
      list.push({
        id: 'catalog',
        value: intl.formatMessage({ id: 'hub.itemsCount' }, { count: products.length }),
        label: intl.formatMessage({
          id: isShop ? 'cta.viewCatalog' : 'horeca.menuTitle',
        }),
        onClick: () => setDrawer('order'),
      });
    } else if (sections.canBook && services.length > 0) {
      list.push({
        id: 'services',
        value: intl.formatMessage({ id: 'hub.servicesCount' }, { count: services.length }),
        label: intl.formatMessage({ id: 'studio.services' }),
        onClick: () => setDrawer('book'),
      });
    } else {
      list.push({
        id: 'hours',
        value: openingStatus.isOpen && openingStatus.closesAt
          ? openingStatus.closesAt
          : intl.formatMessage({ id: 'hub.todayTile' }),
        label: openStatusLabel,
        onClick: () => setDrawer('hours'),
      });
    }
    return list.slice(0, 2);
  }, [
    sections.showStampCard,
    sections.canOrder,
    sections.canBook,
    visibleProgram,
    stamps,
    products.length,
    services.length,
    isShop,
    openingStatus.isOpen,
    openingStatus.closesAt,
    openStatusLabel,
    intl,
  ]);

  // Compact offering preview rows (max 4 on Nu, full searchable list on Over ons)
  const allOfferingRows: HubListRow[] = useMemo(
    () =>
      isHoreca || isShop
        ? products.map((p) => ({
            id: p.id,
            name: p.name,
            subtitle: p.description || undefined,
            price: formatPriceCents(p.base_price_cents, locale),
            imageUrl: p.image_url ?? null,
            focalX: p.focal_x ?? undefined,
            focalY: p.focal_y ?? undefined,
          }))
        : services.map((s) => ({
            id: s.id,
            name: s.name,
            subtitle: `${s.duration_min} min`,
            price: s.price_cents > 0 ? formatPriceCents(s.price_cents, locale) : undefined,
          })),
    [isHoreca, isShop, products, services, locale],
  );
  const summaryRows = useMemo(() => allOfferingRows.slice(0, 4), [allOfferingRows]);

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

  const handleMenuAction = (actionId: string) => {
    const action = actionId as HubDrawerAction;
    if (action === 'mycode' && venue) {
      navigate(`/v/${venue.slug}/mijn-code`);
      return;
    }
    if (action === 'studio' && venue) {
      navigate(`/studio/${venue.slug}`);
      return;
    }
    if (action === 'follow') {
      void handleToggleFollow();
      return;
    }
    if (
      action === 'book' ||
      action === 'order' ||
      action === 'hold' ||
      action === 'mybook' ||
      action === 'stamps' ||
      action === 'chat' ||
      action === 'inbox' ||
      action === 'hours'
    ) {
      if (action === 'chat') {
        openChatDrawer();
      } else {
        setDrawer(action);
      }
    }
  };

  const activeBookingsCount = myBookings.filter((b) => b.status !== 'cancelled').length;
  const activeOrdersCount = myOrders.filter(
    (o) => !['completed', 'cancelled', 'rejected'].includes(o.status),
  ).length;
  const readyHoldsCount = myHolds.filter((h) => h.status === 'ready').length;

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
      closures={closures}
      activeTableCapacities={activeTableCapacities}
      userId={user?.id ?? null}
      defaultGuestName={profile?.display_name ?? ''}
      reschedulingBooking={reschedulingBooking}
      guestRescheduleToken={userId ? null : guestRescheduleToken}
      onCancelReschedule={() => {
        setReschedulingBooking(null);
        if (guestRescheduleToken) {
          const token = guestRescheduleToken;
          setGuestRescheduleToken(null);
          navigate(guestBookingPath(token));
        }
      }}
      onRequireLogin={requireLogin}
      onSuccess={() => {
        setReschedulingBooking(null);
        if (guestRescheduleToken && !userId) {
          const token = guestRescheduleToken;
          setGuestRescheduleToken(null);
          navigate(guestBookingPath(token));
          return;
        }
        void loadHub();
        if (userId) void maybeOfferPush();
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
      closures={closures}
      myOrders={myOrders}
      userId={user?.id ?? null}
      defaultCustomerName={profile?.display_name ?? ''}
      venueName={venue.name}
      onRequireLogin={requireLogin}
      onOrderCreated={() => {
        void loadHub();
        if (userId) void maybeOfferPush();
      }}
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
      closures={closures}
      hasSecondaryAppointment={hasSecondaryAppointment}
      myOrders={myOrders}
      myHolds={myHolds}
      myAddresses={myAddresses}
      userId={user?.id ?? null}
      defaultCustomerName={profile?.display_name ?? ''}
      filterHoldOnly={drawer === 'hold'}
      venueName={venue.name}
      onRequireLogin={requireLogin}
      onOrderCreated={() => {
        void loadHub();
        if (userId) void maybeOfferPush();
      }}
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
        setDrawer('book');
      }}
      onCancelBooking={(id) => void handleCancelBooking(id)}
      onCancelWaitlist={(id) => void handleCancelWaitlist(id)}
      onAskAboutBooking={(bookingId) => openChatDrawer({ bookingId })}
    />
  );

  const resolvedBg: LookBackgroundMode =
    venue?.is_demo && (queryBgParam === 'off' || queryBgParam === 'foto')
      ? queryBgParam
      : lookSettings.background === 'off'
        ? 'off'
        : 'foto';
  const resolvedEdges: LookEdgesMode =
    lookSettings.edges === 'pulse' || lookSettings.edges === 'off' ? lookSettings.edges : 'spin';
  const resolvedGlare: LookGlareMode =
    lookSettings.glare === 'calm' || lookSettings.glare === 'off' ? lookSettings.glare : 'random';
  const resolvedMotifs = lookSettings.motifs !== false;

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

  const crowdSector = resolveCrowdSector(
    venue?.business_type,
    categorySlug,
    effectiveTone,
  );
  const defaultCrowdBubbles = resolveCrowdBubbleKeys(crowdLevel, crowdSector).map((id) =>
    intl.formatMessage({ id }),
  );

  const effectiveTotalStamps = user
    ? computeTotalStamps(stamps, redeemedCount, visibleProgram?.stamps_required ?? 10)
    : 0;
  const customerLevel = resolveCustomerLevel(effectiveTotalStamps, effectiveTone);

  const headerStatusLine = sections.showCrowdGauge
    ? `${openStatusLabel} · ${crowdLabelText}`
    : openStatusLabel;

  const offeringTitle =
    summaryRows.length > 0
      ? intl.formatMessage({
          id: isShop ? 'cta.viewCatalog' : isHoreca ? 'horeca.menuTitle' : 'studio.services',
        })
      : undefined;

  return (
    <LookProvider
      lookSlug={effectiveLookSlug}
      accentColor={venue?.accent_color ?? null}
      scheme={lookSettings.scheme ?? null}
      coverUrl={effectiveCoverUrl}
      coverFocalX={effectiveFocalX}
      coverFocalY={effectiveFocalY}
      bgImageUrl={lookSettings.bg_image_url ?? null}
      bgFocalX={lookSettings.bg_focal_x ?? 0.5}
      bgFocalY={lookSettings.bg_focal_y ?? 0.5}
      bgMode={lookSettings.bg_mode ?? 'sfeer'}
      background={resolvedBg}
      edges={resolvedEdges}
      glare={resolvedGlare}
      motifsEnabled={resolvedMotifs}
      categorySlug={categorySlug}
      businessType={venue?.business_type ?? null}
      policy={lookPolicy}
    >
      {loading || (isSupabaseConfigured && authLoading) || (venue !== null && venue.slug !== slug) ? (
        <div
          className="primo-hub-column primo-hub-skeleton"
          data-testid="hub-loading-skeleton"
          role="status"
          aria-busy="true"
          aria-label={intl.formatMessage({ id: 'common.loading' })}
        >
          <div className="primo-hub-skeleton-bar" />
          <div className="primo-hub-skeleton-cover" />
          <div className="primo-hub-skeleton-body">
            <div className="primo-hub-skeleton-line primo-hub-skeleton-line--title" />
            <div className="primo-hub-skeleton-line primo-hub-skeleton-line--sub" />
            <div className="primo-hub-skeleton-ctas">
              <div className="primo-hub-skeleton-btn" />
              <div className="primo-hub-skeleton-btn" />
            </div>
          </div>
        </div>
      ) : !venue ? (
        <div className="primo-hub-column primo-stack" style={{ padding: 20, gap: 16 }}>
          {venueOffline ? (
            <>
              <section
                className="primo-hub-card primo-stack"
                data-testid="hub-venue-offline"
                role="status"
              >
                <h1 className="primo-hub-title">
                  <FormattedMessage id="hub.venueTemporarilyOffline" />
                </h1>
                <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.5 }}>
                  <FormattedMessage id="hub.venueTemporarilyOfflineBody" />
                </p>
                <Link to="/" className="primo-hub-btn primo-hub-btn--primary">
                  <FormattedMessage id="mvp.backHome" />
                </Link>
              </section>
              {(offlineBookings.length > 0 || offlineOrders.length > 0) && (
                <CustomerRecordsCard
                  bookings={offlineBookings}
                  orders={offlineOrders}
                  testId="hub-offline-my-bookings"
                  onChanged={loadHub}
                />
              )}
            </>
          ) : (
            <section className="primo-hub-card primo-stack">
              <h1 className="primo-hub-title">
                <FormattedMessage id="errors.notFound" />
              </h1>
              <Link to="/" className="primo-hub-btn primo-hub-btn--primary">
                <FormattedMessage id="mvp.backHome" />
              </Link>
            </section>
          )}
        </div>
      ) : (
        <>
          <LookHubRenderer
            venueName={venue.name}
            logoUrl={venue.logo_url}
            categoryLabel={
              categoryLabel ||
              intl.formatMessage({
                id: isShop
                  ? 'cta.viewCatalog'
                  : isHoreca
                    ? 'mvp.bookingKindTable'
                    : 'mvp.bookingKindAppointment',
              })
            }
            tagline={cleanTagline}
            coverUrl={effectiveCoverUrl}
            focalX={effectiveFocalX}
            focalY={effectiveFocalY}
            isDemo={venue.is_demo}
            pageView={pageView}
            headerLeft={headerStatusLine}
            headerRight={
              <>
                <button
                  type="button"
                  className="primo-hub-bell"
                  data-testid="inbox-bell"
                  aria-label={intl.formatMessage(
                    { id: 'hub.notificationsBellAria' },
                    { count: unreadCount },
                  )}
                  onClick={() => setDrawer('inbox')}
                >
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8" />
                    <path d="M10 20a2 2 0 0 0 4 0" />
                  </svg>
                  {unreadCount > 0 && (
                    <em className="primo-hub-bell-badge">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </em>
                  )}
                </button>
                <VenueActionMenu
                  items={sections.menuGroups.flatMap((g) => g.items)}
                  groups={sections.menuGroups}
                  onSelect={handleMenuAction}
                />
              </>
            }
            tabsSlot={
              <div className="primo-hub-tabs" role="tablist">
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
              </div>
            }
            headerActionSlot={
              <button
                type="button"
                className={`primo-hub-follow-btn${following ? ' is-following' : ''}`}
                data-testid="hub-follow-btn"
                aria-pressed={following}
                disabled={followBusy}
                onClick={() => void handleToggleFollow()}
              >
                <FormattedMessage id={following ? 'hub.followingCheck' : 'hub.follow'} />
              </button>
            }
            primaryCtaLabel={primaryCtaLabel}
            secondaryCtaLabel={secondaryCtaLabel}
            onPrimaryCta={() => setDrawer(sections.primaryAction)}
            onSecondaryCta={() => {
              if (sections.secondaryAction) setDrawer(sections.secondaryAction);
            }}
            listTitle={offeringTitle}
            listRows={summaryRows}
            onListRowClick={() =>
              setDrawer(sections.canOrder ? 'order' : sections.canBook ? 'book' : 'hours')
            }
            infoParts={infoParts}
            customAbout={
              <VenueAboutTab
                venueName={venue.name}
                categoryLabel={categoryLabel}
                categorySlug={categorySlug}
                businessType={venue.business_type}
                tagline={cleanTagline}
                bannerSticker={venue.banner_sticker ?? null}
                coverUrl={effectiveCoverUrl}
                focalX={effectiveFocalX}
                focalY={effectiveFocalY}
                isDemo={venue.is_demo}
                headerActionSlot={
                  <button
                    type="button"
                    className={`primo-hub-follow-btn${following ? ' is-following' : ''}`}
                    data-testid="hub-follow-btn"
                    aria-pressed={following}
                    disabled={followBusy}
                    onClick={() => void handleToggleFollow()}
                  >
                    <FormattedMessage id={following ? 'hub.followingCheck' : 'hub.follow'} />
                  </button>
                }
                primaryCtaLabel={primaryCtaLabel}
                secondaryCtaLabel={secondaryCtaLabel}
                onPrimaryCta={() => setDrawer(sections.primaryAction)}
                onSecondaryCta={() => {
                  if (sections.secondaryAction) setDrawer(sections.secondaryAction);
                }}
                host={host}
                features={venue.features ?? []}
                galleryPhotos={galleryPhotos}
                address={venueAddress}
                city={venue.city ?? ''}
                showAddress={venue.show_address}
                phone={venue.phone ?? null}
                whatsapp={venue.whatsapp ?? null}
                todayStatusLabel={openStatusLabel}
                weeklyHours={weeklyHours}
                activeClosure={activeClosure}
                exceptionalHoursText={exceptionalHoursText}
                upcomingClosures={upcomingClosures}
                offeringTitle={offeringTitle}
                offeringRows={allOfferingRows}
                onSelectOffering={
                  sections.canOrder || sections.canBook
                    ? () => setDrawer(sections.canOrder ? 'order' : 'book')
                    : undefined
                }
                onAskVenue={(query) =>
                  openChatDrawer({
                    prefill: query.trim()
                      ? intl.formatMessage({ id: 'chat.askVenuePrefill' }, { query: query.trim() })
                      : '',
                  })
                }
                showPortfolio={venue.business_type === 'appointment' && settings.portfolio_enabled}
                portfolioItems={portfolio}
                safeHomeUrl={isHoreca ? settings.safe_home_partner_url : undefined}
              />
            }
            footerExtra={
              <div className="primo-row" style={{ gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                {chatInfo.mode !== 'off' && (
                  <button
                    type="button"
                    className="primo-btn primo-btn-secondary"
                    style={{ minHeight: 38, padding: '6px 12px', fontSize: 13 }}
                    data-testid="hub-chat-btn"
                    onClick={() => openChatDrawer()}
                  >
                    <FormattedMessage id="chat.sendMessage" />
                  </button>
                )}
                <Link to="/sectoren" style={{ color: 'var(--p-muted)' }}>
                  <FormattedMessage id="sectors.title" />
                </Link>
              </div>
            }
          >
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

            {/* Owner/staff-only "Bekijk als klant" guidance banner (never shown to customers) */}
            {isVenueStaff &&
              (venue.status === 'draft' ||
                !hasOpeningHours ||
                (isHoreca && activeTableCapacities.length === 0)) && (
                <section
                  className="primo-owner-preview-banner"
                  data-testid="hub-owner-preview-banner"
                  role="status"
                >
                  <span className="primo-owner-preview-badge">
                    <FormattedMessage id="hub.ownerPreviewBadge" />
                  </span>
                  {venue.status === 'draft' && (
                    <div className="primo-owner-preview-row" data-testid="hub-owner-preview-draft">
                      <span>
                        <FormattedMessage id="hub.ownerPreviewDraft" />
                      </span>
                      <Link
                        to={`/studio/${venue.slug}?tab=details&section=publish`}
                        className="primo-btn primo-btn-primary"
                      >
                        <FormattedMessage id="publish.goOnlineCta" />
                      </Link>
                    </div>
                  )}
                  {!hasOpeningHours && (
                  <div className="primo-owner-preview-row">
                    <span>
                      <FormattedMessage id="hub.ownerPreviewMissingHours" />
                    </span>
                    <Link
                      to={`/studio/${venue.slug}?tab=details&section=hours`}
                      className="primo-btn primo-btn-primary"
                      data-testid="hub-owner-fill-hours"
                    >
                      <FormattedMessage id="hub.ownerPreviewFillCta" />
                    </Link>
                  </div>
                )}
                {isHoreca && activeTableCapacities.length === 0 && (
                  <div className="primo-owner-preview-row">
                    <span>
                      <FormattedMessage id="hub.ownerPreviewMissingTables" />
                    </span>
                    <Link
                      to={`/studio/${venue.slug}?tab=resources`}
                      className="primo-btn primo-btn-secondary"
                      data-testid="hub-owner-fill-tables"
                    >
                      <FormattedMessage id="hub.ownerPreviewTablesCta" />
                    </Link>
                  </div>
                )}
              </section>
            )}

            {/* Customer vacation / closure notice */}
            {activeClosure && (
              <div
                className="primo-vacation-banner"
                data-testid="hub-vacation-banner"
                role="status"
              >
                <strong>
                  {activeClosure.dateFrom === activeClosure.dateTo ? (
                    <FormattedMessage
                      id="hub.vacationBannerSingle"
                      values={{ date: formatYmdShort(activeClosure.dateFrom, locale) }}
                    />
                  ) : (
                    <FormattedMessage
                      id="hub.vacationBanner"
                      values={{
                        from: formatYmdShort(activeClosure.dateFrom, locale),
                        to: formatYmdShort(activeClosure.dateTo, locale),
                      }}
                    />
                  )}
                </strong>
                {activeClosure.reason && <span>{activeClosure.reason}</span>}
              </div>
            )}

            {/* Spontaneous Live moment banner at top of venue page (auto-hides at ends_at) */}
            {sections.showReel && activeLiveMoment && (
              <LiveMomentBanner
                post={activeLiveMoment}
                onOpenDetail={() => openPost(activeLiveMoment.id)}
                onExpired={() => setNowMs(Date.now())}
              />
            )}

            {/* Host greeting card ("De mens achter de zaak", P07c + P07f level message) */}
            <HostCard
              host={host}
              venueName={venue.name}
              customerLevel={customerLevel}
              isLoggedIn={Boolean(user)}
              isSober={sections.isSober}
            />

            {/* Planned Spotlight hero card (auto-hides after ends_at) */}
            {sections.showReel && activeSpotlight && (
              <SpotlightHeroCard
                post={activeSpotlight}
                locale={locale}
                goingCount={spotlightGoingCount}
                userGoing={spotlightUserGoing}
                togglingGoing={togglingSpotlightGoing}
                isLoggedIn={Boolean(user)}
                onToggleGoing={() => void handleToggleSpotlightGoing(activeSpotlight.id)}
              />
            )}

            {/* P22 §3: Vandaag-deal with live countdown (strictly hidden when module OFF or expired) */}
            {activeTodayDeal && (
              <TodayDealCard
                post={activeTodayDeal}
                onOpenDetail={() => openPost(activeTodayDeal.id)}
                onExpired={() => setNowMs(Date.now())}
              />
            )}

            {/* P22 §4: Deze week horizontal strip (strictly hidden when module OFF or < 2 active offers) */}
            {activeWeekDeals.length >= 2 && (
              <WeekDealsStrip
                deals={activeWeekDeals}
                locale={locale}
                onSelectDeal={(postId) => openPost(postId)}
              />
            )}

            {/* Compact active booking/order/hold shortcut strip (only when the customer has active items) */}
            {activeBookingsCount > 0 && (
              <button
                type="button"
                className="primo-hub-activity-strip"
                data-testid="hub-active-bookings-strip"
                onClick={() => setDrawer('mybook')}
              >
                <span>
                  <FormattedMessage id="booking.mine" /> ({activeBookingsCount})
                </span>
                <span aria-hidden="true">›</span>
              </button>
            )}
            {(activeOrdersCount > 0 || readyHoldsCount > 0) && (
              <button
                type="button"
                className="primo-hub-activity-strip"
                data-testid="hub-active-orders-strip"
                onClick={() => setDrawer(readyHoldsCount > 0 ? 'hold' : 'order')}
              >
                <span>
                  <FormattedMessage id="nav.myOrders" /> ({activeOrdersCount + readyHoldsCount})
                </span>
                <span aria-hidden="true">›</span>
              </button>
            )}

            {/* Bento Tiles: Crowd Gauge + sector-aware right tiles */}
            <HubTilesGrid
              showCrowdGauge={sections.showCrowdGauge}
              crowdLevel={crowdLevel}
              crowdBubble={crowdBubble}
              crowdBubbles={defaultCrowdBubbles}
              tiles={rightTiles}
            />

            {/* Host pick blikvanger ("<naam> raadt aan", P07c) */}
            <HostPickCard
              host={host}
              actionLabelId={
                sections.canOrder
                  ? 'host.orderIt'
                  : sections.canBook
                    ? 'host.bookIt'
                    : null
              }
              onAction={
                sections.canOrder
                  ? () => setDrawer('order')
                  : sections.canBook
                    ? () => setDrawer('book')
                    : undefined
              }
            />

            {/* "In de kijker" swipeable colorful reel (hidden on Sereen / sober) */}
            {sections.showReel && (
              <SpotlightReel
                slides={reelSlides}
                venueName={venue.name}
                emptySubtitle={cleanTagline}
                onEmptyClick={() =>
                  setDrawer(sections.canBook ? 'book' : sections.canOrder ? 'order' : 'hours')
                }
              />
            )}

            {/* Colored Stamp Card (same card for logged-in & guest — P14 "Begin met sparen") */}
            {sections.showStampCard && visibleProgram && (
              <LoyaltyPortalCard
                stamps={stamps}
                totalStamps={effectiveTotalStamps}
                stampsRequired={visibleProgram.stamps_required}
                rewardText={visibleProgram.reward_text}
                venueName={venue.name}
                isSober={sections.isSober}
                isLoggedIn={Boolean(user)}
                onOpenCard={() => setDrawer('stamps')}
              />
            )}

            {/* P22 §5: Recept / Tip posts (strictly hidden when module OFF or 0 tips) */}
            {visibleTipPosts.length > 0 && (
              <TipsPostsSection
                posts={visibleTipPosts}
                defaultLabel={venueModules.posts_tips_label}
                products={products}
                allPosts={visiblePosts}
                onOpenPost={(postId) => openPost(postId)}
                onOpenProduct={sections.canOrder ? () => setDrawer('order') : undefined}
              />
            )}

            {/* Calm news updates on Sereen / sober venues (offers/primeurs already filtered out) */}
            {!sections.showReel && visiblePosts.length > 0 && (
              <section className="primo-hub-card" data-testid="hub-posts-card">
                <h2 className="primo-hub-section-title">
                  <FormattedMessage id="hub.news" />
                </h2>
                <ul className="primo-list">
                  {visiblePosts.map((post) => (
                    <li key={post.id} className="primo-list-item primo-stack" style={{ gap: 6 }}>
                      {post.image_url && (
                        <img
                          src={post.image_url}
                          alt={post.title}
                          className="primo-post-card-img"
                          loading="lazy"
                        />
                      )}
                      <strong>{post.title}</strong>
                      <p style={{ margin: 0 }}>{post.body}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </LookHubRenderer>

          {isVenueStaff && isOwnerPreviewParam && (
            <div className="primo-hub-column" style={{ padding: '0 14px 14px' }}>
              <div className="primo-preview-back-bar">
                <Link
                  to={
                    previewFromParam === 'zaak'
                      ? `/zaak/${venue.slug}?zaak=v2`
                      : `/studio/${venue.slug}`
                  }
                  className="primo-btn primo-btn-primary primo-preview-back-btn"
                  data-testid="hub-back-to-edit"
                >
                  <FormattedMessage id="ownerApp.backToEdit" />
                </Link>
              </div>
            </div>
          )}

          <VenueActionDrawer
            open={drawer !== null}
            title={
              drawer === 'post' ? (
                <FormattedMessage id="hub.postFromPush" values={{ venue: venue.name }} />
              ) : (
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
                          : drawer === 'chat'
                            ? 'chat.title'
                            : drawer === 'inbox'
                              ? 'hub.notifications'
                            : drawer === 'hours'
                              ? 'hub.practical'
                              : venue.business_type === 'appointment' || isShop
                                ? 'mvp.bookingKindAppointment'
                                : 'mvp.bookingKindTable'
                }
              />
              )
            }
            onClose={() => setDrawer(null)}
          >
            {drawer === 'book' && (
              <div className="primo-stack">
                {bookingElement}
                {myBookings.length > 0 && myBookingsElement}
              </div>
            )}
            {drawer === 'order' && (isShop ? shopCatalogElement : menuOrderElement)}
            {drawer === 'hold' && shopCatalogElement}
            {drawer === 'mybook' && myBookingsElement}
            {drawer === 'chat' && (
              <CustomerChatSheet
                venueId={venue.id}
                venueName={venue.name}
                venueSlug={venue.slug}
                phone={venue.phone ?? null}
                whatsapp={venue.whatsapp ?? null}
                address={venueAddress}
                showAddress={venue.show_address}
                todayStatusLabel={openStatusLabel}
                weeklyHours={weeklyHours}
                activeClosure={activeClosure}
                upcomingClosures={upcomingClosures}
                canBook={sections.canBook}
                canOrder={sections.canOrder}
                locale={locale}
                chatInfo={chatInfo}
                userId={user?.id ?? null}
                profileDisplayName={profile?.display_name ?? ''}
                chatDisplayName={profile?.chat_display_name ?? null}
                needsChatTurnstile={isNewAccountNeedingChatTurnstile(profile, myVenues.length)}
                following={following}
                myBookings={myBookings}
                myOrders={myOrders}
                initialThreadId={chatInitialThreadId}
                initialBookingId={chatInitialBookingId}
                initialOrderId={chatInitialOrderId}
                initialPrefill={chatInitialPrefill}
                onRequireLogin={() =>
                  navigate(
                    `/login?next=${encodeURIComponent(
                      `/v/${venue.slug}?chat=1${
                        chatInitialBookingId
                          ? `&booking=${chatInitialBookingId}`
                          : chatInitialOrderId
                            ? `&order=${chatInitialOrderId}`
                            : ''
                      }`,
                    )}`,
                  )
                }
                onDisplayNameSaved={() => {
                  void refreshAuth();
                }}
                onFollowVenue={async () => {
                  await handleToggleFollow();
                }}
                onOpenBooking={sections.canBook ? () => setDrawer('book') : undefined}
                onOpenOrder={sections.canOrder ? () => setDrawer('order') : undefined}
              />
            )}
            {drawer === 'inbox' && (
              <HubInboxSheet
                isLoggedIn={Boolean(user)}
                following={following}
                locale={locale}
                notifications={notifications}
                onMarkAllRead={handleMarkAllRead}
                onToggleFollow={() => void handleToggleFollow()}
                onOpenPost={openPost}
                onOpenChat={(conversationId) => openChatDrawer({ threadId: conversationId })}
                onMuteVenue={() => void handleMuteVenue()}
                venueMuted={!venueNotifyOn}
                venueName={venue.name}
              />
            )}
            {drawer === 'post' && selectedPost && (
              <article className="primo-stack" style={{ gap: 10 }} data-testid="hub-post-detail" data-post-id={selectedPost.id}>
                {selectedPost.image_url && (
                  <img src={selectedPost.image_url} alt={selectedPost.title} className="primo-post-card-img" />
                )}
                <span className="primo-badge" style={{ alignSelf: 'flex-start' }}>
                  <FormattedMessage
                    id={
                      selectedPost.is_sample
                        ? 'mvp.demoBadge'
                        : selectedPost.type === 'spotlight'
                          ? 'hub.reelBadgeSpotlight'
                          : selectedPost.type === 'live'
                            ? 'hub.reelBadgeLive'
                            : selectedPost.type === 'today_deal'
                              ? 'todayDeal.badge'
                              : selectedPost.type === 'tip'
                                ? normalizeTipMeta(selectedPost.meta, venueModules.posts_tips_label).label_kind === 'recipe'
                                  ? 'tips.labelRecipe'
                                  : 'tips.labelTip'
                                : selectedPost.type === 'primeur'
                                  ? 'hub.reelBadgePrimeur'
                                  : selectedPost.type === 'offer'
                                    ? 'hub.reelBadgeOffer'
                                    : 'hub.reelBadgeNew'
                    }
                  />
                </span>
                <h3 className="primo-heading" style={{ margin: 0 }}>{selectedPost.title}</h3>
                {selectedPost.type === 'spotlight' && selectedPost.starts_at && (
                  <p style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: 'var(--p-muted)' }}>
                    {formatSpotlightSchedule(selectedPost.starts_at, selectedPost.ends_at, locale)}
                  </p>
                )}
                {selectedPost.body && (
                  <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{selectedPost.body}</p>
                )}
                {selectedPost.type === 'spotlight' && (() => {
                  const detailLinks = normalizeSpotlightLinks(selectedPost.links);
                  return (
                    <>
                      {detailLinks.length > 0 && (
                        <div className="primo-spotlight-links">
                          {detailLinks.map((link) => {
                            const meta = ARTIST_PLATFORM_META[link.platform];
                            return (
                              <a
                                key={link.url}
                                href={link.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="primo-spotlight-link-btn"
                              >
                                <span
                                  className="primo-platform-dot"
                                  style={{ background: meta.color }}
                                  aria-hidden="true"
                                />
                                <span className="primo-spotlight-link-name">{meta.label}</span>
                                <span className="primo-spotlight-link-host">
                                  · {extractDisplayHost(link.url)}
                                </span>
                                <span className="primo-spotlight-link-ext" aria-hidden="true">
                                  ↗
                                </span>
                              </a>
                            );
                          })}
                        </div>
                      )}
                      {activeSpotlight?.id === selectedPost.id && (
                        <div className="primo-spotlight-going-row">
                          <button
                            type="button"
                            className={`primo-btn ${spotlightUserGoing ? 'primo-btn-secondary' : 'primo-btn-primary'} primo-spotlight-going-btn`}
                            aria-pressed={spotlightUserGoing}
                            disabled={togglingSpotlightGoing}
                            onClick={() => void handleToggleSpotlightGoing(selectedPost.id)}
                          >
                            <FormattedMessage
                              id={spotlightUserGoing ? 'spotlight.goingActiveCta' : 'spotlight.goingCta'}
                            />
                          </button>
                          <span className="primo-spotlight-going-count">
                            <FormattedMessage
                              id="spotlight.goingCount"
                              values={{ count: spotlightGoingCount }}
                            />
                          </span>
                        </div>
                      )}
                    </>
                  );
                })()}
                {(sections.canOrder || sections.canBook) && (
                  <button
                    type="button"
                    className="primo-btn primo-btn-primary"
                    data-testid="hub-post-cta"
                    onClick={() => setDrawer(sections.canOrder ? 'order' : 'book')}
                  >
                    {primaryCtaLabel}
                  </button>
                )}
              </article>
            )}
            {drawer === 'hours' && (
              <div className="primo-stack">
                {activeClosure && (
                  <div className="primo-vacation-banner" role="status">
                    <strong>
                      {activeClosure.dateFrom === activeClosure.dateTo ? (
                        <FormattedMessage
                          id="hub.vacationBannerSingle"
                          values={{ date: formatYmdShort(activeClosure.dateFrom, locale) }}
                        />
                      ) : (
                        <FormattedMessage
                          id="hub.vacationBanner"
                          values={{
                            from: formatYmdShort(activeClosure.dateFrom, locale),
                            to: formatYmdShort(activeClosure.dateTo, locale),
                          }}
                        />
                      )}
                    </strong>
                    {activeClosure.reason && <span>{activeClosure.reason}</span>}
                  </div>
                )}
                {exceptionalHoursText && !activeClosure && (
                  <div className="primo-banner primo-banner--ok" role="status">
                    <FormattedMessage
                      id="hub.exceptionalHoursToday"
                      values={{ hours: exceptionalHoursText }}
                    />
                  </div>
                )}
                {weeklyHours.some((d) => d.slots.length > 0) ? (
                  <div>
                    {weeklyHours.map((day) => (
                      <div
                        key={day.weekday}
                        className={`primo-hours-row${day.isToday ? ' primo-hours-row--today' : ''}`}
                      >
                        <span style={{ textTransform: 'capitalize' }}>
                          <FormattedMessage id={day.dayKey} />
                        </span>
                        <span>
                          {day.slots.length > 0 ? (
                            day.slots.map((s) => `${s.opens}–${s.closes}`).join(', ')
                          ) : (
                            <FormattedMessage id="hub.closedDay" />
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p style={{ margin: 0, color: 'var(--p-muted)' }}>
                    <FormattedMessage id="hub.hoursUnknown" />
                  </p>
                )}
                {venue.show_address && venueAddress && (
                  <p style={{ margin: 0, fontWeight: 600 }}>{venueAddress}</p>
                )}
                <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  {venue.show_address && venueAddress && (
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venueAddress)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="primo-btn primo-btn-secondary"
                    >
                      <FormattedMessage id="hub.route" />
                    </a>
                  )}
                  {venue.phone && (
                    <a
                      href={`tel:${venue.phone.replace(/\s+/g, '')}`}
                      className="primo-btn primo-btn-primary"
                    >
                      <FormattedMessage id="hub.call" />
                    </a>
                  )}
                  {venue.whatsapp && (
                    <a
                      href={`https://wa.me/${venue.whatsapp.replace(/[^\d]/g, '')}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="primo-btn primo-btn-secondary"
                    >
                      <FormattedMessage id="hub.whatsapp" />
                    </a>
                  )}
                </div>
              </div>
            )}
            {drawer === 'stamps' && visibleProgram && (
              <div className="primo-stack" data-testid="drawer-stamps-panel">
                <div className="primo-stamps-level-box">
                  <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span className="primo-level-pill">
                      <FormattedMessage id={customerLevel.labelKey} />
                    </span>
                    <span style={{ fontSize: 12.5, fontWeight: 700, opacity: 0.85 }}>
                      {!user ? (
                        <FormattedMessage id="levels.guestHint" />
                      ) : customerLevel.nextLabelKey ? (
                        <FormattedMessage
                          id="levels.stampsToNext"
                          values={{
                            count: customerLevel.stampsToNext,
                            next: intl.formatMessage({ id: customerLevel.nextLabelKey }),
                          }}
                        />
                      ) : (
                        <FormattedMessage id="levels.topLevel" />
                      )}
                    </span>
                  </div>
                  <p style={{ margin: '6px 0 0', fontSize: 13.5, fontWeight: 600 }}>
                    <FormattedMessage id={customerLevel.messageKey} values={{ zaak: venue.name }} />
                  </p>
                </div>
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
                <p style={{ margin: 0, fontSize: 14 }}>
                  <FormattedMessage
                    id="hub.reward"
                    values={{ reward: visibleProgram.reward_text }}
                  />
                </p>
                {user ? (
                  <Link
                    to={`/v/${venue.slug}/mijn-code`}
                    className="primo-btn primo-btn-primary"
                    data-testid="hub-my-code"
                  >
                    <FormattedMessage id="qr.myCode.title" />
                  </Link>
                ) : (
                  <AccountInvite
                    introId="hub.guestStampPrompt"
                    returnPath={`/v/${venue.slug}`}
                    testIdPrefix="stamps-guest-signin"
                  />
                )}
              </div>
            )}
          </VenueActionDrawer>

          {pushOffer && (
            <PushPermissionPrompt
              venueName={venue.name}
              support={pushOffer.support}
              needsAdultAsk={pushOffer.needsAdultAsk}
              onClose={() => setPushOffer(null)}
            />
          )}
        </>
      )}
    </LookProvider>
  );
}
