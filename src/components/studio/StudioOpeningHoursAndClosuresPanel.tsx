import { useMemo, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useAuth } from '@/auth/AuthProvider';
import { useLocale } from '@/i18n/LocaleProvider';
import { supabase } from '@/lib/supabase';
import { formatBrusselsDate, formatBrusselsDateTime } from '@/lib/datetime';
import {
  buildClosurePresets,
  formatCompactHour,
  getBrusselsNowParts,
} from '@/lib/openingHoursStatus';
import { MfaGate } from '@/components/MfaGate';
import type { ClosureKind, ClosureRow, OpeningHourRow } from '@/lib/bookingCore';

interface ConflictBookingItem {
  id: string;
  start_at: string;
  end_at: string;
  customer_name: string;
  party_size: number;
  service_name: string | null;
  kind: string;
  status: string;
}

interface ConflictOrderItem {
  id: string;
  order_code: string;
  fulfilment: string;
  slot_start: string | null;
  delivery_date: string | null;
  customer_name: string;
  status: string;
}

interface ClosureConflictsResult {
  bookings: ConflictBookingItem[];
  orders: ConflictOrderItem[];
  total_conflicts: number;
}

export interface StudioOpeningHoursAndClosuresPanelProps {
  venueId: string;
  isOwner: boolean;
  openingHours: OpeningHourRow[];
  closures: ClosureRow[];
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

const WEEKDAY_DISPLAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export function StudioOpeningHoursAndClosuresPanel({
  venueId,
  isOwner,
  openingHours,
  closures,
  onReload,
}: StudioOpeningHoursAndClosuresPanelProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const { aal } = useAuth();

  // Opening hours state
  const [hourWeekday, setHourWeekday] = useState(1);
  const [hourOpens, setHourOpens] = useState('10:00');
  const [hourCloses, setHourCloses] = useState('22:00');
  const [savingHours, setSavingHours] = useState(false);

  // Vacation / closures / custom hours state
  const [closureKind, setClosureKind] = useState<ClosureKind>('closed');
  const [closureFrom, setClosureFrom] = useState('');
  const [closureTo, setClosureTo] = useState('');
  const [closureReason, setClosureReason] = useState('');
  const [repeatYearly, setRepeatYearly] = useState(false);
  const [customOpens, setCustomOpens] = useState('10:00');
  const [customCloses, setCustomCloses] = useState('16:00');

  // Owner-only conflict inspection (requires aal2; read-only, never auto-cancels or emails)
  const [checkingConflicts, setCheckingConflicts] = useState(false);
  const [savingClosure, setSavingClosure] = useState(false);
  const [pendingConflicts, setPendingConflicts] = useState<ClosureConflictsResult | null>(null);
  const [needMfaCheck, setNeedMfaCheck] = useState(false);
  const [showMfaGate, setShowMfaGate] = useState(false);
  const [copiedNote, setCopiedNote] = useState(false);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const todayYmd = useMemo(() => getBrusselsNowParts(new Date()).ymd, []);
  const presets = useMemo(() => buildClosurePresets(todayYmd, locale), [todayYmd, locale]);

  const sortedHours = useMemo(() => {
    const orderIdx = (wd: number) => {
      const i = WEEKDAY_DISPLAY_ORDER.indexOf(wd as (typeof WEEKDAY_DISPLAY_ORDER)[number]);
      return i === -1 ? 7 : i;
    };
    return openingHours
      .map((row, originalIndex) => ({ row, originalIndex }))
      .sort(
        (a, b) =>
          orderIdx(a.row.weekday) - orderIdx(b.row.weekday) ||
          a.row.opens.localeCompare(b.row.opens),
      );
  }, [openingHours]);

  const handleAddOpeningHour = async (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);
    setFeedback(null);

    if (!hourOpens || !hourCloses || hourOpens.slice(0, 5) === hourCloses.slice(0, 5)) {
      setError(intl.formatMessage({ id: 'studio.hoursInvalidSameTime' }));
      return;
    }

    setSavingHours(true);
    const next = [
      ...openingHours.map((h) => ({ weekday: h.weekday, opens: h.opens, closes: h.closes })),
      { weekday: hourWeekday, opens: hourOpens, closes: hourCloses },
    ];
    const { error: err } = await supabase.rpc('save_opening_hours', {
      p_venue_id: venueId,
      p_hours: next,
    });
    setSavingHours(false);
    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    setFeedback(intl.formatMessage({ id: 'common.saved' }));
    await onReload();
  };

  const handleRemoveOpeningHour = async (originalIndex: number) => {
    setError(null);
    setFeedback(null);
    const next = openingHours
      .filter((_, idx) => idx !== originalIndex)
      .map((h) => ({ weekday: h.weekday, opens: h.opens, closes: h.closes }));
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

  const applyPreset = (presetId: string) => {
    const preset = presets.find((p) => p.id === presetId);
    if (!preset) return;
    setClosureKind('closed');
    setClosureFrom(preset.dateFrom);
    setClosureTo(preset.dateTo);
    setClosureReason(preset.reason);
    setRepeatYearly(preset.repeatYearly);
    setPendingConflicts(null);
    setNeedMfaCheck(false);
    setError(null);
    setFeedback(null);
  };

  const performSaveClosure = async () => {
    if (!closureFrom) return;
    const effectiveTo = closureKind === 'custom_hours' ? closureFrom : closureTo || closureFrom;

    setSavingClosure(true);
    setError(null);
    const { error: err } = await supabase.rpc('save_closure', {
      p_venue_id: venueId,
      p_date_from: closureFrom,
      p_date_to: effectiveTo,
      p_reason: closureReason.trim(),
      p_repeat_yearly: repeatYearly,
      p_kind: closureKind,
      p_opens: closureKind === 'custom_hours' ? customOpens : null,
      p_closes: closureKind === 'custom_hours' ? customCloses : null,
    });
    setSavingClosure(false);

    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }

    setClosureFrom('');
    setClosureTo('');
    setClosureReason('');
    setRepeatYearly(false);
    setPendingConflicts(null);
    setNeedMfaCheck(false);
    setShowMfaGate(false);
    setFeedback(intl.formatMessage({ id: 'studio.closureSaved' }));
    await onReload();
  };

  const runConflictCheck = async () => {
    if (!closureFrom) return;
    const effectiveTo = closureKind === 'custom_hours' ? closureFrom : closureTo || closureFrom;
    setCheckingConflicts(true);
    setError(null);
    const { data, error: rpcErr } = await supabase.rpc('check_closure_conflicts', {
      p_venue_id: venueId,
      p_date_from: closureFrom,
      p_date_to: effectiveTo,
      p_kind: closureKind,
      p_opens: closureKind === 'custom_hours' ? customOpens : null,
      p_closes: closureKind === 'custom_hours' ? customCloses : null,
    });
    setCheckingConflicts(false);

    if (rpcErr) {
      const msg = rpcErr.message || '';
      if (msg.includes('2FA') || msg.includes('aal2')) {
        setNeedMfaCheck(true);
        return;
      }
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }

    const parsed = data as ClosureConflictsResult | null;
    if (parsed && parsed.total_conflicts > 0) {
      setPendingConflicts(parsed);
      setNeedMfaCheck(false);
      return;
    }

    await performSaveClosure();
  };

  const handleClosureSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);
    setFeedback(null);
    setCopiedNote(false);

    if (!closureFrom) return;
    const effectiveTo = closureKind === 'custom_hours' ? closureFrom : closureTo || closureFrom;
    if (effectiveTo < closureFrom) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    if (closureKind === 'custom_hours') {
      if (!customOpens || !customCloses || customOpens.slice(0, 5) === customCloses.slice(0, 5)) {
        setError(intl.formatMessage({ id: 'studio.hoursInvalidSameTime' }));
        return;
      }
    }

    if (isOwner && aal === 'aal2') {
      await runConflictCheck();
      return;
    }

    if (isOwner && aal !== 'aal2') {
      setNeedMfaCheck(true);
      return;
    }

    await performSaveClosure();
  };

  const formatYmdNice = (ymd: string) => {
    const dt = new Date(`${ymd}T12:00:00Z`);
    return Number.isNaN(dt.getTime()) ? ymd : formatBrusselsDate(dt, locale);
  };

  const handleCopyOwnerNote = async () => {
    if (!closureFrom) return;
    const effectiveTo = closureKind === 'custom_hours' ? closureFrom : closureTo || closureFrom;
    const template = intl.formatMessage(
      { id: 'studio.conflictsMessageTemplate' },
      {
        from: formatYmdNice(closureFrom),
        to: formatYmdNice(effectiveTo),
        reason: closureReason.trim() || intl.formatMessage({ id: 'studio.presetOneWeek' }),
      },
    );
    try {
      await navigator.clipboard.writeText(template);
      setCopiedNote(true);
    } catch {
      setCopiedNote(false);
    }
  };

  return (
    <div className="primo-stack" style={{ gap: 16 }}>
      {/* Block 1: Regular weekly opening hours */}
      <section
        className="primo-card primo-stack"
        id="studio-opening-hours"
        data-testid="studio-opening-hours-panel"
      >
        <div className="primo-card-ribbon">
          <FormattedMessage id="studio.hours" />
        </div>

        {feedback && (
          <div className="primo-banner primo-banner--ok" role="status" data-testid="studio-hours-saved">
            {feedback}
          </div>
        )}
        {error && (
          <div className="primo-banner primo-banner--err" role="alert">
            {error}
          </div>
        )}

        <form onSubmit={(ev) => void handleAddOpeningHour(ev)} className="primo-row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <select
            className="primo-select"
            style={{ width: 'auto' }}
            aria-label={intl.formatMessage({ id: 'studio.hours' })}
            data-testid="hours-weekday-select"
            value={hourWeekday}
            onChange={(ev) => setHourWeekday(Number(ev.target.value))}
          >
            {WEEKDAY_DISPLAY_ORDER.map((wd) => (
              <option key={wd} value={wd}>
                {intl.formatMessage({ id: WEEKDAY_KEYS[wd] })}
              </option>
            ))}
          </select>
          <input
            type="time"
            className="primo-input"
            style={{ width: 'auto' }}
            data-testid="hours-opens-input"
            value={hourOpens}
            onChange={(ev) => setHourOpens(ev.target.value)}
            required
          />
          <input
            type="time"
            className="primo-input"
            style={{ width: 'auto' }}
            data-testid="hours-closes-input"
            value={hourCloses}
            onChange={(ev) => setHourCloses(ev.target.value)}
            required
          />
          <button
            type="submit"
            className="primo-btn primo-btn-primary"
            data-testid="hours-add-submit"
            disabled={savingHours}
          >
            <FormattedMessage id={savingHours ? 'common.loading' : 'common.save'} />
          </button>
        </form>

        {hourCloses < hourOpens && (
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--p-muted)' }}>
            <FormattedMessage id="studio.hoursAfterMidnightHint" />
          </p>
        )}

        {sortedHours.length === 0 ? (
          <div className="primo-banner" role="note" data-testid="studio-hours-empty">
            <FormattedMessage id="studio.hoursEmpty" />
          </div>
        ) : (
          <ul className="primo-list">
            {sortedHours.map(({ row: oh, originalIndex }) => (
              <li
                key={oh.id ?? `${oh.weekday}-${oh.opens}-${originalIndex}`}
                className="primo-list-item primo-row"
                style={{ justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span>
                  <strong style={{ textTransform: 'capitalize' }}>
                    <FormattedMessage id={WEEKDAY_KEYS[oh.weekday] ?? 'days.mon'} />
                  </strong>{' '}
                  {formatCompactHour(oh.opens, locale)} – {formatCompactHour(oh.closes, locale)}
                </span>
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  onClick={() => void handleRemoveOpeningHour(originalIndex)}
                >
                  <FormattedMessage id="common.delete" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Block 2: Vacation, closures & exceptional hours */}
      <section className="primo-card primo-stack" data-testid="studio-vacation-panel">
        <div className="primo-card-ribbon">
          <FormattedMessage id="studio.vacationTitle" />
        </div>

        {/* Mode selector: Closed / Vacation vs Exceptional hours */}
        <div className="primo-kbar" role="group" aria-label={intl.formatMessage({ id: 'studio.vacationTitle' })}>
          <button
            type="button"
            className="primo-kchip"
            data-testid="closure-mode-closed"
            aria-pressed={closureKind === 'closed'}
            onClick={() => {
              setClosureKind('closed');
              setPendingConflicts(null);
              setNeedMfaCheck(false);
            }}
          >
            <FormattedMessage id="studio.vacationModeClosed" />
          </button>
          <button
            type="button"
            className="primo-kchip"
            data-testid="closure-mode-custom-hours"
            aria-pressed={closureKind === 'custom_hours'}
            onClick={() => {
              setClosureKind('custom_hours');
              setPendingConflicts(null);
              setNeedMfaCheck(false);
            }}
          >
            <FormattedMessage id="studio.vacationModeCustomHours" />
          </button>
        </div>

        {/* Editable quick presets for vacation periods */}
        {closureKind === 'closed' && (
          <div className="primo-stack" style={{ gap: 6 }}>
            <span className="primo-label" style={{ fontSize: 13 }}>
              <FormattedMessage id="studio.vacationPresetsLabel" />
            </span>
            <div className="primo-kbar" role="group">
              {presets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="primo-kchip"
                  data-testid={`closure-preset-${preset.id}`}
                  onClick={() => applyPreset(preset.id)}
                >
                  <FormattedMessage id={preset.labelId} />
                </button>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={(ev) => void handleClosureSubmit(ev)} className="primo-stack" style={{ gap: 10 }}>
          {closureKind === 'closed' ? (
            <div className="primo-grid-2">
              <label className="primo-field">
                <FormattedMessage id="studio.dateFrom" />
                <input
                  type="date"
                  className="primo-input"
                  data-testid="closure-date-from"
                  value={closureFrom}
                  onChange={(ev) => {
                    setClosureFrom(ev.target.value);
                    if (!closureTo || closureTo < ev.target.value) {
                      setClosureTo(ev.target.value);
                    }
                    setPendingConflicts(null);
                    setNeedMfaCheck(false);
                  }}
                  required
                />
              </label>
              <label className="primo-field">
                <FormattedMessage id="studio.dateTo" />
                <input
                  type="date"
                  className="primo-input"
                  data-testid="closure-date-to"
                  min={closureFrom || undefined}
                  value={closureTo}
                  onChange={(ev) => {
                    setClosureTo(ev.target.value);
                    setPendingConflicts(null);
                    setNeedMfaCheck(false);
                  }}
                />
              </label>
            </div>
          ) : (
            <div className="primo-row" style={{ flexWrap: 'wrap', gap: 8 }}>
              <label className="primo-field" style={{ flex: 1, minWidth: 140 }}>
                <FormattedMessage id="studio.exceptionalHoursDate" />
                <input
                  type="date"
                  className="primo-input"
                  data-testid="closure-date-from"
                  value={closureFrom}
                  onChange={(ev) => {
                    setClosureFrom(ev.target.value);
                    setPendingConflicts(null);
                    setNeedMfaCheck(false);
                  }}
                  required
                />
              </label>
              <label className="primo-field" style={{ width: 'auto' }}>
                <FormattedMessage id="studio.dateFrom" />
                <input
                  type="time"
                  className="primo-input"
                  data-testid="closure-custom-opens"
                  value={customOpens}
                  onChange={(ev) => setCustomOpens(ev.target.value)}
                  required
                />
              </label>
              <label className="primo-field" style={{ width: 'auto' }}>
                <FormattedMessage id="studio.dateTo" />
                <input
                  type="time"
                  className="primo-input"
                  data-testid="closure-custom-closes"
                  value={customCloses}
                  onChange={(ev) => setCustomCloses(ev.target.value)}
                  required
                />
              </label>
            </div>
          )}

          {closureKind === 'custom_hours' && customCloses < customOpens && (
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--p-muted)' }}>
              <FormattedMessage id="studio.hoursAfterMidnightHint" />
            </p>
          )}

          <label className="primo-field">
            <FormattedMessage id="studio.closureReason" />
            <input
              type="text"
              className="primo-input"
              data-testid="closure-reason"
              maxLength={120}
              value={closureReason}
              onChange={(ev) => setClosureReason(ev.target.value)}
              placeholder={intl.formatMessage({ id: 'studio.closureReason' })}
            />
          </label>

          <label className="primo-checkbox-row" htmlFor="closure-repeat-yearly">
            <input
              id="closure-repeat-yearly"
              data-testid="closure-repeat-yearly"
              type="checkbox"
              checked={repeatYearly}
              onChange={(ev) => setRepeatYearly(ev.target.checked)}
            />
            <span>
              <FormattedMessage id="studio.repeatYearly" />
            </span>
          </label>

          <div>
            <button
              type="submit"
              className="primo-btn primo-btn-primary"
              data-testid="closure-submit"
              disabled={checkingConflicts || savingClosure}
            >
              <FormattedMessage
                id={checkingConflicts || savingClosure ? 'common.loading' : 'afspraak.addClosure'}
              />
            </button>
          </div>
        </form>

        {/* Owner aal1 -> invite 2FA verification to inspect customer bookings/orders before saving */}
        {needMfaCheck && !pendingConflicts && (
          <div
            className="primo-banner primo-banner--warn primo-stack"
            role="region"
            data-testid="closure-conflicts-mfa-box"
            style={{ gap: 8 }}
          >
            <p style={{ margin: 0, fontSize: 13.5 }}>
              <FormattedMessage id="studio.conflictsMfaPrompt" />
            </p>
            {showMfaGate ? (
              <MfaGate>
                <button
                  type="button"
                  className="primo-btn primo-btn-primary"
                  data-testid="closure-run-conflict-check"
                  onClick={() => void runConflictCheck()}
                >
                  <FormattedMessage id="studio.conflictsCheckNow" />
                </button>
              </MfaGate>
            ) : (
              <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="primo-btn primo-btn-primary"
                  data-testid="closure-conflicts-unlock-mfa"
                  onClick={() => setShowMfaGate(true)}
                >
                  <FormattedMessage id="studio.conflictsUnlockMfa" />
                </button>
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  data-testid="closure-confirm-save"
                  disabled={savingClosure}
                  onClick={() => void performSaveClosure()}
                >
                  <FormattedMessage id="studio.conflictsConfirmSave" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Owner-only conflict list (never auto-cancels, never emails customers) */}
        {pendingConflicts && (
          <div
            className="primo-banner primo-banner--warn primo-stack"
            role="region"
            data-testid="closure-conflicts-panel"
            style={{ gap: 10 }}
          >
            <strong>
              <FormattedMessage id="studio.conflictsTitle" />
            </strong>
            <p style={{ margin: 0, fontSize: 13.5 }}>
              <FormattedMessage
                id="studio.conflictsSummary"
                values={{
                  bookings: pendingConflicts.bookings.length,
                  orders: pendingConflicts.orders.length,
                }}
              />
            </p>

            {pendingConflicts.bookings.length > 0 && (
              <ul className="primo-list">
                {pendingConflicts.bookings.map((b) => (
                  <li key={b.id} className="primo-list-item" style={{ fontSize: 13.5 }}>
                    <strong>{formatBrusselsDateTime(b.start_at, locale)}</strong> ·{' '}
                    {b.customer_name || '—'} ·{' '}
                    {b.service_name
                      ? b.service_name
                      : intl.formatMessage({ id: 'common.people' }, { count: b.party_size })}
                  </li>
                ))}
              </ul>
            )}

            {pendingConflicts.orders.length > 0 && (
              <ul className="primo-list">
                {pendingConflicts.orders.map((o) => (
                  <li key={o.id} className="primo-list-item" style={{ fontSize: 13.5 }}>
                    <strong>#{o.order_code}</strong> ·{' '}
                    {o.slot_start
                      ? formatBrusselsDateTime(o.slot_start, locale)
                      : o.delivery_date
                        ? formatYmdNice(o.delivery_date)
                        : '—'}{' '}
                    · {o.customer_name || '—'}
                  </li>
                ))}
              </ul>
            )}

            <p style={{ margin: 0, fontSize: 13 }}>
              <FormattedMessage id="studio.conflictsNoAutoCancelNote" />
            </p>

            <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                data-testid="closure-copy-message"
                onClick={() => void handleCopyOwnerNote()}
              >
                <FormattedMessage
                  id={copiedNote ? 'studio.conflictsCopied' : 'studio.conflictsCopyMessage'}
                />
              </button>
              <button
                type="button"
                className="primo-btn primo-btn-primary"
                data-testid="closure-confirm-save"
                disabled={savingClosure}
                onClick={() => void performSaveClosure()}
              >
                <FormattedMessage id="studio.conflictsConfirmSave" />
              </button>
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                onClick={() => setPendingConflicts(null)}
              >
                <FormattedMessage id="common.cancel" />
              </button>
            </div>
          </div>
        )}

        {/* Saved closures & custom hours list */}
        {closures.length > 0 && (
          <ul className="primo-list" data-testid="studio-closures-list">
            {closures.map((c) => {
              const isCustom = c.kind === 'custom_hours' && c.opens && c.closes;
              return (
                <li
                  key={c.id ?? `${c.date_from}-${c.date_to}-${c.kind ?? 'closed'}`}
                  className="primo-list-item primo-row"
                  style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
                >
                  <div className="primo-stack" style={{ gap: 2 }}>
                    <span>
                      <strong>
                        {formatYmdNice(c.date_from)}
                        {!isCustom && c.date_to !== c.date_from
                          ? ` – ${formatYmdNice(c.date_to)}`
                          : ''}
                      </strong>
                      {isCustom && c.opens && c.closes
                        ? ` · ${formatCompactHour(c.opens, locale)}–${formatCompactHour(c.closes, locale)}`
                        : ''}
                      {c.reason ? ` · ${c.reason}` : ''}
                    </span>
                    <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      {isCustom && (
                        <span className="primo-badge">
                          <FormattedMessage id="studio.exceptionalHoursBadge" />
                        </span>
                      )}
                      {c.repeat_yearly && (
                        <span className="primo-badge">
                          <FormattedMessage id="studio.repeatYearlyBadge" />
                        </span>
                      )}
                    </div>
                  </div>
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
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
