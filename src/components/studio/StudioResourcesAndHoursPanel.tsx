import { useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { brusselsLocalToIso } from '@/lib/datetime';
import { formatNumericInputError, parseStrictInt } from '@/lib/numericInput';
import type {
  ResourceKind,
  ResourceRow,
  StaffAbsenceRow,
  StaffAvailabilityRow,
  StaffMemberRow,
} from '@/lib/bookingCore';

const RESOURCE_KIND_I18N: Record<ResourceKind, string> = {
  table: 'resources.kind.table',
  chair: 'resources.kind.chair',
  cabin: 'resources.kind.cabin',
  room: 'resources.kind.room',
  lane: 'resources.kind.lane',
  vehicle: 'resources.kind.vehicle',
  equipment: 'resources.kind.equipment',
};

interface StudioResourcesAndHoursPanelProps {
  venueId: string;
  businessType: string;
  resources: ResourceRow[];
  staffList: StaffMemberRow[];
  staffAvailability: StaffAvailabilityRow[];
  staffAbsences: StaffAbsenceRow[];
  onReload: () => Promise<void>;
}

export function StudioResourcesAndHoursPanel({
  venueId,
  businessType,
  resources,
  staffList,
  staffAvailability,
  staffAbsences,
  onReload,
}: StudioResourcesAndHoursPanelProps) {
  const intl = useIntl();
  const isAppointment = businessType === 'appointment';
  const isHoreca = businessType === 'horeca';

  const [resKind, setResKind] = useState<ResourceKind>(isAppointment ? 'chair' : 'table');
  const [resName, setResName] = useState('');
  const [resCapInput, setResCapInput] = useState(isAppointment ? '1' : '4');
  const [resCapTouched, setResCapTouched] = useState(false);
  const [resCapSubmitted, setResCapSubmitted] = useState(false);

  const [selectedStaffId, setSelectedStaffId] = useState(staffList[0]?.user_id ?? '');
  const [absDate, setAbsDate] = useState('');
  const [absStart, setAbsStart] = useState('09:00');
  const [absEnd, setAbsEnd] = useState('17:00');
  const [absReason, setAbsReason] = useState('');

  const [error, setError] = useState<string | null>(null);

  const activeTablesCount = resources.filter((r) => r.kind === 'table' && r.active).length;

  const resCapCheck = parseStrictInt(resCapInput, { min: 1, max: 50 });
  const showResCapError = (resCapTouched || resCapSubmitted) && !resCapCheck.ok;
  const resCapError = showResCapError ? formatNumericInputError(intl, resCapCheck) : null;

  const handleAddResource = async (ev: FormEvent) => {
    ev.preventDefault();
    setResCapSubmitted(true);
    if (!resName.trim() || !resCapCheck.ok || resCapCheck.value === null) {
      return;
    }
    setError(null);
    const { error: err } = await supabase.rpc('save_resource', {
      p_venue_id: venueId,
      p_kind: isAppointment ? resKind : 'table',
      p_name: resName.trim(),
      p_capacity: resCapCheck.value,
      p_active: true,
    });
    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    setResName('');
    setResCapTouched(false);
    setResCapSubmitted(false);
    await onReload();
  };

  const handleDeleteResource = async (id: string) => {
    await supabase.rpc('delete_resource', { p_resource_id: id });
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
      <section className="primo-card primo-card--calm primo-stack" data-testid="studio-resources-panel">
        <h2 className="primo-heading">
          <FormattedMessage id={isAppointment ? 'studio.resources' : 'horeca.tablePlanTitle'} />
        </h2>

        {isHoreca && activeTablesCount === 0 && (
          <div className="primo-banner primo-banner--warn" role="note" data-testid="studio-resources-empty-tables">
            <FormattedMessage id="studio.noTablesWarning" />
          </div>
        )}

        <form onSubmit={handleAddResource} className="primo-stack">
          <div className="primo-grid-2">
            {isAppointment && (
              <label className="primo-field">
                <FormattedMessage id="resources.kindLabel" />
                <select
                  className="primo-select"
                  value={resKind}
                  onChange={(ev) => setResKind(ev.target.value as ResourceKind)}
                >
                  <option value="chair">
                    {intl.formatMessage({ id: 'resources.kind.chair' })}
                  </option>
                  <option value="cabin">
                    {intl.formatMessage({ id: 'resources.kind.cabin' })}
                  </option>
                  <option value="room">
                    {intl.formatMessage({ id: 'resources.kind.room' })}
                  </option>
                </select>
              </label>
            )}
            <label className="primo-field">
              <FormattedMessage id={isAppointment ? 'resources.nameLabel' : 'horeca.tableName'} />
              <input
                type="text"
                className="primo-input"
                data-testid="resource-name-input"
                value={resName}
                onChange={(ev) => setResName(ev.target.value)}
                required
              />
            </label>
            <label className="primo-field">
              <FormattedMessage id="horeca.tableCapacity" />
              <input
                type="text"
                inputMode="numeric"
                className="primo-input"
                data-testid="resource-capacity-input"
                aria-invalid={showResCapError || undefined}
                aria-describedby={showResCapError ? 'resource-capacity-error' : undefined}
                value={resCapInput}
                onChange={(ev) => setResCapInput(ev.target.value)}
                onBlur={() => setResCapTouched(true)}
              />
              {resCapError && (
                <span
                  id="resource-capacity-error"
                  className="primo-field-error"
                  role="alert"
                  data-testid="resource-capacity-error"
                >
                  {resCapError}
                </span>
              )}
            </label>
          </div>
          <div>
            <button
              type="submit"
              className="primo-btn primo-btn-primary"
              data-testid="resource-add-submit"
              disabled={!resCapCheck.ok}
            >
              <FormattedMessage id="horeca.addTable" />
            </button>
          </div>
        </form>

        <ul className="primo-list">
          {resources.map((r) => (
            <li
              key={r.id}
              className="primo-list-item primo-row"
              style={{ justifyContent: 'space-between' }}
              data-testid={`resource-row-${r.id}`}
            >
              <span>
                <strong>{r.name}</strong> ·{' '}
                <FormattedMessage id={RESOURCE_KIND_I18N[r.kind]} /> ·{' '}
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
