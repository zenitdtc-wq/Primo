import { useEffect, useState } from 'react';
import { FormattedMessage } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

interface NotifySettings {
  adult_only: boolean;
  adult_only_override: boolean | null;
  category_adult_only: boolean;
  weekly_digest_enabled: boolean;
}

/**
 * P10 Deel B — Studio (posts tab): "Weekoverzicht per e-mail" and "Mijn zaak is 18+" for the owner.
 * Rows with an Aan/Uit switch like the demo's Meldingen drawer. Reading is for members; changing is owner-only
 * (enforced in set_weekly_digest / set_venue_adult_only).
 */
export function StudioNotifySettings({ venueId, isOwner }: { venueId: string; isOwner: boolean }) {
  const [settings, setSettings] = useState<NotifySettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let cancelled = false;
    void supabase.rpc('get_venue_notification_settings', { p_venue_id: venueId }).then(({ data, error }) => {
      if (!cancelled && !error && data) setSettings(data as NotifySettings);
    });
    return () => {
      cancelled = true;
    };
  }, [venueId]);

  if (!settings) return null;

  const apply = async (fn: string, args: Record<string, unknown>) => {
    setBusy(true);
    setFailed(false);
    const { data, error } = await supabase.rpc(fn, { p_venue_id: venueId, ...args });
    setBusy(false);
    if (error || !data) {
      setFailed(true);
      return;
    }
    setSettings(data as NotifySettings);
  };

  return (
    <section className="primo-card primo-card--calm primo-stack primo-notify-settings" data-testid="studio-notify-settings">
      <h2 className="primo-heading" style={{ margin: 0 }}>
        <FormattedMessage id="studio.notifySettingsTitle" />
      </h2>

      <div className="primo-notify-row">
        <div className="primo-stack" style={{ gap: 2 }}>
          <strong>
            <FormattedMessage id="studio.weeklyDigestLabel" />
          </strong>
          <span className="primo-notify-hint">
            <FormattedMessage id="studio.weeklyDigestHint" />
          </span>
        </div>
        <button
          type="button"
          className={`primo-notify-switch${settings.weekly_digest_enabled ? ' is-on' : ''}`}
          aria-pressed={settings.weekly_digest_enabled}
          data-testid="studio-weekly-digest-toggle"
          disabled={!isOwner || busy}
          onClick={() => void apply('set_weekly_digest', { p_enabled: !settings.weekly_digest_enabled })}
        >
          <FormattedMessage id={settings.weekly_digest_enabled ? 'studio.toggleOn' : 'studio.toggleOff'} />
        </button>
      </div>

      <div className="primo-notify-row">
        <div className="primo-stack" style={{ gap: 2 }}>
          <strong>
            <FormattedMessage id="studio.adultLabel" />
          </strong>
          <span className="primo-notify-hint">
            <FormattedMessage id="studio.adultHint" />
          </span>
          <span className="primo-notify-hint">
            <FormattedMessage
              id="studio.adultDefault"
              values={{
                value: (
                  <FormattedMessage id={settings.category_adult_only ? 'studio.adultYes' : 'studio.adultNo'} />
                ),
              }}
            />
            {settings.adult_only_override !== null && isOwner && (
              <>
                {' · '}
                <button
                  type="button"
                  className="primo-lp-link-btn primo-notify-reset"
                  data-testid="studio-adult-reset"
                  disabled={busy}
                  onClick={() => void apply('set_venue_adult_only', { p_value: null })}
                >
                  <FormattedMessage id="studio.adultReset" />
                </button>
              </>
            )}
          </span>
        </div>
        <button
          type="button"
          className={`primo-notify-switch${settings.adult_only ? ' is-on' : ''}`}
          aria-pressed={settings.adult_only}
          data-testid="studio-adult-toggle"
          disabled={!isOwner || busy}
          onClick={() => void apply('set_venue_adult_only', { p_value: !settings.adult_only })}
        >
          <FormattedMessage id={settings.adult_only ? 'studio.toggleOn' : 'studio.toggleOff'} />
        </button>
      </div>

      {failed && (
        <p className="primo-banner primo-banner--err" role="alert" style={{ margin: 0 }}>
          <FormattedMessage id="errors.generic" />
        </p>
      )}
    </section>
  );
}
