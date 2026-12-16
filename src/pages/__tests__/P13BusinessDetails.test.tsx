import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { getLocalSeedCategories } from '@/lib/categories';

const { rpcMock, fromMock, refreshAuthMock, mockAuthState } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  fromMock: vi.fn(),
  refreshAuthMock: vi.fn().mockResolvedValue(undefined),
  mockAuthState: {
    loading: false,
    user: { id: 'owner-1', email: 'login@zaak.be' } as { id: string; email: string } | null,
    profile: {
      id: 'owner-1',
      display_name: 'Sofie Uitbater',
      phone: null,
      birth_date: null,
      birth_date_locked: false,
      locale: 'nl-BE' as const,
      is_admin: false,
    },
    myVenues: [] as unknown[],
    myVenuesLoaded: true,
    aal: 'aal1' as 'aal1' | 'aal2' | null,
  },
}));

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  turnstileSiteKey: '',
  supabase: {
    rpc: rpcMock,
    from: fromMock,
    auth: {
      mfa: {
        listFactors: vi.fn().mockResolvedValue({ data: { totp: [] }, error: null }),
        enroll: vi.fn().mockResolvedValue({ data: null, error: null }),
      },
    },
  },
}));

vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({
    ...mockAuthState,
    session: mockAuthState.user ? { user: mockAuthState.user } : null,
    nextAal: mockAuthState.aal,
    refreshAuth: refreshAuthMock,
    signOut: vi.fn(),
  }),
}));

import { SignupPage } from '@/pages/SignupPage';
import { PrimoHeader } from '@/components/PrimoHeader';
import { StudioBusinessDetailsPanel } from '@/components/studio/StudioBusinessDetailsPanel';
import { StudioTrialKboBanner } from '@/components/studio/StudioTrialKboBanner';
import { AdminVenuesPanel, type AdminVenueRow } from '@/components/admin/AdminVenuesPanel';
import { isValidKbo } from '@/lib/kbo';

const SEED_CATEGORIES = getLocalSeedCategories();

function setupCategoriesMock() {
  fromMock.mockImplementation((table: string) => {
    if (table === 'categories') {
      return {
        select: () => ({
          order: () => ({
            range: (from: number, to: number) =>
              Promise.resolve({ data: SEED_CATEGORIES.slice(from, to + 1), error: null }),
          }),
        }),
      };
    }
    return {
      select: () => Promise.resolve({ data: [], error: null }),
    };
  });
}

describe('P13 — Zaakgegevens bij aanmaken, Studio settings, Trial KBO & Admin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mockAuthState.user = { id: 'owner-1', email: 'login@zaak.be' };
    mockAuthState.myVenues = [];
    mockAuthState.aal = 'aal1';
    setupCategoriesMock();
  });

  it('Signup pre-fills ONLY private Primo email (public email stays empty) and submits full details with BE KBO', async () => {
    rpcMock.mockResolvedValueOnce({
      data: { id: 'v-1', slug: 'bakkerij-zon', name: 'Bakkerij Zon', primo_code: 'AB12CD' },
      error: null,
    });

    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/signup?category=cafe']}>
          <Routes>
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/studio/:slug" element={<div data-testid="studio-created">OK</div>} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    const form = await screen.findByTestId('signup-onboarding-form');

    // Public email MUST default to empty; private Primo email MUST default to login email
    expect((screen.getByTestId('signup-public-email') as HTMLInputElement).value).toBe('');
    expect((screen.getByTestId('signup-primo-email') as HTMLInputElement).value).toBe('login@zaak.be');

    fireEvent.change(screen.getByTestId('signup-business-name'), { target: { value: 'Bakkerij Zon' } });
    fireEvent.change(screen.getByTestId('signup-city'), { target: { value: 'Turnhout' } });
    fireEvent.change(screen.getByTestId('signup-phone'), { target: { value: '014 41 23 45' } });
    fireEvent.click(screen.getByTestId('signup-whatsapp-same'));
    fireEvent.click(screen.getByTestId('signup-billing-email-toggle'));
    fireEvent.change(screen.getByTestId('signup-billing-email'), {
      target: { value: 'facturen@bakkerijzon.be' },
    });
    fireEvent.change(screen.getByTestId('signup-kbo'), { target: { value: 'BE0403.199.702' } });
    fireEvent.change(screen.getByTestId('signup-legal-name'), { target: { value: 'Bakkerij Zon BV' } });
    fireEvent.change(screen.getByTestId('signup-billing-address'), {
      target: { value: 'Grote Markt 12, 2300 Turnhout' },
    });

    fireEvent.submit(form);

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        'create_venue_onboarding',
        expect.objectContaining({
          p_name: 'Bakkerij Zon',
          p_city: 'Turnhout',
          p_public_email: null,
          p_phone: '014 41 23 45',
          p_whatsapp: '014 41 23 45',
          p_primo_email: 'login@zaak.be',
          p_billing_email: 'facturen@bakkerijzon.be',
          p_kbo_number: '0403.199.702',
          p_legal_name: 'Bakkerij Zon BV',
          p_billing_address: 'Grote Markt 12, 2300 Turnhout',
        }),
      );
    });
    expect(await screen.findByTestId('studio-created')).toBeInTheDocument();
  });

  it('Signup allows creating a venue without KBO during trial ("later invullen") and rejects invalid KBO/phone', async () => {
    rpcMock.mockResolvedValueOnce({
      data: { id: 'v-2', slug: 'koffie-nu', name: 'Koffie Nu', primo_code: 'XY98ZT' },
      error: null,
    });

    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/signup?category=cafe']}>
          <Routes>
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/studio/:slug" element={<div data-testid="studio-created">OK</div>} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    const form = await screen.findByTestId('signup-onboarding-form');
    fireEvent.change(screen.getByTestId('signup-business-name'), { target: { value: 'Koffie Nu' } });
    fireEvent.change(screen.getByTestId('signup-city'), { target: { value: 'Turnhout' } });

    // Invalid Belgian phone blocks submission
    fireEvent.change(screen.getByTestId('signup-phone'), { target: { value: '+31 6 12345678' } });
    fireEvent.submit(form);
    expect(await screen.findByTestId('signup-error-banner')).toHaveTextContent('Belgische telefoonnummer');
    expect(rpcMock).not.toHaveBeenCalled();

    // Clear phone, test invalid KBO
    fireEvent.change(screen.getByTestId('signup-phone'), { target: { value: '' } });
    fireEvent.change(screen.getByTestId('signup-kbo'), { target: { value: 'BE0403.199.703' } });
    fireEvent.submit(form);
    expect(await screen.findByTestId('signup-error-banner')).toHaveTextContent('ondernemingsnummer');
    expect(rpcMock).not.toHaveBeenCalled();

    // Tick "Later invullen" -> KBO disabled and cleared -> submits cleanly with p_kbo_number: null
    fireEvent.click(screen.getByTestId('signup-kbo-later'));
    expect(screen.getByTestId('signup-kbo')).toBeDisabled();
    fireEvent.submit(form);

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        'create_venue_onboarding',
        expect.objectContaining({
          p_name: 'Koffie Nu',
          p_kbo_number: null,
        }),
      );
    });
  });

  it('StudioBusinessDetailsPanel hides billing data from staff and enforces 2FA for owner edits', async () => {
    rpcMock.mockResolvedValue({
      data: {
        venue_id: 'v-1',
        public_email: null,
        phone: '014 41 23 45',
        whatsapp: null,
        address: null,
        postcode: null,
        city: 'Turnhout',
        kbo_number: '0403.199.702',
        kbo_status: 'unverified',
        pilot_status: 'pilot',
        plan: 'basis',
        is_demo: false,
        created_at: '2026-12-01T09:00:00Z',
        can_view_billing: false,
        primo_email: null,
        billing_email: null,
        legal_name: null,
        billing_address: null,
      },
      error: null,
    });

    const { rerender } = render(
      <LocaleProvider initialLocale="nl-BE">
        <StudioBusinessDetailsPanel venueId="v-1" isOwner={false} onSaved={vi.fn()} />
      </LocaleProvider>,
    );

    expect(await screen.findByTestId('studio-business-owner-only')).toBeInTheDocument();
    expect(screen.queryByTestId('studio-business-billing-form')).not.toBeInTheDocument();
    expect(screen.queryByTestId('studio-business-primo-email')).not.toBeInTheDocument();

    // Owner at aal1 sees read-only billing + 2FA unlock CTA (cannot edit billing without 2FA)
    rpcMock.mockResolvedValue({
      data: {
        venue_id: 'v-1',
        public_email: 'info@zaak.be',
        phone: '014 41 23 45',
        whatsapp: '014 41 23 45',
        address: 'Grote Markt 1',
        postcode: '2300',
        city: 'Turnhout',
        kbo_number: '0403.199.702',
        kbo_status: 'unverified',
        pilot_status: 'pilot',
        plan: 'basis',
        is_demo: false,
        created_at: '2026-12-01T09:00:00Z',
        can_view_billing: true,
        primo_email: 'login@zaak.be',
        billing_email: 'factuur@zaak.be',
        legal_name: 'Zaak BV',
        billing_address: 'Grote Markt 1, 2300 Turnhout',
      },
      error: null,
    });

    mockAuthState.aal = 'aal1';
    rerender(
      <LocaleProvider initialLocale="nl-BE">
        <StudioBusinessDetailsPanel venueId="v-1" isOwner={true} onSaved={vi.fn()} />
      </LocaleProvider>,
    );

    expect(await screen.findByTestId('studio-business-billing-readonly')).toBeInTheDocument();
    expect(screen.getByTestId('studio-business-unlock-billing')).toBeInTheDocument();
    expect(screen.queryByTestId('studio-business-billing-form')).not.toBeInTheDocument();

    // Owner at aal2 gets editable KBO & billing form
    mockAuthState.aal = 'aal2';
    rerender(
      <LocaleProvider initialLocale="nl-BE">
        <StudioBusinessDetailsPanel venueId="v-1" isOwner={true} onSaved={vi.fn()} />
      </LocaleProvider>,
    );

    const billingForm = await screen.findByTestId('studio-business-billing-form');
    await waitFor(() => {
      expect((screen.getByTestId('studio-business-primo-email') as HTMLInputElement).value).toBe(
        'login@zaak.be',
      );
    });
    fireEvent.change(screen.getByTestId('studio-business-kbo'), {
      target: { value: 'BE1038.239.894' },
    });
    fireEvent.submit(billingForm);

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        'update_venue_business_details',
        expect.objectContaining({
          p_venue_id: 'v-1',
          p_kbo_number: '1038.239.894',
          p_update_billing: true,
        }),
      );
    });
  });

  it('StudioTrialKboBanner shows KBO reminder on days 21, 27, 30 when KBO is missing', () => {
    const onOpen = vi.fn();
    render(
      <LocaleProvider initialLocale="nl-BE">
        <StudioTrialKboBanner
          createdAt="2026-12-01T09:00:00.000Z"
          kboNumber={null}
          pilotStatus="pilot"
          isOwner={true}
          now={new Date('2026-12-27T12:00:00.000Z')}
          onOpenBusinessDetails={onOpen}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId('studio-trial-kbo-banner')).toBeInTheDocument();
    expect(screen.getByTestId('studio-trial-kbo-milestone-27')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('studio-trial-kbo-cta'));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('AdminVenuesPanel renders the KBO ingevuld Ja/Nee column', () => {
    const rows: AdminVenueRow[] = [
      {
        venue_id: 'v-yes',
        venue_name: 'Met KBO',
        slug: 'met-kbo',
        sector_name_nl: 'Bakkerij',
        sector_name_en: 'Bakery',
        sector_slug: 'bakkerij',
        primo_code: '7K4Q2M',
        accent_color: '#C98B2B',
        owner_email: 'a@b.be',
        created_at: '2026-12-14T11:30:00.000Z',
        status: 'published',
        pilot_status: 'pilot',
        plan: 'basis',
        is_demo: false,
        kbo_filled: true,
      },
      {
        venue_id: 'v-no',
        venue_name: 'Zonder KBO',
        slug: 'zonder-kbo',
        sector_name_nl: 'Café',
        sector_name_en: 'Café',
        sector_slug: 'cafe',
        primo_code: '2A3B4C',
        accent_color: '#E07A5F',
        owner_email: 'c@d.be',
        created_at: '2026-12-13T11:30:00.000Z',
        status: 'draft',
        pilot_status: 'pilot',
        plan: 'basis',
        is_demo: false,
        kbo_filled: false,
      },
    ];

    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter>
          <AdminVenuesPanel venues={rows} />
        </MemoryRouter>
      </LocaleProvider>,
    );

    expect(screen.getByText('KBO ingevuld')).toBeInTheDocument();
    expect(screen.getByTestId('admin-venue-kbo-met-kbo')).toHaveTextContent('Ja');
    expect(screen.getByTestId('admin-venue-kbo-zonder-kbo')).toHaveTextContent('Nee');
  });

  it('Uses valid modulo-97 KBO placeholder (BE0000.000.097) on Signup and Studio Gegevens', async () => {
    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/signup?category=cafe']}>
          <Routes>
            <Route path="/signup" element={<SignupPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    const signupKbo = (await screen.findByTestId('signup-kbo')) as HTMLInputElement;
    expect(signupKbo.placeholder).toBe('BE0000.000.097');
    expect(isValidKbo(signupKbo.placeholder)).toBe(true);

    mockAuthState.aal = 'aal2';
    rpcMock.mockResolvedValue({
      data: {
        venue_id: 'v-1',
        public_email: null,
        phone: null,
        whatsapp: null,
        address: null,
        postcode: null,
        city: 'Turnhout',
        kbo_number: null,
        kbo_status: 'unverified',
        pilot_status: 'pilot',
        plan: 'basis',
        is_demo: false,
        created_at: '2026-12-01T09:00:00Z',
        can_view_billing: true,
        primo_email: 'login@zaak.be',
        billing_email: null,
        legal_name: null,
        billing_address: null,
      },
      error: null,
    });

    render(
      <LocaleProvider initialLocale="nl-BE">
        <StudioBusinessDetailsPanel venueId="v-1" isOwner={true} onSaved={vi.fn()} />
      </LocaleProvider>,
    );

    const studioKbo = (await screen.findByTestId('studio-business-kbo')) as HTMLInputElement;
    expect(studioKbo.placeholder).toBe('BE0000.000.097');
    expect(isValidKbo(studioKbo.placeholder)).toBe(true);
  });

  it('PrimoHeader displays "Start je Primo-zaak" (nl-BE) and "Start your Primo venue" (en)', () => {
    const { unmount } = render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter>
          <PrimoHeader />
        </MemoryRouter>
      </LocaleProvider>,
    );

    expect(screen.getByRole('link', { name: 'Start je Primo-zaak' })).toHaveAttribute('href', '/signup');
    expect(screen.queryByText('Maak je eigen Primo')).not.toBeInTheDocument();

    unmount();
    render(
      <LocaleProvider initialLocale="en">
        <MemoryRouter>
          <PrimoHeader />
        </MemoryRouter>
      </LocaleProvider>,
    );

    expect(screen.getByRole('link', { name: 'Start your Primo venue' })).toHaveAttribute('href', '/signup');
    expect(screen.queryByText('Create your Primo')).not.toBeInTheDocument();
  });

  it('Clearing legal_name in Studio Gegevens saves null and renders "—" after reload (not old value)', async () => {
    let persistedLegalName: string | null = 'Oude Onderneming BV';

    const buildDetails = () => ({
      venue_id: 'v-1',
      public_email: 'info@zaak.be',
      phone: '014 41 23 45',
      whatsapp: null,
      address: 'Grote Markt 1',
      postcode: '2300',
      city: 'Turnhout',
      kbo_number: '0403.199.702',
      kbo_status: 'unverified',
      pilot_status: 'pilot',
      plan: 'basis',
      is_demo: false,
      created_at: '2026-12-01T09:00:00Z',
      can_view_billing: true,
      primo_email: 'login@zaak.be',
      billing_email: null,
      legal_name: persistedLegalName,
      billing_address: 'Grote Markt 1, 2300 Turnhout',
    });

    rpcMock.mockImplementation((fn: string, params?: Record<string, unknown>) => {
      if (fn === 'get_venue_business_details') {
        return Promise.resolve({ data: buildDetails(), error: null });
      }
      if (fn === 'update_venue_business_details') {
        if (params?.p_update_billing) {
          persistedLegalName =
            typeof params.p_legal_name === 'string' && params.p_legal_name.trim()
              ? params.p_legal_name.trim()
              : null;
        }
        return Promise.resolve({ data: buildDetails(), error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    mockAuthState.aal = 'aal2';
    const onSaved = vi.fn().mockResolvedValue(undefined);
    const { unmount } = render(
      <LocaleProvider initialLocale="nl-BE">
        <StudioBusinessDetailsPanel venueId="v-1" isOwner={true} onSaved={onSaved} />
      </LocaleProvider>,
    );

    const legalInput = (await screen.findByTestId('studio-business-legal-name')) as HTMLInputElement;
    await waitFor(() => {
      expect(legalInput.value).toBe('Oude Onderneming BV');
    });

    // Clear legal name and save
    fireEvent.change(legalInput, { target: { value: '' } });
    fireEvent.submit(screen.getByTestId('studio-business-billing-form'));

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        'update_venue_business_details',
        expect.objectContaining({
          p_venue_id: 'v-1',
          p_legal_name: null,
          p_update_billing: true,
        }),
      );
    });
    expect(persistedLegalName).toBeNull();
    expect(await screen.findByTestId('studio-business-saved')).toBeInTheDocument();

    // Simulate reload in read-only view (aal1): must show "—" and NOT the old value
    unmount();
    mockAuthState.aal = 'aal1';
    const { unmount: unmountReadonly } = render(
      <LocaleProvider initialLocale="nl-BE">
        <StudioBusinessDetailsPanel venueId="v-1" isOwner={true} onSaved={onSaved} />
      </LocaleProvider>,
    );

    const legalReadonly = await screen.findByTestId('studio-business-legal-name-value');
    expect(legalReadonly).toHaveTextContent('—');
    expect(screen.queryByText('Oude Onderneming BV')).not.toBeInTheDocument();

    // Simulate reload in aal2 edit view: input must remain empty
    unmountReadonly();
    mockAuthState.aal = 'aal2';
    render(
      <LocaleProvider initialLocale="nl-BE">
        <StudioBusinessDetailsPanel venueId="v-1" isOwner={true} onSaved={onSaved} />
      </LocaleProvider>,
    );

    const reloadedInput = (await screen.findByTestId('studio-business-legal-name')) as HTMLInputElement;
    await waitFor(() => {
      expect(reloadedInput.value).toBe('');
    });
  });
});
