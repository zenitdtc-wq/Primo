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
    profile: { id: 'cust-user-1', display_name: 'Lotte', locale: 'nl-BE' },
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

describe('Phase 04 Screens — Horeca + Afspraak full flows', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    fromMock.mockReset();
  });

  it('Horeca Hub renders 14-day strip, grouped Lunch/Avond slots with laatste/vol/voorbij, waitlist, and blocks 18+ alcohol order without unticked checkbox checked', async () => {
    const days = Array.from({ length: 14 }, (_, i) => ({
      day: `2027-01-${String(10 + i).padStart(2, '0')}`,
      is_closed: i === 1,
      total_slots: i === 1 ? 0 : 4,
      free_slots: i === 1 ? 0 : i === 0 ? 1 : 4,
      availability_tier: i === 1 ? 'closed' : i === 0 ? 'almost_full' : 'plenty',
    }));

    fromMock.mockImplementation((table: string) => {
      switch (table) {
        case 'venues':
          return makeQueryChain({
            data: {
              id: 'venue-cafe-1',
              slug: 'cafe-de-linde',
              name: 'Café De Linde',
              business_type: 'horeca',
              look_slug: 'bistro',
              tagline: 'Koffie en lunch.',
              address: 'Grote Markt 12',
              postcode: '2300',
              city: 'Turnhout',
              show_address: true,
              is_demo: true,
            },
            error: null,
          });
        case 'opening_hours':
          return makeQueryChain({ data: [{ id: 'oh-1' }], error: null });
        case 'resources':
          return makeQueryChain({
            data: [{ id: 'tbl-1', kind: 'table', capacity: 4, active: true }],
            error: null,
          });
        case 'products':
          return makeQueryChain({
            data: [
              {
                id: 'prod-cock-1',
                venue_id: 'venue-cafe-1',
                name: 'Wintercocktail',
                description: 'Rum en kaneel (Voorbeeld)',
                image_url: null,
                category: 'Cocktails',
                base_price_cents: 1150,
                unit: 'piece',
                stock_mode: 'none',
                stock_qty: 0,
                allergens: ['sulfieten'],
                age_restricted: '18',
                allow_prerequest: false,
                active: true,
                sort_order: 1,
              },
            ],
            error: null,
          });
        default:
          return makeQueryChain({ data: [], error: null });
      }
    });

    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'available_days_summary') return Promise.resolve({ data: days, error: null });
      if (fn === 'day_slots_with_status') {
        return Promise.resolve({
          data: [
            {
              slot_start: '2027-01-10T11:00:00.000Z',
              slot_end: '2027-01-10T12:30:00.000Z',
              slot_status: 'past',
              day_part: 'lunch',
              remaining_capacity: 0,
              available_staff_ids: [],
              recommended_staff_id: null,
              available_resource_ids: [],
              recommended_resource_id: null,
            },
            {
              slot_start: '2027-01-10T17:00:00.000Z',
              slot_end: '2027-01-10T19:00:00.000Z',
              slot_status: 'last',
              day_part: 'evening',
              remaining_capacity: 1,
              available_staff_ids: [],
              recommended_staff_id: null,
              available_resource_ids: ['tbl-1'],
              recommended_resource_id: 'tbl-1',
            },
            {
              slot_start: '2027-01-10T18:00:00.000Z',
              slot_end: '2027-01-10T20:00:00.000Z',
              slot_status: 'full',
              day_part: 'evening',
              remaining_capacity: 0,
              available_staff_ids: [],
              recommended_staff_id: null,
              available_resource_ids: [],
              recommended_resource_id: null,
            },
          ],
          error: null,
        });
      }
      if (fn === 'available_pickup_slots') {
        return Promise.resolve({
          data: [
            {
              slot_start: '2027-01-10T16:30:00.000Z',
              slot_end: '2027-01-10T16:45:00.000Z',
            },
          ],
          error: null,
        });
      }
      if (fn === 'create_order') {
        return Promise.resolve({
          data: { id: 'ord-1', order_code: '4821', status: 'placed', total_cents: 1150 },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/v/cafe-de-linde']}>
          <Routes>
            <Route path="/v/:slug" element={<VenueHubPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    // Open booking flow in sheet via primary CTA (P07b #7)
    fireEvent.click(await screen.findByTestId('hub-cta-primary'));

    const closedDayBtn = await screen.findByTestId('booking-day-2027-01-11');
    const strip = screen.getByTestId('booking-day-strip');
    expect(strip.querySelectorAll('button').length).toBe(14);
    expect(closedDayBtn).toBeDisabled();

    // Grouped Lunch & Avond + laatste / vol / voorbij labels
    expect(await screen.findByText('Lunch')).toBeInTheDocument();
    expect(screen.getByText('Avond')).toBeInTheDocument();
    expect(screen.getByText('laatste')).toBeInTheDocument();
    expect(screen.getByText('vol')).toBeInTheDocument();
    expect(screen.getByText('voorbij')).toBeInTheDocument();

    // Click full slot -> offers waitlist button
    fireEvent.click(screen.getByRole('radio', { name: /19:00/ }));
    expect(await screen.findByTestId('booking-waitlist-submit')).toBeInTheDocument();

    // Close booking sheet and open order sheet via secondary CTA (P07b #7)
    fireEvent.click(screen.getByTestId('detail-close'));
    fireEvent.click(screen.getByTestId('hub-cta-secondary'));

    // Live menu & 18+ alcohol order gate (checkbox starts unticked -> rejected until ticked)
    expect(await screen.findByTestId('detail')).toHaveTextContent('Wintercocktail');
    expect(screen.getByText('sulfieten')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('menu-plus'));

    const ageCheckbox = await screen.findByTestId('order-age-confirm');
    expect(ageCheckbox).not.toBeChecked();

    fireEvent.click(screen.getByTestId('order-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Bevestig je leeftijd om verder te gaan.',
    );
    expect(rpcMock).not.toHaveBeenCalledWith('create_order', expect.anything());

    fireEvent.click(ageCheckbox);
    fireEvent.click(screen.getByTestId('order-submit'));

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        'create_order',
        expect.objectContaining({
          p_venue_id: 'venue-cafe-1',
          p_age_confirmed: true,
        }),
      );
    });
    expect(await screen.findByTestId('order-code')).toHaveTextContent('4821');
  });

  it('Afspraak Hub renders staff picker, series selector, dynamic category extra fields, and first-free-slot jump', async () => {
    fromMock.mockImplementation((table: string) => {
      switch (table) {
        case 'venues':
          return makeQueryChain({
            data: {
              id: 'venue-salon-1',
              slug: 'salon-velours',
              name: 'Salon Velours',
              category_id: 'cat-kapper',
              business_type: 'appointment',
              look_slug: 'salon',
              tagline: 'Knippen en kleuren.',
              address: 'Gasthuisstraat 18',
              postcode: '2300',
              city: 'Turnhout',
              show_address: true,
              is_demo: true,
            },
            error: null,
          });
        case 'categories':
          return makeQueryChain({
            data: {
              extra_fields_schema: {
                fields: [
                  {
                    key: 'hair_length',
                    type: 'select',
                    label_nl: 'Haarlengte',
                    label_en: 'Hair length',
                    options_nl: ['Kort', 'Lang'],
                    options_en: ['Short', 'Long'],
                  },
                ],
              },
            },
            error: null,
          });
        case 'services':
          return makeQueryChain({
            data: [
              {
                id: 'svc-1',
                venue_id: 'venue-salon-1',
                name: 'Knippen & drogen',
                description: '',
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
        case 'customer_series':
          return makeQueryChain({
            data: [
              {
                id: 'ser-1',
                venue_id: 'venue-salon-1',
                customer_id: 'cust-user-1',
                bundle_id: 'bun-1',
                service_id: 'svc-1',
                total_sessions: 5,
                remaining_sessions: 3,
                expires_at: null,
                status: 'active',
              },
            ],
            error: null,
          });
        default:
          return makeQueryChain({ data: [], error: null });
      }
    });

    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'get_venue_bookable_staff') {
        return Promise.resolve({
          data: [{ staff_id: 'staff-lien', display_name: 'Lien' }],
          error: null,
        });
      }
      if (fn === 'first_available_slot') {
        return Promise.resolve({
          data: [
            {
              slot_date: '2027-01-12',
              slot_start: '2027-01-12T09:00:00.000Z',
              slot_end: '2027-01-12T09:45:00.000Z',
              recommended_staff_id: 'staff-lien',
              recommended_resource_id: 'chair-1',
              remaining_capacity: 1,
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: [], error: null });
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

    // Open appointment booking sheet via primary CTA (P07b #7)
    fireEvent.click(await screen.findByTestId('hub-cta-primary'));

    expect(await screen.findByTestId('booking-staff-select')).toBeInTheDocument();
    expect(screen.getByTestId('booking-series-select')).toBeInTheDocument();
    expect(screen.getByTestId('extra-field-hair_length')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('booking-first-free'));
    expect(await screen.findByText('Eerste vrije plek geselecteerd.')).toBeInTheDocument();
  });

  it('Studio shows no-show counter badge, approves group request, and saves 48h cancel window in settings', async () => {
    fromMock.mockImplementation((table: string) => {
      switch (table) {
        case 'venues':
          return makeQueryChain({
            data: { id: 'venue-cafe-1', name: 'Café De Linde', slug: 'cafe-de-linde', business_type: 'horeca' },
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
        default:
          return makeQueryChain({ data: [], error: null });
      }
    });

    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'get_venue_bookings_with_meta') {
        return Promise.resolve({
          data: [
            {
              id: 'bk-grp-1',
              venue_id: 'venue-cafe-1',
              customer_id: 'cust-9',
              customer_display_name: 'Koen',
              customer_no_show_count: 2,
              kind: 'table',
              service_id: null,
              service_name: null,
              staff_id: null,
              staff_name: null,
              resource_id: null,
              resource_name: null,
              series_id: null,
              series_remaining: null,
              start_at: '2027-01-14T18:00:00.000Z',
              end_at: '2027-01-14T20:00:00.000Z',
              party_size: 10,
              status: 'requested',
              notes: 'Verjaardag',
              place_preference: 'Terras',
              wishes: [],
              is_group_request: true,
              duo_booking: false,
              recurrence_rule: null,
              extra_fields: {},
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: { ok: true }, error: null });
    });

    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/studio/cafe-de-linde']}>
          <Routes>
            <Route path="/studio/:slug" element={<StudioPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    expect(await screen.findByTestId('booking-noshow-badge')).toHaveTextContent(
      '2× niet opgedaagd',
    );
    fireEvent.click(screen.getByTestId('booking-approve'));
    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith('update_booking_status', {
        p_booking_id: 'bk-grp-1',
        p_status: 'confirmed',
      });
    });

    // Switch to Reserveren instellen & save 48h cancel window
    fireEvent.click(screen.getByRole('tab', { name: 'Reserveren instellen' }));
    fireEvent.click(await screen.findByTestId('settings-cancel-hours-48'));
    fireEvent.click(screen.getByTestId('settings-save'));

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        'save_venue_booking_settings',
        expect.objectContaining({
          p_venue_id: 'venue-cafe-1',
          p_booking: expect.objectContaining({ free_cancel_hours: 48 }),
        }),
      );
    });
  });
});
