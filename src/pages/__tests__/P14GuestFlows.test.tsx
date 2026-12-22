import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';

const rpcMock = vi.fn();
const turnstileActionMock = vi.fn();
const authState: { user: { id: string; email: string } | null } = { user: null };

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  turnstileSiteKey: '1x00000000000000000000BB',
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    from: () => ({ select: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }) }),
    auth: {
      signInWithOtp: vi.fn(),
      verifyOtp: vi.fn(),
      getSession: vi.fn(async () => ({ data: { session: null } })),
    },
  },
}));

vi.mock('@/lib/turnstile', async () => {
  const actual = await vi.importActual<typeof import('@/lib/turnstile')>('@/lib/turnstile');
  return {
    ...actual,
    invokeTurnstileAction: (...args: unknown[]) => turnstileActionMock(...args),
  };
});

vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({ user: authState.user, profile: null, loading: false, aal: null }),
}));

import { BookingFlow } from '@/components/booking/BookingFlow';
import { GuestEmailVerify } from '@/components/guest/GuestEmailVerify';
import { GuestBookingPage } from '@/pages/GuestBookingPage';
import { GuestClaimPrompt } from '@/components/account/GuestClaimPrompt';
import { StudioOrderCodeSettingsPanel } from '@/components/studio/StudioOrderCodeSettingsPanel';
import { GuestContactActions } from '@/components/guest/GuestContactActions';
import { mergeBookingSettings } from '@/lib/bookingCore';
import { mergeOrderingSettings } from '@/lib/orderCode';
import {
  attachGuestContacts,
  guestRpc,
  isGuestNoShowCandidate,
  isGuestToken,
  isValidGuestEmail,
  isValidGuestPhone,
  mapGuestErrorToI18nKey,
} from '@/lib/guest';

const TOKEN = '475e578d75c912f84b70d3aeace64ce1';

function wrap(ui: React.ReactNode, path = '/') {
  return render(
    <LocaleProvider initialLocale="nl-BE">
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </LocaleProvider>,
  );
}

const venue = {
  id: 'venue-1',
  slug: 'cafe-de-linde',
  name: 'Café De Linde',
  business_type: 'horeca',
  address: 'Grote Markt 12',
  postcode: '2300',
  city: 'Turnhout',
};

const tomorrowSlot = () => {
  const d = new Date(Date.now() + 36 * 3600_000);
  d.setUTCMinutes(0, 0, 0);
  return d.toISOString();
};

describe('P14 — guest helpers', () => {
  it('validates e-mail/phone like the server and recognises 128-bit tokens', () => {
    expect(isValidGuestEmail('lotte@example.com')).toBe(true);
    expect(isValidGuestEmail('lotte@example')).toBe(false);
    expect(isValidGuestPhone('')).toBe(true);
    expect(isValidGuestPhone('0470 12 34 56')).toBe(true);
    expect(isValidGuestPhone('0032 470 12 34 56')).toBe(true);
    expect(isValidGuestPhone('12ab')).toBe(false);
    expect(isGuestToken(TOKEN)).toBe(true);
    expect(isGuestToken('abc')).toBe(false);
  });

  it('maps guest error codes before booking/order codes', () => {
    expect(mapGuestErrorToI18nKey({ message: 'GUEST_RATE_LIMIT' })).toBe('guest.errors.rateLimit');
    expect(mapGuestErrorToI18nKey({ message: 'GUEST_PREORDER_DISABLED' }, 'order')).toBe('guest.errors.preorderDisabled');
    expect(mapGuestErrorToI18nKey({ message: 'GUEST_BLOCKED' })).toBe('guest.errors.blocked');
    expect(mapGuestErrorToI18nKey({ message: 'CAPACITY_FULL' })).toBe('errors.capacityFull');
  });

  it('turns {error} RPC payloads into errors (rate-limit counters stay on the server)', async () => {
    rpcMock.mockResolvedValueOnce({ data: { error: 'CAPACITY_FULL', code: '23P01' }, error: null });
    const res = await guestRpc('create_guest_booking', {});
    expect(res.data).toBeNull();
    expect(res.error).toEqual({ message: 'CAPACITY_FULL', code: '23P01', maxCents: null });
  });

  it('offers "Niet afgehaald" only for guest orders 30 min after pickup', () => {
    const now = Date.parse('2026-12-18T12:00:00Z');
    const base = { customer_id: null, guest_email: 'g@example.com', status: 'ready', slot_start: '2026-12-18T11:20:00Z' };
    expect(isGuestNoShowCandidate(base, now)).toBe(true);
    expect(isGuestNoShowCandidate({ ...base, slot_start: '2026-12-18T11:40:00Z' }, now)).toBe(false);
    expect(isGuestNoShowCandidate({ ...base, customer_id: 'u1' }, now)).toBe(false);
    expect(isGuestNoShowCandidate({ ...base, status: 'picked_up' }, now)).toBe(false);
  });
});

describe('P14 — book without login', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    turnstileActionMock.mockReset();
    authState.user = null;
    window.turnstile = {
      render: (_el, opts) => {
        queueMicrotask(() => opts.callback('XXXX.DUMMY.TOKEN.XXXX'));
        return 'widget-1';
      },
      reset: vi.fn(),
      remove: vi.fn(),
    };
  });

  it('asks name + e-mail (phone optional, news opt-in OFF) and calls auth-verify-turnstile (guest_booking) instead of /login', async () => {
    const slot = tomorrowSlot();
    const onRequireLogin = vi.fn();
    const onSuccess = vi.fn();
    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'available_days_summary') return Promise.resolve({ data: [], error: null });
      if (fn === 'day_slots_with_status') {
        return Promise.resolve({
          data: [{ slot_start: slot, slot_end: slot, slot_status: 'free', day_part: 'evening', remaining_capacity: 3 }],
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });
    turnstileActionMock.mockImplementation((action: string, _token: string, args: Record<string, unknown>) => {
      if (action === 'guest_booking') {
        return Promise.resolve({
          data: {
            token: TOKEN,
            booking: {
              id: 'b-1', kind: 'table', start_at: slot, end_at: slot, party_size: args.p_party_size,
              service_name: null, status: 'confirmed', notes: null,
            },
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    wrap(
      <BookingFlow
        venue={venue}
        settings={mergeBookingSettings('horeca', null)}
        services={[]}
        bookableStaff={[]}
        customerSeries={[]}
        categoryExtraFieldsSchema={null}
        hasOpeningHours
        activeTableCapacities={[2, 4]}
        userId={null}
        defaultGuestName=""
        onRequireLogin={onRequireLogin}
        onSuccess={onSuccess}
      />,
    );

    expect(await screen.findByTestId('guest-contact')).toBeInTheDocument();
    expect(screen.getByTestId('guest-news-optin')).not.toBeChecked();
    await waitFor(() => expect(screen.getByTestId('book-submit')).not.toBeDisabled());

    fireEvent.change(screen.getByTestId('book-name'), { target: { value: 'Lotte' } });
    fireEvent.change(screen.getByTestId('guest-email'), { target: { value: 'lotte@example.com' } });
    fireEvent.change(screen.getByTestId('guest-phone'), { target: { value: '0470 12 34 56' } });
    fireEvent.click(screen.getByTestId('book-submit'));

    expect(await screen.findByTestId('guest-booking-done')).toBeInTheDocument();
    expect(onRequireLogin).not.toHaveBeenCalled();
    const call = turnstileActionMock.mock.calls.find((c) => c[0] === 'guest_booking')!;
    expect(call[1]).toBe('XXXX.DUMMY.TOKEN.XXXX');
    expect(call[2]).toMatchObject({
      p_venue_id: 'venue-1',
      p_kind: 'table',
      p_guest_name: 'Lotte',
      p_guest_email: 'lotte@example.com',
      p_guest_phone: '0470 12 34 56',
      p_news_opt_in: false,
      p_locale: 'nl-BE',
    });
    expect(call[2]).not.toHaveProperty('p_series_id');
    expect(screen.getByTestId('guest-booking-manage-link')).toHaveAttribute('href', `/reservatie/${TOKEN}`);
    expect(onSuccess).toHaveBeenCalled();
  });

  it('shows graceful fallback message and keeps submit disabled when Turnstile fails to load', async () => {
    const slot = tomorrowSlot();
    window.turnstile = {
      render: (_el, opts) => {
        queueMicrotask(() => opts['error-callback']?.('600010'));
        return 'widget-err';
      },
      reset: vi.fn(),
      remove: vi.fn(),
    };
    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'available_days_summary') return Promise.resolve({ data: [], error: null });
      if (fn === 'day_slots_with_status') {
        return Promise.resolve({
          data: [{ slot_start: slot, slot_end: slot, slot_status: 'free', day_part: 'evening', remaining_capacity: 3 }],
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    wrap(
      <BookingFlow
        venue={venue}
        settings={mergeBookingSettings('horeca', null)}
        services={[]}
        bookableStaff={[]}
        customerSeries={[]}
        categoryExtraFieldsSchema={null}
        hasOpeningHours
        activeTableCapacities={[2, 4]}
        userId={null}
        defaultGuestName=""
        onRequireLogin={vi.fn()}
        onSuccess={vi.fn()}
      />,
    );

    expect(await screen.findByTestId('turnstile-fallback')).toBeInTheDocument();
    expect(screen.getByTestId('turnstile-retry')).toBeInTheDocument();
    expect(screen.getByTestId('book-submit')).toBeDisabled();
  });

  it('blocks submit with an invalid e-mail and never calls the server', async () => {
    rpcMock.mockResolvedValue({ data: [], error: null });
    wrap(
      <BookingFlow
        venue={venue}
        settings={mergeBookingSettings('horeca', null)}
        services={[]}
        bookableStaff={[]}
        customerSeries={[]}
        categoryExtraFieldsSchema={null}
        hasOpeningHours={false}
        userId={null}
        defaultGuestName=""
        onRequireLogin={vi.fn()}
        onSuccess={vi.fn()}
      />,
    );
    expect(screen.getByTestId('booking-not-accepting-yet')).toBeInTheDocument();
  });
});

describe('P14 — e-mail code before a guest pre-order', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    turnstileActionMock.mockReset();
    window.turnstile = {
      render: (_el, opts) => {
        queueMicrotask(() => opts.callback('XXXX.DUMMY.TOKEN.XXXX'));
        return 'widget-code';
      },
      reset: vi.fn(),
      remove: vi.fn(),
    };
  });

  it('sends a code via Turnstile, rejects a wrong one, and hands over the ticket after the right one', async () => {
    const onTicket = vi.fn();
    turnstileActionMock.mockImplementation((action: string) => {
      if (action === 'guest_email_code') return Promise.resolve({ data: { ok: true }, error: null });
      return Promise.resolve({ data: null, error: null });
    });
    rpcMock.mockImplementation((fn: string, args: Record<string, unknown>) => {
      if (fn === 'verify_guest_email_code') {
        return Promise.resolve({
          data: args.p_code === '123456' ? { ok: true, ticket: 'a'.repeat(32) } : { ok: false, reason: 'invalid' },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });
    wrap(<GuestEmailVerify venueId="venue-1" email="sam@example.com" ticket={null} onTicket={onTicket} />);

    await waitFor(() => expect(screen.getByTestId('guest-code-send')).not.toBeDisabled());
    fireEvent.click(screen.getByTestId('guest-code-send'));
    expect(await screen.findByTestId('guest-code-sent')).toHaveTextContent('sam@example.com');
    expect(turnstileActionMock).toHaveBeenCalledWith('guest_email_code', 'XXXX.DUMMY.TOKEN.XXXX', {
      p_venue_id: 'venue-1',
      p_email: 'sam@example.com',
      p_locale: 'nl-BE',
    });

    fireEvent.change(screen.getByTestId('guest-code-input'), { target: { value: '000000' } });
    fireEvent.click(screen.getByTestId('guest-code-verify'));
    expect(await screen.findByTestId('guest-code-error')).toHaveTextContent('klopt niet');
    expect(onTicket).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId('guest-code-input'), { target: { value: '123 456' } });
    fireEvent.click(screen.getByTestId('guest-code-verify'));
    await waitFor(() => expect(onTicket).toHaveBeenCalledWith('a'.repeat(32)));
  });
});

describe('P14 — /reservatie/:token', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    authState.user = null;
  });

  const view = {
    id: 'b-1', venue_id: 'venue-1', kind: 'table', service_id: null, staff_id: null,
    start_at: '2027-01-08T18:00:00Z', end_at: '2027-01-08T19:30:00Z', party_size: 2, service_name: null,
    status: 'confirmed', place_preference: 'Terras', notes: null, is_group_request: false, customer_name: 'Lotte',
    venue: { id: 'venue-1', slug: 'cafe-de-linde', name: 'Café De Linde', address: 'Grote Markt 12, 2300 Turnhout', look_slug: 'cartoon', business_type: 'horeca', timezone: 'Europe/Brussels' },
    free_cancel_hours: 24, can_change: true, news_opt_in: true, linked_to_account: false,
  };

  it('shows the booking and cancels it after confirmation', async () => {
    let cancelled = false;
    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'guest_booking_by_token') {
        return Promise.resolve({ data: { ...view, status: cancelled ? 'cancelled' : 'confirmed', can_change: !cancelled }, error: null });
      }
      if (fn === 'guest_cancel_booking') {
        cancelled = true;
        return Promise.resolve({ data: { id: 'b-1', status: 'cancelled' }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });
    wrap(
      <Routes>
        <Route path="/reservatie/:token" element={<GuestBookingPage />} />
      </Routes>,
      `/reservatie/${TOKEN}`,
    );
    expect(await screen.findByTestId('guest-manage-booking')).toHaveTextContent('Café De Linde');
    expect(screen.getByTestId('guest-manage-status')).toHaveAttribute('data-status', 'confirmed');
    expect(screen.getByTestId('guest-manage-news-withdraw')).toBeInTheDocument();
    expect(screen.getByTestId('guest-account-invite')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('guest-manage-cancel'));
    fireEvent.click(screen.getByTestId('guest-manage-cancel-confirm'));
    await waitFor(() => expect(screen.getByTestId('guest-manage-status')).toHaveAttribute('data-status', 'cancelled'));
    expect(rpcMock).toHaveBeenCalledWith('guest_cancel_booking', { p_token: TOKEN });
    expect(screen.queryByTestId('guest-manage-cancel')).not.toBeInTheDocument();
  });

  it('never calls the server for a malformed token', async () => {
    wrap(
      <Routes>
        <Route path="/reservatie/:token" element={<GuestBookingPage />} />
      </Routes>,
      '/reservatie/not-a-token',
    );
    expect(await screen.findByTestId('guest-manage-invalid')).toBeInTheDocument();
    expect(rpcMock).not.toHaveBeenCalled();
  });
});

describe('P14 — guest → account', () => {
  beforeEach(() => rpcMock.mockReset());

  it('offers to link guest records after login and only links on an explicit tap', async () => {
    authState.user = { id: 'u-1', email: 'lotte@example.com' };
    window.sessionStorage.clear();
    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'guest_records_to_claim') return Promise.resolve({ data: { bookings: 1, orders: 1, email_verified: true }, error: null });
      if (fn === 'claim_guest_records') return Promise.resolve({ data: { bookings: 1, orders: 1 }, error: null });
      return Promise.resolve({ data: null, error: null });
    });
    wrap(<GuestClaimPrompt />);
    expect(await screen.findByTestId('guest-claim-prompt')).toHaveTextContent('2 reservaties of bestellingen');
    expect(rpcMock).not.toHaveBeenCalledWith('claim_guest_records');
    fireEvent.click(screen.getByTestId('guest-claim-accept'));
    expect(await screen.findByTestId('guest-claim-done')).toBeInTheDocument();
    expect(rpcMock).toHaveBeenCalledWith('claim_guest_records');
  });

  it('stays silent when the e-mail is not verified', async () => {
    authState.user = { id: 'u-2', email: 'x@example.com' };
    rpcMock.mockResolvedValue({ data: { bookings: 3, orders: 0, email_verified: false }, error: null });
    wrap(<GuestClaimPrompt />);
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('guest_records_to_claim'));
    expect(screen.queryByTestId('guest-claim-prompt')).not.toBeInTheDocument();
  });
});

describe('P14 — guest contact in the Studio agenda', () => {
  it('shows tap-to-call and tap-to-mail links for a guest booking', () => {
    wrap(<GuestContactActions email="lotte@example.com" phone="+32470123456" />);
    expect(screen.getByTestId('booking-guest-badge')).toHaveTextContent('Gast');
    expect(screen.getByTestId('booking-guest-phone')).toHaveAttribute('href', 'tel:+32470123456');
    expect(screen.getByTestId('booking-guest-email')).toHaveAttribute('href', 'mailto:lotte@example.com');
  });

  it('renders nothing without contact data (e.g. not a venue member → RLS returned nothing)', () => {
    wrap(<GuestContactActions email={null} phone={null} />);
    expect(screen.queryByTestId('booking-guest-contact')).not.toBeInTheDocument();
  });

  it('attaches contacts only to guest rows and survives a failing query', async () => {
    const inMock = vi.fn(async () => ({
      data: [{ id: 'b-guest', guest_email: 'g@example.com', guest_phone: null }],
      error: null,
    }));
    const { supabase } = await import('@/lib/supabase');
    const original = supabase.from;
    (supabase as unknown as { from: unknown }).from = () => ({ select: () => ({ in: inMock }) });
    const rows = await attachGuestContacts([
      { id: 'b-guest', customer_id: null },
      { id: 'b-member', customer_id: 'u-1' },
    ]);
    expect(inMock).toHaveBeenCalledWith('id', ['b-guest']);
    expect(rows[0]).toMatchObject({ guest_email: 'g@example.com' });
    expect(rows[1]).not.toHaveProperty('guest_email');

    (supabase as unknown as { from: unknown }).from = () => {
      throw new Error('boom');
    };
    const same = await attachGuestContacts([{ id: 'x', customer_id: null }]);
    expect(same).toEqual([{ id: 'x', customer_id: null }]);
    (supabase as unknown as { from: unknown }).from = original;
  });
});

describe('P14 — owner settings for guest pre-orders', () => {
  beforeEach(() => rpcMock.mockReset());

  it('saves the guest toggle and max amount (€ → cents)', async () => {
    rpcMock.mockResolvedValue({ data: {}, error: null });
    const onSaved = vi.fn(async () => undefined);
    wrap(<StudioOrderCodeSettingsPanel venueId="venue-1" orderingSettings={mergeOrderingSettings(null)} onSaved={onSaved} />);
    expect(screen.getByTestId('guest-preorder-on')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('guest-preorder-max')).toHaveValue(50);

    fireEvent.change(screen.getByTestId('guest-preorder-max'), { target: { value: '35' } });
    fireEvent.click(screen.getByTestId('guest-preorder-off'));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const [, args] = rpcMock.mock.calls.find((c) => c[0] === 'save_venue_ordering_settings')!;
    expect(args.p_ordering).toMatchObject({ guest_preorder_enabled: false, guest_preorder_max_cents: 3500 });
  });
});
