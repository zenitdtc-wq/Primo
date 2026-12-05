import { useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { brusselsLocalToIso } from '@/lib/datetime';
import type {
  ClosureRow,
  OpeningHourRow,
  ResourceKind,
  ResourceRow,
  StaffAbsenceRow,
  StaffAvailabilityRow,
  StaffMemberRow,
} from '@/lib/bookingCore';

interface StudioResourcesAndHoursPanelProps {
  venueId: string;
  businessType: string;
  resources: ResourceRow[];
  openingHours: OpeningHourRow[];
  closures: ClosureRow[];
  staffList: StaffMemberRow[];
  staffAvailability: StaffAvailabilityRow[];
  staffAbsences: StaffAbsenceRow[];
  onReload: () => Promise<void>;
}

const WEEKDAY_KEYS = [
  'days.sun',
  'days.mon',
  'days.tue',
  'days.wed',
  'days.thu',
  'days.fri',
  'days.sat',
] as const;

export function StudioResourcesAndHoursPanel({
  venueId,
  businessType,
  resources,
  openingHours,
  closures,
  staffList,
  staffAvailability,
  staffAbsences,
  onReload,
}: StudioResourcesAndHoursPanelProps) {
  const intl = useIntl();
  const isAppointment = businessType === 'appointment';

  const [resKind, setResKind] = useState<ResourceKind>(isAppointment ? 'chair' : 'table');
  const [resName, setResName] = useState('');
  const [resCap, setResCap] = useState(isAppointment ? 1 : 4);

  const [closureFrom, setClosureFrom] = useState('');
  const [closureTo, setClosureTo] = useState('');
  const [closureReason, setClosureReason] = useState('');

  const [hourWeekday, setHourWeekday] = useState(1);
  const [hourOpens, setHourOpens] = useState('10:00');
  const [hourCloses, setHourCloses] = useState('22:00');

  const [selectedStaffId, setSelectedStaffId] = useState(staffList[0]?.user_id ?? '');
  const [absDate, setAbsDate] = useState('');
  const [absStart, setAbsStart] = useState('09:00');
  const [absEnd, setAbsEnd] = useState('17:00');
  const [absReason, setAbsReason] = useState('');

  const [error, setError] = useState<string | null>(null);

  const handleAddResource = async (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);
    const { error: err } = await supabase.rpc('save_resource', {
      p_venue_id: venueId,
      p_kind: isAppointment ? resKind : 'table',
      p_name: resName,
      p_capacity: resCap,
      p_active: true,
    });
    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    setResName('');
    await onReload();
  };

  const handleDeleteResource = async (id: string) => {
    await supabase.rpc('delete_resource', { p_resource_id: id });
    await onReload();
  };

  const handleAddOpeningHour = async (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);
    const next = [
      ...openingHours.map((h) => ({ weekday: h.weekday, opens: h.opens, closes: h.closes })),
      { weekday: hourWeekday, opens: hourOpens, closes: hourCloses },
    ];
    const { error: err } = await supabase.rpc('save_opening_hours', {
      p_venue_id: venueId,
      p_hours: next,
    });
    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    await onReload();
  };

  const handleRemoveOpeningHour = async (idxToRemove: number) => {
    const next = openingHours
      .filter((_, idx) => idx !== idxToRemove)
      .map((h) => ({ weekday: h.weekday, opens: h.opens, closes: h.closes }));
    await supabase.rpc('save_opening_hours', {
      p_venue_id: venueId,
      p_hours: next,
    });
    await onReload();
  };

  const handleAddClosure = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!closureFrom) return;
    setError(null);
    const { error: err } = await supabase.rpc('save_closure', {
      p_venue_id: venueId,
      p_date_from: closureFrom,
      p_date_to: closureTo || closureFrom,
      p_reason: closureReason,
    });
    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    setClosureFrom('');
    setClosureTo('');
    setClosureReason('');
    await onReload();
  };

  const handleAddAbsence = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!selectedStaffId || !absDate) return;
    setError(null);
    const { error: err } = await supabase.rpc('save_staff_absence', {
      p_venue_id: venueId,
      p_staff_id: selectedStaffId,
      p_start_at: brusselsLocalToIso(absDate, absStart),
      p_end_at: brusselsLocalToIso(absDate, absEnd),
      p_reason: absReason,
    });
    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    setAbsDate('');
    setAbsReason('');
    await onReload();
  };

  const activeStaff = staffList.filter((s) => s.active && s.role !== 'viewer');

  return (
    <div className="primo-stack">
      {error && (
        <div className="primo-banner primo-banner--err" role="alert">
          {error}
        </div>
      )}

      {/* Tables (Horeca) or Chairs / Cabins (Afspraak) */}
      <section className="primo-card primo-card--calm primo-stack">
        <h2 className="primo-heading">
          <FormattedMessage id={isAppointment ? 'studio.resources' : 'horeca.tablePlanTitle'} />
        </h2>
        <form onSubmit={handleAddResource} className="primo-row">
          {isAppointment && (
            <select
              className="primo-select"
              style={{ width: 'auto' }}
              value={resKind}
              onChange={(ev) => setResKind(ev.target.value as ResourceKind)}
            >
              <option value="chair">chair</option>
              <option value="cabin">cabin</option>
              <option value="room">room</option>
            </select>
          )}
          <input
            className="primo-input"
            style={{ flex: 2, minWidth: 140 }}
            placeholder={intl.formatMessage({ id: 'horeca.tableName' })}
            value={resName}
            onChange={(ev) => setResName(ev.target.value)}
            required
          />
          <input
            type="number"
            min={1}
            max={50}
            className="primo-input"
            style={{ width: 90 }}
            aria-label={intl.formatMessage({ id: 'horeca.tableCapacity' })}
            value={resCap}
            onChange={(ev) => setResCap(Math.max(1, Number(ev.target.value) || 1))}
          />
          <button type="submit" className="primo-btn primo-btn-primary">
            <FormattedMessage id="horeca.addTable" />
          </button>
        </form>

        <ul className="primo-list">
          {resources.map((r) => (
            <li
              key={r.id}
              className="primo-list-item primo-row"
              style={{ justifyContent: 'space-between' }}
            >
              <span>
                <strong>{r.name}</strong> · {r.kind} ·{' '}
                <FormattedMessage id="common.people" values={{ count: r.capacity }} />
              </span>
              <button
                type="button"
                className="primo-btn primo-btn-danger"
                onClick={() => void handleDeleteResource(r.id)}
              >
                <FormattedMessage id="common.delete" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* Opening hours & Closures */}
      <section className="primo-card primo-card--calm primo-stack">
        <h2 className="primo-heading">
          <FormattedMessage id="studio.hours" /> &amp; <FormattedMessage id="studio.closures" />
        </h2>
        <form onSubmit={handleAddOpeningHour} className="primo-row">
          <select
            className="primo-select"
            style={{ width: 'auto' }}
            value={hourWeekday}
            onChange={(ev) => setHourWeekday(Number(ev.target.value))}
          >
            {WEEKDAY_KEYS.map((key, idx) => (
              <option key={key} value={idx}>
                {intl.formatMessage({ id: key })}
              </option>
            ))}
          </select>
          <input
            type="time"
            className="primo-input"
            style={{ width: 'auto' }}
            value={hourOpens}
            onChange={(ev) => setHourOpens(ev.target.value)}
          />
          <input
            type="time"
            className="primo-input"
            style={{ width: 'auto' }}
            value={hourCloses}
            onChange={(ev) => setHourCloses(ev.target.value)}
          />
          <button type="submit" className="primo-btn primo-btn-primary">
            <FormattedMessage id="common.save" />
          </button>
        </form>

        <ul className="primo-list">
          {openingHours.map((oh, idx) => (
            <li
              key={oh.id ?? `${oh.weekday}-${oh.opens}-${idx}`}
              className="primo-list-item primo-row"
              style={{ justifyContent: 'space-between' }}
            >
              <span>
                <strong>
                  <FormattedMessage id={WEEKDAY_KEYS[oh.weekday] ?? 'days.mon'} />
                </strong>{' '}
                {oh.opens.slice(0, 5)} – {oh.closes.slice(0, 5)}
              </span>
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                onClick={() => void handleRemoveOpeningHour(idx)}
              >
                <FormattedMessage id="common.delete" />
              </button>
            </li>
          ))}
        </ul>

        <hr className="primo-divider" />
        <form onSubmit={handleAddClosure} className="primo-row">
          <input
            type="date"
            className="primo-input"
            style={{ width: 'auto' }}
            value={closureFrom}
            onChange={(ev) => setClosureFrom(ev.target.value)}
            required
          />
          <input
            type="date"
            className="primo-input"
            style={{ width: 'auto' }}
            value={closureTo}
            onChange={(ev) => setClosureTo(ev.target.value)}
          />
          <input
            className="primo-input"
            style={{ flex: 1, minWidth: 140 }}
            value={closureReason}
            onChange={(ev) => setClosureReason(ev.target.value)}
            placeholder={intl.formatMessage({ id: 'studio.closures' })}
          />
          <button type="submit" className="primo-btn primo-btn-primary">
            <FormattedMessage id="afspraak.addClosure" />
          </button>
        </form>

        {closures.length > 0 && (
          <ul className="primo-list">
            {closures.map((c) => (
              <li
                key={c.id ?? c.date_from}
                className="primo-list-item primo-row"
                style={{ justifyContent: 'space-between' }}
              >
                <span>
                  {c.date_from}
                  {c.date_to !== c.date_from ? ` → ${c.date_to}` : ''}
                  {c.reason ? ` · ${c.reason}` : ''}
                </span>
                {c.id && (
                  <button
                    type="button"
                    className="primo-btn primo-btn-secondary"
                    onClick={async () => {
                      await supabase.rpc('delete_closure', { p_closure_id: c.id });
                      await onReload();
                    }}
                  >
                    <FormattedMessage id="common.delete" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Staff absences & availability summary for Afspraak */}
      {isAppointment && activeStaff.length > 0 && (
        <section className="primo-card primo-card--calm primo-stack">
          <h2 className="primo-heading">
            <FormattedMessage id="afspraak.absencesTitle" />
          </h2>
          <form onSubmit={handleAddAbsence} className="primo-row">
            <select
              className="primo-select"
              style={{ width: 'auto' }}
              value={selectedStaffId}
              onChange={(ev) => setSelectedStaffId(ev.target.value)}
            >
              {activeStaff.map((s) => (
                <option key={s.user_id} value={s.user_id}>
                  {s.display_name || s.user_id.slice(0, 8)}
                </option>
              ))}
            </select>
            <input
              type="date"
              className="primo-input"
              style={{ width: 'auto' }}
              value={absDate}
              onChange={(ev) => setAbsDate(ev.target.value)}
              required
            />
            <input
              type="time"
              className="primo-input"
              style={{ width: 'auto' }}
              value={absStart}
              onChange={(ev) => setAbsStart(ev.target.value)}
            />
            <input
              type="time"
              className="primo-input"
              style={{ width: 'auto' }}
              value={absEnd}
              onChange={(ev) => setAbsEnd(ev.target.value)}
            />
            <input
              className="primo-input"
              style={{ flex: 1, minWidth: 120 }}
              value={absReason}
              onChange={(ev) => setAbsReason(ev.target.value)}
              placeholder={intl.formatMessage({ id: 'staff.leave' })}
            />
            <button type="submit" className="primo-btn primo-btn-primary">
              <FormattedMessage id="afspraak.addAbsence" />
            </button>
          </form>

          {staffAbsences.length > 0 && (
            <ul className="primo-list">
              {staffAbsences.map((ab) => (
                <li
                  key={ab.id}
                  className="primo-list-item primo-row"
                  style={{ justifyContent: 'space-between' }}
                >
                  <span>
                    {ab.start_at.slice(0, 16).replace('T', ' ')} → {ab.end_at.slice(11, 16)}
                    {ab.reason ? ` · ${ab.reason}` : ''}
                  </span>
                  {ab.id && (
                    <button
                      type="button"
                      className="primo-btn primo-btn-secondary"
                      onClick={async () => {
                        await supabase.rpc('delete_staff_absence', { p_absence_id: ab.id });
                        await onReload();
                      }}
                    >
                      <FormattedMessage id="common.delete" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {staffAvailability.length > 0 && (
            <div style={{ fontSize: 13, color: 'var(--primo-ink-soft)' }}>
              <FormattedMessage id="afspraak.staffScheduleTitle" />: {staffAvailability.length}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
