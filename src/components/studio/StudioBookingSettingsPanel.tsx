import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { formatNumericInputError, parseStrictInt } from '@/lib/numericInput';
import {
  BOOKING_WINDOW_CHOICES,
  BOOKING_WINDOW_SPEC_DEFAULTS,
  type BookingKindOption,
  type BookingWindowKind,
  type VenueBookingSettings,
  type VenueBookingWindowRow,
} from '@/lib/bookingCore';

interface StudioBookingSettingsPanelProps {
  venueId: string;
  businessType: string;
  settings: VenueBookingSettings;
  bookingWindows?: VenueBookingWindowRow[];
  onSaved: () => Promise<void>;
}

const WINDOW_KIND_LABEL_KEYS: Record<BookingWindowKind, string> = {
  table: 'booking.kinds.tafel',
  group: 'booking.kinds.groep',
  event: 'booking.kinds.event',
  appointment: 'booking.kinds.afspraak',
  session: 'booking.kinds.sessie',
  home: 'booking.kinds.aanhuis',
  rental: 'booking.kinds.verhuur',
  multi_day: 'booking.kinds.meerdaags',
  quote_visit: 'booking.kinds.offerte',
  model_slot: 'booking.kinds.modelplek',
};

interface KindWindowOverrideDraft {
  enabled: boolean;
  max_days_ahead: number;
  min_lead_minutes: number;
}

const EMPTY_BOOKING_WINDOWS: VenueBookingWindowRow[] = [];

export function StudioBookingSettingsPanel({
  venueId,
  businessType,
  settings,
  bookingWindows = EMPTY_BOOKING_WINDOWS,
  onSaved,
}: StudioBookingSettingsPanelProps) {
  const intl = useIntl();
  const venueDefaultWindow = useMemo(
    () => bookingWindows.find((w) => w.kind === null) ?? null,
    [bookingWindows],
  );
  const initialLeadTime = venueDefaultWindow?.min_lead_minutes ?? settings.lead_time_min;
  const [draft, setDraft] = useState<VenueBookingSettings>(() => ({
    ...settings,
    booking_window_days: venueDefaultWindow?.max_days_ahead ?? settings.booking_window_days,
    lead_time_min: initialLeadTime,
  }));
  const [leadTimeInput, setLeadTimeInput] = useState(String(initialLeadTime));
  const [leadTimeTouched, setLeadTimeTouched] = useState(false);
  const [maxPerSlotInput, setMaxPerSlotInput] = useState(
    settings.max_per_slot === null ? '' : String(settings.max_per_slot),
  );
  const [maxPerSlotTouched, setMaxPerSlotTouched] = useState(false);
  const [noShowInput, setNoShowInput] = useState(String(settings.no_show_block_threshold));
  const [noShowTouched, setNoShowTouched] = useState(false);
  const [maxPartyInput, setMaxPartyInput] = useState(String(settings.max_party_size));
  const [maxPartyTouched, setMaxPartyTouched] = useState(false);
  const [pickupLeadInput, setPickupLeadInput] = useState(String(settings.pickup_lead_time_min));
  const [pickupLeadTouched, setPickupLeadTouched] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [kindOverrides, setKindOverrides] = useState<Record<string, KindWindowOverrideDraft>>({});
  const [postcodesText, setPostcodesText] = useState(settings.home_service_postcodes.join(', '));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const nextLeadTime = venueDefaultWindow?.min_lead_minutes ?? settings.lead_time_min;
    setDraft({
      ...settings,
      booking_window_days: venueDefaultWindow?.max_days_ahead ?? settings.booking_window_days,
      lead_time_min: nextLeadTime,
    });
    setLeadTimeInput(String(nextLeadTime));
    setLeadTimeTouched(false);
    setMaxPerSlotInput(settings.max_per_slot === null ? '' : String(settings.max_per_slot));
    setMaxPerSlotTouched(false);
    setNoShowInput(String(settings.no_show_block_threshold));
    setNoShowTouched(false);
    setMaxPartyInput(String(settings.max_party_size));
    setMaxPartyTouched(false);
    setPickupLeadInput(String(settings.pickup_lead_time_min));
    setPickupLeadTouched(false);
    setSubmitAttempted(false);
    setPostcodesText(settings.home_service_postcodes.join(', '));
    const map: Record<string, KindWindowOverrideDraft> = {};
    for (const row of bookingWindows) {
      if (row.kind) {
        map[row.kind] = {
          enabled: true,
          max_days_ahead: row.max_days_ahead,
          min_lead_minutes: row.min_lead_minutes,
        };
      }
    }
    setKindOverrides(map);
  }, [settings, bookingWindows, venueDefaultWindow]);

  const isHoreca = businessType === 'horeca';
  const isAppointment = businessType === 'appointment';

  const leadTimeCheck = parseStrictInt(leadTimeInput, { min: 0, max: 10080 });
  const maxPerSlotCheck = parseStrictInt(maxPerSlotInput, { min: 1, max: 200, allowEmpty: true });
  const noShowCheck = parseStrictInt(noShowInput, { min: 0, max: 20 });
  const maxPartyCheck = parseStrictInt(maxPartyInput, { min: 1, max: 50 });
  const pickupLeadCheck = parseStrictInt(pickupLeadInput, { min: 5, max: 240 });

  const showLeadTimeError = (leadTimeTouched || submitAttempted) && !leadTimeCheck.ok;
  const showMaxPerSlotError = (maxPerSlotTouched || submitAttempted) && !maxPerSlotCheck.ok;
  const showNoShowError = (noShowTouched || submitAttempted) && !noShowCheck.ok;
  const showMaxPartyError = isHoreca && (maxPartyTouched || submitAttempted) && !maxPartyCheck.ok;
  const showPickupLeadError =
    isHoreca && (pickupLeadTouched || submitAttempted) && !pickupLeadCheck.ok;

  const leadTimeError = showLeadTimeError ? formatNumericInputError(intl, leadTimeCheck) : null;
  const maxPerSlotError = showMaxPerSlotError
    ? formatNumericInputError(intl, maxPerSlotCheck)
    : null;
  const noShowError = showNoShowError ? formatNumericInputError(intl, noShowCheck) : null;
  const maxPartyError = showMaxPartyError ? formatNumericInputError(intl, maxPartyCheck) : null;
  const pickupLeadError = showPickupLeadError
    ? formatNumericInputError(intl, pickupLeadCheck)
    : null;

  const allNumericValid =
    leadTimeCheck.ok &&
    maxPerSlotCheck.ok &&
    noShowCheck.ok &&
    (!isHoreca || (maxPartyCheck.ok && pickupLeadCheck.ok));

  const offeredWindowKinds: BookingWindowKind[] = useMemo(() => {
    const base: BookingWindowKind[] = [];
    for (const k of draft.enabled_kinds) {
      if (!base.includes(k)) base.push(k);
    }
    if (isAppointment && !base.includes('appointment')) base.push('appointment');
    if (isAppointment && postcodesText.trim().length > 0 && !base.includes('home')) {
      base.push('home');
    }
    if (isHoreca && !base.includes('table')) base.unshift('table');
    return base;
  }, [draft.enabled_kinds, isAppointment, isHoreca, postcodesText]);

  const setKindOverride = (kind: BookingWindowKind, next: KindWindowOverrideDraft | null) => {
    setKindOverrides((prev) => {
      const copy = { ...prev };
      if (!next) {
        delete copy[kind];
      } else {
        copy[kind] = next;
      }
      return copy;
    });
  };

  const toggleKind = (kind: BookingKindOption) => {
    setDraft((prev) => {
      const exists = prev.enabled_kinds.includes(kind);
      const next = exists
        ? prev.enabled_kinds.filter((k) => k !== kind)
        : [...prev.enabled_kinds, kind];
      return { ...prev, enabled_kinds: next.length > 0 ? next : [kind] };
    });
  };

  const handleSave = async (ev: FormEvent) => {
    ev.preventDefault();
    setSubmitAttempted(true);
    if (
      !allNumericValid ||
      !leadTimeCheck.ok ||
      leadTimeCheck.value === null ||
      !maxPerSlotCheck.ok ||
      !noShowCheck.ok ||
      noShowCheck.value === null ||
      (isHoreca &&
        (!maxPartyCheck.ok ||
          maxPartyCheck.value === null ||
          !pickupLeadCheck.ok ||
          pickupLeadCheck.value === null))
    ) {
      return;
    }
    setError(null);
    setFeedback(null);
    setSaving(true);

    const payload: VenueBookingSettings = {
      ...draft,
      lead_time_min: leadTimeCheck.value,
      max_per_slot: maxPerSlotCheck.value,
      no_show_block_threshold: noShowCheck.value,
      max_party_size:
        isHoreca && maxPartyCheck.ok && maxPartyCheck.value !== null
          ? maxPartyCheck.value
          : draft.max_party_size,
      pickup_lead_time_min:
        isHoreca && pickupLeadCheck.ok && pickupLeadCheck.value !== null
          ? pickupLeadCheck.value
          : draft.pickup_lead_time_min,
      deposit_enabled: false,
      home_service_postcodes: postcodesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    };

    const { error: err } = await supabase.rpc('save_venue_booking_settings', {
      p_venue_id: venueId,
      p_booking: payload,
    });

    if (err) {
      setSaving(false);
      setError(intl.formatMessage({ id: 'errors.forbidden' }));
      return;
    }

    // Persist per-kind booking window overrides (and delete cleared overrides)
    const allKindsToSync = new Set<string>([
      ...offeredWindowKinds,
      ...bookingWindows.filter((w) => w.kind !== null).map((w) => w.kind as string),
    ]);

    for (const kind of allKindsToSync) {
      const ov = kindOverrides[kind];
      const existing = bookingWindows.find((w) => w.kind === kind);
      if (ov?.enabled) {
        const { error: ovErr } = await supabase.rpc('save_venue_booking_window', {
          p_venue_id: venueId,
          p_kind: kind,
          p_max_days_ahead: ov.max_days_ahead,
          p_min_lead_minutes: Math.max(0, ov.min_lead_minutes),
        });
        if (ovErr) {
          setSaving(false);
          setError(intl.formatMessage({ id: 'errors.forbidden' }));
          return;
        }
      } else if (existing) {
        const { error: delErr } = await supabase.rpc('delete_venue_booking_window', {
          p_venue_id: venueId,
          p_kind: kind,
        });
        if (delErr) {
          setSaving(false);
          setError(intl.formatMessage({ id: 'errors.forbidden' }));
          return;
        }
      }
    }

    setSaving(false);
    setFeedback(intl.formatMessage({ id: 'settings.saved' }));
    await onSaved();
  };

  return (
    <section className="primo-card primo-card--calm primo-stack">
      <h1 className="primo-heading">
        <FormattedMessage id="booking.settings" />
      </h1>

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

      <form onSubmit={handleSave} className="primo-stack">
        {/* Shared §5.0 settings */}
        <h2 className="primo-group-heading">
          <FormattedMessage id="settings.sectionShared" />
        </h2>

        {isHoreca && (
          <div className="primo-field">
            <span>
              <FormattedMessage id="settings.enabledKinds" />
            </span>
            <div className="primo-row">
              <label className="primo-checkbox-row">
                <input
                  type="checkbox"
                  checked={draft.enabled_kinds.includes('table')}
                  onChange={() => toggleKind('table')}
                />
                <FormattedMessage id="booking.kinds.tafel" />
              </label>
              <label className="primo-checkbox-row">
                <input
                  type="checkbox"
                  checked={draft.enabled_kinds.includes('group')}
                  onChange={() => toggleKind('group')}
                />
                <FormattedMessage id="booking.kinds.groep" />
              </label>
            </div>
          </div>
        )}

        <div className="primo-grid-2">
          <div className="primo-field">
            <span>
              <FormattedMessage id="studio.bookingWindow" />
            </span>
            <div className="primo-kbar" role="group">
              {BOOKING_WINDOW_CHOICES.map((days) => (
                <button
                  key={days}
                  type="button"
                  className="primo-kchip"
                  data-testid={`settings-window-${days}`}
                  aria-pressed={draft.booking_window_days === days}
                  onClick={() => setDraft((p) => ({ ...p, booking_window_days: days }))}
                >
                  {days}
                </button>
              ))}
            </div>
          </div>

          <div className="primo-field">
            <span>
              <FormattedMessage id="settings.freeCancelHours" />
            </span>
            <div className="primo-kbar">
              {[2, 24, 48].map((hours) => (
                <button
                  key={hours}
                  type="button"
                  className="primo-kchip"
                  data-testid={`settings-cancel-hours-${hours}`}
                  aria-pressed={draft.free_cancel_hours === hours}
                  onClick={() => setDraft((p) => ({ ...p, free_cancel_hours: hours }))}
                >
                  <FormattedMessage id="settings.hoursUnit" values={{ hours }} />
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="primo-grid-2">
          <label className="primo-field">
            <FormattedMessage id="studio.leadTime" /> (min)
            <input
              type="text"
              inputMode="numeric"
              className="primo-input"
              data-testid="settings-lead-time"
              aria-invalid={showLeadTimeError || undefined}
              value={leadTimeInput}
              onChange={(ev) => setLeadTimeInput(ev.target.value)}
              onBlur={() => setLeadTimeTouched(true)}
            />
            {leadTimeError && (
              <span className="primo-field-error" role="alert" data-testid="settings-lead-time-error">
                {leadTimeError}
              </span>
            )}
            <div className="primo-kbar" style={{ marginTop: 4 }}>
              {[
                { mins: 0, labelId: 'settings.leadNone' },
                { mins: 120, labelId: 'settings.lead2h' },
                { mins: 1440, labelId: 'settings.leadTomorrow' },
              ].map((preset) => (
                <button
                  key={preset.mins}
                  type="button"
                  className="primo-kchip"
                  aria-pressed={leadTimeCheck.ok && leadTimeCheck.value === preset.mins}
                  onClick={() => {
                    setLeadTimeInput(String(preset.mins));
                    setDraft((p) => ({ ...p, lead_time_min: preset.mins }));
                  }}
                >
                  <FormattedMessage id={preset.labelId} />
                </button>
              ))}
            </div>
          </label>
          <label className="primo-field">
            <FormattedMessage id="settings.slotStep" />
            <select
              className="primo-select"
              value={draft.slot_step_min}
              onChange={(ev) => setDraft((p) => ({ ...p, slot_step_min: Number(ev.target.value) }))}
            >
              <option value={15}>15 min</option>
              <option value={30}>30 min</option>
              <option value={60}>60 min</option>
            </select>
          </label>
        </div>

        {/* §5.0 Per-kind booking window overrides */}
        <div
          className="primo-stack"
          data-testid="settings-window-overrides"
          style={{
            gap: 10,
            padding: 12,
            borderRadius: 14,
            background: 'rgba(16, 20, 42, 0.04)',
          }}
        >
          <span style={{ fontWeight: 700, fontSize: 14 }}>
            <FormattedMessage id="settings.windowPerKind" />
          </span>
          {offeredWindowKinds.map((kind) => {
            const ov = kindOverrides[kind];
            const effectiveDefaultDays = venueDefaultWindow
              ? draft.booking_window_days
              : BOOKING_WINDOW_SPEC_DEFAULTS[kind];
            return (
              <div key={kind} className="primo-stack" style={{ gap: 6 }}>
                <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                  <span style={{ fontWeight: 600, fontSize: 13 }}>
                    <FormattedMessage id={WINDOW_KIND_LABEL_KEYS[kind]} />
                    {' — '}
                    {ov?.enabled ? (
                      <FormattedMessage
                        id="settings.windowDaysValue"
                        values={{ days: ov.max_days_ahead }}
                      />
                    ) : (
                      <FormattedMessage
                        id="settings.windowDefaultLabel"
                        values={{ days: effectiveDefaultDays }}
                      />
                    )}
                  </span>
                  {ov?.enabled && (
                    <button
                      type="button"
                      className="primo-btn primo-btn-secondary"
                      data-testid={`settings-kind-reset-${kind}`}
                      style={{ padding: '4px 10px', fontSize: 12 }}
                      onClick={() => setKindOverride(kind, null)}
                    >
                      <FormattedMessage id="settings.useDefault" />
                    </button>
                  )}
                </div>
                <div className="primo-kbar" role="group">
                  {BOOKING_WINDOW_CHOICES.map((days) => (
                    <button
                      key={days}
                      type="button"
                      className="primo-kchip"
                      data-testid={`settings-kind-window-${kind}-${days}`}
                      aria-pressed={ov?.enabled === true && ov.max_days_ahead === days}
                      onClick={() =>
                        setKindOverride(kind, {
                          enabled: true,
                          max_days_ahead: days,
                          min_lead_minutes:
                            ov?.min_lead_minutes ??
                            (leadTimeCheck.ok && leadTimeCheck.value !== null
                              ? leadTimeCheck.value
                              : draft.lead_time_min),
                        })
                      }
                    >
                      {days}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <div className="primo-grid-2">
          <div className="primo-field">
            <span>
              <FormattedMessage id="settings.confirmMode" />
            </span>
            <div className="primo-kbar">
              <button
                type="button"
                className="primo-kchip"
                aria-pressed={draft.auto_confirm}
                onClick={() => setDraft((p) => ({ ...p, auto_confirm: true }))}
              >
                <FormattedMessage id="settings.autoConfirm" />
              </button>
              <button
                type="button"
                className="primo-kchip"
                aria-pressed={!draft.auto_confirm}
                onClick={() => setDraft((p) => ({ ...p, auto_confirm: false }))}
              >
                <FormattedMessage id="settings.manualConfirm" />
              </button>
            </div>
          </div>

          <label className="primo-field">
            <FormattedMessage id="settings.maxPerSlot" />
            <input
              type="text"
              inputMode="numeric"
              className="primo-input"
              data-testid="settings-max-per-slot"
              aria-invalid={showMaxPerSlotError || undefined}
              value={maxPerSlotInput}
              onChange={(ev) => setMaxPerSlotInput(ev.target.value)}
              onBlur={() => setMaxPerSlotTouched(true)}
            />
            {maxPerSlotError && (
              <span className="primo-field-error" role="alert" data-testid="settings-max-per-slot-error">
                {maxPerSlotError}
              </span>
            )}
          </label>
        </div>

        <label className="primo-field">
          <FormattedMessage id="settings.noShowThreshold" />
          <input
            type="text"
            inputMode="numeric"
            className="primo-input"
            data-testid="settings-no-show-threshold"
            aria-invalid={showNoShowError || undefined}
            value={noShowInput}
            onChange={(ev) => setNoShowInput(ev.target.value)}
            onBlur={() => setNoShowTouched(true)}
          />
          {noShowError && (
            <span
              className="primo-field-error"
              role="alert"
              data-testid="settings-no-show-threshold-error"
            >
              {noShowError}
            </span>
          )}
        </label>

        <label className="primo-checkbox-row">
          <input
            type="checkbox"
            checked={draft.waitlist_enabled}
            onChange={(ev) => setDraft((p) => ({ ...p, waitlist_enabled: ev.target.checked }))}
          />
          <FormattedMessage id="settings.waitlistToggle" />
        </label>

        <label className="primo-checkbox-row">
          <input
            type="checkbox"
            checked={draft.reminder_24h_enabled}
            onChange={(ev) => setDraft((p) => ({ ...p, reminder_24h_enabled: ev.target.checked }))}
          />
          <FormattedMessage id="settings.reminder24h" />
        </label>

        {/* Horeca §5.1 toggles */}
        {isHoreca && (
          <div className="primo-stack">
            <h2 className="primo-group-heading">
              <FormattedMessage id="settings.sectionHoreca" />
            </h2>
            <label className="primo-checkbox-row">
              <input
                type="checkbox"
                checked={draft.table_reservations_enabled}
                onChange={(ev) =>
                  setDraft((p) => ({ ...p, table_reservations_enabled: ev.target.checked }))
                }
              />
              <FormattedMessage id="settings.tableReservations" />
            </label>

            <div className="primo-grid-2">
              <label className="primo-field">
                <FormattedMessage id="settings.maxPartySize" />
                <input
                  type="text"
                  inputMode="numeric"
                  className="primo-input"
                  data-testid="settings-max-party-size"
                  aria-invalid={showMaxPartyError || undefined}
                  value={maxPartyInput}
                  onChange={(ev) => setMaxPartyInput(ev.target.value)}
                  onBlur={() => setMaxPartyTouched(true)}
                />
                {maxPartyError && (
                  <span
                    className="primo-field-error"
                    role="alert"
                    data-testid="settings-max-party-size-error"
                  >
                    {maxPartyError}
                  </span>
                )}
              </label>
              <label className="primo-field">
                <FormattedMessage id="settings.pickupLeadTime" />
                <input
                  type="text"
                  inputMode="numeric"
                  className="primo-input"
                  data-testid="settings-pickup-lead-time"
                  aria-invalid={showPickupLeadError || undefined}
                  value={pickupLeadInput}
                  onChange={(ev) => setPickupLeadInput(ev.target.value)}
                  onBlur={() => setPickupLeadTouched(true)}
                />
                {pickupLeadError && (
                  <span
                    className="primo-field-error"
                    role="alert"
                    data-testid="settings-pickup-lead-time-error"
                  >
                    {pickupLeadError}
                  </span>
                )}
              </label>
            </div>

            <label className="primo-checkbox-row">
              <input
                type="checkbox"
                checked={draft.order_collect_enabled}
                onChange={(ev) =>
                  setDraft((p) => ({ ...p, order_collect_enabled: ev.target.checked }))
                }
              />
              <FormattedMessage id="settings.orderCollect" />
            </label>

            <label className="primo-checkbox-row">
              <input
                type="checkbox"
                checked={draft.live_menu_enabled}
                onChange={(ev) => setDraft((p) => ({ ...p, live_menu_enabled: ev.target.checked }))}
              />
              <FormattedMessage id="settings.liveMenu" />
            </label>

            <label className="primo-checkbox-row">
              <input
                type="checkbox"
                checked={draft.show_allergens}
                onChange={(ev) => setDraft((p) => ({ ...p, show_allergens: ev.target.checked }))}
              />
              <FormattedMessage id="settings.showAllergens" />
            </label>

            <label className="primo-checkbox-row">
              <input type="checkbox" checked={true} disabled />
              <FormattedMessage id="settings.ageConfirm" />
            </label>

            <label className="primo-checkbox-row" style={{ opacity: 0.65 }}>
              <input type="checkbox" checked={false} disabled />
              <FormattedMessage id="horeca.depositSoon" />
            </label>

            <label className="primo-field">
              <FormattedMessage id="settings.safeHomeUrl" />
              <input
                type="text"
                className="primo-input"
                value={draft.safe_home_partner_url}
                onChange={(ev) =>
                  setDraft((p) => ({ ...p, safe_home_partner_url: ev.target.value }))
                }
                placeholder="tel:+3214000000"
              />
            </label>
          </div>
        )}

        {/* Afspraak §5.2 toggles */}
        {isAppointment && (
          <div className="primo-stack">
            <h2 className="primo-group-heading">
              <FormattedMessage id="settings.sectionAfspraak" />
            </h2>
            <label className="primo-checkbox-row">
              <input
                type="checkbox"
                checked={draft.allow_staff_choice}
                onChange={(ev) =>
                  setDraft((p) => ({ ...p, allow_staff_choice: ev.target.checked }))
                }
              />
              <FormattedMessage id="settings.allowStaffChoice" />
            </label>
            <label className="primo-checkbox-row">
              <input
                type="checkbox"
                checked={draft.series_enabled}
                onChange={(ev) => setDraft((p) => ({ ...p, series_enabled: ev.target.checked }))}
              />
              <FormattedMessage id="settings.seriesEnabled" />
            </label>
            <label className="primo-checkbox-row">
              <input
                type="checkbox"
                checked={draft.extra_fields_enabled}
                onChange={(ev) =>
                  setDraft((p) => ({ ...p, extra_fields_enabled: ev.target.checked }))
                }
              />
              <FormattedMessage id="settings.extraFieldsEnabled" />
            </label>
            <label className="primo-checkbox-row">
              <input
                type="checkbox"
                checked={draft.portfolio_enabled}
                onChange={(ev) =>
                  setDraft((p) => ({ ...p, portfolio_enabled: ev.target.checked }))
                }
              />
              <FormattedMessage id="settings.portfolioEnabled" />
            </label>
            <label className="primo-checkbox-row">
              <input
                type="checkbox"
                data-testid="settings-returning-only"
                checked={draft.returning_customers_only}
                onChange={(ev) =>
                  setDraft((p) => ({ ...p, returning_customers_only: ev.target.checked }))
                }
              />
              <FormattedMessage id="settings.returningOnly" />
            </label>
            <label className="primo-checkbox-row">
              <input
                type="checkbox"
                checked={draft.allow_duo_booking}
                onChange={(ev) =>
                  setDraft((p) => ({ ...p, allow_duo_booking: ev.target.checked }))
                }
              />
              <FormattedMessage id="settings.allowDuo" />
            </label>
            <label className="primo-checkbox-row">
              <input
                type="checkbox"
                checked={draft.allow_recurrence}
                onChange={(ev) => setDraft((p) => ({ ...p, allow_recurrence: ev.target.checked }))}
              />
              <FormattedMessage id="settings.allowRecurrence" />
            </label>
            <label className="primo-field">
              <FormattedMessage id="afspraak.homePostcodes" />
              <input
                type="text"
                className="primo-input"
                value={postcodesText}
                onChange={(ev) => setPostcodesText(ev.target.value)}
              />
            </label>
          </div>
        )}

        <button
          type="submit"
          className="primo-btn primo-btn-primary"
          data-testid="settings-save"
          disabled={saving || !allNumericValid}
        >
          <FormattedMessage id="common.save" />
        </button>
      </form>
    </section>
  );
}
