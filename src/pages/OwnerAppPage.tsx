import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useAuth } from '@/auth/AuthProvider';
import { useLocale } from '@/i18n/LocaleProvider';
import { LookProvider } from '@/components/looks/LookProvider';
import { PrimoChromeShell } from '@/components/chrome/PrimoChromeShell';
import { usePrimoTheme } from '@/theme/PrimoThemeProvider';
import { CrowdGauge, crowdI18nKeyFor } from '@/components/hub/CrowdGauge';
import { resolveCrowdBubbleKeys, resolveCrowdSector } from '@/lib/customerLevelsAndCrowd';
import { SpotlightReel, type HubReelSlide } from '@/components/hub/SpotlightReel';
import { CounterShelf } from '@/components/hub/CounterShelf';
import { HubInboxSheet } from '@/components/hub/HubInboxSheet';
import { OwnerChatInboxPanel } from '@/components/chat/OwnerChatInboxPanel';
import { PostReachLine } from '@/components/studio/PostReachLine';
import { loadPostReach, type PostReach } from '@/lib/postReach';
import { VenueActionDrawer } from '@/components/VenueActionDrawer';
import { OwnerAppHeader } from '@/components/owner/OwnerAppHeader';
import { OwnerTodayCard } from '@/components/owner/OwnerTodayCard';
import { StudioTrialKboBanner } from '@/components/studio/StudioTrialKboBanner';
import { VenuePublishPanel } from '@/components/studio/VenuePublishPanel';
import { StudioAgendaPanel } from '@/components/studio/StudioAgendaPanel';
import { StudioHorecaOrdersPanel } from '@/components/studio/StudioHorecaOrdersPanel';
import { StudioShopOrdersPanel } from '@/components/studio/StudioShopOrdersPanel';
import { StudioMenuEditorPanel } from '@/components/studio/StudioMenuEditorPanel';
import { StudioShopCatalogPanel } from '@/components/studio/StudioShopCatalogPanel';
import { StudioAfspraakCatalogPanel } from '@/components/studio/StudioAfspraakCatalogPanel';
import { StudioQrPanel } from '@/components/studio/StudioQrPanel';
import { StudioLookPanel } from '@/components/studio/StudioLookPanel';
import { OwnerSpotlightPanel } from '@/components/studio/OwnerSpotlightPanel';
import { OwnerLiveMomentPanel } from '@/components/studio/OwnerLiveMomentPanel';
import { PhotoFilterUploader } from '@/components/studio/PhotoFilterUploader';
import {
  formatSpotlightSchedule,
  isTimedPostActiveNow,
} from '@/lib/spotlightLive';
import { DemoShardsSvg } from '@/components/hub/DemoShardsSvg';
import { uploadProcessedVenuePhoto } from '@/lib/cartoonFilter';
import type { FilteredPhotoCandidateSet } from '@/lib/photoFilterPipeline';
import {
  DEFAULT_POP_ART_BUBBLE_TEXT,
  type PhotoFilterChoice,
} from '@/lib/photoFilterSession';
import {
  formatPriceCents,
  mapBookingErrorToI18nKey,
  type BookingStatus,
} from '@/lib/bookingCore';
import {
  computeStaffOnShiftSummary,
  getTimeOfDayGreetingKey,
  isOwnerAppFlagEnabled,
} from '@/lib/ownerAppFlag';
import {
  resolveOwnerMenuGroups,
  resolveOwnerQuickTiles,
  type OwnerActionId,
  type OwnerQuickTileIcon,
} from '@/lib/ownerMenu';
import { useOwnerVenueData } from '@/lib/useOwnerVenueData';
import { DEFAULT_LOOK_SLUG, getLookBySlug, isValidLookSlug } from '@/lib/looks';
import type { CrowdLevel } from '@/logic/surfaces';

type OwnerDrawerMode =
  | null
  | 'publish'
  | 'scan'
  | 'agenda'
  | 'orders'
  | 'spot'
  | 'live'
  | 'promos'
  | 'kaart'
  | 'catalog'
  | 'skin'
  | 'ochat'
  | 'inbox';

function QuickTileIconSvg({ icon }: { icon: OwnerQuickTileIcon }) {
  switch (icon) {
    case 'mic':
      return (
        <svg className="primo-owner-qic" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" />
        </svg>
      );
    case 'bolt':
      return (
        <svg className="primo-owner-qic" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
        </svg>
      );
    case 'tag':
      return (
        <svg className="primo-owner-qic" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 12V4h8l10 10-8 8z" />
          <circle cx="7.5" cy="8.5" r="1.5" />
        </svg>
      );
    case 'food':
      return (
        <svg className="primo-owner-qic" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 3v8a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 0-3 3-3 6s1 4 3 4v8" />
        </svg>
      );
    case 'cal':
      return (
        <svg className="primo-owner-qic" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="4" y="5" width="16" height="16" rx="2" />
          <path d="M16 3v4M8 3v4M4 11h16" />
        </svg>
      );
    case 'users':
      return (
        <svg className="primo-owner-qic" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2 21a7 7 0 0 1 14 0" />
          <path d="M16 4a3.5 3.5 0 0 1 0 7M22 21a7 7 0 0 0-4-6.3" />
        </svg>
      );
    default:
      return (
        <svg className="primo-owner-qic" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" />
        </svg>
      );
  }
}

export function OwnerAppPage() {
  const { slug = '' } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const intl = useIntl();
  const { locale } = useLocale();
  const { user, loading: authLoading, signOut } = useAuth();
  const { isPro } = usePrimoTheme();
  const userId = user?.id ?? null;

  // Record ?zaak=v2 flag in sessionStorage if present
  useEffect(() => {
    isOwnerAppFlagEnabled(location.search);
  }, [location.search]);

  useEffect(() => {
    if (isSupabaseConfigured && !authLoading && !userId) {
      navigate(`/login?next=${encodeURIComponent(`/zaak/${slug}${location.search}`)}`, {
        replace: true,
      });
    }
  }, [authLoading, userId, navigate, slug, location.search]);

  const queryLookParam = searchParams.get('look');
  const data = useOwnerVenueData(slug, userId, { queryLook: queryLookParam });

  const [drawer, setDrawer] = useState<OwnerDrawerMode>(null);
  const [ownerChatThreadId, setOwnerChatThreadId] = useState<string | null>(null);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [localLookOverride, setLocalLookOverride] = useState<string | null>(null);
  // P10: read_at is the single source of truth for the bell (and the app-icon badge).
  const [locallyReadAt, setLocallyReadAt] = useState<string | null>(null);
  const [postStats, setPostStats] = useState<Record<string, PostReach>>({});

  // Acties / Posts drawer form state
  const [postType, setPostType] = useState<'update' | 'offer' | 'primeur'>('offer');
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [postPhotoCandidates, setPostPhotoCandidates] = useState<FilteredPhotoCandidateSet | null>(
    null,
  );
  const [postPhotoChoice, setPostPhotoChoice] = useState<PhotoFilterChoice>('plain');
  const [postPhotoBubbleText, setPostPhotoBubbleText] = useState<string>(
    DEFAULT_POP_ART_BUBBLE_TEXT,
  );
  const [postOwnPhotoConfirmed, setPostOwnPhotoConfirmed] = useState(false);
  const [postShowOwnPhotoError, setPostShowOwnPhotoError] = useState(false);
  const [publishingPost, setPublishingPost] = useState(false);
  const [spotlightDrawerBusy, setSpotlightDrawerBusy] = useState(false);
  const [liveDrawerBusy, setLiveDrawerBusy] = useState(false);

  useEffect(() => {
    setLocallyReadAt(null);
  }, [data.venue?.id]);

  // P10: aggregated reach per post (post_stats; RLS: members of this venue only).
  const postIdsKey = data.posts.map((p) => p.id).join(',');
  useEffect(() => {
    const venueId = data.venue?.id;
    if (!venueId || !isSupabaseConfigured || !postIdsKey) return;
    let cancelled = false;
    void loadPostReach(venueId).then((map) => {
      if (!cancelled) setPostStats(map);
    });
    return () => {
      cancelled = true;
    };
  }, [data.venue?.id, postIdsKey]);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 2600);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  const venue = data.venue;
  const membership = data.membership;
  const businessType = venue?.business_type ?? 'horeca';
  const isHoreca = businessType === 'horeca';
  const isShop = businessType === 'shop';
  const isMobileOrQuote = businessType === 'mobile' || businessType === 'quote';
  const hasSecondaryAppointment =
    isShop &&
    (data.categoryCapabilities.includes('appointment') ||
      data.shopSettings.secondary_appointment_enabled);
  const isSober = venue?.tone === 'sober';
  const showCrowdGauge = !isSober && !isMobileOrQuote;
  const hasBookingsCapability = !isShop || hasSecondaryAppointment;
  const hasOrdersCapability = isHoreca || isShop;
  const activeTablesCount = data.resources.filter((r) => r.kind === 'table' && r.active).length;
  const showHorecaTablesSetup = isHoreca && data.settings.table_reservations_enabled;

  const effectiveLookSlug = useMemo(() => {
    if (localLookOverride && isValidLookSlug(localLookOverride)) return localLookOverride;
    if (venue?.is_demo && queryLookParam && isValidLookSlug(queryLookParam)) {
      return queryLookParam;
    }
    return venue?.look_slug ?? DEFAULT_LOOK_SLUG;
  }, [localLookOverride, venue?.is_demo, venue?.look_slug, queryLookParam]);

  const activeLook = useMemo(() => getLookBySlug(effectiveLookSlug), [effectiveLookSlug]);
  const lookPolicy = useMemo(
    () => ({
      tone: venue?.tone ?? 'normal',
      isStarter: venue?.plan === 'start',
    }),
    [venue?.tone, venue?.plan],
  );

  const activeBookings = useMemo(
    () =>
      data.bookings.filter(
        (b) => b.status !== 'cancelled' && b.status !== 'no_show' && b.status !== 'done',
      ),
    [data.bookings],
  );

  const openOrders = useMemo(
    () =>
      data.orders.filter(
        (o) => !['completed', 'cancelled', 'rejected'].includes(o.status),
      ),
    [data.orders],
  );

  const openHoldsCount = useMemo(
    () => data.productHolds.filter((h) => h.status === 'requested' || h.status === 'ready').length,
    [data.productHolds],
  );

  const staffSummary = useMemo(
    () =>
      computeStaffOnShiftSummary(
        data.staffList,
        data.staffAvailability,
        data.staffAbsences,
      ),
    [data.staffList, data.staffAvailability, data.staffAbsences],
  );

  const unreadCount = useMemo(
    () => (locallyReadAt ? 0 : data.notifications.filter((n) => !n.read_at).length),
    [data.notifications, locallyReadAt],
  );

  const menuInput = useMemo(
    () => ({
      businessType,
      hasSecondaryAppointment,
      isOwner: membership?.role === 'owner',
      hasPrimoCode: Boolean(venue?.primo_code),
      isSober,
    }),
    [businessType, hasSecondaryAppointment, membership?.role, venue?.primo_code, isSober],
  );

  const menuGroups = useMemo(() => resolveOwnerMenuGroups(menuInput), [menuInput]);
  const quickTiles = useMemo(() => resolveOwnerQuickTiles(menuInput), [menuInput]);

  const activeSpotlight = useMemo(
    () => data.posts.find((p) => p.type === 'spotlight' && isTimedPostActiveNow(p)) ?? null,
    [data.posts],
  );
  const activeLiveMoment = useMemo(
    () => data.posts.find((p) => p.type === 'live' && isTimedPostActiveNow(p)) ?? null,
    [data.posts],
  );
  const regularPosts = useMemo(
    () => data.posts.filter((p) => p.type === 'update' || p.type === 'offer' || p.type === 'primeur'),
    [data.posts],
  );

  // Customer-mirror "In de kijker" Reel: live moment + spotlight + posts + featured products
  const reelSlides: HubReelSlide[] = useMemo(() => {
    if (isSober || !activeLook.rules.showPrimeurs) return [];
    const out: HubReelSlide[] = [];

    if (activeLiveMoment) {
      out.push({
        id: `live:${activeLiveMoment.id}`,
        title: activeLiveMoment.title,
        caption: intl.formatMessage({ id: 'live.activeLabel' }),
        imageUrl: activeLiveMoment.image_url ?? null,
        badge: intl.formatMessage({ id: 'hub.reelBadgeLive' }),
        icon: 'bolt',
        onClick: () => setDrawer('live'),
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
        onClick: () => setDrawer('spot'),
      });
    }

    for (const post of regularPosts) {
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
          onClick: () => setDrawer('promos'),
        });
      }
    }

    for (const post of regularPosts) {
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
          onClick: () => setDrawer('promos'),
        });
      }
    }

    for (const fp of data.products.filter((p) => p.featured).slice(0, 4)) {
      out.push({
        id: `featured:${fp.id}`,
        title: fp.name,
        caption: fp.description || formatPriceCents(fp.base_price_cents, locale),
        imageUrl: fp.image_url ?? null,
        badge: fp.is_sample
          ? intl.formatMessage({ id: 'mvp.demoBadge' })
          : intl.formatMessage({ id: 'hub.reelBadgeNew' }),
        icon: 'star',
        onClick: () => setDrawer('kaart'),
      });
    }

    for (const post of regularPosts) {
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
          onClick: () => setDrawer('promos'),
        });
      }
    }

    return out.slice(0, 6);
  }, [isSober, activeLook.rules.showPrimeurs, activeLiveMoment, activeSpotlight, regularPosts, data.products, intl, locale]);

  const greetingKey = getTimeOfDayGreetingKey();
  const greetingName =
    data.hostProfile?.name?.trim() ||
    membership?.display_name?.trim() ||
    venue?.name ||
    '';

  const todayWeekdayName = useMemo(() => {
    const raw = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'nl-BE', {
      weekday: 'long',
      timeZone: 'Europe/Brussels',
    }).format(new Date());
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }, [locale]);

  const headerSubtitle = hasBookingsCapability
    ? activeBookings.length === 1
      ? intl.formatMessage({ id: 'ownerApp.headerBookingsSingle' }, { day: todayWeekdayName })
      : intl.formatMessage(
          { id: 'ownerApp.headerBookings' },
          { day: todayWeekdayName, count: activeBookings.length },
        )
    : intl.formatMessage(
        { id: 'ownerApp.headerOrders' },
        { day: todayWeekdayName, count: openOrders.length + openHoldsCount },
      );

  const handleSetCrowd = async (lvl: CrowdLevel) => {
    if (!venue) return;
    setErrorMsg(null);
    data.setCrowdLevel(lvl);
    const labelText = intl.formatMessage({ id: crowdI18nKeyFor(lvl) });

    if (!isSupabaseConfigured) {
      setToastMsg(intl.formatMessage({ id: 'ownerApp.crowdUpdatedToast' }, { level: labelText }));
      return;
    }

    const { error: cErr } = await supabase.rpc('set_crowd', {
      p_venue_id: venue.id,
      p_level: lvl,
    });
    if (cErr) {
      setErrorMsg(intl.formatMessage({ id: 'errors.forbidden' }));
      return;
    }
    setToastMsg(intl.formatMessage({ id: 'ownerApp.crowdUpdatedToast' }, { level: labelText }));
  };

  const handleQuickLookChip = async (lookSlug: string) => {
    if (!venue) return;
    setErrorMsg(null);
    if (!isSupabaseConfigured) {
      setLocalLookOverride(lookSlug);
      setToastMsg(intl.formatMessage({ id: 'looks.publishedToast' }));
      return;
    }

    const { error: rpcErr } = await supabase.rpc('save_look', {
      p_venue_id: venue.id,
      p_look_slug: lookSlug,
      p_mode: 'publish',
    });
    if (rpcErr) {
      setErrorMsg(intl.formatMessage({ id: 'errors.forbidden' }));
      return;
    }
    setLocalLookOverride(null);
    setToastMsg(intl.formatMessage({ id: 'looks.publishedToast' }));
    await data.reload();
  };

  const handleBookingStatus = async (bookingId: string, nextStatus: BookingStatus) => {
    setErrorMsg(null);
    const { error: err } = await supabase.rpc('update_booking_status', {
      p_booking_id: bookingId,
      p_status: nextStatus,
    });
    if (err) {
      setErrorMsg(intl.formatMessage({ id: mapBookingErrorToI18nKey(err) }));
      return;
    }
    await data.reload();
  };

  const handleGiveStamp = async (customerId: string) => {
    if (!venue) return;
    setErrorMsg(null);
    const { data: res, error: err } = await supabase.rpc('give_stamp', {
      p_venue_id: venue.id,
      p_customer_id: customerId,
    });
    if (err) {
      setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    const count = (res as { stamps?: number } | null)?.stamps ?? 1;
    setToastMsg(intl.formatMessage({ id: 'mvp.stampGiven' }, { count }));
    await data.reload();
  };

  const handleCreatePost = async (e: FormEvent) => {
    e.preventDefault();
    if (!venue) return;
    setErrorMsg(null);

    if (postPhotoCandidates && !postOwnPhotoConfirmed) {
      setPostShowOwnPhotoError(true);
      setErrorMsg(intl.formatMessage({ id: 'photo.ownPhotoRequired' }));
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
        setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
        return;
      }
    }

    const { error: err } = await supabase.rpc('create_post', {
      p_venue_id: venue.id,
      p_type: postType,
      p_title: postTitle,
      p_body: postBody,
      p_image_url: imageUrl,
    });
    setPublishingPost(false);
    if (err) {
      setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    setPostTitle('');
    setPostBody('');
    setPostPhotoCandidates(null);
    setPostPhotoChoice('plain');
    setPostOwnPhotoConfirmed(false);
    setToastMsg(intl.formatMessage({ id: 'mvp.postPublish' }));
    await data.reload();
  };

  const handleDeletePost = async (postId: string) => {
    const { error: err } = await supabase.rpc('delete_post', { p_post_id: postId });
    if (err) {
      setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    await data.reload();
  };

  const handleMarkAllInboxRead = () => {
    if (!venue) return;
    setLocallyReadAt(new Date().toISOString());
    if (isSupabaseConfigured) {
      void supabase.rpc('mark_notifications_read', { p_venue_id: venue.id }).then(() => data.reload());
    }
  };

  const handleSwitchAccount = async () => {
    setSwitchingAccount(true);
    try {
      await signOut('local');
    } finally {
      setSwitchingAccount(false);
      navigate(`/login?next=${encodeURIComponent(`/zaak/${slug}`)}`, { replace: true });
    }
  };

  const handleAction = (rawId: string) => {
    if (!venue) return;
    const id = rawId as OwnerActionId;
    switch (id) {
      case 'publish':
        setDrawer('publish');
        return;
      case 'scan':
        setDrawer('scan');
        return;
      case 'agenda':
        setDrawer('agenda');
        return;
      case 'orders':
        setDrawer('orders');
        return;
      case 'ochat':
        setOwnerChatThreadId(null);
        setDrawer('ochat');
        return;
      case 'spot':
        setDrawer('spot');
        return;
      case 'live':
        setDrawer('live');
        return;
      case 'promos':
        setDrawer('promos');
        return;
      case 'kaart':
        setDrawer('kaart');
        return;
      case 'catalog':
        setDrawer('catalog');
        return;
      case 'skin':
        setDrawer('skin');
        return;
      case 'pgPreview':
        navigate(`/v/${venue.slug}?preview=owner&from=zaak`);
        return;
      case 'host':
        navigate(`/studio/${venue.slug}?tab=host`);
        return;
      case 'practical':
        navigate(`/studio/${venue.slug}?tab=details&section=hours`);
        return;
      case 'theme':
        navigate(`/studio/${venue.slug}?tab=looks`);
        return;
      case 'print':
      case 'zaakqr':
        navigate(`/studio/${venue.slug}?tab=primoCode`);
        return;
      case 'bookset':
      case 'settings':
        navigate(`/studio/${venue.slug}?tab=settings`);
        return;
      case 'resources':
        navigate(`/studio/${venue.slug}?tab=resources`);
        return;
      case 'delivery':
        navigate(`/studio/${venue.slug}?tab=delivery`);
        return;
      case 'staff':
        navigate(`/studio/${venue.slug}?tab=staff`);
        return;
      case 'details':
        navigate(`/studio/${venue.slug}?tab=details`);
        return;
      case 'customers':
        navigate(`/studio/${venue.slug}?tab=customers`);
        return;
    }
  };

  const drawerTitleId =
    drawer === 'publish'
      ? 'publish.drawerTitle'
      : drawer === 'scan'
        ? 'ownerApp.scanCodeCta'
      : drawer === 'agenda'
        ? 'studio.agenda'
        : drawer === 'orders'
          ? 'studio.orders'
          : drawer === 'spot'
            ? 'spotlight.title'
            : drawer === 'live'
              ? 'live.title'
              : drawer === 'promos'
                ? 'ownerApp.menuRow.promos'
            : drawer === 'kaart'
              ? 'catalog.title'
              : drawer === 'catalog'
                ? 'studio.services'
                : drawer === 'ochat'
                  ? 'chat.ownerTab'
                  : drawer === 'skin'
                    ? 'looks.choose'
                    : 'hub.notifications';

  return (
    <PrimoChromeShell className="primo-chrome-owner-wrap">
      <LookProvider
        lookSlug={effectiveLookSlug}
        accentColor={venue?.accent_color ?? undefined}
        scheme={data.lookSettings.scheme ?? null}
        coverUrl={venue?.cover_url ?? null}
        coverFocalX={venue?.cover_focal_x ?? 0.5}
        coverFocalY={venue?.cover_focal_y ?? 0.5}
        glare={data.lookSettings.glare ?? 'random'}
        background={data.lookSettings.background ?? 'foto'}
        edges={data.lookSettings.edges ?? 'spin'}
        motifsEnabled={data.lookSettings.motifs !== false}
        categorySlug={data.categorySlug}
        businessType={venue?.business_type ?? null}
        policy={lookPolicy}
        className="primo-owner-app-look"
        testId="owner-app-root"
      >
      {data.loading ? (
        <div className="primo-owner-column" style={{ padding: 20 }}>
          <section className="primo-card primo-card--calm">
            <FormattedMessage id="common.loading" />
          </section>
        </div>
      ) : !venue || !membership ? (
        <div className="primo-owner-column" style={{ padding: 20 }}>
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
              <Link
                to={venue ? `/v/${venue.slug}` : '/'}
                className="primo-btn primo-btn-secondary"
              >
                <FormattedMessage id={venue ? 'studio.viewVenuePage' : 'mvp.backHome'} />
              </Link>
            </div>
          </section>
        </div>
      ) : (
        <div className="primo-owner-shell">
          {/* Desktop >=1024px left sidebar: OMENU sections with zero duplicate chip row */}
          <aside
            className="primo-owner-sidebar"
            data-testid="owner-desktop-sidebar"
            aria-label={venue.name}
          >
            <div className="primo-owner-sidebar-head">
              <strong>{venue.name}</strong>
              <Link
                to={`/studio/${venue.slug}`}
                className="primo-btn primo-btn-secondary"
                style={{ minHeight: 34, padding: '4px 10px', fontSize: 12.5 }}
              >
                <FormattedMessage id="ownerApp.switchToStudio" />
              </Link>
            </div>

            {menuGroups.map((group) => (
              <div key={group.id} className="primo-owner-sidebar-group">
                <span className="primo-owner-sidebar-group-title">
                  <FormattedMessage id={group.labelId} />
                </span>
                {group.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`primo-studio-sidebar-btn${drawer === item.id ? ' primo-studio-sidebar-btn--active' : ''}`}
                    onClick={() => handleAction(item.id)}
                  >
                    <FormattedMessage id={item.labelId} />
                  </button>
                ))}
              </div>
            ))}
          </aside>

          {/* Main mobile-first column matching public/demo/index.html ownerHome() */}
          <div className="primo-owner-column">
            <OwnerAppHeader
              venueName={venue.name}
              logoUrl={venue.logo_url}
              subtitle={headerSubtitle}
              lookSlug={effectiveLookSlug}
              primoCode={venue.primo_code}
              createdAt={venue.created_at}
              policy={lookPolicy}
              unreadCount={unreadCount}
              menuGroups={menuGroups}
              onOpenInbox={() => setDrawer('inbox')}
              onSelectMenuAction={handleAction}
              onQuickLookSelect={(nextSlug) => void handleQuickLookChip(nextSlug)}
              onOpenPrimoCode={() => navigate(`/studio/${venue.slug}?tab=primoCode`)}
            />

            <main className="primo-owner-main">
              {/* 1. Time-of-day greeting (.big) */}
              <h1 className="primo-owner-greeting" data-testid="owner-greeting">
                <FormattedMessage id={greetingKey} />{' '}
                <span>{greetingName}!</span>
              </h1>

              {errorMsg && (
                <div className="primo-banner primo-banner--err" role="alert">
                  {errorMsg}
                </div>
              )}

              {/* 1b. Venue publish status bar (Online / Nog niet online) */}
              <div className="primo-owner-status-bar">
                <span
                  className={`primo-status-pill ${
                    venue.status === 'published'
                      ? 'primo-status-pill--online'
                      : venue.status === 'suspended'
                        ? 'primo-status-pill--suspended'
                        : 'primo-status-pill--draft'
                  }`}
                  data-testid="owner-app-status-badge"
                  data-status={venue.status ?? 'draft'}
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
                </span>
                {membership.role === 'owner' && venue.status !== 'suspended' && (
                  <button
                    type="button"
                    className={
                      venue.status === 'published'
                        ? 'primo-btn primo-btn-secondary'
                        : 'primo-btn primo-btn-primary'
                    }
                    data-testid={
                      venue.status === 'published'
                        ? 'owner-app-open-unpublish'
                        : 'owner-app-open-publish'
                    }
                    onClick={() => setDrawer('publish')}
                  >
                    <FormattedMessage
                      id={
                        venue.status === 'published'
                          ? 'publish.takeOfflineCta'
                          : 'publish.goOnlineCta'
                      }
                    />
                  </button>
                )}
              </div>

              {/* 2. Trial banner (real days + checklist/KBO, zero fake "47 klanten") */}
              <StudioTrialKboBanner
                createdAt={venue.created_at}
                kboNumber={venue.kbo_number}
                pilotStatus={venue.pilot_status}
                venueStatus={venue.status ?? 'draft'}
                isDemo={Boolean(venue.is_demo)}
                isOwner={membership.role === 'owner'}
                openingHoursCount={data.openingHours.length}
                activeTablesCount={activeTablesCount}
                showTablesCheck={showHorecaTablesSetup}
                onOpenBusinessDetails={() => navigate(`/studio/${venue.slug}?tab=details`)}
                onOpenHours={() => navigate(`/studio/${venue.slug}?tab=details&section=hours`)}
                onOpenTables={() => navigate(`/studio/${venue.slug}?tab=resources`)}
                onOpenPublish={() => setDrawer('publish')}
              />

              {/* 3. Big tactile "Scan een code" CTA (.here) */}
              <button
                type="button"
                className="primo-owner-scan-btn"
                data-testid="scan-open"
                data-glare-target="true"
                onClick={() => setDrawer('scan')}
              >
                <svg className="primo-owner-scan-ic" viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="4" y="4" width="6" height="6" />
                  <rect x="14" y="4" width="6" height="6" />
                  <rect x="4" y="14" width="6" height="6" />
                  <path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 18h2" />
                </svg>
                <FormattedMessage id="ownerApp.scanCodeCta" />
              </button>

              {/* 4. Bento Tiles Row 1: Interactive Crowd Gauge + Reservaties + Bestellingen */}
              {(showCrowdGauge || hasBookingsCapability || hasOrdersCapability) && (
                <section
                  className="primo-hub-tiles primo-owner-tiles"
                  aria-label={intl.formatMessage({ id: 'ownerApp.todayTitle' })}
                >
                  {showCrowdGauge && (
                    <div
                      className="primo-hub-tile primo-hub-tile--gauge"
                      data-edge-candidate="true"
                    >
                      <CrowdGauge
                        level={data.crowdLevel}
                        bubble={data.crowdBubble}
                        bubbles={resolveCrowdBubbleKeys(
                          data.crowdLevel,
                          resolveCrowdSector(
                            venue.business_type,
                            data.categorySlug,
                            isSober ? 'sober' : 'normal',
                          ),
                        ).map((id) => intl.formatMessage({ id }))}
                        interactive
                        onChange={(lvl) => void handleSetCrowd(lvl)}
                      />
                    </div>
                  )}

                  {hasBookingsCapability && (
                    <button
                      type="button"
                      className="primo-hub-tile"
                      data-testid="owner-tile-bookings"
                      onClick={() => setDrawer('agenda')}
                    >
                      <span className="primo-hub-tile-val">{activeBookings.length}</span>
                      <span className="primo-hub-tile-lbl">
                        <FormattedMessage id="ownerApp.tileBookings" />
                      </span>
                    </button>
                  )}

                  {hasOrdersCapability && (
                    <button
                      type="button"
                      className="primo-hub-tile"
                      data-testid="tile-orders"
                      onClick={() => setDrawer('orders')}
                    >
                      <span className="primo-hub-tile-val">
                        {openOrders.length + openHoldsCount}
                      </span>
                      <span className="primo-hub-tile-lbl">
                        <FormattedMessage id="ownerApp.tileOrders" />
                      </span>
                    </button>
                  )}
                </section>
              )}

              {/* 5. Bento Tiles Row 2: Chats (P15) + Aan het werk (when staff_availability exists) */}
              <section className="primo-hub-tiles primo-owner-tiles-row2">
                <button
                  type="button"
                  className="primo-hub-tile"
                  data-testid="tile-chats"
                  onClick={() => {
                    setOwnerChatThreadId(null);
                    setDrawer('ochat');
                  }}
                >
                  <span className="primo-hub-tile-val">{data.chatUnreadCount}</span>
                  <span className="primo-hub-tile-lbl">
                    <FormattedMessage id="ownerApp.tileChats" />
                  </span>
                </button>
                {staffSummary && (
                  <button
                    type="button"
                    className="primo-hub-tile"
                    data-testid="owner-tile-staff"
                    onClick={() => navigate(`/studio/${venue.slug}?tab=resources`)}
                  >
                    <span className="primo-hub-tile-val">
                      {staffSummary.onShift}/{staffSummary.total}
                    </span>
                    <span className="primo-hub-tile-lbl">
                      <FormattedMessage id="ownerApp.tileStaffOnShift" />
                    </span>
                  </button>
                )}
              </section>

              {/* 6. Reel "In de kijker" (real posts + featured products, mirroring customer hub) */}
              {!isSober && activeLook.rules.showPrimeurs && (
                <SpotlightReel
                  slides={reelSlides}
                  venueName={venue.name}
                  emptySubtitle={venue.tagline ?? ''}
                  onEmptyClick={() => setDrawer('promos')}
                />
              )}

              {/* 7. "Vandaag" card (upcoming bookings + latest open orders) */}
              <OwnerTodayCard
                bookings={activeBookings}
                orders={openOrders}
                onOpenBookings={() => setDrawer('agenda')}
                onOpenOrders={() => setDrawer('orders')}
              />

              {/* 8. Backed Quick Action Tiles (Spotlight, Live moment, Acties, Menu/Catalog, Preview, Studio) */}
              <section
                className="primo-hub-tiles primo-owner-quick-tiles"
                data-testid="owner-quick-actions"
              >
                {quickTiles.map((qt) => {
                  const isLiveActive =
                    (qt.id === 'spot' && Boolean(activeSpotlight)) ||
                    (qt.id === 'live' && Boolean(activeLiveMoment));
                  return (
                    <button
                      key={qt.id}
                      type="button"
                      className="primo-hub-tile primo-owner-quick-tile"
                      data-testid={`owner-quick-${qt.id}`}
                      onClick={() => handleAction(qt.id)}
                    >
                      <QuickTileIconSvg icon={qt.icon} />
                      <span>
                        <FormattedMessage id={qt.labelId} />
                      </span>
                      {isLiveActive && (
                        <span className="primo-owner-tile-live-dot" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </section>

              {/* 9. Bottom Counter Shelf (Cartoon / Speels Look ONLY; never in Pro theme) */}
              {!isPro && (
                <CounterShelf
                  categorySlug={data.categorySlug}
                  businessType={venue.business_type}
                />
              )}
            </main>

            {toastMsg && (
              <div className="primo-owner-toast" role="status" data-testid="owner-toast">
                {toastMsg}
              </div>
            )}
          </div>

          {/* Slide-in detail drawers for daily owner operations */}
          <VenueActionDrawer
            open={drawer !== null}
            title={<FormattedMessage id={drawerTitleId} />}
            onClose={() => setDrawer(null)}
            footer={
              drawer === 'promos' ? (
                <button
                  type="submit"
                  form="owner-post-form"
                  className="primo-btn primo-btn-primary"
                  data-testid="post-submit"
                  disabled={publishingPost}
                >
                  <FormattedMessage id="mvp.postPublish" />
                </button>
              ) : drawer === 'spot' ? (
                <button
                  type="submit"
                  form="owner-spotlight-form"
                  className="primo-btn primo-btn-primary"
                  data-testid="spot-save"
                  disabled={spotlightDrawerBusy}
                >
                  <FormattedMessage id="spotlight.saveCta" />
                </button>
              ) : drawer === 'live' ? (
                <button
                  type="submit"
                  form="owner-live-form"
                  className="primo-btn primo-btn-primary"
                  data-testid="live-send"
                  disabled={liveDrawerBusy}
                >
                  <FormattedMessage id="live.sendCta" />
                </button>
              ) : undefined
            }
          >
            {drawer === 'scan' && (
              <StudioQrPanel
                venueId={venue.id}
                venueSlug={venue.slug}
                venueName={venue.name}
                skinSlug={venue.look_slug || 'cartoon'}
                primoCode={venue.primo_code ?? null}
                initialScannerOpen
                onOrderClaimed={data.reload}
              />
            )}

            {drawer === 'agenda' && (
              <StudioAgendaPanel
                venueId={venue.id}
                businessType={businessType}
                bookings={data.bookings}
                waitlist={data.waitlist}
                services={data.services}
                resources={data.resources}
                staffList={data.staffList}
                onBookingStatus={handleBookingStatus}
                onGiveStamp={handleGiveStamp}
                onReload={data.reload}
              />
            )}

            {drawer === 'orders' &&
              (isShop ? (
                <StudioShopOrdersPanel
                  venueId={venue.id}
                  orders={data.orders}
                  holds={data.productHolds}
                  onReload={data.reload}
                />
              ) : (
                <StudioHorecaOrdersPanel orders={data.orders} onReload={data.reload} />
              ))}

            {drawer === 'kaart' &&
              (isShop ? (
                <StudioShopCatalogPanel
                  venueId={venue.id}
                  products={data.products}
                  variants={data.productVariants}
                  bundles={data.bundles}
                  euClaims={data.euClaims}
                  supportedProductKinds={data.supportedProductKinds}
                  canSeedAlgemeneWinkelDemo={
                    data.supportedProductKinds.includes('supplement') ||
                    data.categoryCapabilities.includes('product_kinds')
                  }
                  onReload={data.reload}
                />
              ) : (
                <StudioMenuEditorPanel
                  venueId={venue.id}
                  products={data.products}
                  onReload={data.reload}
                />
              ))}

            {drawer === 'catalog' && (
              <StudioAfspraakCatalogPanel
                venueId={venue.id}
                services={data.services}
                bundles={data.bundles}
                portfolio={data.portfolio}
                onReload={data.reload}
              />
            )}

            {drawer === 'skin' && (
              <StudioLookPanel
                venue={venue}
                categorySlug={data.categorySlug}
                lookSettings={data.lookSettings}
                products={data.products}
                services={data.services}
                onSaved={data.reload}
              />
            )}

            {drawer === 'publish' && (
              <VenuePublishPanel
                venueId={venue.id}
                venueName={venue.name}
                status={venue.status}
                categoryId={venue.category_id}
                address={venue.address}
                city={venue.city}
                openingHoursCount={data.openingHours.length}
                hoursUnknownAcknowledged={Boolean(venue.hours_unknown_acknowledged)}
                isOwner={membership.role === 'owner'}
                onStatusChanged={data.reload}
                onJumpToHours={() => navigate(`/studio/${venue.slug}?tab=details&section=hours`)}
                onJumpToDetails={() => navigate(`/studio/${venue.slug}?tab=details`)}
              />
            )}

            {drawer === 'ochat' && (
              <OwnerChatInboxPanel
                venueId={venue.id}
                venueName={venue.name}
                role={membership.role}
                locale={locale}
                staffList={data.staffList}
                chatSettings={data.chatSettings}
                initialThreadId={ownerChatThreadId}
                onUnreadCountChange={data.setChatUnreadCount}
              />
            )}

            {drawer === 'inbox' && (
              <HubInboxSheet
                isLoggedIn
                following
                locale={locale}
                notifications={
                  locallyReadAt
                    ? data.notifications.map((n) => (n.read_at ? n : { ...n, read_at: locallyReadAt }))
                    : data.notifications
                }
                onMarkAllRead={handleMarkAllInboxRead}
                onToggleFollow={() => undefined}
                onOpenChat={(conversationId) => {
                  setOwnerChatThreadId(conversationId);
                  setDrawer('ochat');
                }}
              />
            )}

            {drawer === 'spot' && (
              <OwnerSpotlightPanel
                venueId={venue.id}
                lookSlug={effectiveLookSlug}
                posts={data.posts}
                postStats={postStats}
                formId="owner-spotlight-form"
                hideInlineSubmit
                onBusyChange={setSpotlightDrawerBusy}
                onSaved={data.reload}
                onToast={setToastMsg}
              />
            )}

            {drawer === 'live' && (
              <OwnerLiveMomentPanel
                venueId={venue.id}
                lookSlug={effectiveLookSlug}
                posts={data.posts}
                postStats={postStats}
                formId="owner-live-form"
                hideInlineSubmit
                onBusyChange={setLiveDrawerBusy}
                onSaved={data.reload}
                onToast={setToastMsg}
              />
            )}

            {drawer === 'promos' && (
              <section
                className="primo-card primo-card--calm primo-card--ribboned primo-stack"
                data-testid="owner-posts-drawer"
              >
                {!isPro && (
                  <div className="primo-studio-form-rib" aria-hidden="true">
                    <DemoShardsSvg
                      fill="var(--p-ribbon-1, #c2361f)"
                      width={300}
                      height={26}
                      variant={effectiveLookSlug === 'cartoon' ? 'cartoon' : 'refined'}
                    />
                  </div>
                )}
                {errorMsg && (
                  <div className="primo-banner primo-banner--err" role="alert">
                    {errorMsg}
                  </div>
                )}
                <form id="owner-post-form" onSubmit={handleCreatePost} className="primo-stack">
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
                      <option value="offer">
                        {intl.formatMessage({ id: 'mvp.postTypeOffer' })}
                      </option>
                      <option value="primeur">
                        {intl.formatMessage({ id: 'mvp.postTypePrimeur' })}
                      </option>
                      <option value="update">
                        {intl.formatMessage({ id: 'mvp.postTypeUpdate' })}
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
                </form>

                <ul className="primo-list">
                  {regularPosts.map((p) => (
                    <li
                      key={p.id}
                      className="primo-list-item primo-row"
                      style={{ justifyContent: 'space-between', alignItems: 'center' }}
                    >
                      <div>
                        <strong>{p.title}</strong>
                        <p style={{ margin: '3px 0 0', fontSize: 13.5 }}>{p.body}</p>
                        <PostReachLine postId={p.id} reach={postStats[p.id]} />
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
          </VenueActionDrawer>
        </div>
      )}
      </LookProvider>
    </PrimoChromeShell>
  );
}
