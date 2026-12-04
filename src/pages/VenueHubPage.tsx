import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useAuth } from '@/auth/AuthProvider';
import { useLocale } from '@/i18n/LocaleProvider';
import { brusselsLocalToIso, formatBrusselsDateTime, formatBrusselsTime } from '@/lib/datetime';
import {
  formatPriceCents,
  INACTIVE_BOOKING_STATUSES,
  mapBookingErrorToI18nKey,
  type AvailableSlotRow,
  type BookingKind,
  type BookingStatus,
  type ServiceRow,
} from '@/lib/bookingCore';
import { PrimoHeader } from '@/components/PrimoHeader';

interface VenueRow {
  id: string;
  slug: string;
  name: string;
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

interface HubBookingRow {
  id: string;
  kind: BookingKind;
  start_at: string;
  end_at: string;
  party_size: number;
  service_name: string | null;
  status: BookingStatus;
}

function defaultTomorrowDate(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export function VenueHubPage() {
  const { slug = '' } = useParams();
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('invite');
  const navigate = useNavigate();
  const intl = useIntl();
  const { locale } = useLocale();
  const { user } = useAuth();

  const [venue, setVenue] = useState<VenueRow | null>(null);
  const [posts, setPosts] = useState<PostRow[]>([]);
  const [program, setProgram] = useState<LoyaltyProgramRow | null>(null);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [hasOpeningHours, setHasOpeningHours] = useState(false);
  const [availableSlots, setAvailableSlots] = useState<AvailableSlotRow[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<AvailableSlotRow | null>(null);

  const [following, setFollowing] = useState(false);
  const [stamps, setStamps] = useState(0);
  const [myBookings, setMyBookings] = useState<HubBookingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [bookingDate, setBookingDate] = useState(defaultTomorrowDate);
  const [bookingTime, setBookingTime] = useState('19:00');
  const [partySize, setPartySize] = useState(2);
  const [selectedServiceId, setSelectedServiceId] = useState<string>('');
  const [serviceName, setServiceName] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadHub = useCallback(async () => {
    if (!isSupabaseConfigured || !slug) {
      setLoading(false);
      return;
    }

    setLoading(true);
    const { data: venueData, error: venueErr } = await supabase
      .from('venues')
      .select('id, slug, name, business_type, look_slug, tagline, address, postcode, city, show_address, is_demo')
      .eq('slug', slug)
      .maybeSingle();

    if (venueErr || !venueData) {
      setVenue(null);
      setLoading(false);
      return;
    }

    const v = venueData as VenueRow;
    setVenue(v);

    const [postsRes, progRes, servicesRes, hoursRes] = await Promise.all([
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
      supabase
        .from('opening_hours')
        .select('id')
        .eq('venue_id', v.id)
        .limit(1),
    ]);

    const loadedServices = (servicesRes.data as ServiceRow[] | null) ?? [];
    setPosts((postsRes.data as PostRow[] | null) ?? []);
    setProgram((progRes.data as LoyaltyProgramRow | null) ?? null);
    setServices(loadedServices);
    setHasOpeningHours(((hoursRes.data as Array<{ id: string }> | null) ?? []).length > 0);
    setSelectedServiceId((prev) =>
      prev && loadedServices.some((s) => s.id === prev) ? prev : (loadedServices[0]?.id ?? ''),
    );

    if (user) {
      const [followRes, cardRes, bookingsRes] = await Promise.all([
        supabase
          .from('follows')
          .select('venue_id')
          .eq('venue_id', v.id)
          .eq('customer_id', user.id)
          .maybeSingle(),
        supabase
          .from('loyalty_cards')
          .select('stamps')
          .eq('venue_id', v.id)
          .eq('customer_id', user.id)
          .maybeSingle(),
        supabase
          .from('bookings')
          .select('id, kind, start_at, end_at, party_size, service_name, status')
          .eq('venue_id', v.id)
          .eq('customer_id', user.id)
          .order('start_at', { ascending: false })
          .limit(20),
      ]);

      setFollowing(Boolean(followRes.data));
      setStamps((cardRes.data as { stamps: number } | null)?.stamps ?? 0);
      setMyBookings((bookingsRes.data as HubBookingRow[] | null) ?? []);
    } else {
      setFollowing(false);
      setStamps(0);
      setMyBookings([]);
    }

    setLoading(false);
  }, [slug, user]);

  useEffect(() => {
    void loadHub();
  }, [loadHub]);

  const loadAvailableSlots = useCallback(async () => {
    if (!isSupabaseConfigured || !venue || !bookingDate || !hasOpeningHours) {
      setAvailableSlots([]);
      setSelectedSlot(null);
      return;
    }

    setSlotsLoading(true);
    const activeServiceId =
      venue.business_type === 'appointment' && selectedServiceId ? selectedServiceId : null;
    const { data, error: slotsErr } = await supabase.rpc('available_slots', {
      p_venue_id: venue.id,
      p_service_id: activeServiceId,
      p_date_from: bookingDate,
      p_date_to: bookingDate,
      p_party_size: venue.business_type === 'appointment' ? 1 : partySize,
    });
    setSlotsLoading(false);

    if (slotsErr || !Array.isArray(data)) {
      setAvailableSlots([]);
      setSelectedSlot(null);
      return;
    }

    const rows = data as AvailableSlotRow[];
    setAvailableSlots(rows);
    setSelectedSlot((prev) =>
      prev && rows.some((r) => r.slot_start === prev.slot_start) ? prev : (rows[0] ?? null),
    );
  }, [venue, bookingDate, selectedServiceId, partySize, hasOpeningHours]);

  useEffect(() => {
    void loadAvailableSlots();
  }, [loadAvailableSlots]);

  const handleToggleFollow = async () => {
    if (!venue) return;
    if (!user) {
      navigate(`/login?next=${encodeURIComponent(`/v/${venue.slug}${inviteToken ? `?invite=${inviteToken}` : ''}`)}`);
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

  const handleCreateBooking = async (e: FormEvent) => {
    e.preventDefault();
    if (!venue) return;
    if (!user) {
      navigate(`/login?next=${encodeURIComponent(`/v/${venue.slug}`)}`);
      return;
    }

    setError(null);
    setFeedback(null);
    setSubmitting(true);

    try {
      const isAppointment = venue.business_type === 'appointment';
      const kind: BookingKind = isAppointment ? 'appointment' : 'table';
      const chosenService = isAppointment
        ? services.find((s) => s.id === selectedServiceId) ?? null
        : null;

      let startIso: string;
      let endIso: string;
      if (selectedSlot) {
        startIso = selectedSlot.slot_start;
        endIso = selectedSlot.slot_end;
      } else {
        startIso = brusselsLocalToIso(bookingDate, bookingTime);
        const durationMin = chosenService?.duration_min ?? 60;
        endIso = new Date(new Date(startIso).getTime() + durationMin * 60_000).toISOString();
      }

      const { error: rpcErr } = await supabase.rpc('create_booking', {
        p_venue_id: venue.id,
        p_kind: kind,
        p_start_at: startIso,
        p_end_at: endIso,
        p_party_size: isAppointment ? 1 : partySize,
        p_service_name: chosenService ? chosenService.name : serviceName.trim() || null,
        p_notes: notes.trim() || null,
        p_service_id: chosenService?.id ?? null,
        p_staff_id: selectedSlot?.recommended_staff_id ?? null,
        p_resource_id: selectedSlot?.recommended_resource_id ?? null,
      });

      if (rpcErr) {
        setError(intl.formatMessage({ id: mapBookingErrorToI18nKey(rpcErr) }));
      } else {
        setFeedback(
          intl.formatMessage({
            id: isAppointment ? 'booking.confirmed' : 'mvp.bookingCreated',
          }),
        );
        setNotes('');
        await Promise.all([loadHub(), loadAvailableSlots()]);
      }
    } catch {
      setError(intl.formatMessage({ id: 'errors.generic' }));
    } finally {
      setSubmitting(false);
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
    await Promise.all([loadHub(), loadAvailableSlots()]);
  };

  const skin =
    venue?.look_slug === 'salon'
      ? 'salon'
      : venue?.look_slug === 'werkplaats'
        ? 'werkplaats'
        : 'bistro';
  const activeService = services.find((s) => s.id === selectedServiceId) ?? null;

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
                {venue.name}
              </div>
              {venue.is_demo && (
                <span className="primo-sticker">
                  <FormattedMessage id="mvp.demoBadge" />
                </span>
              )}
              <div className="primo-stack">
                {venue.tagline && <p style={{ margin: 0 }}>{venue.tagline}</p>}
                {venue.show_address && venue.address && (
                  <p style={{ margin: 0, fontSize: 14, color: 'var(--primo-ink-soft)' }}>
                    {venue.address}, {venue.postcode} {venue.city}
                  </p>
                )}
                <div className="primo-row">
                  <button
                    type="button"
                    className={following ? 'primo-btn primo-btn-secondary' : 'primo-btn primo-btn-primary'}
                    onClick={handleToggleFollow}
                  >
                    <FormattedMessage id={following ? 'hub.following' : 'hub.follow'} />
                  </button>
                  <Link to={`/studio/${venue.slug}`} className="primo-btn primo-btn-accent">
                    <FormattedMessage id="mvp.openStudio" />
                  </Link>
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

            {program && (
              <section className="primo-card">
                <div className="primo-card-ribbon">
                  <FormattedMessage id="hub.stampCard" />
                </div>
                <div className="primo-stack">
                  <div className="primo-stamps" aria-label={intl.formatMessage({ id: 'hub.stampCard' })}>
                    {Array.from({ length: program.stamps_required }, (_, idx) => {
                      const filled = idx < stamps;
                      return (
                        <div
                          key={idx}
                          className={filled ? 'primo-stamp-dot primo-stamp-dot--filled' : 'primo-stamp-dot'}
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

            <section className="primo-card">
              <div className="primo-card-ribbon">
                <FormattedMessage
                  id={venue.business_type === 'appointment' ? 'mvp.bookingKindAppointment' : 'mvp.bookingKindTable'}
                />
              </div>
              <form onSubmit={handleCreateBooking} className="primo-stack">
                {venue.business_type === 'appointment' ? (
                  services.length > 0 ? (
                    <label className="primo-field">
                      <FormattedMessage id="booking.chooseService" />
                      <select
                        className="primo-select"
                        data-testid="book-name"
                        value={selectedServiceId}
                        onChange={(ev) => setSelectedServiceId(ev.target.value)}
                      >
                        {services.map((svc) => (
                          <option key={svc.id} value={svc.id}>
                            {svc.name}
                          </option>
                        ))}
                      </select>
                      {activeService && (
                        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--primo-ink)' }}>
                          {intl.formatMessage(
                            { id: 'common.minutes' },
                            { count: activeService.duration_min },
                          )}{' '}
                          ·{' '}
                          {activeService.price_from
                            ? intl.formatMessage(
                                { id: 'common.priceFrom' },
                                { price: formatPriceCents(activeService.price_cents, locale) },
                              )
                            : formatPriceCents(activeService.price_cents, locale)}
                          {activeService.buffer_min > 0 && (
                            <>
                              {' · '}
                              <FormattedMessage
                                id="booking.bufferMinutes"
                                values={{ count: activeService.buffer_min }}
                              />
                            </>
                          )}
                        </span>
                      )}
                    </label>
                  ) : (
                    <label className="primo-field">
                      <FormattedMessage id="mvp.bookingService" />
                      <input
                        type="text"
                        className="primo-input"
                        data-testid="book-name"
                        value={serviceName}
                        onChange={(ev) => setServiceName(ev.target.value)}
                      />
                    </label>
                  )
                ) : (
                  <div className="primo-row">
                    <span style={{ fontWeight: 600 }}>
                      <FormattedMessage id="booking.partySize" />:{' '}
                      <FormattedMessage id="common.people" values={{ count: partySize }} />
                    </span>
                    <button
                      type="button"
                      className="primo-btn primo-btn-secondary"
                      onClick={() => setPartySize((n) => Math.max(1, n - 1))}
                    >
                      −
                    </button>
                    <button
                      type="button"
                      className="primo-btn primo-btn-secondary"
                      data-testid="book-plus"
                      onClick={() => setPartySize((n) => Math.min(20, n + 1))}
                    >
                      +
                    </button>
                  </div>
                )}

                <div className={hasOpeningHours ? 'primo-stack' : 'primo-grid-2'}>
                  <label className="primo-field">
                    <FormattedMessage id="booking.chooseDate" />
                    <input
                      type="date"
                      className="primo-input"
                      value={bookingDate}
                      onChange={(ev) => setBookingDate(ev.target.value)}
                      required
                    />
                  </label>

                  {hasOpeningHours ? (
                    <div className="primo-field">
                      <span>
                        <FormattedMessage id="booking.chooseTime" />
                      </span>
                      {slotsLoading ? (
                        <span style={{ fontSize: 14, fontWeight: 400 }}>
                          <FormattedMessage id="common.loading" />
                        </span>
                      ) : availableSlots.length === 0 ? (
                        <div className="primo-banner primo-banner--warn" role="status">
                          <FormattedMessage id="booking.noSlots" />
                        </div>
                      ) : (
                        <div className="primo-slot-grid" role="radiogroup" aria-label={intl.formatMessage({ id: 'booking.chooseTime' })}>
                          {availableSlots.slice(0, 24).map((slot) => {
                            const selected = selectedSlot?.slot_start === slot.slot_start;
                            return (
                              <button
                                key={slot.slot_start}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                className={
                                  selected
                                    ? 'primo-slot-chip primo-slot-chip--selected'
                                    : 'primo-slot-chip'
                                }
                                onClick={() => setSelectedSlot(slot)}
                              >
                                {formatBrusselsTime(slot.slot_start, locale)}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <label className="primo-field">
                      <FormattedMessage id="booking.chooseTime" />
                      <input
                        type="time"
                        className="primo-input"
                        value={bookingTime}
                        onChange={(ev) => setBookingTime(ev.target.value)}
                        required
                      />
                    </label>
                  )}
                </div>

                <label className="primo-field">
                  <FormattedMessage id="common.notes" />
                  <textarea
                    className="primo-textarea"
                    value={notes}
                    onChange={(ev) => setNotes(ev.target.value)}
                  />
                </label>

                <span style={{ fontSize: 13 }}>
                  <FormattedMessage id="mvp.timesNote" />
                </span>

                <button
                  type="submit"
                  className="primo-btn primo-btn-primary"
                  data-testid="book-submit"
                  disabled={submitting || (hasOpeningHours && !selectedSlot)}
                >
                  <FormattedMessage id="booking.confirm" />
                </button>
              </form>

              {myBookings.length > 0 && (
                <div className="primo-stack" style={{ marginTop: 18 }}>
                  <h2 className="primo-heading">
                    <FormattedMessage id="mvp.myBookingsTitle" />
                  </h2>
                  <ul className="primo-list">
                    {myBookings.map((b) => {
                      const canCancel =
                        !INACTIVE_BOOKING_STATUSES.has(b.status) && b.status !== 'done';
                      return (
                        <li
                          key={b.id}
                          className="primo-list-item primo-row"
                          style={{ justifyContent: 'space-between' }}
                        >
                          <span>
                            {formatBrusselsDateTime(b.start_at, locale)} ·{' '}
                            {b.service_name || (
                              <FormattedMessage id="common.people" values={{ count: b.party_size }} />
                            )}
                          </span>
                          <div className="primo-row">
                            <strong>
                              <FormattedMessage
                                id={`status.${b.kind}.${b.status}`}
                                defaultMessage={b.status}
                              />
                            </strong>
                            {canCancel && (
                              <button
                                type="button"
                                className="primo-btn primo-btn-secondary"
                                onClick={() => void handleCancelBooking(b.id)}
                              >
                                <FormattedMessage id="booking.cancel" />
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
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
          </>
        )}
      </main>
    </div>
  );
}
