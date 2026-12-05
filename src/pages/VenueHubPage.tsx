import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useAuth } from '@/auth/AuthProvider';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsDateTime } from '@/lib/datetime';
import {
  mapBookingErrorToI18nKey,
  mergeBookingSettings,
  type BookableStaffRow,
  type BookingWaitlistRow,
  type CustomerSeriesRow,
  type OrderRow,
  type PortfolioItemRow,
  type ProductRow,
  type ProductVariantRow,
  type ServiceRow,
  type VenueBookingSettings,
  type VenueBookingWindowRow,
} from '@/lib/bookingCore';
import { useVenueLiveSync } from '@/lib/useVenueLiveSync';
import { crowdLabelFor, type CrowdLevel } from '@/logic/surfaces';
import { PrimoHeader } from '@/components/PrimoHeader';
import { VenueActionDrawer, VenueActionMenu, type DrawerMenuItem } from '@/components/VenueActionDrawer';
import { BookingFlow, type HubBookingSummary } from '@/components/booking/BookingFlow';
import { MyBookingsPanel } from '@/components/booking/MyBookingsPanel';
import { HorecaMenuAndOrder } from '@/components/horeca/HorecaMenuAndOrder';
import { PortfolioGallery } from '@/components/afspraak/PortfolioGallery';

interface VenueRow {
  id: string;
  slug: string;
  name: string;
  category_id?: string | null;
  business_type: string;
  look_slug: string;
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

type HubDrawerMode = null | 'book' | 'order' | 'mybook' | 'stamps';

export function VenueHubPage() {
  const { slug = '' } = useParams();
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('invite');
  const navigate = useNavigate();
  const intl = useIntl();
  const { locale } = useLocale();
  const { user, profile } = useAuth();
  const userId = user?.id ?? null;

  const [venue, setVenue] = useState<VenueRow | null>(null);
  const [settings, setSettings] = useState<VenueBookingSettings>(() =>
    mergeBookingSettings('horeca', null),
  );
  const [bookingWindows, setBookingWindows] = useState<VenueBookingWindowRow[]>([]);
  const [crowdLevel, setCrowdLevel] = useState<CrowdLevel>(1);
  const [crowdBubble, setCrowdBubble] = useState<string>('');
  const [pageView, setPageView] = useState<'now' | 'about'>('now');
  const [categorySchema, setCategorySchema] = useState<Record<string, unknown> | null>(null);
  const [posts, setPosts] = useState<PostRow[]>([]);
  const [program, setProgram] = useState<LoyaltyProgramRow | null>(null);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [bookableStaff, setBookableStaff] = useState<BookableStaffRow[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [variants, setVariants] = useState<ProductVariantRow[]>([]);
  const [portfolio, setPortfolio] = useState<PortfolioItemRow[]>([]);
  const [hasOpeningHours, setHasOpeningHours] = useState(false);

  const [following, setFollowing] = useState(false);
  const [stamps, setStamps] = useState(0);
  const [myBookings, setMyBookings] = useState<HubBookingSummary[]>([]);
  const [myWaitlist, setMyWaitlist] = useState<BookingWaitlistRow[]>([]);
  const [mySeries, setMySeries] = useState<CustomerSeriesRow[]>([]);
  const [myOrders, setMyOrders] = useState<OrderRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<HubDrawerMode>(null);
  const [reschedulingBooking, setReschedulingBooking] = useState<HubBookingSummary | null>(null);

  const loadHub = useCallback(async () => {
    if (!isSupabaseConfigured || !slug) {
      setLoading(false);
      return;
    }

    const { data: venueData, error: venueErr } = await supabase
      .from('venues')
      .select(
        'id, slug, name, category_id, business_type, look_slug, tagline, address, postcode, city, show_address, is_demo',
      )
      .eq('slug', slug)
      .maybeSingle();

    if (venueErr || !venueData) {
      setVenue(null);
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
      supabase.from('venue_settings').select('booking').eq('venue_id', v.id).maybeSingle(),
      supabase
        .from('products')
        .select(
          'id, venue_id, name, description, image_url, category, base_price_cents, unit, stock_mode, stock_qty, allergens, age_restricted, allow_prerequest, active, sort_order',
        )
        .eq('venue_id', v.id)
        .eq('active', true)
        .order('sort_order', { ascending: true })
        .limit(20),
      supabase
        .from('product_variants')
        .select('id, product_id, venue_id, name, price_delta_cents, stock_qty, active, sort_order')
        .eq('venue_id', v.id)
        .eq('active', true)
        .order('sort_order', { ascending: true })
        .limit(20),
      supabase
        .from('venue_portfolio_items')
        .select(
          'id, venue_id, service_id, title, caption, before_image_url, after_image_url, consent_confirmed, is_sample, sort_order, active',
        )
        .eq('venue_id', v.id)
        .eq('active', true)
        .order('sort_order', { ascending: true })
        .limit(20),
      supabase.rpc('get_venue_bookable_staff', { p_venue_id: v.id }),
      v.category_id
        ? supabase
            .from('categories')
            .select('extra_fields_schema')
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
    ]);

    setPosts((postsRes.data as PostRow[] | null) ?? []);
    setProgram((progRes.data as LoyaltyProgramRow | null) ?? null);
    setServices((servicesRes.data as ServiceRow[] | null) ?? []);
    setHasOpeningHours(((hoursRes.data as Array<{ id: string }> | null) ?? []).length > 0);
    setSettings(
      mergeBookingSettings(
        v.business_type,
        (settingsRes.data as { booking?: Partial<VenueBookingSettings> } | null)?.booking,
      ),
    );
    setProducts((productsRes.data as ProductRow[] | null) ?? []);
    setVariants((variantsRes.data as ProductVariantRow[] | null) ?? []);
    setPortfolio((portfolioRes.data as PortfolioItemRow[] | null) ?? []);
    setBookableStaff(Array.isArray(staffRes.data) ? (staffRes.data as BookableStaffRow[]) : []);
    setCategorySchema(
      (categoryRes.data as { extra_fields_schema?: Record<string, unknown> } | null)
        ?.extra_fields_schema ?? null,
    );
    setBookingWindows(
      Array.isArray(windowsRes.data) ? (windowsRes.data as VenueBookingWindowRow[]) : [],
    );
    const liveRow = liveRes.data as { crowd_level?: number; bubble?: string } | null;
    if (liveRow && typeof liveRow.crowd_level === 'number') {
      setCrowdLevel(Math.max(0, Math.min(3, liveRow.crowd_level)) as CrowdLevel);
      setCrowdBubble(liveRow.bubble ?? '');
    }

    if (userId) {
      const [followRes, cardRes, bookingsRes, waitlistRes, seriesRes, ordersRes] =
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
            .select(
              'id, venue_id, customer_id, customer_name, order_code, fulfilment, slot_start, slot_end, total_cents, requires_age, age_confirmed, age_verified_at_pickup, status, notes, rejected_reason, created_at',
            )
            .eq('venue_id', v.id)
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
    } else {
      setFollowing(false);
      setStamps(0);
      setMyBookings([]);
      setMyWaitlist([]);
      setMySeries([]);
      setMyOrders([]);
    }

    setLoading(false);
  }, [slug, userId]);

  useEffect(() => {
    void loadHub();
  }, [loadHub]);

  // Live wiring for W25 (settings), W34 (booking approval/status), W51 (order status)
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

  const skin =
    venue?.look_slug === 'salon'
      ? 'salon'
      : venue?.look_slug === 'werkplaats'
        ? 'werkplaats'
        : 'bistro';

  const isHoreca = venue?.business_type === 'horeca';
  const venueAddress = venue
    ? [venue.address, venue.postcode, venue.city].filter(Boolean).join(', ')
    : '';

  const menuItems: DrawerMenuItem[] = [
    {
      id: 'book',
      labelId:
        venue?.business_type === 'appointment'
          ? 'mvp.bookingKindAppointment'
          : 'mvp.bookingKindTable',
    },
    ...(isHoreca && (settings.live_menu_enabled || settings.order_collect_enabled)
      ? [{ id: 'order', labelId: 'horeca.orderCollectTitle' }]
      : []),
    { id: 'mybook', labelId: 'booking.mine' },
    ...(program ? [{ id: 'stamps', labelId: 'hub.stampCard' }] : []),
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
      products={products}
      variants={variants}
      myOrders={myOrders}
      userId={user?.id ?? null}
      defaultCustomerName={profile?.display_name ?? ''}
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

  return (
    <div className="primo-stage" data-skin={skin}>
      <PrimoHeader />
      <main className="primo-shell" data-testid="page-now">
        {loading ? (
          <section className="primo-card primo-card--calm">
            <FormattedMessage id="common.loading" />
          </section>
        ) : !venue ? (
          <section className="primo-card primo-card--calm primo-stack">
            <h1 className="primo-heading">
              <FormattedMessage id="errors.notFound" />
            </h1>
            <Link to="/" className="primo-btn primo-btn-primary">
              <FormattedMessage id="mvp.backHome" />
            </Link>
          </section>
        ) : (
          <>
            <section className="primo-card">
              <div className="primo-card-ribbon" data-testid="header-status">
                {venue.name} · {crowdLabelFor(crowdLevel)}
              </div>
              {venue.is_demo && (
                <span className="primo-sticker">
                  <FormattedMessage id="mvp.demoBadge" />
                </span>
              )}
              <div className="primo-stack">
                <div className="primo-kbar" role="tablist" style={{ marginTop: 4 }}>
                  <button
                    type="button"
                    role="tab"
                    className="primo-kchip"
                    data-testid="page-tab-now"
                    aria-selected={pageView === 'now'}
                    aria-pressed={pageView === 'now'}
                    onClick={() => setPageView('now')}
                  >
                    <FormattedMessage id="hub.tabNow" />
                  </button>
                  <button
                    type="button"
                    role="tab"
                    className="primo-kchip"
                    data-testid="page-tab-about"
                    aria-selected={pageView === 'about'}
                    aria-pressed={pageView === 'about'}
                    onClick={() => setPageView('about')}
                  >
                    <FormattedMessage id="hub.tabAbout" />
                  </button>
                </div>
                <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }} data-testid="hub-crowd-gauge">
                  <span className="primo-badge">{crowdLabelFor(crowdLevel)}</span>
                  {crowdBubble && <span style={{ fontSize: 13 }}>{crowdBubble}</span>}
                </div>
                {venue.tagline && <p style={{ margin: 0 }}>{venue.tagline}</p>}
                {venue.show_address && venue.address && (
                  <p style={{ margin: 0, fontSize: 14, color: 'var(--primo-ink-soft)' }}>
                    {venueAddress}
                  </p>
                )}
                <div className="primo-row" style={{ justifyContent: 'space-between' }}>
                  <div className="primo-row">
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
                  <VenueActionMenu
                    items={menuItems}
                    onSelect={(id) => setDrawer(id as HubDrawerMode)}
                  />
                </div>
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

            {pageView === 'about' && (
              <section className="primo-card primo-card--calm primo-stack" data-testid="page-about">
                <h2 className="primo-heading">
                  <FormattedMessage id="hub.tabAbout" /> · {venue.name}
                </h2>
                {venue.tagline && <p style={{ margin: 0 }}>{venue.tagline}</p>}
                {venue.show_address && venueAddress && (
                  <p style={{ margin: 0, fontWeight: 600 }}>{venueAddress}</p>
                )}
              </section>
            )}

            {program && (
              <section className="primo-card">
                <div className="primo-card-ribbon">
                  <FormattedMessage id="hub.stampCard" />
                </div>
                <div className="primo-stack">
                  <div
                    className="primo-stamps"
                    aria-label={intl.formatMessage({ id: 'hub.stampCard' })}
                  >
                    {Array.from({ length: program.stamps_required }, (_, idx) => {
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
                      values={{ count: stamps, total: program.stamps_required }}
                    />{' '}
                    ·{' '}
                    <FormattedMessage id="hub.reward" values={{ reward: program.reward_text }} />
                  </p>
                </div>
              </section>
            )}

            {/* Shared §5.0 / §5.1 / §5.2 Booking Card (yields to Drawer when drawer==='book' to keep testids unique) */}
            {drawer !== 'book' && (
              <section className="primo-card">
                <div className="primo-card-ribbon">
                  <FormattedMessage
                    id={
                      venue.business_type === 'appointment'
                        ? 'mvp.bookingKindAppointment'
                        : 'mvp.bookingKindTable'
                    }
                  />
                </div>
                {bookingElement}
                {drawer !== 'mybook' && myBookingsElement}
              </section>
            )}

            {/* Horeca §5.1 Live Menu & Order & Collect */}
            {isHoreca &&
              drawer !== 'order' &&
              (settings.live_menu_enabled || settings.order_collect_enabled) && (
                <section className="primo-card">
                  <div className="primo-card-ribbon">
                    <FormattedMessage
                      id={
                        settings.order_collect_enabled
                          ? 'horeca.orderCollectTitle'
                          : 'horeca.menuTitle'
                      }
                    />
                  </div>
                  {menuOrderElement}
                </section>
              )}

            {/* Horeca §5.1 Safe-home partner link (neutral external info; taxi dispatch stays coming_soon §9) */}
            {isHoreca && settings.safe_home_partner_url.trim().length > 0 && (
              <section className="primo-card">
                <div className="primo-card-ribbon">
                  <FormattedMessage id="horeca.safeHomeTitle" />
                </div>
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

            <section className="primo-card">
              <div className="primo-card-ribbon">
                <FormattedMessage id="hub.news" />
              </div>
              {posts.length === 0 ? (
                <p style={{ margin: 0 }}>
                  <FormattedMessage id="mvp.postsEmpty" />
                </p>
              ) : (
                <ul className="primo-list">
                  {posts.map((post) => (
                    <li key={post.id} className="primo-list-item primo-stack" style={{ gap: 6 }}>
                      <div className="primo-row" style={{ justifyContent: 'space-between' }}>
                        <strong>{post.title}</strong>
                        <span style={{ fontSize: 12, fontWeight: 700 }}>
                          {post.is_sample ? (
                            <FormattedMessage id="mvp.demoBadge" />
                          ) : (
                            <FormattedMessage
                              id={post.type === 'offer' ? 'mvp.postTypeOffer' : 'mvp.postTypeUpdate'}
                            />
                          )}
                        </span>
                      </div>
                      <p style={{ margin: 0 }}>{post.body}</p>
                      {post.valid_until && (
                        <span style={{ fontSize: 13 }}>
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

            <footer className="primo-toonbank">
              <span style={{ fontWeight: 700, fontSize: 14 }}>
                <FormattedMessage id="common.poweredBy" />
              </span>
              <Link to="/sectoren" className="primo-btn primo-btn-secondary">
                <FormattedMessage id="sectors.title" />
              </Link>
            </footer>

            <VenueActionDrawer
              open={drawer !== null}
              title={
                <FormattedMessage
                  id={
                    drawer === 'order'
                      ? 'horeca.orderCollectTitle'
                      : drawer === 'mybook'
                        ? 'booking.mine'
                        : drawer === 'stamps'
                          ? 'hub.stampCard'
                          : venue.business_type === 'appointment'
                            ? 'mvp.bookingKindAppointment'
                            : 'mvp.bookingKindTable'
                  }
                />
              }
              onClose={() => setDrawer(null)}
            >
              {drawer === 'book' && bookingElement}
              {drawer === 'order' && menuOrderElement}
              {drawer === 'mybook' && myBookingsElement}
              {drawer === 'stamps' && program && (
                <div className="primo-stack" data-testid="drawer-stamps-panel">
                  <div className="primo-stamps">
                    {Array.from({ length: program.stamps_required }, (_, idx) => {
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
                      values={{ count: stamps, total: program.stamps_required }}
                    />
                    {' · '}
                    <FormattedMessage
                      id="hub.stampsRemaining"
                      values={{ remaining: Math.max(0, program.stamps_required - stamps) }}
                    />
                  </p>
                  <p style={{ margin: 0, fontSize: 14 }}>{program.reward_text}</p>
                </div>
              )}
            </VenueActionDrawer>
          </>
        )}
      </main>
    </div>
  );
}
