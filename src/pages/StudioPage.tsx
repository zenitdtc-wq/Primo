import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { attachGuestContacts } from '@/lib/guest';
import { useAuth } from '@/auth/AuthProvider';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsDate, formatBrusselsDateTime } from '@/lib/datetime';
import {
  mapBookingErrorToI18nKey,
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
import {
  mergeOrderingSettings,
  type VenueOrderingSettings,
} from '@/lib/orderCode';
import { useVenueLiveSync } from '@/lib/useVenueLiveSync';
import { PrimoHeader } from '@/components/PrimoHeader';
import { MfaGate } from '@/components/MfaGate';
import { VenueActionDrawer, VenueActionMenu, type DrawerMenuItem } from '@/components/VenueActionDrawer';
import { StudioAgendaPanel } from '@/components/studio/StudioAgendaPanel';
import { StudioHorecaOrdersPanel } from '@/components/studio/StudioHorecaOrdersPanel';
import { StudioMenuEditorPanel } from '@/components/studio/StudioMenuEditorPanel';
import { StudioShopCatalogPanel } from '@/components/studio/StudioShopCatalogPanel';
import { StudioShopDeliveryPanel } from '@/components/studio/StudioShopDeliveryPanel';
import { StudioShopOrdersPanel } from '@/components/studio/StudioShopOrdersPanel';
import { StudioAfspraakCatalogPanel } from '@/components/studio/StudioAfspraakCatalogPanel';
import { StudioResourcesAndHoursPanel } from '@/components/studio/StudioResourcesAndHoursPanel';
import { StudioBookingSettingsPanel } from '@/components/studio/StudioBookingSettingsPanel';
import { StudioBusinessDetailsPanel } from '@/components/studio/StudioBusinessDetailsPanel';
import { StudioVenueAboutPanel } from '@/components/studio/StudioVenueAboutPanel';
import { VenuePublishPanel } from '@/components/studio/VenuePublishPanel';
import { StudioOpeningHoursAndClosuresPanel } from '@/components/studio/StudioOpeningHoursAndClosuresPanel';
import { StudioTrialKboBanner } from '@/components/studio/StudioTrialKboBanner';
import { StudioInstallOffer } from '@/components/pwa/StudioInstallOffer';
import { PostReachLine } from '@/components/studio/PostReachLine';
import { StudioNotifySettings } from '@/components/studio/StudioNotifySettings';
import { OwnerSpotlightPanel } from '@/components/studio/OwnerSpotlightPanel';
import { OwnerLiveMomentPanel } from '@/components/studio/OwnerLiveMomentPanel';
import { loadPostReach, type PostReach } from '@/lib/postReach';
import { StudioOrderCodeSettingsPanel } from '@/components/studio/StudioOrderCodeSettingsPanel';
import { StudioQrPanel } from '@/components/studio/StudioQrPanel';
import { StudioPrimoCodePanel, type VenueCheckinSettings, type VenueWelcomePackState } from '@/components/studio/StudioPrimoCodePanel';
import { StudioLookPanel } from '@/components/studio/StudioLookPanel';
import { StudioHostPanel } from '@/components/studio/StudioHostPanel';
import { StudioModulesPanel } from '@/components/studio/StudioModulesPanel';
import { StudioEmblemPanel } from '@/components/studio/StudioEmblemPanel';
import { OwnerTodayDealPanel } from '@/components/studio/OwnerTodayDealPanel';
import { OwnerTipPostPanel } from '@/components/studio/OwnerTipPostPanel';
import { mergeVenueModules, type VenueModulesConfig } from '@/lib/venueModules';
import { OwnerChatInboxPanel } from '@/components/chat/OwnerChatInboxPanel';
import { OwnerChatSettingsPanel } from '@/components/chat/OwnerChatSettingsPanel';
import { fetchVenueChatUnreadCount, mergeChatSettings, type VenueChatSettings } from '@/lib/chat';
import { PhotoFilterUploader } from '@/components/studio/PhotoFilterUploader';
import { uploadProcessedVenuePhoto } from '@/lib/cartoonFilter';
import type { FilteredPhotoCandidateSet } from '@/lib/photoFilterPipeline';
import {
  DEFAULT_POP_ART_BUBBLE_TEXT,
  type PhotoFilterChoice,
} from '@/lib/photoFilterSession';
import { normalizeHostProfile, type VenueHostProfile } from '@/lib/hostProfile';
import { LookProvider } from '@/components/looks/LookProvider';
import { PrimoChromeShell } from '@/components/chrome/PrimoChromeShell';
import { VenueEmblem } from '@/components/chrome/VenueEmblem';
import { usePrimoTheme } from '@/theme/PrimoThemeProvider';
import { DemoShardsSvg } from '@/components/hub/DemoShardsSvg';
import { buildVenueQrUrl, formatPrimoShortCode, qrSvg } from '@/qr/generate';
import { crowdLabelFor, type CrowdLevel } from '@/logic/surfaces';
import {
  ALL_LOOKS,
  DEFAULT_LOOK_SLUG,
  DEMO_LOOKS,
  getLookBySlug,
  isLookAllowedForVenue,
  resolveEffectiveLookSlug,
  type VenueLookSettings,
} from '@/lib/looks';
import type { CategoryTone } from '@/lib/categories';

type StudioTab =
  | 'bookings'
  | 'orders'
  | 'messages'
  | 'menu'
  | 'delivery'
  | 'catalog'
  | 'resources'
  | 'settings'
  | 'details'
  | 'host'
  | 'looks'
  | 'qr'
  | 'primoCode'
  | 'posts'
  | 'customers'
  | 'staff';

type StudioDrawerMode =
  | null
  | 'agenda'
  | 'kaart'
  | 'delivery'
  | 'settings'
  | 'details'
  | 'host'
  | 'orders'
  | 'messages'
  | 'skin'
  | 'spot'
  | 'live';

interface StaffRow extends StaffMemberRow {
  venue_id: string;
}

interface VenuePost {
  id: string;
  type: 'update' | 'offer' | 'primeur' | 'spotlight' | 'live' | 'today_deal' | 'tip';
  title: string;
  body: string;
  image_url?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  stopped_at?: string | null;
  valid_until?: string | null;
  links?: unknown;
  send_push?: boolean;
  meta?: unknown;
  created_at: string;
}

interface CustomerRow {
  customer_id: string;
  display_name: string;
  followed_at: string;
  stamps: number;
  bookings_count: number;
}

interface StudioVenue {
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
  banner_sticker?: string | null;
  features?: string[] | null;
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

const VALID_STUDIO_TABS: ReadonlySet<StudioTab> = new Set([
  'bookings',
  'orders',
  'messages',
  'menu',
  'delivery',
  'catalog',
  'resources',
  'settings',
  'details',
  'host',
  'looks',
  'qr',
  'primoCode',
  'posts',
  'customers',
  'staff',
]);

export function StudioPage() {
  const { slug = '' } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const intl = useIntl();
  const { locale } = useLocale();
  const { user, loading: authLoading, signOut } = useAuth();
  const { isPro } = usePrimoTheme();
  const userId = user?.id ?? null;

  const initialTabParam = searchParams.get('tab') as StudioTab | null;
  const initialSectionParam = searchParams.get('section');
  const [tab, setTab] = useState<StudioTab>(
    initialTabParam && VALID_STUDIO_TABS.has(initialTabParam) ? initialTabParam : 'bookings',
  );
  const [pendingScrollTarget, setPendingScrollTarget] = useState<string | null>(
    initialSectionParam === 'hours'
      ? 'studio-opening-hours'
      : initialSectionParam === 'publish'
        ? 'studio-publish-panel'
        : null,
  );
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [drawer, setDrawer] = useState<StudioDrawerMode>(null);
  const [venue, setVenue] = useState<StudioVenue | null>(null);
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
  const [lookSettings, setLookSettings] = useState<VenueLookSettings>({});
  const [hostProfile, setHostProfile] = useState<VenueHostProfile | null>(null);
  const [openScannerImmediately, setOpenScannerImmediately] = useState(false);
  const [membership, setMembership] = useState<StaffRow | null>(null);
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
  const [venueModules, setVenueModules] = useState<VenueModulesConfig>(() => mergeVenueModules(null));
  const [chatUnreadCount, setChatUnreadCount] = useState(0);
  const chatThreadId = searchParams.get('thread');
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
  const [posts, setPosts] = useState<VenuePost[]>([]);
  // P10: aggregated reach per post (post_stats, members of this venue only).
  const [postStats, setPostStats] = useState<Record<string, PostReach>>({});
  const [staffList, setStaffList] = useState<StaffRow[]>([]);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [postType, setPostType] = useState<'update' | 'offer' | 'primeur'>('update');
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [postValidUntil, setPostValidUntil] = useState('');
  const [postPhotoCandidates, setPostPhotoCandidates] = useState<FilteredPhotoCandidateSet | null>(
    null,
  );
  const [postPhotoChoice, setPostPhotoChoice] = useState<PhotoFilterChoice>('plain');
  const [postPhotoBubbleText, setPostPhotoBubbleText] = useState<string>(DEFAULT_POP_ART_BUBBLE_TEXT);
  const [postOwnPhotoConfirmed, setPostOwnPhotoConfirmed] = useState(false);
  const [postShowOwnPhotoError, setPostShowOwnPhotoError] = useState(false);
  const [studioSpotBusy, setStudioSpotBusy] = useState(false);
  const [studioLiveBusy, setStudioLiveBusy] = useState(false);
  const [publishingPost, setPublishingPost] = useState(false);

  useEffect(() => {
    if (!authLoading && !userId) {
      navigate(`/login?next=${encodeURIComponent(`/studio/${slug}`)}`, { replace: true });
    }
  }, [authLoading, userId, navigate, slug]);

  const loadStudio = useCallback(async () => {
    if (!isSupabaseConfigured || !userId || !slug) {
      setLoading(false);
      return;
    }

    const { data: vData } = await supabase
      .from('venues')
      .select(
        'id, name, slug, category_id, business_type, look_slug, accent_color, logo_url, cover_url, cover_focal_x, cover_focal_y, tagline, banner_sticker, features, tone, plan, draft_config, published_config, primo_code, kbo_number, status, address, postcode, city, hours_unknown_acknowledged, pilot_status, is_demo, created_at',
      )
      .eq('slug', slug)
      .maybeSingle();

    if (!vData) {
      setVenue(null);
      setLoading(false);
      return;
    }

    const v = vData as StudioVenue;
    setVenue(v);

    const { data: myStaff } = await supabase
      .from('venue_staff')
      .select('venue_id, user_id, role, display_name, active')
      .eq('venue_id', v.id)
      .eq('user_id', userId)
      .maybeSingle();

    const activeMember = myStaff && (myStaff as StaffRow).active ? (myStaff as StaffRow) : null;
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
        .select('id, type, title, body, image_url, starts_at, ends_at, stopped_at, valid_until, links, send_push, meta, created_at')
        .eq('venue_id', v.id)
        .order('created_at', { ascending: false })
        .limit(30),
      supabase
        .from('venue_staff')
        .select('venue_id, user_id, role, display_name, active')
        .eq('venue_id', v.id),
      supabase
        .from('venue_settings')
        .select('booking, checkin, look, shop, ordering, chat, modules')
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
      supabase.from('staff_availability').select('*').eq('venue_id', v.id).limit(20),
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
          'name, role, since, hello, pick, pick_why, why, note, facts, avatar_mode, avatar_config, avatar_url, avatar_popart_grid_url, show_popart_grid, feature_image_url, feature_image_mode, feature_layout, feature_caption, show_feature, feature_has_people, feature_consent_at, published',
        )
        .eq('venue_id', v.id)
        .maybeSingle(),
      fetchVenueChatUnreadCount(v.id),
    ]);

    if (!metaBookingsRes.error && Array.isArray(metaBookingsRes.data)) {
      // P14: guest e-mail/phone for guest bookings (bookings RLS: venue members only)
      setBookings(await attachGuestContacts(metaBookingsRes.data as StudioBookingMetaRow[]));
    } else {
      // Backwards-compatible fallback when RPC isn't mocked in Phase 03 unit tests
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

    setPosts((postsRes.data as VenuePost[] | null) ?? []);
    void loadPostReach(v.id).then(setPostStats);
    setStaffList(Array.isArray(staffRes.data) ? (staffRes.data as StaffRow[]) : []);
    setSettings(
      mergeBookingSettings(
        v.business_type ?? 'horeca',
        (settingsRes.data as { booking?: Partial<VenueBookingSettings> } | null)?.booking,
      ),
    );
    const rawCheckin = (settingsRes.data as { checkin?: Partial<VenueCheckinSettings> } | null)?.checkin;
    setCheckinSettings({
      session_hours: Number(rawCheckin?.session_hours ?? 3),
      checkin_via_code_paused: Boolean(rawCheckin?.checkin_via_code_paused ?? false),
      table_numbers_enabled: Boolean(rawCheckin?.table_numbers_enabled ?? false),
    });
    const rawLook = (settingsRes.data as { look?: VenueLookSettings } | null)?.look;
    setLookSettings(rawLook ?? {});
    const rawChat = (settingsRes.data as { chat?: unknown } | null)?.chat;
    setChatSettings(mergeChatSettings(rawChat));
    setChatUnreadCount(chatUnreadRes);
    const catMeta = categoryRes.data as {
      slug?: string;
      extra_capabilities?: string[];
      labels?: { product_kinds?: string[] };
      preorder_default?: string | null;
    } | null;
    const resolvedCatSlug = catMeta?.slug ?? null;
    setCategorySlug(resolvedCatSlug);
    const rawModules = (settingsRes.data as { modules?: unknown } | null)?.modules;
    setVenueModules(mergeVenueModules(rawModules, resolvedCatSlug));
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
      ? (catMeta.labels.product_kinds.filter((k) =>
          k === 'verzorging' || k === 'voeding' || k === 'supplement' || k === 'general',
        ) as ProductKind[])
      : [];
    setSupportedProductKinds(kindsRaw);
    const rawShop = (settingsRes.data as { shop?: Partial<ShopSettings> } | null)?.shop;
    setShopSettings(mergeShopSettings(rawShop, caps));
    const rawOrdering = (settingsRes.data as { ordering?: Partial<VenueOrderingSettings> } | null)
      ?.ordering;
    setOrderingSettings(mergeOrderingSettings(rawOrdering, catMeta?.preorder_default));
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
    const liveRow = liveRes.data as { crowd_level?: number } | null;
    if (liveRow && typeof liveRow.crowd_level === 'number') {
      setCrowdLevel(Math.max(0, Math.min(3, liveRow.crowd_level)) as CrowdLevel);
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
    setLoading(false);
  }, [slug, userId]);

  useEffect(() => {
    void loadStudio();
  }, [loadStudio]);

  useEffect(() => {
    const paramTab = searchParams.get('tab') as StudioTab | null;
    if (paramTab && VALID_STUDIO_TABS.has(paramTab)) {
      setDrawer(null);
      setTab(paramTab);
    }
    if (searchParams.get('section') === 'hours') {
      setPendingScrollTarget('studio-opening-hours');
    }
  }, [searchParams]);

  useEffect(() => {
    if (!pendingScrollTarget || loading) return;
    const el = document.getElementById(pendingScrollTarget);
    if (el) {
      el.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      setPendingScrollTarget(null);
    }
  }, [pendingScrollTarget, loading, tab]);

  // Live wiring: customer bookings (W40) and pickup orders (W51) appear in Studio immediately
  useVenueLiveSync(venue?.id, loadStudio);

  const loadCustomersAal2 = useCallback(async () => {
    if (!venue) return;
    setError(null);
    const { data, error: rpcErr } = await supabase.rpc('get_venue_customers', {
      p_venue_id: venue.id,
      p_limit: 20,
    });
    if (rpcErr) {
      setError(intl.formatMessage({ id: 'errors.forbidden' }));
      return;
    }
    setCustomers((data as CustomerRow[] | null) ?? []);
  }, [venue, intl]);

  const handleBookingStatus = async (bookingId: string, nextStatus: BookingStatus) => {
    setError(null);
    const { error: err } = await supabase.rpc('update_booking_status', {
      p_booking_id: bookingId,
      p_status: nextStatus,
    });
    if (err) {
      setError(intl.formatMessage({ id: mapBookingErrorToI18nKey(err) }));
      return;
    }
    await loadStudio();
  };

  const handleGiveStamp = async (customerId: string) => {
    if (!venue) return;
    setError(null);
    const { data, error: err } = await supabase.rpc('give_stamp', {
      p_venue_id: venue.id,
      p_customer_id: customerId,
    });
    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    const count = (data as { stamps?: number } | null)?.stamps ?? 1;
    setMessage(intl.formatMessage({ id: 'mvp.stampGiven' }, { count }));
    await loadCustomersAal2();
  };

  const handleCreatePost = async (e: FormEvent) => {
    e.preventDefault();
    if (!venue) return;
    setError(null);

    if (postPhotoCandidates && !postOwnPhotoConfirmed) {
      setPostShowOwnPhotoError(true);
      setError(intl.formatMessage({ id: 'photo.ownPhotoRequired' }));
      return;
    }

    setPublishingPost(true);
    setPostShowOwnPhotoError(false);

    let imageUrl: string | null = null;
    if (postPhotoCandidates) {
      try {
        imageUrl = await uploadProcessedVenuePhoto(
          supabase,
          venue.id,
          `post-${postType}`,
          await postPhotoCandidates.getBlobForChoice(postPhotoChoice, postPhotoBubbleText),
        );
      } catch {
        setPublishingPost(false);
        setError(intl.formatMessage({ id: 'errors.generic' }));
        return;
      }
    }

    const validUntilIso =
      postType === 'offer' && postValidUntil
        ? new Date(postValidUntil).toISOString()
        : null;

    const { error: err } = await supabase.rpc('create_post', {
      p_venue_id: venue.id,
      p_type: postType,
      p_title: postTitle,
      p_body: postBody,
      p_valid_until: validUntilIso,
      p_image_url: imageUrl,
    });
    setPublishingPost(false);
    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    setPostTitle('');
    setPostBody('');
    setPostValidUntil('');
    setPostPhotoCandidates(null);
    setPostPhotoChoice('plain');
    setPostOwnPhotoConfirmed(false);
    await loadStudio();
  };

  const handleDeletePost = async (postId: string) => {
    const { error: err } = await supabase.rpc('delete_post', { p_post_id: postId });
    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    await loadStudio();
  };

  const handleExportCsv = async () => {
    if (!venue) return;
    setError(null);
    const { data, error: err } = await supabase.rpc('export_venue_customers_csv', {
      p_venue_id: venue.id,
    });
    if (err || typeof data !== 'string') {
      setError(intl.formatMessage({ id: 'errors.forbidden' }));
      return;
    }
    const blob = new Blob([data], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${venue.slug}-customers.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleToggleStaffActive = async (member: StaffRow) => {
    if (!venue) return;
    setError(null);
    const { error: err } = await supabase.rpc('manage_venue_staff', {
      p_venue_id: venue.id,
      p_user_id: member.user_id,
      p_role: member.role,
      p_active: !member.active,
      p_display_name: member.display_name,
    });
    if (err) {
      setError(intl.formatMessage({ id: 'errors.forbidden' }));
      return;
    }
    await loadStudio();
  };

  const businessType = venue?.business_type ?? 'horeca';
  const isHoreca = businessType === 'horeca';
  const isAppointment = businessType === 'appointment';
  const isShop = businessType === 'shop';
  const hasSecondaryAppointment =
    isShop && (categoryCapabilities.includes('appointment') || shopSettings.secondary_appointment_enabled);
  const activeTablesCount = resources.filter((r) => r.kind === 'table' && r.active).length;
  const showHorecaTablesSetup = isHoreca && settings.table_reservations_enabled;

  const openHoursInDetails = () => {
    setDrawer(null);
    setTab('details');
    setPendingScrollTarget('studio-opening-hours');
  };

  const openPublishInDetails = () => {
    setDrawer(null);
    setTab('details');
    setPendingScrollTarget('studio-publish-panel');
  };

  const openBusinessDetailsSection = () => {
    setDrawer(null);
    setTab('details');
    setPendingScrollTarget('studio-business-details');
  };

  const openTablesTab = () => {
    setDrawer(null);
    setTab('resources');
  };

  const handleSwitchAccount = async () => {
    setSwitchingAccount(true);
    try {
      await signOut('local');
    } finally {
      setSwitchingAccount(false);
      navigate(`/login?next=${encodeURIComponent(`/studio/${slug}`)}`, { replace: true });
    }
  };

  const isSober = venue?.tone === 'sober';
  const effectiveStudioLook = getLookBySlug(
    resolveEffectiveLookSlug(venue?.look_slug ?? DEFAULT_LOOK_SLUG, {
      tone: venue?.tone ?? 'normal',
      isStarter: venue?.plan === 'start',
    }),
  );
  const showPrimeurs = effectiveStudioLook.rules.showPrimeurs && !isSober;
  const ownerMenuItems: DrawerMenuItem[] = [
    ...(!isShop || hasSecondaryAppointment ? [{ id: 'agenda', labelId: 'studio.agenda' }] : []),
    ...(!isSober
      ? [
          { id: 'spot', labelId: 'ownerApp.menuRow.spot' },
          { id: 'live', labelId: 'ownerApp.menuRow.live' },
        ]
      : []),
    ...(isHoreca || isShop ? [{ id: 'kaart', labelId: 'catalog.title' }] : []),
    ...(isShop ? [{ id: 'delivery', labelId: 'shop.deliverySettingsTitle' }] : []),
    { id: 'messages', labelId: 'chat.ownerTab' },
    { id: 'skin', labelId: 'looks.choose' },
    { id: 'host', labelId: 'host.studioTab' },
    { id: 'settings', labelId: 'booking.settings' },
    { id: 'details', labelId: 'studio.detailsTab' },
  ];

  const handleQuickLookChip = async (lookSlug: string) => {
    if (!venue) return;
    setError(null);
    const { error: rpcErr } = await supabase.rpc('save_look', {
      p_venue_id: venue.id,
      p_look_slug: lookSlug,
      p_mode: 'publish',
    });
    if (rpcErr) {
      setError(intl.formatMessage({ id: 'errors.forbidden' }));
      return;
    }
    setMessage(intl.formatMessage({ id: 'looks.publishedToast' }));
    await loadStudio();
  };

  const lookPanelElement = venue && (
    <StudioLookPanel
      venue={venue}
      categorySlug={categorySlug}
      lookSettings={lookSettings}
      products={products}
      services={services}
      onSaved={loadStudio}
    />
  );

  const agendaElement = venue && (
    <StudioAgendaPanel
      venueId={venue.id}
      businessType={businessType}
      bookings={bookings}
      waitlist={waitlist}
      services={services}
      resources={resources}
      staffList={staffList}
      onBookingStatus={handleBookingStatus}
      onGiveStamp={handleGiveStamp}
      onReload={loadStudio}
    />
  );

  const ordersElement =
    isShop && venue ? (
      <StudioShopOrdersPanel
        venueId={venue.id}
        orders={orders}
        holds={productHolds}
        onReload={loadStudio}
      />
    ) : (
      <StudioHorecaOrdersPanel orders={orders} onReload={loadStudio} />
    );

  const menuElement =
    venue &&
    (isShop ? (
      <StudioShopCatalogPanel
        venueId={venue.id}
        products={products}
        variants={productVariants}
        bundles={bundles}
        euClaims={euClaims}
        supportedProductKinds={supportedProductKinds}
        canSeedAlgemeneWinkelDemo={
          supportedProductKinds.includes('supplement') || categoryCapabilities.includes('product_kinds')
        }
        onReload={loadStudio}
      />
    ) : (
      <StudioMenuEditorPanel venueId={venue.id} products={products} onReload={loadStudio} />
    ));

  const deliveryElement = venue && isShop && (
    <StudioShopDeliveryPanel
      venueId={venue.id}
      settings={shopSettings}
      onSaved={loadStudio}
    />
  );

  const detailsElement = venue && (
    <div className="primo-stack" style={{ gap: 16 }}>
      <VenuePublishPanel
        venueId={venue.id}
        venueName={venue.name}
        status={venue.status}
        categoryId={venue.category_id}
        address={venue.address}
        city={venue.city}
        openingHoursCount={openingHours.length}
        hoursUnknownAcknowledged={Boolean(venue.hours_unknown_acknowledged)}
        isOwner={membership?.role === 'owner'}
        onStatusChanged={loadStudio}
        onJumpToHours={openHoursInDetails}
        onJumpToDetails={openBusinessDetailsSection}
      />
      <StudioBusinessDetailsPanel
        venueId={venue.id}
        isOwner={membership?.role === 'owner'}
        onSaved={loadStudio}
      />
      <StudioVenueAboutPanel
        venueId={venue.id}
        categorySlug={categorySlug}
        businessType={venue.business_type}
        initialBannerSticker={venue.banner_sticker ?? ''}
        initialFeatures={venue.features ?? []}
        canEdit={membership?.role === 'owner' || membership?.role === 'staff'}
        onSaved={loadStudio}
      />
      <StudioOpeningHoursAndClosuresPanel
        venueId={venue.id}
        isOwner={membership?.role === 'owner'}
        openingHours={openingHours}
        closures={closures}
        onReload={loadStudio}
      />
    </div>
  );

  const hostElement = venue && (
    <StudioHostPanel
      venueId={venue.id}
      venueName={venue.name}
      host={hostProfile}
      venueCoverUrl={venue.cover_url ?? null}
      venueCoverFocalX={venue.cover_focal_x ?? 0.5}
      venueCoverFocalY={venue.cover_focal_y ?? 0.5}
      isOwner={membership?.role === 'owner'}
      onSaved={loadStudio}
    />
  );

  const settingsElement = venue && (
    <div className="primo-stack" style={{ gap: 16 }}>
      <StudioModulesPanel
        venueId={venue.id}
        modules={venueModules}
        isOwner={membership?.role === 'owner'}
        showPrimeurs={showPrimeurs}
        onSaved={loadStudio}
      />
      <StudioEmblemPanel
        venueId={venue.id}
        venueName={venue.name}
        logoUrl={venue.logo_url}
        isOwner={membership?.role === 'owner'}
        onSaved={loadStudio}
      />
      {(isHoreca || isShop) && (
        <StudioOrderCodeSettingsPanel
          venueId={venue.id}
          orderingSettings={orderingSettings}
          onSaved={loadStudio}
        />
      )}
      <StudioBookingSettingsPanel
        venueId={venue.id}
        businessType={businessType}
        settings={settings}
        bookingWindows={bookingWindows}
        onSaved={loadStudio}
      />
      <OwnerChatSettingsPanel
        venueId={venue.id}
        initialSettings={chatSettings}
        isOwner={membership?.role === 'owner'}
        canEditQuickReplies={membership?.role === 'owner' || membership?.role === 'staff'}
        onSaved={(next) => {
          setChatSettings(next);
          void loadStudio();
        }}
      />
    </div>
  );

  return (
    <PrimoChromeShell className="primo-chrome-studio-wrap">
      <LookProvider
        lookSlug={venue?.look_slug ?? DEFAULT_LOOK_SLUG}
        accentColor={venue?.accent_color ?? undefined}
        scheme={lookSettings.scheme ?? null}
        coverUrl={venue?.cover_url ?? null}
        coverFocalX={venue?.cover_focal_x ?? 0.5}
        coverFocalY={venue?.cover_focal_y ?? 0.5}
        bgImageUrl={lookSettings.bg_image_url ?? null}
        bgFocalX={lookSettings.bg_focal_x ?? 0.5}
        bgFocalY={lookSettings.bg_focal_y ?? 0.5}
        bgMode={lookSettings.bg_mode ?? 'sfeer'}
        glare={lookSettings.glare ?? 'random'}
        background={lookSettings.background ?? 'foto'}
        edges={lookSettings.edges ?? 'spin'}
        motifsEnabled={lookSettings.motifs !== false}
        categorySlug={categorySlug}
        businessType={venue?.business_type ?? null}
        policy={{
          tone: venue?.tone ?? 'normal',
          isStarter: venue?.plan === 'start',
        }}
        className="primo-studio-look"
        testId="studio-root"
      >
      <PrimoHeader hideHomeTestId />
      <div className="primo-studio-shell">
        {venue && membership && (
          <aside
            className="primo-studio-sidebar"
            data-testid="studio-sidebar"
            aria-label={intl.formatMessage({ id: 'nav.studio' })}
          >
            <strong style={{ fontSize: 14, padding: '4px 8px' }}>{venue.name}</strong>
            {(
              [
                ['bookings', 'studio.agenda'],
                ['messages', 'chat.ownerTab'],
                ...(isHoreca || isShop
                  ? [
                      ['orders', 'studio.orders'],
                      ['menu', 'catalog.title'],
                    ]
                  : []),
                ...(isShop ? [['delivery', 'shop.deliverySettingsTitle']] : []),
                ...(isAppointment || hasSecondaryAppointment ? [['catalog', 'studio.services']] : []),
                ['resources', isHoreca ? 'horeca.tablePlanTitle' : 'studio.resources'],
                ['settings', 'booking.settings'],
                ['details', 'studio.detailsTab'],
                ['host', 'host.studioTab'],
                ['looks', 'looks.choose'],
                ['qr', 'qr.scan.title'],
                ['primoCode', 'primoCode.title'],
                ['posts', 'studio.posts'],
                ...(membership.role === 'owner'
                  ? [
                      ['customers', 'customerCard.title'],
                      ['staff', 'studio.staff'],
                    ]
                  : []),
              ] as Array<[StudioTab, string]>
            ).map(([tKey, labelId]) => (
              <button
                key={tKey}
                type="button"
                className={`primo-studio-sidebar-btn${tab === tKey ? ' primo-studio-sidebar-btn--active' : ''}`}
                aria-current={tab === tKey ? 'page' : undefined}
                onClick={() => {
                  setDrawer(null);
                  setTab(tKey);
                }}
              >
                <FormattedMessage id={labelId} />
                {tKey === 'orders' ? ` (${orders.length})` : ''}
                {tKey === 'messages' && chatUnreadCount > 0 ? ` (${chatUnreadCount})` : ''}
              </button>
            ))}
          </aside>
        )}

        <main className="primo-studio-main">
        {loading ? (
          <section className="primo-card primo-card--calm">
            <FormattedMessage id="common.loading" />
          </section>
        ) : !venue || !membership ? (
          <section
            className="primo-card primo-card--calm primo-stack"
            data-testid="studio-no-access"
            style={{ gap: 12 }}
          >
            <h1 className="primo-heading" style={{ margin: 0 }}>
              <FormattedMessage id={venue ? 'studio.noAccessTitle' : 'errors.notFound'} />
            </h1>
            <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.5 }}>
              {venue && user?.email ? (
                <FormattedMessage
                  id="studio.noAccessBody"
                  values={{ email: user.email, venue: venue.name }}
                />
              ) : (
                <FormattedMessage id="studio.noAccessBodyGeneric" />
              )}
            </p>
            <div className="primo-row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="primo-btn primo-btn-primary"
                data-testid="studio-switch-account"
                disabled={switchingAccount}
                onClick={() => void handleSwitchAccount()}
              >
                <FormattedMessage
                  id={switchingAccount ? 'common.loading' : 'studio.switchAccount'}
                />
              </button>
              <Link to={venue ? `/v/${venue.slug}` : '/'} className="primo-btn primo-btn-secondary">
                <FormattedMessage id={venue ? 'studio.viewVenuePage' : 'mvp.backHome'} />
              </Link>
            </div>
          </section>
        ) : (
          <>
            <section className="primo-card primo-studio-header-card">
              <div className="primo-studio-header-bar">
                <div className="primo-row" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  {isPro ? (
                    <div className="primo-studio-venue-ident">
                      <VenueEmblem name={venue.name} logoUrl={venue.logo_url} />
                      <div>
                        <h1 className="primo-studio-venue-title">{venue.name}</h1>
                        <div className="primo-studio-venue-sub">
                          <FormattedMessage id="nav.studio" />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="primo-row" style={{ gap: 8, alignItems: 'center' }}>
                      {venue.logo_url && (
                        <VenueEmblem name={venue.name} logoUrl={venue.logo_url} size="sm" />
                      )}
                      <div className="primo-card-ribbon primo-studio-ribbon">
                        <FormattedMessage id="nav.studio" /> · {venue.name}
                      </div>
                    </div>
                  )}
                  <button
                    type="button"
                    className={`primo-status-pill primo-status-pill--btn ${
                      venue.status === 'published'
                        ? 'primo-status-pill--online'
                        : venue.status === 'suspended'
                          ? 'primo-status-pill--suspended'
                          : 'primo-status-pill--draft'
                    }`}
                    data-testid="studio-venue-status-badge"
                    data-status={venue.status ?? 'draft'}
                    onClick={openPublishInDetails}
                  >
                    <FormattedMessage
                      id={
                        venue.status === 'published'
                          ? 'publish.statusOnline'
                          : venue.status === 'suspended'
                            ? 'publish.statusSuspended'
                            : 'publish.statusDraft'
                      }
                    />
                  </button>
                </div>
                <div className="primo-row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Link
                    to={`/zaak/${venue.slug}?zaak=v2`}
                    className="primo-btn primo-btn-secondary primo-studio-customer-link"
                    data-testid="studio-open-owner-app"
                  >
                    <FormattedMessage id="ownerApp.switchToApp" />
                  </Link>
                  <Link
                    to={`/v/${venue.slug}`}
                    className="primo-btn primo-btn-secondary primo-studio-customer-link"
                    data-testid="studio-view-as-customer"
                  >
                    <FormattedMessage id="studio.viewAsCustomer" />
                  </Link>
                  <VenueActionMenu
                    items={ownerMenuItems}
                    onSelect={(id) => setDrawer(id as StudioDrawerMode)}
                    pinnedHeader={(closeMenu) => (
                      <div className="primo-owner-menu-pinned">
                        {venue.primo_code && (
                          <button
                            type="button"
                            role="menuitem"
                            className="primo-owner-pcode"
                            data-testid="primo-code-pinned"
                            onClick={() => {
                              closeMenu();
                              setDrawer(null);
                              setTab('primoCode');
                            }}
                          >
                            <span
                              className="primo-owner-pcode-qr"
                              aria-hidden="true"
                              dangerouslySetInnerHTML={{
                                __html: qrSvg(buildVenueQrUrl(venue.primo_code!, 'toog'), 170),
                              }}
                            />
                            <span className="primo-owner-pcode-body">
                              <span className="primo-owner-pcode-t">
                                <FormattedMessage id="primoCode.pinned" /> ·{' '}
                                {formatPrimoShortCode(venue.primo_code!)}
                              </span>
                              <span className="primo-owner-pcode-h">
                                <FormattedMessage
                                  id="primoCode.pinnedHint"
                                  values={{
                                    date: venue.created_at
                                      ? formatBrusselsDate(venue.created_at, locale)
                                      : '',
                                  }}
                                />
                              </span>
                            </span>
                          </button>
                        )}
                        {/* Owner-only PRIMO-menu quick Look chips (§14.1b, synced with demo .mlk) */}
                        <div className="primo-owner-mlook">
                          <span className="primo-owner-mlook-lbl">
                            <FormattedMessage id="ownerApp.lookQuickTitle" />
                          </span>
                          <div className="primo-owner-mlk" data-testid="owner-look-chips">
                            {(venue.tone === 'sober' || venue.plan === 'start'
                              ? ALL_LOOKS
                              : DEMO_LOOKS
                            )
                              .filter((l) =>
                                isLookAllowedForVenue(l.slug, {
                                  tone: venue.tone ?? 'normal',
                                  isStarter: venue.plan === 'start',
                                }),
                              )
                              .map((l) => (
                                <button
                                  key={l.slug}
                                  type="button"
                                  className="primo-owner-mlc"
                                  data-testid={`look-chip-${l.slug}`}
                                  aria-pressed={venue.look_slug === l.slug}
                                  onClick={() => {
                                    void handleQuickLookChip(l.slug);
                                  }}
                                >
                                  <i
                                    aria-hidden="true"
                                    style={{
                                      background: l.slug === 'cartoon' ? '#FFB627' : l.tokens.bg,
                                    }}
                                  />
                                  {l.name}
                                </button>
                              ))}
                          </div>
                        </div>
                      </div>
                    )}
                  />
                </div>
              </div>
              <div className="primo-tabs primo-studio-nav-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'bookings'}
                    className="primo-tab"
                    data-testid="nav-home"
                    onClick={() => {
                      setDrawer(null);
                      setTab('bookings');
                    }}
                  >
                    <FormattedMessage id="studio.agenda" />
                  </button>
                  {(isHoreca || isShop) && (
                    <>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={tab === 'orders'}
                        className="primo-tab"
                        data-testid="tile-orders"
                        onClick={() => {
                          setTab('orders');
                          setDrawer('orders');
                        }}
                      >
                        <FormattedMessage id="studio.orders" /> ({orders.length})
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={tab === 'menu'}
                        className="primo-tab"
                        onClick={() => setTab('menu')}
                      >
                        <FormattedMessage id="catalog.title" />
                      </button>
                    </>
                  )}
                  {isShop && (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={tab === 'delivery'}
                      className="primo-tab"
                      onClick={() => setTab('delivery')}
                    >
                      <FormattedMessage id="shop.deliverySettingsTitle" />
                    </button>
                  )}
                  {(isAppointment || hasSecondaryAppointment) && (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={tab === 'catalog'}
                      className="primo-tab"
                      onClick={() => setTab('catalog')}
                    >
                      <FormattedMessage id="studio.services" />
                    </button>
                  )}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'messages'}
                    className="primo-tab"
                    data-testid="tile-chats"
                    onClick={() => {
                      setTab('messages');
                      setDrawer('messages');
                    }}
                  >
                    <FormattedMessage id="chat.ownerTab" />
                    {chatUnreadCount > 0 ? ` (${chatUnreadCount})` : ''}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'resources'}
                    className="primo-tab"
                    onClick={() => setTab('resources')}
                  >
                    <FormattedMessage id={isHoreca ? 'horeca.tablePlanTitle' : 'studio.resources'} />
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'settings'}
                    className="primo-tab"
                    data-testid="studio-tab-settings"
                    onClick={() => setTab('settings')}
                  >
                    <FormattedMessage id="booking.settings" />
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'details'}
                    className="primo-tab"
                    data-testid="studio-tab-details"
                    onClick={() => {
                      setDrawer(null);
                      setTab('details');
                    }}
                  >
                    <FormattedMessage id="studio.detailsTab" />
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'host'}
                    className="primo-tab"
                    data-testid="studio-tab-host"
                    onClick={() => {
                      setDrawer(null);
                      setTab('host');
                    }}
                  >
                    <FormattedMessage id="host.studioTab" />
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'looks'}
                    className="primo-tab"
                    data-testid="studio-tab-looks"
                    onClick={() => setTab('looks')}
                  >
                    <FormattedMessage id="looks.choose" />
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'qr'}
                    className="primo-tab"
                    data-testid="studio-tab-qr"
                    onClick={() => setTab('qr')}
                  >
                    <FormattedMessage id="qr.scan.title" />
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'primoCode'}
                    className="primo-tab"
                    data-testid="studio-tab-primo-code"
                    onClick={() => setTab('primoCode')}
                  >
                    <FormattedMessage id="primoCode.title" />
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'posts'}
                    className="primo-tab"
                    data-testid="studio-tab-posts"
                    onClick={() => setTab('posts')}
                  >
                    <FormattedMessage id="studio.posts" />
                  </button>
                  {membership.role === 'owner' && (
                    <>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={tab === 'customers'}
                        className="primo-tab"
                        onClick={() => setTab('customers')}
                      >
                        <FormattedMessage id="customerCard.title" />
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={tab === 'staff'}
                        className="primo-tab"
                        onClick={() => setTab('staff')}
                      >
                        <FormattedMessage id="studio.staff" />
                      </button>
                    </>
                  )}
                </div>
            </section>

            <StudioTrialKboBanner
              createdAt={venue.created_at}
              kboNumber={venue.kbo_number}
              pilotStatus={venue.pilot_status}
              venueStatus={venue.status ?? 'draft'}
              isDemo={Boolean(venue.is_demo)}
              isOwner={membership.role === 'owner'}
              openingHoursCount={openingHours.length}
              activeTablesCount={activeTablesCount}
              showTablesCheck={showHorecaTablesSetup}
              onOpenBusinessDetails={() => {
                setDrawer(null);
                setTab('details');
              }}
              onOpenHours={openHoursInDetails}
              onOpenTables={openTablesTab}
              onOpenPublish={openPublishInDetails}
            />

            <StudioInstallOffer userId={user?.id} />

            {showHorecaTablesSetup && activeTablesCount === 0 && tab !== 'resources' && (
              <div
                className="primo-banner primo-banner--warn primo-row"
                role="status"
                data-testid="studio-no-tables-banner"
                style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}
              >
                <span>
                  <FormattedMessage id="studio.noTablesWarning" />
                </span>
                <button
                  type="button"
                  className="primo-btn primo-btn-primary"
                  onClick={openTablesTab}
                >
                  <FormattedMessage id="horeca.tablePlanTitle" />
                </button>
              </div>
            )}

            {message && (
              <div className="primo-banner primo-banner--ok" role="status">
                {message}
              </div>
            )}
            {error && (
              <div className="primo-banner primo-banner--err" role="alert">
                {error}
              </div>
            )}

            {tab === 'bookings' && drawer !== 'agenda' && (
              <>
                <section className="primo-card primo-card--calm primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                  <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ fontWeight: 700, fontSize: 13 }}>
                      <FormattedMessage id="studio.crowdMeter" />:
                    </span>
                    <div className="primo-kbar" role="group">
                      {([0, 1, 2, 3] as const).map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          className="primo-kchip"
                          data-testid={`crowd-level-${lvl}`}
                          aria-pressed={crowdLevel === lvl}
                          onClick={async () => {
                            setCrowdLevel(lvl);
                            const { error: cErr } = await supabase.rpc('set_crowd', {
                              p_venue_id: venue.id,
                              p_level: lvl,
                            });
                            if (cErr) {
                              setError(intl.formatMessage({ id: 'errors.forbidden' }));
                            }
                          }}
                        >
                          {crowdLabelFor(lvl)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="primo-btn primo-btn-primary"
                    data-testid="scan-open"
                    onClick={() => {
                      setOpenScannerImmediately(true);
                      setTab('qr');
                    }}
                  >
                    <FormattedMessage id="qr.scan.title" />
                  </button>
                </section>
                {agendaElement}
              </>
            )}

            {tab === 'orders' && (isHoreca || isShop) && drawer !== 'orders' && ordersElement}

            {tab === 'menu' && (isHoreca || isShop) && drawer !== 'kaart' && menuElement}

            {tab === 'delivery' && isShop && drawer !== 'delivery' && deliveryElement}

            {tab === 'catalog' && (isAppointment || hasSecondaryAppointment) && (
              <StudioAfspraakCatalogPanel
                venueId={venue.id}
                services={services}
                bundles={bundles}
                portfolio={portfolio}
                onReload={loadStudio}
              />
            )}

            {tab === 'resources' && (
              <StudioResourcesAndHoursPanel
                venueId={venue.id}
                businessType={businessType}
                resources={resources}
                staffList={staffList}
                staffAvailability={staffAvailability}
                staffAbsences={staffAbsences}
                onReload={loadStudio}
              />
            )}

            {tab === 'messages' && drawer !== 'messages' && (
              <div className="primo-stack" style={{ gap: 16 }} data-testid="studio-messages-tab">
                <OwnerChatInboxPanel
                  venueId={venue.id}
                  venueName={venue.name}
                  role={membership.role}
                  locale={locale}
                  staffList={staffList}
                  chatSettings={chatSettings}
                  initialThreadId={chatThreadId}
                  onUnreadCountChange={setChatUnreadCount}
                />
                <OwnerChatSettingsPanel
                  venueId={venue.id}
                  initialSettings={chatSettings}
                  isOwner={membership.role === 'owner'}
                  canEditQuickReplies={membership.role === 'owner' || membership.role === 'staff'}
                  onSaved={(next) => {
                    setChatSettings(next);
                    void loadStudio();
                  }}
                />
              </div>
            )}

            {tab === 'settings' && drawer !== 'settings' && settingsElement}

            {tab === 'details' && drawer !== 'details' && detailsElement}

            {tab === 'host' && drawer !== 'host' && hostElement}

            {tab === 'looks' && drawer !== 'skin' && lookPanelElement}

            {tab === 'qr' && (
              <StudioQrPanel
                venueId={venue.id}
                venueSlug={venue.slug}
                venueName={venue.name}
                skinSlug={venue.look_slug || (isAppointment ? 'salon' : 'bistro')}
                primoCode={venue.primo_code ?? null}
                initialScannerOpen={openScannerImmediately}
                onOrderClaimed={loadStudio}
              />
            )}

            {tab === 'primoCode' && venue.primo_code && (
              <StudioPrimoCodePanel
                venueId={venue.id}
                venueName={venue.name}
                venueSlug={venue.slug}
                primoCode={venue.primo_code}
                createdAt={venue.created_at ?? new Date().toISOString()}
                skinSlug={venue.look_slug || (isAppointment ? 'salon' : 'bistro')}
                accentColor={venue.accent_color || '#E07A5F'}
                welcomePack={welcomePack}
                checkinSettings={checkinSettings}
                canShare={membership.role === 'owner'}
                onReload={loadStudio}
              />
            )}

            {tab === 'posts' && !isSober && showPrimeurs && venueModules.today_deal && (
              <OwnerTodayDealPanel
                venueId={venue.id}
                lookSlug={venue.look_slug ?? DEFAULT_LOOK_SLUG}
                posts={posts}
                postStats={postStats}
                onSaved={loadStudio}
                onToast={setMessage}
              />
            )}

            {tab === 'posts' && venueModules.posts_tips && (
              <OwnerTipPostPanel
                venueId={venue.id}
                lookSlug={venue.look_slug ?? DEFAULT_LOOK_SLUG}
                defaultLabel={venueModules.posts_tips_label}
                posts={posts}
                products={products}
                postStats={postStats}
                onSaved={loadStudio}
                onToast={setMessage}
              />
            )}

            {tab === 'posts' && !isSober && (
              <OwnerSpotlightPanel
                venueId={venue.id}
                lookSlug={venue.look_slug ?? DEFAULT_LOOK_SLUG}
                posts={posts}
                postStats={postStats}
                formId="studio-spotlight-form"
                onSaved={loadStudio}
                onToast={setMessage}
              />
            )}

            {tab === 'posts' && !isSober && (
              <OwnerLiveMomentPanel
                venueId={venue.id}
                lookSlug={venue.look_slug ?? DEFAULT_LOOK_SLUG}
                posts={posts}
                postStats={postStats}
                formId="studio-live-form"
                onSaved={loadStudio}
                onToast={setMessage}
              />
            )}

            {tab === 'posts' && (
              <section
                className="primo-card primo-card--calm primo-card--ribboned primo-stack"
                data-testid="studio-posts-panel"
              >
                {!isPro && (
                  <div className="primo-studio-form-rib" aria-hidden="true">
                    <DemoShardsSvg
                      fill="var(--p-ribbon-1, #c2361f)"
                      width={300}
                      height={26}
                      variant={(venue.look_slug ?? DEFAULT_LOOK_SLUG) === 'cartoon' ? 'cartoon' : 'refined'}
                    />
                  </div>
                )}
                <h1 className="primo-heading">
                  <FormattedMessage id="mvp.newPost" />
                </h1>
                <form onSubmit={handleCreatePost} className="primo-stack">
                  <label className="primo-field">
                    <FormattedMessage id="mvp.postType" />
                    <select
                      className="primo-select"
                      data-testid="post-type-select"
                      value={postType}
                      onChange={(ev) =>
                        setPostType(ev.target.value as 'update' | 'offer' | 'primeur')
                      }
                    >
                      <option value="update">
                        {intl.formatMessage({ id: 'mvp.postTypeUpdate' })}
                      </option>
                      <option value="offer">
                        {intl.formatMessage({ id: 'mvp.postTypeOffer' })}
                      </option>
                      <option value="primeur">
                        {intl.formatMessage({ id: 'mvp.postTypePrimeur' })}
                      </option>
                    </select>
                  </label>
                  <label className="primo-field">
                    <FormattedMessage id="mvp.postTitle" />
                    <input
                      className="primo-input"
                      data-testid="post-title-input"
                      value={postTitle}
                      onChange={(ev) => setPostTitle(ev.target.value)}
                      required
                    />
                  </label>
                  <label className="primo-field">
                    <FormattedMessage id="mvp.postBody" />
                    <textarea
                      className="primo-textarea"
                      data-testid="post-body-input"
                      value={postBody}
                      onChange={(ev) => setPostBody(ev.target.value)}
                      required
                    />
                  </label>
                  {postType === 'offer' && (
                    <label className="primo-field">
                      <FormattedMessage id="weekDeals.validUntilLabel" />
                      <input
                        type="datetime-local"
                        className="primo-input"
                        data-testid="post-valid-until-input"
                        value={postValidUntil}
                        onChange={(ev) => setPostValidUntil(ev.target.value)}
                      />
                    </label>
                  )}

                  <div className="primo-stack" style={{ gap: 6 }}>
                    <span className="primo-label" style={{ fontSize: 13.5, fontWeight: 700 }}>
                      <FormattedMessage id="photo.uploadTitle" />
                    </span>
                    <PhotoFilterUploader
                      mode="media"
                      choice={postPhotoChoice}
                      onChoiceChange={setPostPhotoChoice}
                      candidates={postPhotoCandidates}
                      onCandidatesChange={(next) => {
                        setPostPhotoCandidates(next);
                        setPostShowOwnPhotoError(false);
                      }}
                      ownPhotoConfirmed={postOwnPhotoConfirmed}
                      onOwnPhotoConfirmedChange={(ok) => {
                        setPostOwnPhotoConfirmed(ok);
                        if (ok) setPostShowOwnPhotoError(false);
                      }}
                      bubbleText={postPhotoBubbleText}
                      onBubbleTextChange={setPostPhotoBubbleText}
                      disabled={publishingPost}
                      inputTestId="post-photo-input"
                      showOwnPhotoError={postShowOwnPhotoError}
                    />
                  </div>

                  <button
                    type="submit"
                    className="primo-btn primo-btn-primary"
                    data-testid="post-submit"
                    disabled={publishingPost}
                  >
                    <FormattedMessage id="mvp.postPublish" />
                  </button>
                </form>

                <ul className="primo-list">
                  {posts
                    .filter((p) => p.type === 'update' || p.type === 'offer' || p.type === 'primeur')
                    .map((p) => (
                    <li
                      key={p.id}
                      className="primo-list-item primo-row"
                      style={{ justifyContent: 'space-between', alignItems: 'center' }}
                    >
                      <div className="primo-row" style={{ gap: 10, alignItems: 'center' }}>
                        {p.image_url && (
                          <img
                            src={p.image_url}
                            alt={p.title}
                            style={{
                              width: 56,
                              height: 56,
                              borderRadius: 10,
                              objectFit: 'cover',
                              border: '2px solid var(--p-line)',
                              flexShrink: 0,
                            }}
                          />
                        )}
                        <div>
                          <div className="primo-row" style={{ gap: 6, alignItems: 'center' }}>
                            <strong>{p.title}</strong>
                            <span className="primo-badge">
                              <FormattedMessage
                                id={
                                  p.type === 'primeur'
                                    ? 'mvp.postTypePrimeur'
                                    : p.type === 'offer'
                                      ? 'mvp.postTypeOffer'
                                      : 'mvp.postTypeUpdate'
                                }
                              />
                            </span>
                          </div>
                          <p style={{ margin: '4px 0 0', fontSize: 14 }}>{p.body}</p>
                          <PostReachLine postId={p.id} reach={postStats[p.id]} />
                        </div>
                      </div>
                      <button
                        type="button"
                        className="primo-btn primo-btn-danger"
                        onClick={() => void handleDeletePost(p.id)}
                      >
                        <FormattedMessage id="common.delete" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {tab === 'posts' && (
              <StudioNotifySettings venueId={venue.id} isOwner={membership.role === 'owner'} />
            )}

            {tab === 'customers' && membership.role === 'owner' && (
              <MfaGate>
                <section className="primo-card primo-card--calm primo-stack">
                  <div className="primo-row" style={{ justifyContent: 'space-between' }}>
                    <h1 className="primo-heading">
                      <FormattedMessage id="customerCard.title" />
                    </h1>
                    <div className="primo-row">
                      <button
                        type="button"
                        className="primo-btn primo-btn-secondary"
                        onClick={() => void loadCustomersAal2()}
                      >
                        <FormattedMessage id="common.seeAll" />
                      </button>
                      <button
                        type="button"
                        className="primo-btn primo-btn-primary"
                        onClick={() => void handleExportCsv()}
                      >
                        <FormattedMessage id="customerCard.export" />
                      </button>
                    </div>
                  </div>
                  <p style={{ margin: 0, fontSize: 13 }}>
                    <FormattedMessage id="customerCard.onlyYourVenue" />{' '}
                    <FormattedMessage id="customerCard.exportLogged" />
                  </p>
                  {customers.length === 0 ? (
                    <p style={{ margin: 0 }}>
                      <FormattedMessage id="mvp.customersEmpty" />
                    </p>
                  ) : (
                    <ul className="primo-list">
                      {customers.map((c) => (
                        <li
                          key={c.customer_id}
                          className="primo-list-item primo-row"
                          style={{ justifyContent: 'space-between' }}
                        >
                          <div>
                            <strong>{c.display_name || c.customer_id.slice(0, 8)}</strong>
                            <div style={{ fontSize: 13 }}>
                              {formatBrusselsDateTime(c.followed_at, locale)} · ★ {c.stamps}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="primo-btn primo-btn-accent"
                            onClick={() => void handleGiveStamp(c.customer_id)}
                          >
                            <FormattedMessage id="mvp.giveStamp" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </MfaGate>
            )}

            {tab === 'staff' && membership.role === 'owner' && (
              <MfaGate>
                <section className="primo-card primo-card--calm primo-stack">
                  <h1 className="primo-heading">
                    <FormattedMessage id="studio.staff" />
                  </h1>
                  <ul className="primo-list">
                    {staffList.map((member) => (
                      <li
                        key={member.user_id}
                        className="primo-list-item primo-row"
                        style={{ justifyContent: 'space-between' }}
                      >
                        <div>
                          <strong>{member.display_name || member.user_id.slice(0, 8)}</strong>
                          <div style={{ fontSize: 13 }}>
                            {member.role} ·{' '}
                            <FormattedMessage
                              id={member.active ? 'mvp.staffActive' : 'mvp.staffInactive'}
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          className={
                            member.active
                              ? 'primo-btn primo-btn-danger'
                              : 'primo-btn primo-btn-primary'
                          }
                          onClick={() => void handleToggleStaffActive(member)}
                        >
                          <FormattedMessage
                            id={member.active ? 'mvp.staffDeactivate' : 'mvp.staffActivate'}
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              </MfaGate>
            )}

            <VenueActionDrawer
              open={drawer !== null}
              title={
                <FormattedMessage
                  id={
                    drawer === 'kaart'
                      ? 'catalog.title'
                      : drawer === 'delivery'
                        ? 'shop.deliverySettingsTitle'
                        : drawer === 'settings'
                          ? 'booking.settings'
                          : drawer === 'details'
                            ? 'studio.businessDetailsTitle'
                            : drawer === 'host'
                              ? 'host.studioTitle'
                              : drawer === 'skin'
                                ? 'looks.choose'
                                : drawer === 'orders'
                                  ? 'horeca.orderQueueTitle'
                                  : drawer === 'messages'
                                    ? 'chat.ownerTab'
                                    : drawer === 'spot'
                                    ? 'spotlight.title'
                                    : drawer === 'live'
                                      ? 'live.title'
                                      : 'studio.agenda'
                  }
                />
              }
              onClose={() => setDrawer(null)}
              footer={
                drawer === 'spot' ? (
                  <button
                    type="submit"
                    form="studio-drawer-spotlight-form"
                    className="primo-btn primo-btn-primary"
                    data-testid="spot-save"
                    disabled={studioSpotBusy}
                  >
                    <FormattedMessage id="spotlight.saveCta" />
                  </button>
                ) : drawer === 'live' ? (
                  <button
                    type="submit"
                    form="studio-drawer-live-form"
                    className="primo-btn primo-btn-primary"
                    data-testid="live-send"
                    disabled={studioLiveBusy}
                  >
                    <FormattedMessage id="live.sendCta" />
                  </button>
                ) : undefined
              }
            >
              {drawer === 'agenda' && agendaElement}
              {drawer === 'kaart' && menuElement}
              {drawer === 'delivery' && deliveryElement}
              {drawer === 'settings' && settingsElement}
              {drawer === 'details' && detailsElement}
              {drawer === 'host' && hostElement}
              {drawer === 'skin' && lookPanelElement}
              {drawer === 'orders' && ordersElement}
              {drawer === 'messages' && (
                <OwnerChatInboxPanel
                  venueId={venue.id}
                  venueName={venue.name}
                  role={membership.role}
                  locale={locale}
                  staffList={staffList}
                  chatSettings={chatSettings}
                  initialThreadId={chatThreadId}
                  onUnreadCountChange={setChatUnreadCount}
                />
              )}
              {drawer === 'spot' && (
                <OwnerSpotlightPanel
                  venueId={venue.id}
                  lookSlug={venue.look_slug ?? DEFAULT_LOOK_SLUG}
                  posts={posts}
                  postStats={postStats}
                  formId="studio-drawer-spotlight-form"
                  hideInlineSubmit
                  onBusyChange={setStudioSpotBusy}
                  onSaved={loadStudio}
                  onToast={setMessage}
                />
              )}
              {drawer === 'live' && (
                <OwnerLiveMomentPanel
                  venueId={venue.id}
                  lookSlug={venue.look_slug ?? DEFAULT_LOOK_SLUG}
                  posts={posts}
                  postStats={postStats}
                  formId="studio-drawer-live-form"
                  hideInlineSubmit
                  onBusyChange={setStudioLiveBusy}
                  onSaved={loadStudio}
                  onToast={setMessage}
                />
              )}
            </VenueActionDrawer>

            {/* Mobile bottom tab bar (<768px, PRIMO_SPEC.md §11.3) */}
            <nav
              className="primo-studio-bottombar"
              data-testid="studio-bottom-bar"
              aria-label={intl.formatMessage({ id: 'nav.studio' })}
            >
              <button
                type="button"
                className={`primo-studio-bottom-btn${tab === 'bookings' ? ' primo-studio-bottom-btn--active' : ''}`}
                onClick={() => {
                  setDrawer(null);
                  setTab('bookings');
                }}
              >
                <FormattedMessage id="studio.agenda" />
              </button>
              <button
                type="button"
                className={`primo-studio-bottom-btn${(isHoreca || isShop ? tab === 'orders' : tab === 'catalog') ? ' primo-studio-bottom-btn--active' : ''}`}
                onClick={() => {
                  setDrawer(null);
                  setTab(isHoreca || isShop ? 'orders' : 'catalog');
                }}
              >
                <FormattedMessage id={isHoreca || isShop ? 'studio.orders' : 'studio.services'} />
              </button>
              <button
                type="button"
                className={`primo-studio-bottom-btn${tab === 'qr' ? ' primo-studio-bottom-btn--active' : ''}`}
                onClick={() => {
                  setDrawer(null);
                  setTab('qr');
                }}
              >
                <FormattedMessage id="qr.scan.title" />
              </button>
              <button
                type="button"
                className={`primo-studio-bottom-btn${tab === 'looks' ? ' primo-studio-bottom-btn--active' : ''}`}
                onClick={() => {
                  setDrawer(null);
                  setTab('looks');
                }}
              >
                <FormattedMessage id="looks.choose" />
              </button>
            </nav>
          </>
        )}
        </main>
      </div>
      </LookProvider>
    </PrimoChromeShell>
  );
}
