import { useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsDate } from '@/lib/datetime';
import { QrCard } from '@/qr/QrCard';
import { buildVenueQrUrl, formatPrimoShortCode } from '@/qr/generate';
import type { WelcomePackSingleItem } from '@/qr/welcomePackPdf';

export interface VenueWelcomePackState {
  status: 'todo' | 'ordered' | 'ready' | 'delivered';
  delivery_method: 'hand' | 'post' | null;
  delivered_at: string | null;
  reorder_requested_at: string | null;
}

export interface VenueCheckinSettings {
  session_hours: number;
  checkin_via_code_paused: boolean;
  table_numbers_enabled: boolean;
}

interface StudioPrimoCodePanelProps {
  venueId: string;
  venueName: string;
  venueSlug: string;
  primoCode: string;
  createdAt: string;
  skinSlug: string;
  accentColor: string;
  welcomePack: VenueWelcomePackState;
  checkinSettings: VenueCheckinSettings;
  onReload: () => Promise<void>;
}

export function StudioPrimoCodePanel({
  venueId,
  venueName,
  venueSlug,
  primoCode,
  createdAt,
  skinSlug,
  accentColor,
  welcomePack,
  checkinSettings,
  onReload,
}: StudioPrimoCodePanelProps) {
  const intl = useIntl();
  const { locale } = useLocale();

  const [sessionHours, setSessionHours] = useState<number>(checkinSettings.session_hours || 3);
  const [tableNumbers, setTableNumbers] = useState<boolean>(checkinSettings.table_numbers_enabled);
  const [saving, setSaving] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const formattedCode = formatPrimoShortCode(primoCode);
  const createdDateText = createdAt ? formatBrusselsDate(createdAt, locale) : '';
  const qrUrl = buildVenueQrUrl(primoCode, 'toog');

  const handleDownloadItem = async (item: WelcomePackSingleItem | 'full_pack') => {
    const mod = await import('@/qr/welcomePackPdf');
    const spec = {
      venueName,
      primoCode,
      skinSlug,
      accentHex: accentColor,
    };
    if (item === 'full_pack') {
      const pdf = mod.generateWelcomePackPdf(spec);
      mod.triggerFileDownload(pdf, 'application/pdf', `primo-${venueSlug}-welkomstpakket.pdf`);
      return;
    }
    const pdf = mod.generateSinglePrintItemPdf(spec, item);
    mod.triggerFileDownload(pdf, 'application/pdf', `primo-${venueSlug}-${item}.pdf`);
  };

  const handleSaveCheckin = async () => {
    setSaving(true);
    setFeedback(null);
    setError(null);
    const { error: err } = await supabase.rpc('save_venue_checkin_settings', {
      p_venue_id: venueId,
      p_session_hours: sessionHours,
      p_table_numbers_enabled: tableNumbers,
    });
    setSaving(false);

    if (err) {
      setError(intl.formatMessage({ id: 'errors.forbidden' }));
      return;
    }
    setFeedback(intl.formatMessage({ id: 'settings.saved' }));
    await onReload();
  };

  const handleReorder = async () => {
    setReordering(true);
    setFeedback(null);
    setError(null);
    const { error: err } = await supabase.rpc('request_welcome_pack_reorder', {
      p_venue_id: venueId,
    });
    setReordering(false);

    if (err) {
      setError(intl.formatMessage({ id: 'errors.forbidden' }));
      return;
    }
    setFeedback(intl.formatMessage({ id: 'primoCode.reorderRequested' }));
    await onReload();
  };

  const packStatusKey = `primoCode.packStatus.${welcomePack.status}`;

  return (
    <div className="primo-stack" style={{ gap: 16 }} data-testid="studio-primo-code-panel">
      {/* Main permanent Primo-code card */}
      <section className="primo-card primo-card--calm primo-stack">
        <h1 className="primo-heading">
          <FormattedMessage id="primoCode.title" />
        </h1>
        <p style={{ margin: 0 }}>
          <FormattedMessage id="primoCode.intro" values={{ venue: venueName }} />
        </p>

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

        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <QrCard
            url={qrUrl}
            shortCode={formattedCode}
            hint={intl.formatMessage({ id: 'primoCode.forever' }, { date: createdDateText })}
            size={216}
            testId="owner-primo-code-qr"
          />
        </div>

        <p style={{ margin: 0, fontSize: 14, color: 'var(--primo-ink-soft)' }}>
          <FormattedMessage id="primoCode.created" />
        </p>

        {/* Self-print buttons (§16.7.22) */}
        <div className="primo-stack" style={{ gap: 8 }}>
          <h2 className="primo-group-heading">
            <FormattedMessage id="primoCode.printSelf" />
          </h2>
          <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="primo-btn primo-btn-primary"
              data-testid="primo-print-raamsticker"
              onClick={() => void handleDownloadItem('raamsticker')}
            >
              <FormattedMessage id="primoCode.printWindowSticker" />
            </button>
            <button
              type="button"
              className="primo-btn primo-btn-secondary"
              data-testid="primo-print-toonbankkaart"
              onClick={() => void handleDownloadItem('toonbankkaart')}
            >
              <FormattedMessage id="qr.print.downloadCounter" />
            </button>
            <button
              type="button"
              className="primo-btn primo-btn-secondary"
              data-testid="primo-print-tafelkaartjes"
              onClick={() => void handleDownloadItem('tafelkaartjes')}
            >
              <FormattedMessage id="primoCode.tableCards" />
            </button>
            <button
              type="button"
              className="primo-btn primo-btn-accent"
              data-testid="primo-print-full-pack"
              onClick={() => void handleDownloadItem('full_pack')}
            >
              <FormattedMessage id="primoCode.downloadFullPack" />
            </button>
          </div>
        </div>
      </section>

      {/* Welcome pack status (§16.7.22) */}
      <section className="primo-card primo-card--calm primo-stack" data-testid="studio-welcome-pack-status">
        <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <h2 className="primo-heading" style={{ fontSize: 18 }}>
            <FormattedMessage id="primoCode.pack" />
          </h2>
          <span className="primo-badge" data-testid="welcome-pack-status-badge">
            <FormattedMessage id={packStatusKey} />
          </span>
        </div>
        <p style={{ margin: 0, fontSize: 14 }}>
          <FormattedMessage id="primoCode.packContents" />
        </p>
        {welcomePack.delivered_at && (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--primo-ink-soft)' }}>
            <FormattedMessage
              id="primoCode.packDeliveredInfo"
              values={{
                date: formatBrusselsDate(welcomePack.delivered_at, locale),
                method:
                  welcomePack.delivery_method === 'post'
                    ? intl.formatMessage({ id: 'primoCode.deliveryPost' })
                    : intl.formatMessage({ id: 'primoCode.deliveryHand' }),
              }}
            />
          </p>
        )}
        <div>
          <button
            type="button"
            className="primo-btn primo-btn-secondary"
            data-testid="primo-pack-reorder"
            disabled={reordering}
            onClick={() => void handleReorder()}
          >
            <FormattedMessage id="primoCode.reorder" />
          </button>
        </div>
      </section>

      {/* Check-in settings (§16.7.18) */}
      <section className="primo-card primo-card--calm primo-stack">
        <h2 className="primo-heading" style={{ fontSize: 18 }}>
          <FormattedMessage id="primoCode.checkinSettingsTitle" />
        </h2>
        <div className="primo-field">
          <span>
            <FormattedMessage id="primoCode.sessionWindowLabel" />
          </span>
          <div className="primo-kbar" role="group">
            {[2, 3, 4].map((h) => (
              <button
                key={h}
                type="button"
                className="primo-kchip"
                data-testid={`checkin-hours-${h}`}
                aria-pressed={sessionHours === h}
                onClick={() => setSessionHours(h)}
              >
                <FormattedMessage id="settings.hoursUnit" values={{ hours: h }} />
              </button>
            ))}
          </div>
        </div>
        <label className="primo-checkbox-row">
          <input
            type="checkbox"
            data-testid="checkin-table-numbers"
            checked={tableNumbers}
            onChange={(ev) => setTableNumbers(ev.target.checked)}
          />
          <span>
            <FormattedMessage id="primoCode.tableNumbersToggle" />
          </span>
        </label>
        <div>
          <button
            type="button"
            className="primo-btn primo-btn-primary"
            data-testid="checkin-settings-save"
            disabled={saving}
            onClick={() => void handleSaveCheckin()}
          >
            <FormattedMessage id="common.save" />
          </button>
        </div>
      </section>

      {/* "Nu binnen" honest placeholder until Phase 08o */}
      <section className="primo-card primo-card--calm primo-stack" data-testid="studio-now-inside">
        <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 className="primo-heading" style={{ fontSize: 18 }}>
            <FormattedMessage id="primoCode.nowInsideTitle" />
          </h2>
          <span className="primo-badge">
            <FormattedMessage id="common.comingSoon" />
          </span>
        </div>
        <p style={{ margin: 0, fontSize: 14, color: 'var(--primo-ink-soft)' }}>
          <FormattedMessage id="primoCode.nowInsideComingSoon" />
        </p>
      </section>
    </div>
  );
}
