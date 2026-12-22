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
      phone: null as string | null,
      birth_date: null as string | null,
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

function setupBaseQueries(updateSpy?: ReturnType<typeof vi.fn>) {
  const onUpdate = updateSpy ?? vi.fn().mockResolvedValue({ error: null });
  fromMock.mockImplementation((table: string) => {
    if (table === 'profiles') {
      return {
        update: (payload: Record<string, unknown>) => ({
          eq: (col: string, val: string) => onUpdate(payload, col, val),
        }),
        // P10: general push switch (profiles.push_enabled)
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: { push_enabled: true }, error: null }),
          }),
        }),
      };
    }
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
  return onUpdate;
}

function renderProfile(initialLocale: 'nl-BE' | 'en' = 'nl-BE') {
  return render(
    <LocaleProvider initialLocale={initialLocale}>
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
      phone: null as string | null,
      birth_date: null as string | null,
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
    expect(rpcMock).not.toHaveBeenCalledWith('anonymize_my_account');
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

describe('ProfilePage — birth date via day/month/year selects (P04)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.loading = false;
    mockAuthState.user = { id: 'user-1111', email: 'klant@example.com' };
    mockAuthState.profile = {
      id: 'user-1111',
      display_name: 'Jan Klant',
      phone: null as string | null,
      birth_date: null as string | null,
      birth_date_locked: false,
      locale: 'nl-BE',
      is_admin: false,
    };
    setupBaseQueries();
  });

  it('starts empty with 3 native selects, shows optional age hint, and allows saving without birth date', async () => {
    const updateSpy = setupBaseQueries();
    renderProfile('nl-BE');

    const daySel = screen.getByTestId('birthdate-day') as HTMLSelectElement;
    const monthSel = screen.getByTestId('birthdate-month') as HTMLSelectElement;
    const yearSel = screen.getByTestId('birthdate-year') as HTMLSelectElement;

    expect(daySel.tagName).toBe('SELECT');
    expect(monthSel.tagName).toBe('SELECT');
    expect(yearSel.tagName).toBe('SELECT');
    expect(daySel.value).toBe('');
    expect(monthSel.value).toBe('');
    expect(yearSel.value).toBe('');
    expect(screen.queryByTestId('birthdate-clear')).not.toBeInTheDocument();
    expect(screen.getByTestId('birthdate-hint')).toHaveTextContent(
      'Alleen nodig voor aanbod met leeftijdsgrens (bv. alcohol).',
    );

    // Year dropdown runs descending from (currentYear - 13) down to 1920
    const yearValues = Array.from(yearSel.options)
      .slice(1)
      .map((o) => Number(o.value));
    expect(yearValues[0]).toBe(new Date().getFullYear() - 13);
    expect(yearValues[yearValues.length - 1]).toBe(1920);

    // Optional: saving without selecting a birth date still succeeds and omits birth_date
    fireEvent.click(screen.getByTestId('profile-save-btn'));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledTimes(1);
    });
    expect(updateSpy.mock.calls[0]?.[0]).toEqual({
      display_name: 'Jan Klant',
      locale: 'nl-BE',
    });
  });

  it('adjusts February days for leap years (2004 = 29, 2005 = 28) and clears invalid day on year switch', () => {
    renderProfile('nl-BE');

    const daySel = screen.getByTestId('birthdate-day') as HTMLSelectElement;
    const monthSel = screen.getByTestId('birthdate-month') as HTMLSelectElement;
    const yearSel = screen.getByTestId('birthdate-year') as HTMLSelectElement;

    fireEvent.change(monthSel, { target: { value: '2' } });
    fireEvent.change(yearSel, { target: { value: '2004' } });
    expect(daySel.options.length - 1).toBe(29);

    fireEvent.change(daySel, { target: { value: '29' } });
    expect(daySel.value).toBe('29');

    // Switch to non-leap year 2005 -> 28 days and day resets to empty
    fireEvent.change(yearSel, { target: { value: '2005' } });
    expect(daySel.options.length - 1).toBe(28);
    expect(daySel.value).toBe('');
  });

  it('allows clearing a chosen date with "Wissen" and saves 14/maart/1987 as ISO 1987-03-14', async () => {
    const updateSpy = setupBaseQueries();
    renderProfile('nl-BE');

    const daySel = screen.getByTestId('birthdate-day') as HTMLSelectElement;
    const monthSel = screen.getByTestId('birthdate-month') as HTMLSelectElement;
    const yearSel = screen.getByTestId('birthdate-year') as HTMLSelectElement;

    fireEvent.change(daySel, { target: { value: '14' } });
    fireEvent.change(monthSel, { target: { value: '3' } });
    fireEvent.change(yearSel, { target: { value: '1987' } });

    const clearBtn = screen.getByTestId('birthdate-clear');
    expect(clearBtn).toHaveTextContent('Wissen');
    fireEvent.click(clearBtn);
    expect(daySel.value).toBe('');
    expect(monthSel.value).toBe('');
    expect(yearSel.value).toBe('');
    expect(screen.queryByTestId('birthdate-clear')).not.toBeInTheDocument();

    // Re-select 14 / maart / 1987 and save
    fireEvent.change(daySel, { target: { value: '14' } });
    fireEvent.change(monthSel, { target: { value: '3' } });
    fireEvent.change(yearSel, { target: { value: '1987' } });

    fireEvent.click(screen.getByTestId('profile-save-btn'));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledTimes(1);
    });
    expect(updateSpy.mock.calls[0]?.[0]).toMatchObject({
      birth_date: '1987-03-14',
    });
  });

  it('blocks partial birth date with translated error in nl-BE and en', () => {
    const updateSpy = setupBaseQueries();
    const { unmount } = renderProfile('nl-BE');

    fireEvent.change(screen.getByTestId('birthdate-day'), { target: { value: '14' } });
    fireEvent.change(screen.getByTestId('birthdate-month'), { target: { value: '3' } });
    fireEvent.click(screen.getByTestId('profile-save-btn'));

    expect(screen.getByTestId('birthdate-error')).toHaveTextContent(
      'Kies dag, maand en jaar voor je geboortedatum.',
    );
    expect(updateSpy).not.toHaveBeenCalled();

    unmount();
    renderProfile('en');
    expect(screen.getByTestId('birthdate-hint')).toHaveTextContent(
      'Only needed for age-restricted items (e.g. alcohol).',
    );
    fireEvent.change(screen.getByTestId('birthdate-day'), { target: { value: '14' } });
    fireEvent.click(screen.getByTestId('profile-save-btn'));

    expect(screen.getByTestId('birthdate-error')).toHaveTextContent(
      'Select day, month, and year for your date of birth.',
    );
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('pre-fills and disables selects when birth_date_locked is true (no clear button)', () => {
    mockAuthState.profile = {
      ...mockAuthState.profile,
      birth_date: '1987-03-14',
      birth_date_locked: true,
    };
    renderProfile('nl-BE');

    const daySel = screen.getByTestId('birthdate-day') as HTMLSelectElement;
    const monthSel = screen.getByTestId('birthdate-month') as HTMLSelectElement;
    const yearSel = screen.getByTestId('birthdate-year') as HTMLSelectElement;

    expect(daySel.value).toBe('14');
    expect(monthSel.value).toBe('3');
    expect(yearSel.value).toBe('1987');
    expect(daySel).toBeDisabled();
    expect(monthSel).toBeDisabled();
    expect(yearSel).toBeDisabled();
    expect(screen.queryByTestId('birthdate-clear')).not.toBeInTheDocument();
  });
});
