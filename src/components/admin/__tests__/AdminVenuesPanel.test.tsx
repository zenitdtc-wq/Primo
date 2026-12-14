import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { IntlProvider } from 'react-intl';
import { MESSAGES } from '@/i18n/messages';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import {
  AdminVenuesPanel,
  buildVenueKitCommand,
  type AdminVenueRow,
} from '@/components/admin/AdminVenuesPanel';
import { AdminPage } from '@/pages/AdminPage';

const mockRpc = vi.fn();
const mockAuthState = {
  loading: false,
  user: { id: 'owner-user-1' } as { id: string } | null,
  profile: {
    id: 'owner-user-1',
    display_name: 'Uitbater Jan',
    phone: null,
    birth_date: null,
    birth_date_locked: false,
    locale: 'nl-BE' as const,
    is_admin: false,
  },
  aal: 'aal2' as const,
  nextAal: 'aal2' as const,
  session: null,
  refreshAuth: vi.fn(),
  signOut: vi.fn(),
};

vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => mockAuthState,
}));

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({ data: [], error: null }),
    })),
  },
}));

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <MemoryRouter>
      <LocaleProvider>
        <IntlProvider locale="nl-BE" messages={MESSAGES['nl-BE']}>
          {ui}
        </IntlProvider>
      </LocaleProvider>
    </MemoryRouter>,
  );
}

describe('AdminVenuesPanel & platform-admin access control', () => {
  const originalClipboard = navigator.clipboard;

  beforeEach(() => {
    vi.restoreAllMocks();
    mockRpc.mockReset();
    mockRpc.mockResolvedValue({ data: [], error: null });
    mockAuthState.profile.is_admin = false;
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: originalClipboard,
    });
  });

  it('formats the kit command exactly as python3 kit.py venue "<naam>" <CODE> "<kleur>" "<sector>"', () => {
    expect(
      buildVenueKitCommand({
        venue_name: 'Bakkerij De Zon',
        primo_code: '7k4q2m',
        accent_color: '#C98B2B',
        sector_label: 'Bakkerij',
      }),
    ).toBe('python3 kit.py venue "Bakkerij De Zon" 7K4Q2M "#C98B2B" "Bakkerij"');

    expect(
      buildVenueKitCommand({
        venue_name: 'Café "De Linde"',
        primo_code: '9A2B3C',
        accent_color: '#E07A5F',
        sector_label: 'Café · Brasserie',
      }),
    ).toBe('python3 kit.py venue "Café \\"De Linde\\"" 9A2B3C "#E07A5F" "Café · Brasserie"');
  });

  it('sorts venues newest first and copies raw Primo-code and kit command', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const rows: AdminVenueRow[] = [
      {
        venue_id: 'v-old',
        venue_name: 'Oude Zaak',
        slug: 'oude-zaak',
        sector_name_nl: 'Kapper',
        sector_name_en: 'Hairdresser',
        sector_slug: 'kapper',
        primo_code: '2A3B4C',
        accent_color: '#A35D6A',
        owner_email: 'oud@example.com',
        created_at: '2026-12-01T09:00:00.000Z',
        status: 'published',
        pilot_status: 'active',
        plan: 'pro',
        is_demo: false,
      },
      {
        venue_id: 'v-new',
        venue_name: 'Bakkerij De Zon',
        slug: 'bakkerij-de-zon',
        sector_name_nl: 'Bakkerij',
        sector_name_en: 'Bakery',
        sector_slug: 'bakkerij',
        primo_code: '7K4Q2M',
        accent_color: '#C98B2B',
        owner_email: 'bakker@example.com',
        created_at: '2026-12-14T11:30:00.000Z',
        status: 'published',
        pilot_status: 'pilot',
        plan: 'start',
        is_demo: false,
      },
    ];

    renderWithIntl(<AdminVenuesPanel venues={rows} />);

    const renderedRows = screen.getAllByRole('row');
    // Row 0 is header; Row 1 must be newest venue ("Bakkerij De Zon")
    expect(renderedRows[1]).toHaveTextContent('Bakkerij De Zon');
    expect(renderedRows[1]).toHaveTextContent('bakker@example.com');
    expect(renderedRows[1]).toHaveTextContent('PR 7K4Q 2M');
    expect(renderedRows[1]).toHaveTextContent('Pilot');
    expect(renderedRows[2]).toHaveTextContent('Oude Zaak');

    fireEvent.click(screen.getByTestId('admin-venue-copy-code-bakkerij-de-zon'));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('7K4Q2M');
    });
    expect(screen.getByTestId('admin-venue-copy-code-bakkerij-de-zon')).toHaveTextContent(
      'Gekopieerd',
    );

    fireEvent.click(screen.getByTestId('admin-venue-copy-kit-bakkerij-de-zon'));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        'python3 kit.py venue "Bakkerij De Zon" 7K4Q2M "#C98B2B" "Bakkerij"',
      );
    });
  });

  it('blocks a venue owner (is_admin=false) from reading AdminPage or calling admin_list_venues', () => {
    mockAuthState.profile.is_admin = false;
    renderWithIntl(<AdminPage />);

    expect(screen.getByTestId('admin-access-denied')).toBeInTheDocument();
    expect(screen.queryByTestId('admin-tab-venues')).not.toBeInTheDocument();
    expect(screen.queryByTestId('admin-venues-panel')).not.toBeInTheDocument();
    expect(mockRpc).not.toHaveBeenCalledWith('admin_list_venues');
  });
});
