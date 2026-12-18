import { useEffect, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsTime } from '@/lib/datetime';
import {
  isPreorderPaused,
  type VenueOrderingSettings,
} from '@/lib/orderCode';

export interface StudioOrderCodeSettingsPanelProps {
  venueId: string;
  orderingSettings: VenueOrderingSettings;
  onSaved: () => Promise<void>;
}

/**
 * Owner controls for Bestelcode & Pre-order (PRIMO_SPEC.md §5.4.1, §16.7.18, W22):
 * - Pre-order toggle (`preorder-on` / `preorder-off`)
 * - Minimum lead time, max orders per 15-min slot, code expiry
 * - Instant "Pauze" button (30 min / 60 min / rest of day / resume)
 */
export function StudioOrderCodeSettingsPanel({
  venueId,
  orderingSettings,
  onSaved,
}: StudioOrderCodeSettingsPanelProps) {
  const intl = useIntl();
  const { locale } = useLocale();

  const [preorderEnabled, setPreorderEnabled] = useState(orderingSettings.preorder_enabled);
  const [minLeadMin, setMinLeadMin] = useState(String(orderingSettings.min_lead_min));
  const [maxPerSlot, setMaxPerSlot] = useState(String(orderingSettings.max_per_slot));
  const [codeExpiryMin, setCodeExpiryMin] = useState(String(orderingSettings.code_expiry_min));
  const [pauseUntil, setPauseUntil] = useState<string | null>(orderingSettings.pause_until);
  // P14: guests (no account) pre-ordering after an e-mail code; owner can switch it off and set a max amount.
  const [guestPreorderEnabled, setGuestPreorderEnabled] = useState(orderingSettings.guest_preorder_enabled !== false);
  const [guestMaxEuro, setGuestMaxEuro] = useState(
    String(Math.round((orderingSettings.guest_preorder_max_cents ?? 5000) / 100)),
  );
  const [busy, setBusy] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPreorderEnabled(orderingSettings.preorder_enabled);
    setMinLeadMin(String(orderingSettings.min_lead_min));
    setMaxPerSlot(String(orderingSettings.max_per_slot));
    setCodeExpiryMin(String(orderingSettings.code_expiry_min));
    setPauseUntil(orderingSettings.pause_until);
    setGuestPreorderEnabled(orderingSettings.guest_preorder_enabled !== false);
    setGuestMaxEuro(String(Math.round((orderingSettings.guest_preorder_max_cents ?? 5000) / 100)));
  }, [orderingSettings]);

  const paused = isPreorderPaused({
    preorder_enabled: preorderEnabled,
    min_lead_min: Number(minLeadMin) || 15,
    max_per_slot: Number(maxPerSlot) || 8,
    pause_until: pauseUntil,
    code_expiry_min: Number(codeExpiryMin) || 15,
  });

  const persistSettings = async (nextPreorder: boolean, nextGuestEnabled: boolean = guestPreorderEnabled) => {
    setBusy(true);
    setError(null);
    setSavedMsg(null);
    const payload: VenueOrderingSettings = {
      preorder_enabled: nextPreorder,
      min_lead_min: Math.max(5, Math.min(240, Number(minLeadMin) || 15)),
      max_per_slot: Math.max(1, Math.min(100, Number(maxPerSlot) || 8)),
      pause_until: pauseUntil,
      code_expiry_min: Math.max(5, Math.min(60, Number(codeExpiryMin) || 15)),
      guest_preorder_enabled: nextGuestEnabled,
      guest_preorder_max_cents: Math.max(500, Math.min(50000, Math.round((Number(guestMaxEuro) || 50) * 100))),
    };
    const { error: err } = await supabase.rpc('save_venue_ordering_settings', {
      p_venue_id: venueId,
      p_ordering: payload,
    });
    setBusy(false);
    if (err) {
      setError(intl.formatMessage({ id: 'errors.forbidden' }));
      return;
    }
    setPreorderEnabled(nextPreorder);
    setGuestPreorderEnabled(nextGuestEnabled);
    setSavedMsg(intl.formatMessage({ id: 'settings.saved' }));
    await onSaved();
  };

  const handleSaveForm = async (ev: FormEvent) => {
    ev.preventDefault();
    await persistSettings(preorderEnabled);
  };

  const handlePause = async (mode: '30' | '60' | 'rest_of_day' | 'resume') => {
    setBusy(true);
    setError(null);
    setSavedMsg(null);
    const { data, error: err } = await supabase.rpc('pause_venue_preorders', {
      p_venue_id: venueId,
      p_mode: mode,
    });
    setBusy(false);
    if (err) {
      setError(intl.formatMessage({ id: 'errors.forbidden' }));
      return;
    }
    const nextPause = (data as { pause_until?: string | null } | null)?.pause_until ?? null;
    setPauseUntil(nextPause);
    setSavedMsg(intl.formatMessage({ id: 'settings.saved' }));
    await onSaved();
  };

  return (
    <section
      className="primo-card primo-card--calm primo-stack"
      data-testid="studio-order-code-settings"
    >
      <h2 className="primo-heading">
        <FormattedMessage id="orderCode.settingsTitle" />
      </h2>

      {savedMsg && (
        <div className="primo-banner primo-banner--ok" role="status">
          {savedMsg}
        </div>
      )}
      {error && (
        <div className="primo-banner primo-banner--err" role="alert">
          {error}
        </div>
      )}

      {/* Pre-order on / off (W22 testids: preorder-on / preorder-off) */}
      <div className="primo-stack" style={{ gap: 8 }}>
        <strong style={{ fontSize: 14 }}>
          <FormattedMessage id="orderCode.preorderToggle" />
        </strong>
        <div className="primo-row" style={{ gap: 8 }}>
          <button
            type="button"
            className={preorderEnabled ? 'primo-btn primo-btn-primary' : 'primo-btn primo-btn-secondary'}
            data-testid="preorder-on"
            aria-pressed={preorderEnabled}
            disabled={busy}
            onClick={() => void persistSettings(true)}
          >
            <FormattedMessage id="common.yes" />
          </button>
          <button
            type="button"
            className={!preorderEnabled ? 'primo-btn primo-btn-primary' : 'primo-btn primo-btn-secondary'}
            data-testid="preorder-off"
            aria-pressed={!preorderEnabled}
            disabled={busy}
            onClick={() => void persistSettings(false)}
          >
            <FormattedMessage id="common.no" />
          </button>
        </div>
      </div>

      {/* Quick Pauze controls (§5.4.1) */}
      <div className="primo-list-item primo-stack" style={{ gap: 8 }}>
        <strong style={{ fontSize: 14 }}>
          <FormattedMessage id="orderCode.pause" />
        </strong>
        {paused && pauseUntil && (
          <div className="primo-banner primo-banner--warn" role="status" data-testid="preorder-pause-banner">
            <FormattedMessage
              id="orderCode.pauseActive"
              values={{ time: formatBrusselsTime(pauseUntil, locale) }}
            />
          </div>
        )}
        <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="primo-btn primo-btn-secondary"
            data-testid="preorder-pause-30"
            disabled={busy}
            onClick={() => void handlePause('30')}
          >
            <FormattedMessage id="orderCode.pause30" />
          </button>
          <button
            type="button"
            className="primo-btn primo-btn-secondary"
            data-testid="preorder-pause-60"
            disabled={busy}
            onClick={() => void handlePause('60')}
          >
            <FormattedMessage id="orderCode.pause60" />
          </button>
          <button
            type="button"
            className="primo-btn primo-btn-secondary"
            data-testid="preorder-pause-day"
            disabled={busy}
            onClick={() => void handlePause('rest_of_day')}
          >
            <FormattedMessage id="orderCode.pauseDay" />
          </button>
          {paused && (
            <button
              type="button"
              className="primo-btn primo-btn-primary"
              data-testid="preorder-resume"
              disabled={busy}
              onClick={() => void handlePause('resume')}
            >
              <FormattedMessage id="orderCode.resume" />
            </button>
          )}
        </div>
      </div>

      {/* P14: guests without account (pre-order after an e-mail code) */}
      <div className="primo-list-item primo-stack" style={{ gap: 8 }} data-testid="guest-preorder-settings">
        <strong style={{ fontSize: 14 }}>
          <FormattedMessage id="guest.studio.preorderToggle" />
        </strong>
        <span style={{ fontSize: 13 }}>
          <FormattedMessage id="guest.studio.preorderHint" />
        </span>
        <div className="primo-row" style={{ gap: 8 }}>
          <button
            type="button"
            className={guestPreorderEnabled ? 'primo-btn primo-btn-primary' : 'primo-btn primo-btn-secondary'}
            data-testid="guest-preorder-on"
            aria-pressed={guestPreorderEnabled}
            disabled={busy}
            onClick={() => void persistSettings(preorderEnabled, true)}
          >
            <FormattedMessage id="common.yes" />
          </button>
          <button
            type="button"
            className={!guestPreorderEnabled ? 'primo-btn primo-btn-primary' : 'primo-btn primo-btn-secondary'}
            data-testid="guest-preorder-off"
            aria-pressed={!guestPreorderEnabled}
            disabled={busy}
            onClick={() => void persistSettings(preorderEnabled, false)}
          >
            <FormattedMessage id="common.no" />
          </button>
        </div>
      </div>

      {/* Numeric thresholds */}
      <form onSubmit={handleSaveForm} className="primo-stack" style={{ gap: 10 }}>
        <div className="primo-row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <label className="primo-field" style={{ flex: '1 1 160px' }}>
            <FormattedMessage id="guest.studio.maxAmount" />
            <input
              type="number"
              min={5}
              max={500}
              step={1}
              className="primo-input"
              data-testid="guest-preorder-max"
              value={guestMaxEuro}
              onChange={(ev) => setGuestMaxEuro(ev.target.value)}
            />
          </label>
          <label className="primo-field" style={{ flex: '1 1 160px' }}>
            <FormattedMessage id="orderCode.minLeadMin" />
            <input
              type="number"
              min={5}
              max={240}
              className="primo-input"
              data-testid="preorder-min-lead"
              value={minLeadMin}
              onChange={(ev) => setMinLeadMin(ev.target.value)}
            />
          </label>
          <label className="primo-field" style={{ flex: '1 1 160px' }}>
            <FormattedMessage id="orderCode.maxPerSlot" />
            <input
              type="number"
              min={1}
              max={100}
              className="primo-input"
              data-testid="preorder-max-slot"
              value={maxPerSlot}
              onChange={(ev) => setMaxPerSlot(ev.target.value)}
            />
          </label>
          <label className="primo-field" style={{ flex: '1 1 160px' }}>
            <FormattedMessage id="orderCode.codeExpiryMin" />
            <input
              type="number"
              min={5}
              max={60}
              className="primo-input"
              data-testid="preorder-code-expiry"
              value={codeExpiryMin}
              onChange={(ev) => setCodeExpiryMin(ev.target.value)}
            />
          </label>
        </div>
        <button
          type="submit"
          className="primo-btn primo-btn-primary"
          data-testid="preorder-settings-save"
          disabled={busy}
        >
          <FormattedMessage id="common.save" />
        </button>
      </form>
    </section>
  );
}
