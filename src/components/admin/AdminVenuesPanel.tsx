import { useEffect, useMemo, useRef, useState } from 'react';
import { FormattedMessage } from 'react-intl';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsDateTime } from '@/lib/datetime';
import { formatPrimoShortCode } from '@/qr/generate';

export interface AdminVenueRow {
  venue_id: string;
  venue_name: string;
  slug: string;
  sector_name_nl: string;
  sector_name_en: string;
  sector_slug: string;
  primo_code: string;
  accent_color: string;
  owner_email: string;
  created_at: string;
  status: string;
  pilot_status: 'pilot' | 'active' | 'paused' | 'demo' | string;
  plan: string;
  is_demo: boolean;
  kbo_filled?: boolean;
  kbo_status?: string;
}

function escapeShellDoubleQuoted(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').trim();
}

/**
 * Builds the exact local print-kit CLI command for Matei:
 *   python3 kit.py venue "<naam>" <CODE> "<kleur>" "<sector>"
 */
export function buildVenueKitCommand(row: {
  venue_name: string;
  primo_code: string;
  accent_color: string;
  sector_label: string;
}): string {
  const code = row.primo_code.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  const color = (row.accent_color || '#E07A5F').trim();
  const sector = row.sector_label || 'zaak';
  return `python3 kit.py venue "${escapeShellDoubleQuoted(row.venue_name)}" ${code} "${escapeShellDoubleQuoted(color)}" "${escapeShellDoubleQuoted(sector)}"`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

interface AdminVenuesPanelProps {
  venues: AdminVenueRow[];
  error?: string | null;
  onRetry?: () => void;
}

export function AdminVenuesPanel({ venues, error = null, onRetry }: AdminVenuesPanelProps) {
  const { locale } = useLocale();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const sortedVenues = useMemo(
    () =>
      [...venues].sort(
        (a, b) => Date.parse(b.created_at || '0') - Date.parse(a.created_at || '0'),
      ),
    [venues],
  );

  const handleCopy = async (key: string, value: string) => {
    const ok = await copyText(value);
    if (!ok) return;
    setCopiedKey(key);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => setCopiedKey(null), 2500);
  };

  return (
    <section className="primo-stack" data-testid="admin-venues-panel">
      <h2 className="primo-heading" style={{ fontSize: 18 }}>
        <FormattedMessage id="admin.venuesTitle" /> ({sortedVenues.length})
      </h2>

      {error ? (
        <div className="primo-banner primo-banner--err primo-stack" role="alert" data-testid="admin-venues-error">
          <div>
            <FormattedMessage id="admin.venuesLoadError" values={{ detail: error }} />
          </div>
          {onRetry && (
            <div>
              <button type="button" className="primo-btn primo-btn-secondary" onClick={onRetry}>
                <FormattedMessage id="common.retry" />
              </button>
            </div>
          )}
        </div>
      ) : sortedVenues.length === 0 ? (
        <p style={{ margin: 0, color: 'var(--primo-ink-soft)' }}>
          <FormattedMessage id="common.empty" />
        </p>
      ) : (
        <div className="primo-table-wrap">
          <table className="primo-admin-table">
            <thead>
              <tr>
                <th><FormattedMessage id="common.name" /></th>
                <th><FormattedMessage id="admin.sector" /></th>
                <th><FormattedMessage id="admin.primoCode" /></th>
                <th><FormattedMessage id="admin.ownerEmail" /></th>
                <th><FormattedMessage id="admin.createdAt" /></th>
                <th><FormattedMessage id="admin.kboFilled" /></th>
                <th><FormattedMessage id="admin.pilotStatus" /></th>
                <th><FormattedMessage id="admin.actions" /></th>
              </tr>
            </thead>
            <tbody>
              {sortedVenues.map((row) => {
                const sectorLabel =
                  locale === 'en' && row.sector_name_en
                    ? row.sector_name_en
                    : row.sector_name_nl || row.sector_slug || '—';
                const rawCode = (row.primo_code ?? '').trim().toUpperCase();
                const kitCmd = buildVenueKitCommand({
                  venue_name: row.venue_name,
                  primo_code: rawCode,
                  accent_color: row.accent_color,
                  sector_label: row.sector_name_nl || row.sector_slug || 'zaak',
                });
                const codeCopied = copiedKey === `code:${row.venue_id}`;
                const kitCopied = copiedKey === `kit:${row.venue_id}`;
                const pilotKey =
                  row.pilot_status === 'active' ||
                  row.pilot_status === 'paused' ||
                  row.pilot_status === 'demo'
                    ? `admin.pilotStatusValue.${row.pilot_status}`
                    : 'admin.pilotStatusValue.pilot';

                return (
                  <tr key={row.venue_id} data-testid={`admin-venue-row-${row.slug}`}>
                    <td>
                      <strong>{row.venue_name}</strong>
                      <div style={{ fontSize: 12, color: 'var(--primo-ink-soft)' }}>{row.slug}</div>
                    </td>
                    <td>{sectorLabel}</td>
                    <td>
                      <code>{formatPrimoShortCode(rawCode)}</code>
                    </td>
                    <td style={{ fontSize: 13 }}>{row.owner_email || '—'}</td>
                    <td style={{ fontSize: 13 }}>
                      {row.created_at ? formatBrusselsDateTime(row.created_at, locale) : '—'}
                    </td>
                    <td>
                      <span
                        className={`primo-badge${row.kbo_filled ? ' primo-badge--ok' : ''}`}
                        data-testid={`admin-venue-kbo-${row.slug}`}
                      >
                        <FormattedMessage id={row.kbo_filled ? 'admin.kboYes' : 'admin.kboNo'} />
                      </span>
                    </td>
                    <td>
                      <span className="primo-badge">
                        <FormattedMessage id={pilotKey} />
                      </span>
                    </td>
                    <td>
                      <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="primo-btn primo-btn-secondary"
                          data-testid={`admin-venue-copy-code-${row.slug}`}
                          onClick={() => void handleCopy(`code:${row.venue_id}`, rawCode)}
                        >
                          <FormattedMessage id={codeCopied ? 'admin.copied' : 'admin.copyCode'} />
                        </button>
                        <button
                          type="button"
                          className="primo-btn primo-btn-accent"
                          data-testid={`admin-venue-copy-kit-${row.slug}`}
                          onClick={() => void handleCopy(`kit:${row.venue_id}`, kitCmd)}
                        >
                          <FormattedMessage
                            id={kitCopied ? 'admin.copied' : 'admin.copyKitCommand'}
                          />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
