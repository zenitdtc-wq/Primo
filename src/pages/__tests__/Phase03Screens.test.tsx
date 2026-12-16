import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';

const rpcMock = vi.fn();
const fromMock = vi.fn();

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    from: (...args: unknown[]) => fromMock(...args),
  },
}));

vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({
    user: { id: 'cust-user-1', email: 'klant@example.test' },
    profile: { id: 'cust-user-1', display_name: 'Sanne', locale: 'nl-BE' },
    loading: false,
    aal: 'aal1',
    refreshAuth: vi.fn(),
    signOut: vi.fn(),
  }),
}));

import { VenueHubPage } from '@/pages/VenueHubPage';
import { StudioPage } from '@/pages/StudioPage';

function makeQueryChain(result: { data: unknown; error: null }) {
  const chain: Record<string, unknown> = {};
  const self = () => chain;
  chain.select = self;
  chain.eq = self;
  chain.order = self;
  chain.limit = () => Promise.resolve(result);
  chain.maybeSingle = () => Promise.resolve(result);
  chain.then = (resolve: (val: unknown) => void) => resolve(result);
  return chain;
}

describe('Phase 03 Screens — VenueHubPage & StudioPage shared core integration', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    fromMock.mockReset();
  });

  it('VenueHubPage loads services & available_slots(), submits generalized create_booking, and maps slotTaken errors', async () => {
    fromMock.mockImplementation((table: string) => {
      switch (table) {
        case 'venues':
          return makeQueryChain({
            data: {
              id: 'venue-salon-1',
              slug: 'salon-velours',
              name: 'Salon Velours',
              business_type: 'appointment',
              look_slug: 'salon',
              tagline: 'Rustig knippen en kleuren.',
              address: 'Gasthuisstraat 18',
              postcode: '2300',
              city: 'Turnhout',
              show_address: true,
              is_demo: true,
            },
            error: null,
          });
        case 'services':
          return makeQueryChain({
            data: [
              {
                id: 'svc-cut-1',
                venue_id: 'venue-salon-1',
                name: 'Knippen & drogen',
                description: 'Voorbeeld',
                duration_min: 45,
                buffer_min: 10,
                price_cents: 3800,
                price_from: false,
                staff_ids: null,
                resource_type: 'chair',
                location_mode: 'at_venue',
                active: true,
                sort_order: 1,
                extra_fields_schema: {},
              },
            ],
            error: null,
          });
        case 'opening_hours':
          return makeQueryChain({ data: [{ id: 'oh-1' }], error: null });
        case 'bookings':
          return makeQueryChain({
            data: [
              {
                id: 'bk-existing-1',
                kind: 'appointment',
                start_at: '2027-01-13T10:00:00.000Z',
                end_at: '2027-01-13T10:45:00.000Z',
                party_size: 1,
                service_name: 'Knippen & drogen',
                status: 'booked',
              },
            ],
            error: null,
          });
        default:
          return makeQueryChain({ data: [], error: null });
      }
    });

    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'available_slots') {
        return Promise.resolve({
          data: [
            {
              slot_start: '2027-01-13T09:00:00.000Z',
              slot_end: '2027-01-13T09:45:00.000Z',
              available_staff_ids: ['staff-1'],
              recommended_staff_id: 'staff-1',
              available_resource_ids: ['chair-1'],
              recommended_resource_id: 'chair-1',
              remaining_capacity: 1,
            },
          ],
          error: null,
        });
      }
      if (fn === 'create_booking') {
        return Promise.resolve({
          data: null,
          error: { message: 'RESOURCE_SLOT_TAKEN', code: '23P01' },
        });
      }
      if (fn === 'update_booking_status') {
        return Promise.resolve({ data: { id: 'bk-existing-1', status: 'cancelled' }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/v/salon-velours']}>
          <Routes>
            <Route path="/v/:slug" element={<VenueHubPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('header-status')).toHaveTextContent('Salon Velours');
    });

    // Demo badge visible on hub; booking form opens in sheet via primary CTA (P07b #7)
    expect(screen.getByText('Voorbeeld')).toBeInTheDocument();
    expect(screen.queryByTestId('book-name')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('hub-cta-primary'));

    expect(await screen.findByTestId('book-name')).toBeInTheDocument();
    expect(screen.getByText(/\+ 10 min buffertijd/)).toBeInTheDocument();

    const slotRadio = await screen.findByRole('radio', { name: '10:00' });
    expect(slotRadio).toHaveAttribute('aria-checked', 'true');

    // Submit booking -> passes service/staff/resource and maps RESOURCE_SLOT_TAKEN to Dutch copy
    fireEvent.click(screen.getByTestId('book-submit'));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Dit moment is net ingenomen. Kies een ander uur.',
      );
    });
    expect(rpcMock).toHaveBeenCalledWith(
      'create_booking',
      expect.objectContaining({
        p_venue_id: 'venue-salon-1',
        p_kind: 'appointment',
        p_service_id: 'svc-cut-1',
        p_staff_id: 'staff-1',
        p_resource_id: 'chair-1',
      }),
    );

    // Customer cancel button triggers update_booking_status('cancelled')
    fireEvent.click(screen.getByRole('button', { name: 'Annuleren' }));
    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith('update_booking_status', {
        p_booking_id: 'bk-existing-1',
        p_status: 'cancelled',
      });
    });
  });

  it('StudioPage renders generalized bookings and invokes status-change RPCs', async () => {
    fromMock.mockImplementation((table: string) => {
      switch (table) {
        case 'venues':
          return makeQueryChain({
            data: { id: 'venue-cafe-1', name: 'Café De Linde', slug: 'cafe-de-linde' },
            error: null,
          });
        case 'venue_staff':
          return makeQueryChain({
            data: {
              venue_id: 'venue-cafe-1',
              user_id: 'cust-user-1',
              role: 'owner',
              display_name: 'Matei',
              active: true,
            },
            error: null,
          });
        case 'bookings':
          return makeQueryChain({
            data: [
              {
                id: 'bk-table-1',
                customer_id: 'cust-2',
                kind: 'table',
                start_at: '2027-01-13T18:00:00.000Z',
                party_size: 4,
                service_name: null,
                status: 'requested',
                notes: 'Bij het raam',
              },
            ],
            error: null,
          });
        default:
          return makeQueryChain({ data: [], error: null });
      }
    });

    rpcMock.mockResolvedValue({ data: { id: 'bk-table-1', status: 'no_show' }, error: null });

    render(
      <LocaleProvider initialLocale="en">
        <MemoryRouter initialEntries={['/studio/cafe-de-linde']}>
          <Routes>
            <Route path="/studio/:slug" element={<StudioPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    const noShowBtn = await screen.findByRole('button', { name: 'Mark no-show' });
    fireEvent.click(noShowBtn);

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith('update_booking_status', {
        p_booking_id: 'bk-table-1',
        p_status: 'no_show',
      });
    });
  });
});
