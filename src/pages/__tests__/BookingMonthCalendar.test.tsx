import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { flattenMessages } from '@/i18n/messages';
import nlRaw from '../../../i18n/nl.json';
import {
  addDaysYmd,
  brusselsYmdFromDate,
  buildMonthGrid,
  defaultBookingSettings,
  type MonthDayAvailabilityRow,
  type VenueBookingWindowRow,
} from '@/lib/bookingCore';
import { BookingMonthCalendar } from '@/components/booking/BookingMonthCalendar';
import { BookingFlow } from '@/components/booking/BookingFlow';

const rpcMock = vi.fn();

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
  },
}));

vi.mock('@/i18n/LocaleProvider', () => ({
  useLocale: () => ({ locale: 'nl-BE', setLocale: vi.fn() }),
}));

const messages = flattenMessages(nlRaw as Record<string, unknown>);

function lastSaturdayInMonthWithinWindow(
  year: number,
  month1Based: number,
  maxYmd: string,
): string {
  const lastDay = new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
  for (let d = lastDay; d >= 1; d -= 1) {
    const ymd = `${String(year).padStart(4, '0')}-${String(month1Based).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (ymd <= maxYmd && new Date(`${ymd}T12:00:00Z`).getUTCDay() === 6) {
      return ymd;
    }
  }
  throw new Error('No Saturday found within window');
}

describe('Phase 04b — BookingMonthCalendar & "Kies een datum" (§5.0)', () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it('loads a visible month with exactly ONE day_availability call and disables closed/full/outside_window days', async () => {
    const todayYmd = '2026-12-05';
    const maxDateYmd = addDaysYmd(todayYmd, 30); // 2027-01-04
    const grid = buildMonthGrid(2026, 12);

    const rows: MonthDayAvailabilityRow[] = grid.cells.map((cell) => {
      if (cell.date < todayYmd || cell.date > maxDateYmd) {
        return { date: cell.date, status: 'outside_window', total_slots: 0, free_slots: 0 };
      }
      // Mondays closed
      if (new Date(`${cell.date}T12:00:00Z`).getUTCDay() === 1) {
        return { date: cell.date, status: 'closed', total_slots: 0, free_slots: 0 };
      }
      if (cell.date === '2026-12-12') {
        return { date: cell.date, status: 'full', total_slots: 8, free_slots: 0 };
      }
      if (cell.date === '2026-12-19') {
        return { date: cell.date, status: 'busy', total_slots: 8, free_slots: 2 };
      }
      return { date: cell.date, status: 'plenty', total_slots: 8, free_slots: 8 };
    });

    rpcMock.mockImplementation(async (fn: string) => {
      if (fn === 'day_availability') return { data: rows, error: null };
      return { data: [], error: null };
    });

    const onSelectDate = vi.fn();
    const onClose = vi.fn();

    render(
      <IntlProvider locale="nl-BE" messages={messages}>
        <BookingMonthCalendar
          venueId="venue-1"
          kind="table"
          todayYmd={todayYmd}
          maxDateYmd={maxDateYmd}
          selectedDate="2026-12-06"
          hasOpeningHours
          onSelectDate={onSelectDate}
          onClose={onClose}
        />
      </IntlProvider>,
    );

    // Wait for calendar to settle
    await waitFor(() => {
      expect(screen.getByTestId('booking-cal-day-2026-12-19')).not.toBeDisabled();
    });

    // Exactly ONE day_availability RPC call for the entire visible month (never per day!)
    const dayAvailCalls = rpcMock.mock.calls.filter((c) => c[0] === 'day_availability');
    expect(dayAvailCalls).toHaveLength(1);
    expect(dayAvailCalls[0]?.[1]).toMatchObject({
      p_venue_id: 'venue-1',
      p_kind: 'table',
      p_from: grid.from,
      p_to: grid.to,
    });

    // Past day (< today), closed Monday, and full Saturday are disabled
    expect(screen.getByTestId('booking-cal-day-2026-12-04')).toBeDisabled();
    expect(screen.getByTestId('booking-cal-day-2026-12-07')).toBeDisabled();
    expect(screen.getByTestId('booking-cal-day-2026-12-12')).toBeDisabled();

    // Prev arrow is disabled on current month; next arrow is enabled (Jan 2027 has days <= Jan 4)
    expect(screen.getByTestId('booking-month-prev')).toBeDisabled();
    expect(screen.getByTestId('booking-month-next')).not.toBeDisabled();

    // Selecting an available day calls onSelectDate and closes the calendar
    fireEvent.click(screen.getByTestId('booking-cal-day-2026-12-19'));
    expect(onSelectDate).toHaveBeenCalledWith('2026-12-19');
    expect(onClose).toHaveBeenCalled();
  });

  it('Done-when §5.0: with 90-day window, customer opens "Kies een datum", jumps 2 months ahead, sees dots, and books the last Saturday', async () => {
    const todayYmd = brusselsYmdFromDate(new Date());
    const maxYmd = addDaysYmd(todayYmd, 90);
    const [curYear, curMonth] = todayYmd.split('-').map(Number);
    const targetTotalMonths = curYear! * 12 + (curMonth! - 1) + 2;
    const targetYear = Math.floor(targetTotalMonths / 12);
    const targetMonth = (targetTotalMonths % 12) + 1;
    const targetSaturday = lastSaturdayInMonthWithinWindow(targetYear, targetMonth, maxYmd);

    rpcMock.mockImplementation(async (fn: string, params: Record<string, unknown>) => {
      if (fn === 'available_days_summary') {
        return {
          data: Array.from({ length: 14 }, (_, i) => ({
            day: addDaysYmd(todayYmd, i),
            is_closed: false,
            total_slots: 6,
            free_slots: 6,
            availability_tier: 'plenty',
          })),
          error: null,
        };
      }
      if (fn === 'day_availability') {
        const from = String(params.p_from);
        const to = String(params.p_to);
        const out: MonthDayAvailabilityRow[] = [];
        let cur = from;
        while (cur <= to) {
          const dow = new Date(`${cur}T12:00:00Z`).getUTCDay();
          if (cur < todayYmd || cur > maxYmd) {
            out.push({ date: cur, status: 'outside_window', total_slots: 0, free_slots: 0 });
          } else if (dow === 1) {
            out.push({ date: cur, status: 'closed', total_slots: 0, free_slots: 0 });
          } else {
            out.push({ date: cur, status: 'plenty', total_slots: 6, free_slots: 6 });
          }
          cur = addDaysYmd(cur, 1);
        }
        return { data: out, error: null };
      }
      if (fn === 'day_slots_with_status') {
        const d = String(params.p_date);
        return {
          data: [
            {
              slot_start: `${d}T18:00:00.000Z`,
              slot_end: `${d}T19:30:00.000Z`,
              slot_status: 'free',
              day_part: 'evening',
              remaining_capacity: 4,
              available_staff_ids: [],
              recommended_staff_id: null,
              available_resource_ids: ['tbl-1'],
              recommended_resource_id: 'tbl-1',
            },
          ],
          error: null,
        };
      }
      if (fn === 'create_booking') {
        return {
          data: {
            id: 'bk-month-1',
            kind: 'table',
            start_at: params.p_start_at,
            end_at: params.p_end_at,
            party_size: params.p_party_size,
            service_name: null,
            status: 'confirmed',
          },
          error: null,
        };
      }
      return { data: [], error: null };
    });

    const windows: VenueBookingWindowRow[] = [
      { id: 'w-1', venue_id: 'v-1', kind: 'table', max_days_ahead: 90, min_lead_minutes: 0 },
    ];
    const onSuccess = vi.fn();

    render(
      <IntlProvider locale="nl-BE" messages={messages}>
        <BookingFlow
          venue={{
            id: 'v-1',
            slug: 'cafe-demo',
            name: 'Café Demo',
            business_type: 'horeca',
            address: 'Grote Markt 1',
            postcode: '2300',
            city: 'Turnhout',
          }}
          settings={defaultBookingSettings('horeca')}
          bookingWindows={windows}
          services={[]}
          bookableStaff={[]}
          customerSeries={[]}
          categoryExtraFieldsSchema={null}
          hasOpeningHours
          userId="cust-1"
          defaultGuestName="Sofie"
          onRequireLogin={vi.fn()}
          onSuccess={onSuccess}
        />
      </IntlProvider>,
    );

    // Open "Kies een datum"
    const openBtn = await screen.findByTestId('booking-pick-date-open');
    expect(openBtn).toHaveTextContent('Kies een datum');
    fireEvent.click(openBtn);

    // Wait for month 0 load, then jump two months ahead
    await waitFor(() => {
      expect(screen.getByTestId('booking-month-next')).not.toBeDisabled();
    });
    fireEvent.click(screen.getByTestId('booking-month-next'));
    fireEvent.click(screen.getByTestId('booking-month-next'));

    const satBtn = await screen.findByTestId(`booking-cal-day-${targetSaturday}`);
    await waitFor(() => {
      expect(satBtn).not.toBeDisabled();
    });

    // Verify availability dot is rendered on the Saturday cell
    expect(satBtn.querySelector('.primo-avail-dot')).not.toBeNull();

    // Verify closed Monday in month +2 is disabled
    const targetGrid = buildMonthGrid(targetYear, targetMonth);
    const closedMonday = targetGrid.cells.find(
      (c) =>
        c.inCurrentMonth &&
        c.date <= maxYmd &&
        new Date(`${c.date}T12:00:00Z`).getUTCDay() === 1,
    );
    if (closedMonday) {
      expect(screen.getByTestId(`booking-cal-day-${closedMonday.date}`)).toBeDisabled();
    }

    // Verify any day beyond window in month +2 (if present) is disabled
    const beyondDay = targetGrid.cells.find((c) => c.inCurrentMonth && c.date > maxYmd);
    if (beyondDay) {
      expect(screen.getByTestId(`booking-cal-day-${beyondDay.date}`)).toBeDisabled();
    }

    // Click the Saturday -> returns to slot list for that date and submit booking
    fireEvent.click(satBtn);
    await waitFor(() => {
      expect(screen.queryByTestId('booking-month-calendar')).toBeNull();
    });
    expect(screen.getByTestId('booking-selected-far-date')).toBeInTheDocument();

    const submitBtn = screen.getByTestId('book-submit');
    await waitFor(() => {
      expect(submitBtn).not.toBeDisabled();
    });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledTimes(1);
    });
    const createCall = rpcMock.mock.calls.find((c) => c[0] === 'create_booking');
    expect(String(createCall?.[1]?.p_start_at)).toContain(targetSaturday);
  });

  it('supports start + end range picking for rental and multi_day kinds', async () => {
    const todayYmd = '2026-12-05';
    const maxDateYmd = addDaysYmd(todayYmd, 180);
    const grid = buildMonthGrid(2026, 12);
    const rows: MonthDayAvailabilityRow[] = grid.cells.map((c) => ({
      date: c.date,
      status: c.date < todayYmd ? 'outside_window' : 'plenty',
    }));

    rpcMock.mockResolvedValue({ data: rows, error: null });

    const onSelectRange = vi.fn();
    const onSelectDate = vi.fn();
    const onClose = vi.fn();

    render(
      <IntlProvider locale="nl-BE" messages={messages}>
        <BookingMonthCalendar
          venueId="venue-rental"
          kind="rental"
          todayYmd={todayYmd}
          maxDateYmd={maxDateYmd}
          selectedDate=""
          hasOpeningHours
          onSelectDate={onSelectDate}
          onSelectRange={onSelectRange}
          onClose={onClose}
        />
      </IntlProvider>,
    );

    const startDay = await screen.findByTestId('booking-cal-day-2026-12-10');
    await waitFor(() => expect(startDay).not.toBeDisabled());
    fireEvent.click(startDay);
    // Calendar stays open waiting for end date
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('booking-cal-day-2026-12-14'));
    expect(onSelectRange).toHaveBeenCalledWith('2026-12-10', '2026-12-14');
    expect(onClose).toHaveBeenCalled();
  });
});
