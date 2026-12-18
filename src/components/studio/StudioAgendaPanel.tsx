import { useMemo, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import { brusselsLocalToIso, formatBrusselsDateTime, formatBrusselsTime } from '@/lib/datetime';
import { formatNumericInputError, parseStrictInt } from '@/lib/numericInput';
import { GuestContactActions } from '@/components/guest/GuestContactActions';
import {
  mapBookingErrorToI18nKey,
  type BookingStatus,
  type BookingWaitlistRow,
  type ResourceRow,
  type ServiceRow,
  type StaffMemberRow,
  type StudioBookingMetaRow,
} from '@/lib/bookingCore';

interface StudioAgendaPanelProps {
  venueId: string;
  businessType: string;
  bookings: StudioBookingMetaRow[];
  waitlist: BookingWaitlistRow[];
  services: ServiceRow[];
  resources: ResourceRow[];
  staffList: StaffMemberRow[];
  onBookingStatus: (bookingId: string, nextStatus: BookingStatus) => Promise<void>;
  onGiveStamp: (customerId: string) => Promise<void>;
  onReload: () => Promise<void>;
}

function todayBrusselsYmd(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function addDaysYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + delta)).toISOString().slice(0, 10);
}

export function StudioAgendaPanel({
  venueId,
  businessType,
  bookings,
  waitlist,
  services,
  resources,
  staffList,
  onBookingStatus,
  onGiveStamp,
  onReload,
}: StudioAgendaPanelProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const isAppointment = businessType === 'appointment';

  const [viewMode, setViewMode] = useState<'all' | 'day' | 'week'>('all');
  const [focusDate, setFocusDate] = useState(todayBrusselsYmd);
  const [staffFilter, setStaffFilter] = useState<string>('');
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);

  // Quick-add form state
  const [qaDate, setQaDate] = useState(todayBrusselsYmd);
  const [qaTime, setQaTime] = useState('14:00');
  const [qaPartyInput, setQaPartyInput] = useState('2');
  const [qaPartyTouched, setQaPartyTouched] = useState(false);
  const [qaSubmitted, setQaSubmitted] = useState(false);
  const [qaServiceId, setQaServiceId] = useState(services[0]?.id ?? '');
  const [qaStaffId, setQaStaffId] = useState('');
  const [qaResourceId, setQaResourceId] = useState('');
  const [qaName, setQaName] = useState('');
  const [qaNotes, setQaNotes] = useState('');
  const [qaError, setQaError] = useState<string | null>(null);
  const [qaBusy, setQaBusy] = useState(false);

  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (staffFilter && b.staff_id !== staffFilter) return false;
      if (viewMode === 'all') return true;
      const localDay = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Brussels',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(b.start_at));
      if (viewMode === 'day') return localDay === focusDate;
      const endWeek = addDaysYmd(focusDate, 6);
      return localDay >= focusDate && localDay <= endWeek;
    });
  }, [bookings, staffFilter, viewMode, focusDate]);

  const waitingEntries = useMemo(
    () => waitlist.filter((w) => w.status === 'waiting' || w.status === 'offered'),
    [waitlist],
  );

  const selectedBooking =
    filteredBookings.find((b) => b.id === selectedBookingId) ?? filteredBookings[0] ?? null;

  const qaPartyCheck = parseStrictInt(qaPartyInput, { min: 1, max: 50 });
  const showQaPartyError = !isAppointment && (qaPartyTouched || qaSubmitted) && !qaPartyCheck.ok;
  const qaPartyError = showQaPartyError ? formatNumericInputError(intl, qaPartyCheck) : null;

  const handleQuickAdd = async (ev: FormEvent) => {
    ev.preventDefault();
    setQaSubmitted(true);
    if (!isAppointment && (!qaPartyCheck.ok || qaPartyCheck.value === null)) {
      return;
    }
    setQaError(null);
    setQaBusy(true);
    try {
      const startIso = brusselsLocalToIso(qaDate, qaTime);
      const { error } = await supabase.rpc('quick_add_staff_booking', {
        p_venue_id: venueId,
        p_kind: isAppointment ? 'appointment' : 'table',
        p_start_at: startIso,
        p_party_size: isAppointment
          ? 1
          : qaPartyCheck.ok && qaPartyCheck.value !== null
            ? qaPartyCheck.value
            : 2,
        p_service_id: isAppointment && qaServiceId ? qaServiceId : null,
        p_staff_id: qaStaffId || null,
        p_resource_id: qaResourceId || null,
        p_customer_name: qaName.trim(),
        p_notes: qaNotes.trim() || null,
      });
      if (error) {
        setQaError(intl.formatMessage({ id: mapBookingErrorToI18nKey(error) }));
        return;
      }
      setQaName('');
      setQaNotes('');
      setQaPartyTouched(false);
      setQaSubmitted(false);
      setShowQuickAdd(false);
      await onReload();
    } catch {
      setQaError(intl.formatMessage({ id: 'errors.generic' }));
    } finally {
      setQaBusy(false);
    }
  };

  const handleOfferWaitlist = async (waitlistId: string) => {
    await supabase.rpc('offer_waitlist_spot', { p_waitlist_id: waitlistId });
    await onReload();
  };

  const activeStaff = staffList.filter((s) => s.active && s.role !== 'viewer');
  const activeTables = resources.filter((r) => r.active && r.kind === 'table');

  return (
    <section className="primo-card primo-card--calm primo-stack">
      <div className="primo-row" style={{ justifyContent: 'space-between' }}>
        <div className="primo-row">
          <h1 className="primo-heading">
            <FormattedMessage id="studio.agenda" />
          </h1>
          <span className="primo-badge">
            <FormattedMessage id="studio.todayCount" values={{ count: filteredBookings.length }} />
          </span>
          {waitingEntries.length > 0 && (
            <span className="primo-badge primo-badge--warn">
              <FormattedMessage id="booking.waitlistTitle" />: {waitingEntries.length}
            </span>
          )}
        </div>
        <button
          type="button"
          className="primo-btn primo-btn-primary"
          onClick={() => setShowQuickAdd((v) => !v)}
        >
          + <FormattedMessage id="studio.addBooking" />
        </button>
      </div>

      {/* Day / Week / All filter + Staff filter for Afspraak */}
      <div className="primo-row" style={{ justifyContent: 'space-between' }}>
        <div className="primo-kbar" role="group">
          <button
            type="button"
            className="primo-kchip"
            aria-pressed={viewMode === 'all'}
            onClick={() => setViewMode('all')}
          >
            <FormattedMessage id="common.seeAll" />
          </button>
          <button
            type="button"
            className="primo-kchip"
            aria-pressed={viewMode === 'day'}
            onClick={() => setViewMode('day')}
          >
            <FormattedMessage id="afspraak.dayView" />
          </button>
          {isAppointment && (
            <button
              type="button"
              className="primo-kchip"
              aria-pressed={viewMode === 'week'}
              onClick={() => setViewMode('week')}
            >
              <FormattedMessage id="afspraak.weekView" />
            </button>
          )}
        </div>

        <div className="primo-row">
          {viewMode !== 'all' && (
            <input
              type="date"
              className="primo-input"
              style={{ width: 'auto', minHeight: 40 }}
              value={focusDate}
              onChange={(ev) => setFocusDate(ev.target.value)}
            />
          )}
          {isAppointment && activeStaff.length > 0 && (
            <select
              className="primo-select"
              style={{ width: 'auto', minHeight: 40 }}
              value={staffFilter}
              onChange={(ev) => setStaffFilter(ev.target.value)}
            >
              <option value="">{intl.formatMessage({ id: 'afspraak.allStaff' })}</option>
              {activeStaff.map((s) => (
                <option key={s.user_id} value={s.user_id}>
                  {s.display_name || s.user_id.slice(0, 8)}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {showQuickAdd && (
        <form onSubmit={handleQuickAdd} className="primo-list-item primo-stack">
          <strong>
            <FormattedMessage id="afspraak.quickAddTitle" />
          </strong>
          {qaError && (
            <div className="primo-banner primo-banner--err" role="alert">
              {qaError}
            </div>
          )}
          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="booking.guestName" />
              <input
                className="primo-input"
                value={qaName}
                onChange={(ev) => setQaName(ev.target.value)}
                required
              />
            </label>
            <div className="primo-row">
              <label className="primo-field" style={{ flex: 1 }}>
                <FormattedMessage id="booking.chooseDate" />
                <input
                  type="date"
                  className="primo-input"
                  value={qaDate}
                  onChange={(ev) => setQaDate(ev.target.value)}
                  required
                />
              </label>
              <label className="primo-field" style={{ flex: 1 }}>
                <FormattedMessage id="booking.chooseTime" />
                <input
                  type="time"
                  className="primo-input"
                  value={qaTime}
                  onChange={(ev) => setQaTime(ev.target.value)}
                  required
                />
              </label>
            </div>
          </div>

          {isAppointment ? (
            <div className="primo-grid-2">
              {services.length > 0 && (
                <label className="primo-field">
                  <FormattedMessage id="booking.chooseService" />
                  <select
                    className="primo-select"
                    value={qaServiceId}
                    onChange={(ev) => setQaServiceId(ev.target.value)}
                  >
                    {services.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {activeStaff.length > 0 && (
                <label className="primo-field">
                  <FormattedMessage id="booking.chooseStaff" />
                  <select
                    className="primo-select"
                    value={qaStaffId}
                    onChange={(ev) => setQaStaffId(ev.target.value)}
                  >
                    <option value="">{intl.formatMessage({ id: 'booking.firstAvailable' })}</option>
                    {activeStaff.map((s) => (
                      <option key={s.user_id} value={s.user_id}>
                        {s.display_name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          ) : (
            <div className="primo-grid-2">
              <label className="primo-field">
                <FormattedMessage id="booking.partySize" />
                <input
                  type="text"
                  inputMode="numeric"
                  className="primo-input"
                  data-testid="quick-add-party-input"
                  aria-invalid={showQaPartyError || undefined}
                  value={qaPartyInput}
                  onChange={(ev) => setQaPartyInput(ev.target.value)}
                  onBlur={() => setQaPartyTouched(true)}
                />
                {qaPartyError && (
                  <span className="primo-field-error" role="alert" data-testid="quick-add-party-error">
                    {qaPartyError}
                  </span>
                )}
              </label>
              {activeTables.length > 0 && (
                <label className="primo-field">
                  <FormattedMessage id="horeca.tablePlanTitle" />
                  <select
                    className="primo-select"
                    value={qaResourceId}
                    onChange={(ev) => setQaResourceId(ev.target.value)}
                  >
                    <option value="">{intl.formatMessage({ id: 'booking.firstAvailable' })}</option>
                    {activeTables.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.capacity}p)
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}

          <label className="primo-field">
            <FormattedMessage id="common.notes" />
            <input
              className="primo-input"
              value={qaNotes}
              onChange={(ev) => setQaNotes(ev.target.value)}
            />
          </label>
          <button
            type="submit"
            className="primo-btn primo-btn-primary"
            data-testid="quick-add-submit"
            disabled={qaBusy || (!isAppointment && !qaPartyCheck.ok)}
          >
            <FormattedMessage id="common.save" />
          </button>
        </form>
      )}

      {filteredBookings.length === 0 ? (
        <p style={{ margin: 0 }}>
          <FormattedMessage id="mvp.bookingsEmpty" />
        </p>
      ) : (
        <div className="primo-studio-panes">
          <div className="primo-studio-pane">
            <ul className="primo-list">
              {filteredBookings.map((b) => {
                const extraEntries = Object.entries(b.extra_fields ?? {}).filter(([, v]) => Boolean(v));
                const isSelected = selectedBooking?.id === b.id;
                return (
                  <li
                    key={b.id}
                    className={`primo-list-item primo-stack primo-studio-selectable${isSelected ? ' primo-studio-selectable--active' : ''}`}
                    data-testid="booking-row"
                    onClick={() => setSelectedBookingId(b.id)}
                    style={{ gap: 8 }}
                  >
                <div className="primo-row" style={{ justifyContent: 'space-between' }}>
                  <div className="primo-row" style={{ gap: 6 }}>
                    <strong>{formatBrusselsDateTime(b.start_at, locale)}</strong>
                    {b.customer_display_name && <span>· {b.customer_display_name}</span>}
                    {b.is_group_request && (
                      <span className="primo-badge primo-badge--warn">
                        <FormattedMessage id="booking.kinds.groep" />
                      </span>
                    )}
                    {b.customer_no_show_count > 0 && (
                      <span className="primo-badge primo-badge--err" data-testid="booking-noshow-badge">
                        <FormattedMessage
                          id="studio.noShowCount"
                          values={{ count: b.customer_no_show_count }}
                        />
                      </span>
                    )}
                  </div>
                  <span
                    className={
                      b.status === 'confirmed' || b.status === 'booked'
                        ? 'primo-badge primo-badge--ok'
                        : b.status === 'requested'
                          ? 'primo-badge primo-badge--warn'
                          : 'primo-badge'
                    }
                  >
                    <FormattedMessage
                      id={`status.${b.kind}.${b.status}`}
                      defaultMessage={b.status}
                    />
                  </span>
                </div>

                <div style={{ fontSize: 14 }}>
                  {b.service_name || (
                    <FormattedMessage id="common.people" values={{ count: b.party_size }} />
                  )}
                  {b.resource_name ? ` · ${b.resource_name}` : ''}
                  {b.staff_name ? ` · ${b.staff_name}` : ''}
                  {b.place_preference ? ` · ${b.place_preference}` : ''}
                  {b.series_remaining !== null && b.series_remaining !== undefined && (
                    <>
                      {' · '}
                      <FormattedMessage
                        id="booking.series"
                        values={{ count: b.series_remaining }}
                      />
                    </>
                  )}
                  {b.notes ? ` · ${b.notes}` : ''}
                </div>

                {extraEntries.length > 0 && (
                  <div className="primo-row" style={{ gap: 6 }}>
                    {extraEntries.map(([k, v]) => (
                      <span key={k} className="primo-badge">
                        {k}: {String(v)}
                      </span>
                    ))}
                  </div>
                )}

                {!b.customer_id && <GuestContactActions email={b.guest_email} phone={b.guest_phone} />}

                <div className="primo-row">
                  {b.status === 'requested' && (
                    <button
                      type="button"
                      className="primo-btn primo-btn-primary"
                      data-testid="booking-approve"
                      onClick={() => void onBookingStatus(b.id, isAppointment ? 'booked' : 'confirmed')}
                    >
                      <FormattedMessage id="booking.approve" />
                    </button>
                  )}
                  {b.kind === 'table' && b.status === 'confirmed' && (
                    <button
                      type="button"
                      className="primo-btn primo-btn-secondary"
                      onClick={() => void onBookingStatus(b.id, 'seated')}
                    >
                      <FormattedMessage id="horeca.seated" />
                    </button>
                  )}
                  {b.kind === 'appointment' && (b.status === 'booked' || b.status === 'confirmed') && (
                    <button
                      type="button"
                      className="primo-btn primo-btn-secondary"
                      onClick={() => void onBookingStatus(b.id, 'checked_in')}
                    >
                      <FormattedMessage id="studio.checkIn" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="primo-btn primo-btn-secondary"
                    onClick={() => void onBookingStatus(b.id, 'done')}
                  >
                    <FormattedMessage id="mvp.doneBooking" />
                  </button>
                  <button
                    type="button"
                    className="primo-btn primo-btn-secondary"
                    onClick={() => void onBookingStatus(b.id, 'no_show')}
                  >
                    <FormattedMessage id="studio.markNoShow" />
                  </button>
                  <button
                    type="button"
                    className="primo-btn primo-btn-danger"
                    onClick={() => void onBookingStatus(b.id, 'cancelled')}
                  >
                    <FormattedMessage id="booking.cancel" />
                  </button>
                  {b.customer_id && (
                    <button
                      type="button"
                      className="primo-btn primo-btn-accent"
                      data-testid="member-give-stamp"
                      onClick={() => void onGiveStamp(b.customer_id!)}
                    >
                      <FormattedMessage id="mvp.giveStamp" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
            </ul>
          </div>

          <aside className="primo-studio-pane primo-studio-detail-pane" data-testid="studio-detail-pane">
            {selectedBooking ? (
              <div className="primo-list-item primo-stack" style={{ gap: 8 }}>
                <div className="primo-row" style={{ justifyContent: 'space-between' }}>
                  <strong>{formatBrusselsDateTime(selectedBooking.start_at, locale)}</strong>
                  <span className="primo-badge">
                    <FormattedMessage
                      id={`status.booking.${selectedBooking.status}`}
                      defaultMessage={selectedBooking.status}
                    />
                  </span>
                </div>
                {selectedBooking.customer_display_name && (
                  <div>
                    <strong>{selectedBooking.customer_display_name}</strong>
                    {selectedBooking.customer_no_show_count > 0 && (
                      <span className="primo-badge primo-badge--warn" style={{ marginLeft: 8 }}>
                        <FormattedMessage
                          id="studio.noShowCount"
                          values={{ count: selectedBooking.customer_no_show_count }}
                        />
                      </span>
                    )}
                  </div>
                )}
                {!selectedBooking.customer_id && (
                  <GuestContactActions
                    email={selectedBooking.guest_email}
                    phone={selectedBooking.guest_phone}
                    testIdPrefix="booking-detail-guest"
                  />
                )}
                <div style={{ fontSize: 13 }}>
                  {selectedBooking.service_name || selectedBooking.kind} ·{' '}
                  <FormattedMessage
                    id="common.people"
                    values={{ count: selectedBooking.party_size }}
                  />
                </div>
                {selectedBooking.place_preference && (
                  <div style={{ fontSize: 13 }}>{selectedBooking.place_preference}</div>
                )}
                {selectedBooking.notes && (
                  <p style={{ margin: 0, fontSize: 13 }}>{selectedBooking.notes}</p>
                )}
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: 14 }}>
                <FormattedMessage id="studio.selectToInspect" />
              </p>
            )}
          </aside>
        </div>
      )}

      {waitingEntries.length > 0 && (
        <div className="primo-stack" style={{ marginTop: 8 }}>
          <hr className="primo-divider" />
          <h2 className="primo-heading" style={{ fontSize: 18 }}>
            <FormattedMessage id="booking.waitlistTitle" />
          </h2>
          <ul className="primo-list">
            {waitingEntries.map((w) => (
              <li
                key={w.id}
                className="primo-list-item primo-row"
                style={{ justifyContent: 'space-between' }}
              >
                <span>
                  <strong>{w.preferred_date}</strong>
                  {w.preferred_slot_start ? ` ${formatBrusselsTime(w.preferred_slot_start, locale)}` : ''}
                  {' · '}
                  {w.customer_name || w.customer_id.slice(0, 8)} ·{' '}
                  <FormattedMessage id="common.people" values={{ count: w.party_size }} />
                  {w.notes ? ` · ${w.notes}` : ''}
                </span>
                {w.status === 'waiting' ? (
                  <button
                    type="button"
                    className="primo-btn primo-btn-primary"
                    onClick={() => void handleOfferWaitlist(w.id)}
                  >
                    <FormattedMessage id="booking.waitlistOffer" />
                  </button>
                ) : (
                  <span className="primo-badge primo-badge--ok">
                    <FormattedMessage id="booking.waitlistOffered" />
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
