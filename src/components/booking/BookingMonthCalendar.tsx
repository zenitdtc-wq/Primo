import { useEffect, useMemo, useRef, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsDate } from '@/lib/datetime';
import {
  buildMonthGrid,
  getNextWeekendChips,
  isRangeBookingKind,
  type BookingWindowKind,
  type MonthDayAvailabilityRow,
  type MonthDayAvailabilityStatus,
} from '@/lib/bookingCore';

export interface BookingMonthCalendarProps {
  venueId: string;
  kind: BookingWindowKind;
  todayYmd: string;
  maxDateYmd: string;
  selectedDate: string;
  selectedEndDate?: string | null;
  hasOpeningHours: boolean;
  serviceId?: string | null;
  partySize?: number;
  staffId?: string | null;
  location?: 'at_venue' | 'at_customer' | null;
  onSelectDate: (ymd: string) => void;
  onSelectRange?: (startYmd: string, endYmd: string) => void;
  onClose: () => void;
}

function parseYm(ymd: string): { year: number; month: number } {
  const [y, m] = ymd.split('-').map(Number);
  return { year: y || 2026, month: m || 1 };
}

function ymIndex(year: number, month: number): number {
  return year * 12 + (month - 1);
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const total = ymIndex(year, month) + delta;
  return {
    year: Math.floor(total / 12),
    month: (total % 12) + 1,
  };
}

function resolveDotTier(row: MonthDayAvailabilityRow | undefined, isOutside: boolean): string {
  if (isOutside || !row || row.status === 'outside_window') return 'outside_window';
  if (row.status === 'closed') return 'closed';
  if (row.status === 'full') return 'full';
  if (row.status === 'busy') {
    const total = row.total_slots ?? 0;
    const free = row.free_slots ?? 0;
    if (total > 0 && (free <= 2 || free / total <= 0.25)) {
      return 'almost_full';
    }
    return 'busy';
  }
  return 'plenty';
}

function statusLabelKey(status: MonthDayAvailabilityStatus | 'almost_full'): string {
  switch (status) {
    case 'plenty':
      return 'booking.availPlenty';
    case 'busy':
      return 'booking.availBusy';
    case 'almost_full':
      return 'booking.availAlmostFull';
    case 'closed':
      return 'booking.availClosed';
    case 'outside_window':
      return 'booking.availOutsideWindow';
    default:
      return 'booking.availFull';
  }
}

export function BookingMonthCalendar({
  venueId,
  kind,
  todayYmd,
  maxDateYmd,
  selectedDate,
  selectedEndDate = null,
  hasOpeningHours,
  serviceId = null,
  partySize = 1,
  staffId = null,
  location = null,
  onSelectDate,
  onSelectRange,
  onClose,
}: BookingMonthCalendarProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const isRange = isRangeBookingKind(kind);

  const minYm = useMemo(() => parseYm(todayYmd), [todayYmd]);
  const maxYm = useMemo(() => parseYm(maxDateYmd), [maxDateYmd]);

  const initialYm = useMemo(() => {
    const sel = parseYm(selectedDate || todayYmd);
    const selIdx = ymIndex(sel.year, sel.month);
    if (selIdx < ymIndex(minYm.year, minYm.month)) return minYm;
    if (selIdx > ymIndex(maxYm.year, maxYm.month)) return maxYm;
    return sel;
  }, [selectedDate, todayYmd, minYm, maxYm]);

  const [viewYm, setViewYm] = useState<{ year: number; month: number }>(initialYm);
  const [availabilityByDate, setAvailabilityByDate] = useState<
    Record<string, MonthDayAvailabilityRow>
  >({});
  const [loading, setLoading] = useState(false);
  const [rangeStart, setRangeStart] = useState<string | null>(selectedDate || null);
  const [rangeEnd, setRangeEnd] = useState<string | null>(selectedEndDate);

  const grid = useMemo(() => buildMonthGrid(viewYm.year, viewYm.month), [viewYm.year, viewYm.month]);

  const canPrev = ymIndex(viewYm.year, viewYm.month) > ymIndex(minYm.year, minYm.month);
  const canNext = ymIndex(viewYm.year, viewYm.month) < ymIndex(maxYm.year, maxYm.month);

  // Cache fetched months (and deduplicate in-flight requests) so we strictly issue ONE day_availability call per visible month.
  const cacheRef = useRef<Map<string, Record<string, MonthDayAvailabilityRow>>>(new Map());
  const inFlightRef = useRef<Map<string, Promise<Record<string, MonthDayAvailabilityRow>>>>(new Map());
  const filterKey = `${venueId}|${kind}|${serviceId ?? ''}|${partySize}|${staffId ?? ''}|${location ?? ''}`;
  const lastFilterKeyRef = useRef<string>(filterKey);

  if (lastFilterKeyRef.current !== filterKey) {
    cacheRef.current.clear();
    inFlightRef.current.clear();
    lastFilterKeyRef.current = filterKey;
  }

  useEffect(() => {
    const monthKey = `${filterKey}|${grid.from}|${grid.to}`;
    const cached = cacheRef.current.get(monthKey);
    if (cached) {
      setAvailabilityByDate(cached);
      setLoading(false);
      return;
    }

    if (!isSupabaseConfigured || !hasOpeningHours) {
      const fallback: Record<string, MonthDayAvailabilityRow> = {};
      for (const cell of grid.cells) {
        const outside = cell.date < todayYmd || cell.date > maxDateYmd;
        fallback[cell.date] = {
          date: cell.date,
          status: outside ? 'outside_window' : 'plenty',
          total_slots: outside ? 0 : 6,
          free_slots: outside ? 0 : 6,
        };
      }
      cacheRef.current.set(monthKey, fallback);
      setAvailabilityByDate(fallback);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    let pending = inFlightRef.current.get(monthKey);
    if (!pending) {
      pending = (async () => {
        const { data, error } = await supabase.rpc('day_availability', {
          p_venue_id: venueId,
          p_kind: kind,
          p_from: grid.from,
          p_to: grid.to,
          p_service_id: serviceId,
          p_party_size: partySize,
          p_staff_id: staffId,
          p_location: location,
        });

        const map: Record<string, MonthDayAvailabilityRow> = {};
        if (!error && Array.isArray(data)) {
          for (const row of data as MonthDayAvailabilityRow[]) {
            map[row.date] = row;
          }
        } else {
          for (const cell of grid.cells) {
            const outside = cell.date < todayYmd || cell.date > maxDateYmd;
            map[cell.date] = {
              date: cell.date,
              status: outside ? 'outside_window' : 'plenty',
            };
          }
        }
        cacheRef.current.set(monthKey, map);
        inFlightRef.current.delete(monthKey);
        return map;
      })();
      inFlightRef.current.set(monthKey, pending);
    }

    void pending.then((map) => {
      if (cancelled) return;
      setAvailabilityByDate(map);
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [
    filterKey,
    grid.from,
    grid.to,
    grid.cells,
    hasOpeningHours,
    todayYmd,
    maxDateYmd,
    venueId,
    kind,
    serviceId,
    partySize,
    staffId,
    location,
  ]);

  const weekendChips = useMemo(
    () => getNextWeekendChips(todayYmd, maxDateYmd, locale, 4),
    [todayYmd, maxDateYmd, locale],
  );

  const monthHeading = useMemo(() => {
    const dt = new Date(Date.UTC(viewYm.year, viewYm.month - 1, 15));
    const formatted = new Intl.DateTimeFormat(locale, {
      timeZone: 'Europe/Brussels',
      month: 'long',
      year: 'numeric',
    }).format(dt);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  }, [viewYm.year, viewYm.month, locale]);

  // Monday-first weekday headers
  const weekdayHeaders = useMemo(() => {
    // 2026-01-05 is a Monday
    return Array.from({ length: 7 }, (_, i) => {
      const dt = new Date(Date.UTC(2026, 0, 5 + i, 12));
      const label = new Intl.DateTimeFormat(locale, {
        timeZone: 'Europe/Brussels',
        weekday: 'short',
      })
        .format(dt)
        .replace(/\.$/, '');
      return label.charAt(0).toUpperCase() + label.slice(1, 2);
    });
  }, [locale]);

  const handleDayPick = (ymd: string) => {
    if (!isRange) {
      onSelectDate(ymd);
      onClose();
      return;
    }

    if (!rangeStart || (rangeStart && rangeEnd)) {
      setRangeStart(ymd);
      setRangeEnd(null);
      return;
    }

    if (ymd < rangeStart) {
      setRangeStart(ymd);
      setRangeEnd(null);
      return;
    }

    setRangeEnd(ymd);
    onSelectRange?.(rangeStart, ymd);
    onSelectDate(rangeStart);
    onClose();
  };

  return (
    <div
      className="primo-month-cal"
      data-testid="booking-month-calendar"
      role="region"
      aria-label={intl.formatMessage({ id: 'booking.pickDate' })}
    >
      <div className="primo-month-cal-head">
        <div className="primo-row" style={{ gap: 6 }}>
          <button
            type="button"
            className="primo-btn primo-btn-secondary primo-month-nav"
            data-testid="booking-month-prev"
            disabled={!canPrev}
            aria-label={intl.formatMessage({ id: 'booking.monthPrev' })}
            onClick={() => setViewYm((cur) => shiftMonth(cur.year, cur.month, -1))}
          >
            ‹
          </button>
          <span className="primo-month-title" data-testid="booking-month-title">
            {monthHeading}
          </span>
          <button
            type="button"
            className="primo-btn primo-btn-secondary primo-month-nav"
            data-testid="booking-month-next"
            disabled={!canNext}
            aria-label={intl.formatMessage({ id: 'booking.monthNext' })}
            onClick={() => setViewYm((cur) => shiftMonth(cur.year, cur.month, 1))}
          >
            ›
          </button>
        </div>
        <button
          type="button"
          className="primo-btn primo-btn-secondary"
          data-testid="booking-month-close"
          onClick={onClose}
        >
          <FormattedMessage id="common.close" />
        </button>
      </div>

      {weekendChips.length > 0 && (
        <div className="primo-month-weekends" data-testid="booking-weekend-chips">
          <span className="primo-month-weekends-label">
            <FormattedMessage id="booking.nextWeekends" />
          </span>
          <div className="primo-kbar" role="group">
            {weekendChips.map((chip) => {
              const row = availabilityByDate[chip.date];
              const chipDisabled =
                row !== undefined &&
                (row.status === 'closed' ||
                  row.status === 'full' ||
                  row.status === 'outside_window');
              return (
                <button
                  key={chip.date}
                  type="button"
                  className="primo-kchip"
                  data-testid={`booking-weekend-chip-${chip.date}`}
                  aria-pressed={selectedDate === chip.date}
                  disabled={chipDisabled}
                  onClick={() => handleDayPick(chip.date)}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {isRange && (
        <div className="primo-banner primo-banner--warn" style={{ fontSize: 13 }}>
          <FormattedMessage
            id={rangeStart && !rangeEnd ? 'booking.pickEndDate' : 'booking.pickStartDate'}
          />
        </div>
      )}

      <div className="primo-month-weekdays" aria-hidden="true">
        {weekdayHeaders.map((wd, idx) => (
          <span key={idx} className="primo-month-weekday">
            {wd}
          </span>
        ))}
      </div>

      <div
        className="primo-month-grid"
        role="grid"
        aria-busy={loading}
        aria-label={monthHeading}
      >
        {grid.cells.map((cell) => {
          const row = availabilityByDate[cell.date];
          const isOutside = cell.date < todayYmd || cell.date > maxDateYmd;
          const status: MonthDayAvailabilityStatus = isOutside
            ? 'outside_window'
            : (row?.status ?? 'plenty');
          const disabled =
            loading ||
            !cell.inCurrentMonth ||
            isOutside ||
            status === 'closed' ||
            status === 'full' ||
            status === 'outside_window';

          const dotTier = resolveDotTier(row, isOutside);
          const isSelected = isRange
            ? cell.date === rangeStart || cell.date === rangeEnd
            : cell.date === selectedDate;
          const isInRange =
            isRange &&
            rangeStart !== null &&
            rangeEnd !== null &&
            cell.date > rangeStart &&
            cell.date < rangeEnd;

          const dt = new Date(`${cell.date}T12:00:00Z`);
          const ariaStatus = intl.formatMessage({
            id: statusLabelKey(dotTier as MonthDayAvailabilityStatus | 'almost_full'),
          });

          const cellClasses = [
            'primo-cal-day',
            !cell.inCurrentMonth ? 'primo-cal-day--muted' : '',
            disabled ? 'primo-cal-day--disabled' : '',
            isSelected ? 'primo-cal-day--selected' : '',
            isInRange ? 'primo-cal-day--in-range' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <button
              key={cell.date}
              type="button"
              className={cellClasses}
              data-testid={`booking-cal-day-${cell.date}`}
              data-status={status}
              disabled={disabled}
              aria-pressed={isSelected}
              aria-label={`${formatBrusselsDate(dt, locale)} — ${ariaStatus}`}
              onClick={() => handleDayPick(cell.date)}
            >
              <span className="primo-cal-day-num">{cell.dayNumber}</span>
              {cell.inCurrentMonth && !isOutside && status !== 'closed' && (
                <span
                  className={`primo-avail-dot primo-avail-dot--${dotTier}`}
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="primo-avail-legend">
        <span className="primo-avail-legend-item">
          <span className="primo-avail-dot primo-avail-dot--plenty" aria-hidden="true" />
          <FormattedMessage id="booking.availPlenty" />
        </span>
        <span className="primo-avail-legend-item">
          <span className="primo-avail-dot primo-avail-dot--busy" aria-hidden="true" />
          <FormattedMessage id="booking.availBusy" />
        </span>
        <span className="primo-avail-legend-item">
          <span className="primo-avail-dot primo-avail-dot--almost_full" aria-hidden="true" />
          <FormattedMessage id="booking.availAlmostFull" />
        </span>
      </div>
    </div>
  );
}
