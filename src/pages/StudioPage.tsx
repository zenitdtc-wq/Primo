import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useAuth } from '@/auth/AuthProvider';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsDateTime } from '@/lib/datetime';
import {
  mapBookingErrorToI18nKey,
  type BookingKind,
  type BookingStatus,
} from '@/lib/bookingCore';
import { PrimoHeader } from '@/components/PrimoHeader';
import { MfaGate } from '@/components/MfaGate';

type StudioTab = 'bookings' | 'posts' | 'customers' | 'staff';

interface StaffRow {
  venue_id: string;
  user_id: string;
  role: 'owner' | 'staff' | 'viewer';
  display_name: string;
  active: boolean;
}

interface VenueBooking {
  id: string;
  customer_id: string | null;
  kind: BookingKind;
  start_at: string;
  party_size: number;
  service_name: string | null;
  status: BookingStatus;
  notes: string | null;
}

interface VenuePost {
  id: string;
  type: 'update' | 'offer';
  title: string;
  body: string;
  created_at: string;
}

interface CustomerRow {
  customer_id: string;
  display_name: string;
  followed_at: string;
  stamps: number;
  bookings_count: number;
}

export function StudioPage() {
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const intl = useIntl();
  const { locale } = useLocale();
  const { user, loading: authLoading } = useAuth();

  const [tab, setTab] = useState<StudioTab>('bookings');
  const [venue, setVenue] = useState<{ id: string; name: string; slug: string } | null>(null);
  const [membership, setMembership] = useState<StaffRow | null>(null);
  const [bookings, setBookings] = useState<VenueBooking[]>([]);
  const [posts, setPosts] = useState<VenuePost[]>([]);
  const [staffList, setStaffList] = useState<StaffRow[]>([]);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [postType, setPostType] = useState<'update' | 'offer'>('update');
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');

  useEffect(() => {
    if (!authLoading && !user) {
      navigate(`/login?next=${encodeURIComponent(`/studio/${slug}`)}`, { replace: true });
    }
  }, [authLoading, user, navigate, slug]);

  const loadStudio = useCallback(async () => {
    if (!isSupabaseConfigured || !user || !slug) {
      setLoading(false);
      return;
    }

    setLoading(true);
    const { data: vData } = await supabase
      .from('venues')
      .select('id, name, slug')
      .eq('slug', slug)
      .maybeSingle();

    if (!vData) {
      setVenue(null);
      setLoading(false);
      return;
    }

    setVenue(vData as { id: string; name: string; slug: string });

    const { data: myStaff } = await supabase
      .from('venue_staff')
      .select('venue_id, user_id, role, display_name, active')
      .eq('venue_id', vData.id)
      .eq('user_id', user.id)
      .maybeSingle();

    const activeMember = myStaff && (myStaff as StaffRow).active ? (myStaff as StaffRow) : null;
    setMembership(activeMember);

    if (!activeMember) {
      setLoading(false);
      return;
    }

    const [bookingsRes, postsRes, staffRes] = await Promise.all([
      supabase
        .from('bookings')
        .select('id, customer_id, kind, start_at, party_size, service_name, status, notes')
        .eq('venue_id', vData.id)
        .order('start_at', { ascending: false })
        .limit(20),
      supabase
        .from('posts')
        .select('id, type, title, body, created_at')
        .eq('venue_id', vData.id)
        .order('created_at', { ascending: false })
        .limit(20),
      supabase
        .from('venue_staff')
        .select('venue_id, user_id, role, display_name, active')
        .eq('venue_id', vData.id),
    ]);

    setBookings((bookingsRes.data as VenueBooking[] | null) ?? []);
    setPosts((postsRes.data as VenuePost[] | null) ?? []);
    setStaffList((staffRes.data as StaffRow[] | null) ?? []);
    setLoading(false);
  }, [slug, user]);

  useEffect(() => {
    void loadStudio();
  }, [loadStudio]);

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
    const { error: err } = await supabase.rpc('create_post', {
      p_venue_id: venue.id,
      p_type: postType,
      p_title: postTitle,
      p_body: postBody,
    });
    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    setPostTitle('');
    setPostBody('');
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

  return (
    <div className="primo-stage" data-skin="werkplaats">
      <PrimoHeader />
      <main className="primo-shell primo-shell--wide">
        {loading ? (
          <section className="primo-card primo-card--calm">
            <FormattedMessage id="common.loading" />
          </section>
        ) : !venue || !membership ? (
          <section className="primo-card primo-card--calm primo-stack">
            <div className="primo-banner primo-banner--err" role="alert">
              <FormattedMessage id="mvp.staffAccessDenied" />
            </div>
            <Link to={venue ? `/v/${venue.slug}` : '/'} className="primo-btn primo-btn-primary">
              <FormattedMessage id="mvp.backHome" />
            </Link>
          </section>
        ) : (
          <>
            <section className="primo-card">
              <div className="primo-card-ribbon">
                <FormattedMessage id="nav.studio" /> · {venue.name}
              </div>
              <div className="primo-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'bookings'}
                  className="primo-tab"
                  onClick={() => setTab('bookings')}
                >
                  <FormattedMessage id="studio.agenda" />
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'posts'}
                  className="primo-tab"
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

            {tab === 'bookings' && (
              <section className="primo-card primo-card--calm primo-stack">
                <h1 className="primo-heading">
                  <FormattedMessage id="studio.agenda" />
                </h1>
                {bookings.length === 0 ? (
                  <p style={{ margin: 0 }}>
                    <FormattedMessage id="mvp.bookingsEmpty" />
                  </p>
                ) : (
                  <ul className="primo-list">
                    {bookings.map((b) => (
                      <li key={b.id} className="primo-list-item primo-stack" style={{ gap: 8 }}>
                        <div className="primo-row" style={{ justifyContent: 'space-between' }}>
                          <strong>{formatBrusselsDateTime(b.start_at, locale)}</strong>
                          <span>
                            <FormattedMessage id={`status.${b.kind}.${b.status}`} defaultMessage={b.status} />
                          </span>
                        </div>
                        <div style={{ fontSize: 14 }}>
                          {b.service_name || <FormattedMessage id="common.people" values={{ count: b.party_size }} />}
                          {b.notes ? ` · ${b.notes}` : ''}
                        </div>
                        <div className="primo-row">
                          <button
                            type="button"
                            className="primo-btn primo-btn-primary"
                            onClick={() => void handleBookingStatus(b.id, 'confirmed')}
                          >
                            <FormattedMessage id="mvp.confirmBooking" />
                          </button>
                          <button
                            type="button"
                            className="primo-btn primo-btn-secondary"
                            onClick={() => void handleBookingStatus(b.id, 'done')}
                          >
                            <FormattedMessage id="mvp.doneBooking" />
                          </button>
                          <button
                            type="button"
                            className="primo-btn primo-btn-secondary"
                            onClick={() => void handleBookingStatus(b.id, 'no_show')}
                          >
                            <FormattedMessage id="studio.markNoShow" />
                          </button>
                          <button
                            type="button"
                            className="primo-btn primo-btn-danger"
                            onClick={() => void handleBookingStatus(b.id, 'cancelled')}
                          >
                            <FormattedMessage id="booking.cancel" />
                          </button>
                          {b.customer_id && (
                            <button
                              type="button"
                              className="primo-btn primo-btn-accent"
                              data-testid="member-give-stamp"
                              onClick={() => void handleGiveStamp(b.customer_id!)}
                            >
                              <FormattedMessage id="mvp.giveStamp" />
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {tab === 'posts' && (
              <section className="primo-card primo-card--calm primo-stack">
                <h1 className="primo-heading">
                  <FormattedMessage id="mvp.newPost" />
                </h1>
                <form onSubmit={handleCreatePost} className="primo-stack">
                  <label className="primo-field">
                    <FormattedMessage id="common.status" />
                    <select
                      className="primo-select"
                      value={postType}
                      onChange={(ev) => setPostType(ev.target.value as 'update' | 'offer')}
                    >
                      <option value="update">{intl.formatMessage({ id: 'mvp.postTypeUpdate' })}</option>
                      <option value="offer">{intl.formatMessage({ id: 'mvp.postTypeOffer' })}</option>
                    </select>
                  </label>
                  <label className="primo-field">
                    <FormattedMessage id="mvp.postTitle" />
                    <input
                      className="primo-input"
                      value={postTitle}
                      onChange={(ev) => setPostTitle(ev.target.value)}
                      required
                    />
                  </label>
                  <label className="primo-field">
                    <FormattedMessage id="mvp.postBody" />
                    <textarea
                      className="primo-textarea"
                      value={postBody}
                      onChange={(ev) => setPostBody(ev.target.value)}
                      required
                    />
                  </label>
                  <button type="submit" className="primo-btn primo-btn-primary">
                    <FormattedMessage id="mvp.postPublish" />
                  </button>
                </form>

                <ul className="primo-list">
                  {posts.map((p) => (
                    <li key={p.id} className="primo-list-item primo-row" style={{ justifyContent: 'space-between' }}>
                      <div>
                        <strong>{p.title}</strong>
                        <p style={{ margin: '4px 0 0', fontSize: 14 }}>{p.body}</p>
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

            {tab === 'customers' && membership.role === 'owner' && (
              <MfaGate>
                <section className="primo-card primo-card--calm primo-stack">
                  <div className="primo-row" style={{ justifyContent: 'space-between' }}>
                    <h1 className="primo-heading">
                      <FormattedMessage id="customerCard.title" />
                    </h1>
                    <div className="primo-row">
                      <button type="button" className="primo-btn primo-btn-secondary" onClick={() => void loadCustomersAal2()}>
                        <FormattedMessage id="common.seeAll" />
                      </button>
                      <button type="button" className="primo-btn primo-btn-primary" onClick={() => void handleExportCsv()}>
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
                        <li key={c.customer_id} className="primo-list-item primo-row" style={{ justifyContent: 'space-between' }}>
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
                      <li key={member.user_id} className="primo-list-item primo-row" style={{ justifyContent: 'space-between' }}>
                        <div>
                          <strong>{member.display_name || member.user_id.slice(0, 8)}</strong>
                          <div style={{ fontSize: 13 }}>
                            {member.role} ·{' '}
                            <FormattedMessage id={member.active ? 'mvp.staffActive' : 'mvp.staffInactive'} />
                          </div>
                        </div>
                        <button
                          type="button"
                          className={member.active ? 'primo-btn primo-btn-danger' : 'primo-btn primo-btn-primary'}
                          onClick={() => void handleToggleStaffActive(member)}
                        >
                          <FormattedMessage id={member.active ? 'mvp.staffDeactivate' : 'mvp.staffActivate'} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              </MfaGate>
            )}
          </>
        )}
      </main>
    </div>
  );
}
