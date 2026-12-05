import { useEffect, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import type { BookingKindOption, VenueBookingSettings } from '@/lib/bookingCore';

interface StudioBookingSettingsPanelProps {
  venueId: string;
  businessType: string;
  settings: VenueBookingSettings;
  onSaved: () => Promise<void>;
}

export function StudioBookingSettingsPanel({
  venueId,
  businessType,
  settings,
  onSaved,
}: StudioBookingSettingsPanelProps) {
  const intl = useIntl();
  const [draft, setDraft] = useState<VenueBookingSettings>(settings);
  const [postcodesText, setPostcodesText] = useState(settings.home_service_postcodes.join(', '));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(settings);
    setPostcodesText(settings.home_service_postcodes.join(', '));
  }, [settings]);

  const isHoreca = businessType === 'horeca';
  const isAppointment = businessType === 'appointment';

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
    setError(null);
    setFeedback(null);
    setSaving(true);

    const payload: VenueBookingSettings = {
      ...draft,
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
    setSaving(false);

    if (err) {
      setError(intl.formatMessage({ id: 'errors.forbidden' }));
      return;
    }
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
            <div className="primo-kbar">
              {[14, 30, 90].map((days) => (
                <button
                  key={days}
                  type="button"
                  className="primo-kchip"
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
              type="number"
              min={0}
              max={1440}
              className="primo-input"
              value={draft.lead_time_min}
              onChange={(ev) =>
                setDraft((p) => ({ ...p, lead_time_min: Math.max(0, Number(ev.target.value) || 0) }))
              }
            />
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
              type="number"
              min={1}
              max={200}
              className="primo-input"
              value={draft.max_per_slot ?? ''}
              onChange={(ev) =>
                setDraft((p) => ({
                  ...p,
                  max_per_slot: ev.target.value ? Math.max(1, Number(ev.target.value)) : null,
                }))
              }
            />
          </label>
        </div>

        <label className="primo-field">
          <FormattedMessage id="settings.noShowThreshold" />
          <input
            type="number"
            min={0}
            max={20}
            className="primo-input"
            value={draft.no_show_block_threshold}
            onChange={(ev) =>
              setDraft((p) => ({
                ...p,
                no_show_block_threshold: Math.max(0, Number(ev.target.value) || 0),
              }))
            }
          />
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
                  type="number"
                  min={1}
                  max={50}
                  className="primo-input"
                  value={draft.max_party_size}
                  onChange={(ev) =>
                    setDraft((p) => ({
                      ...p,
                      max_party_size: Math.max(1, Math.min(50, Number(ev.target.value) || 1)),
                    }))
                  }
                />
              </label>
              <label className="primo-field">
                <FormattedMessage id="settings.pickupLeadTime" />
                <input
                  type="number"
                  min={5}
                  max={240}
                  className="primo-input"
                  value={draft.pickup_lead_time_min}
                  onChange={(ev) =>
                    setDraft((p) => ({
                      ...p,
                      pickup_lead_time_min: Math.max(5, Number(ev.target.value) || 20),
                    }))
                  }
                />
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
          disabled={saving}
        >
          <FormattedMessage id="common.save" />
        </button>
      </form>
    </section>
  );
}
