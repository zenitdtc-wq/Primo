import { useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsDate } from '@/lib/datetime';
import { formatPrimoShortCode } from '@/qr/generate';
import type { WelcomePackCsvRow } from '@/qr/welcomePackPdf';

export interface AdminWelcomePackRow extends WelcomePackCsvRow {
  venue_id: string;
  slug: string;
  venue_created_at: string;
  reorder_requested_at: string | null;
  notes: string;
}

interface AdminWelcomePacksPanelProps {
  packs: AdminWelcomePackRow[];
  onReload: () => Promise<void>;
}

const PACK_STATUSES = ['todo', 'ordered', 'ready', 'delivered'] as const;

export function AdminWelcomePacksPanel({ packs, onReload }: AdminWelcomePacksPanelProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [methodDrafts, setMethodDrafts] = useState<Record<string, 'hand' | 'post'>>({});
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleStatusUpdate = async (
    row: AdminWelcomePackRow,
    nextStatus: (typeof PACK_STATUSES)[number],
  ) => {
    setUpdatingId(row.venue_id);
    setFeedback(null);
    setError(null);
    const method = methodDrafts[row.venue_id] ?? (row.delivery_method as 'hand' | 'post' | null) ?? 'hand';

    const { error: err } = await supabase.rpc('admin_update_welcome_pack', {
      p_venue_id: row.venue_id,
      p_status: nextStatus,
      p_delivery_method: nextStatus === 'delivered' ? method : row.delivery_method,
      p_delivered_at: nextStatus === 'delivered' ? new Date().toISOString() : null,
    });
    setUpdatingId(null);

    if (err) {
      setError(intl.formatMessage({ id: 'errors.forbidden' }));
      return;
    }

    setFeedback(intl.formatMessage({ id: 'settings.saved' }));
    await onReload();
  };

  const handleExportVenuePdf = async (row: AdminWelcomePackRow) => {
    const mod = await import('@/qr/welcomePackPdf');
    const bytes = mod.generateWelcomePackPdf({
      venueName: row.venue_name,
      primoCode: row.primo_code,
      skinSlug: row.look_slug,
      accentHex: row.accent_color,
      address: row.address,
      postcode: row.postcode,
      city: row.city,
    });
    mod.triggerFileDownload(
      bytes,
      'application/pdf',
      `welkomstpakket-${row.slug}-${row.primo_code}.pdf`,
    );
  };

  const handleExportCsv = async () => {
    const mod = await import('@/qr/welcomePackPdf');
    const csv = mod.buildWelcomePackCsv(packs);
    mod.triggerFileDownload(csv, 'text/csv;charset=utf-8', 'primo-welkomstpakketten.csv');
  };

  return (
    <section className="primo-card primo-card--calm primo-stack" data-testid="admin-welcome-packs">
      <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <h2 className="primo-heading">
          <FormattedMessage id="primoCode.adminTitle" /> ({packs.length})
        </h2>
        <button
          type="button"
          className="primo-btn primo-btn-secondary"
          data-testid="admin-export-packs-csv"
          disabled={packs.length === 0}
          onClick={() => void handleExportCsv()}
        >
          <FormattedMessage id="primoCode.exportCsv" />
        </button>
      </div>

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

      {packs.length === 0 ? (
        <p style={{ margin: 0, color: 'var(--primo-ink-soft)' }}>
          <FormattedMessage id="common.empty" />
        </p>
      ) : (
        <div className="primo-stack" style={{ gap: 12 }}>
          {packs.map((row) => {
            const method =
              methodDrafts[row.venue_id] ??
              (row.delivery_method === 'post' ? 'post' : 'hand');

            return (
              <div
                key={row.venue_id}
                className="primo-card primo-card--calm primo-stack"
                data-testid={`admin-pack-row-${row.slug}`}
                style={{ padding: 14, gap: 10 }}
              >
                <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <strong>{row.venue_name}</strong> ·{' '}
                    <code>{formatPrimoShortCode(row.primo_code)}</code>
                    <div style={{ fontSize: 13, color: 'var(--primo-ink-soft)' }}>
                      {[row.address, [row.postcode, row.city].filter(Boolean).join(' ')]
                        .filter(Boolean)
                        .join(', ')}{' '}
                      · {row.look_slug} ({row.accent_color})
                    </div>
                  </div>
                  <span className="primo-badge">
                    <FormattedMessage id={`primoCode.packStatus.${row.status}`} />
                  </span>
                </div>

                {row.delivered_at && (
                  <div style={{ fontSize: 13, color: 'var(--primo-ink-soft)' }}>
                    <FormattedMessage
                      id="primoCode.packDeliveredInfo"
                      values={{
                        date: formatBrusselsDate(row.delivered_at, locale),
                        method:
                          row.delivery_method === 'post'
                            ? intl.formatMessage({ id: 'primoCode.deliveryPost' })
                            : intl.formatMessage({ id: 'primoCode.deliveryHand' }),
                      }}
                    />
                  </div>
                )}

                <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <div className="primo-kbar" role="group">
                    {PACK_STATUSES.map((st) => (
                      <button
                        key={st}
                        type="button"
                        className="primo-kchip"
                        data-testid={`admin-pack-status-${row.slug}-${st}`}
                        aria-pressed={row.status === st}
                        disabled={updatingId === row.venue_id}
                        onClick={() => void handleStatusUpdate(row, st)}
                      >
                        <FormattedMessage id={`primoCode.packStatus.${st}`} />
                      </button>
                    ))}
                  </div>

                  <select
                    className="primo-select"
                    style={{ width: 'auto', minHeight: 38 }}
                    aria-label={intl.formatMessage({ id: 'primoCode.deliveryMethodLabel' })}
                    value={method}
                    onChange={(ev) =>
                      setMethodDrafts((prev) => ({
                        ...prev,
                        [row.venue_id]: ev.target.value as 'hand' | 'post',
                      }))
                    }
                  >
                    <option value="hand">{intl.formatMessage({ id: 'primoCode.deliveryHand' })}</option>
                    <option value="post">{intl.formatMessage({ id: 'primoCode.deliveryPost' })}</option>
                  </select>

                  <button
                    type="button"
                    className="primo-btn primo-btn-primary"
                    data-testid={`admin-pack-pdf-${row.slug}`}
                    onClick={() => void handleExportVenuePdf(row)}
                  >
                    <FormattedMessage id="primoCode.exportPrintPdf" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
