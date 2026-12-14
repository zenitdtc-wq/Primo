import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';

const { invokeMock, rpcMock, fromMock, signOutMock, refreshAuthMock, mockAuthState } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  rpcMock: vi.fn(),
  fromMock: vi.fn(),
  signOutMock: vi.fn().mockResolvedValue(undefined),
  refreshAuthMock: vi.fn().mockResolvedValue(undefined),
  mockAuthState: {
    loading: false,
    user: { id: 'user-1111', email: 'klant@example.com' } as { id: string; email: string } | null,
    profile: {
      id: 'user-1111',
      display_name: 'Jan Klant',
      phone: null,
      birth_date: null,
      birth_date_locked: false,
      locale: 'nl-BE' as const,
      is_admin: false,
    },
  },
}));

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    functions: {
      invoke: invokeMock,
    },
    rpc: rpcMock,
    from: fromMock,
  },
}));

vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({
    loading: mockAuthState.loading,
    session: mockAuthState.user ? { user: mockAuthState.user } : null,
    user: mockAuthState.user,
    profile: mockAuthState.profile,
    aal: 'aal1',
    nextAal: 'aal1',
    refreshAuth: refreshAuthMock,
    signOut: signOutMock,
  }),
}));

import { ProfilePage } from '@/pages/ProfilePage';

function setupBaseQueries() {
  fromMock.mockImplementation((table: string) => {
    if (table === 'follows') {
      return {
        select: () => ({
          eq: () => Promise.resolve({ data: [], error: null }),
        }),
      };
    }
    if (table === 'push_subscriptions') {
      return {
        select: () => ({
          eq: () => ({
            order: () => Promise.resolve({ data: [], error: null }),
          }),
        }),
      };
    }
    return {
      select: () => ({
        eq: () => Promise.resolve({ data: [], error: null }),
      }),
    };
  });
}

function renderProfile() {
  return render(
    <LocaleProvider initialLocale="nl-BE">
      <MemoryRouter initialEntries={['/me']}>
        <Routes>
          <Route path="/me" element={<ProfilePage />} />
          <Route path="/" element={<div data-testid="home-landed">Home</div>} />
        </Routes>
      </MemoryRouter>
    </LocaleProvider>,
  );
}

describe('ProfilePage — account delete flow (Bundel 15 dec Part 1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.loading = false;
    mockAuthState.user = { id: 'user-1111', email: 'klant@example.com' };
    mockAuthState.profile = {
      id: 'user-1111',
      display_name: 'Jan Klant',
      phone: null,
      birth_date: null,
      birth_date_locked: false,
      locale: 'nl-BE',
      is_admin: false,
    };
    setupBaseQueries();
  });

  it('asks for confirmation before invoking account-delete and signs out only on success', async () => {
    invokeMock.mockResolvedValueOnce({ data: { ok: true }, error: null });

    renderProfile();

    // Step 1: initial delete button does not invoke Edge Function yet
    fireEvent.click(screen.getByTestId('profile-delete-start'));
    expect(invokeMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('confirm-yes')).toBeInTheDocument();

    // Step 2: confirming invokes account-delete and signs out on { ok: true }
    fireEvent.click(screen.getByTestId('confirm-yes'));

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith('account-delete');
      expect(signOutMock).toHaveBeenCalledWith('global');
      expect(screen.getByTestId('home-landed')).toBeInTheDocument();
    });
    expect(rpcMock).not.toHaveBeenCalledWith('anonymize_my_account');
  });

  it('removes silent RPC fallback: on account-delete failure shows clear error and never signs out', async () => {
    invokeMock.mockResolvedValueOnce({
      data: null,
      error: new Error('FunctionsFetchError: Edge Function not deployed'),
    });

    renderProfile();

    fireEvent.click(screen.getByTestId('profile-delete-start'));
    fireEvent.click(screen.getByTestId('confirm-yes'));

    const errBanner = await screen.findByTestId('profile-delete-error');
    expect(errBanner).toHaveTextContent(
      'Verwijderen lukte niet, probeer later opnieuw of mail hallo@primoapp.org',
    );

    // Must NOT fall back to anonymize_my_account RPC and must NOT sign out or navigate away.
    expect(rpcMock).not.toHaveBeenCalledWith('anonymize_my_account');
    expect(signOutMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId('home-landed')).not.toBeInTheDocument();
  });

  it('also treats missing ok flag from account-delete as failure without signing out', async () => {
    invokeMock.mockResolvedValueOnce({
      data: { ok: false, error: 'deleteUser failed' },
      error: null,
    });

    renderProfile();

    fireEvent.click(screen.getByTestId('profile-delete-start'));
    fireEvent.click(screen.getByTestId('confirm-yes'));

    const errBanner = await screen.findByTestId('profile-delete-error');
    expect(errBanner).toHaveTextContent(
      'Verwijderen lukte niet, probeer later opnieuw of mail hallo@primoapp.org',
    );
    expect(rpcMock).not.toHaveBeenCalled();
    expect(signOutMock).not.toHaveBeenCalled();
  });

  it('prevents platform admins from deleting their own account from the UI', () => {
    mockAuthState.profile = {
      ...mockAuthState.profile,
      is_admin: true,
    };

    renderProfile();

    expect(screen.queryByTestId('profile-delete-start')).not.toBeInTheDocument();
    expect(screen.queryByTestId('confirm-yes')).not.toBeInTheDocument();
    expect(screen.getByTestId('profile-admin-delete-blocked')).toHaveTextContent(
      'Beheerdersaccounts kunnen niet vanuit het profiel verwijderd worden.',
    );
  });
});
