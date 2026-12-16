import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { rememberPendingAuthEmail } from '@/lib/authOtp';

const {
  signInWithOtpMock,
  verifyOtpMock,
  exchangeCodeForSessionMock,
  getSessionMock,
  rpcMock,
  refreshAuthMock,
} = vi.hoisted(() => ({
  signInWithOtpMock: vi.fn(),
  verifyOtpMock: vi.fn(),
  exchangeCodeForSessionMock: vi.fn(),
  getSessionMock: vi.fn(),
  rpcMock: vi.fn(),
  refreshAuthMock: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  turnstileSiteKey: '',
  supabase: {
    rpc: rpcMock,
    auth: {
      signInWithOtp: signInWithOtpMock,
      verifyOtp: verifyOtpMock,
      exchangeCodeForSession: exchangeCodeForSessionMock,
      getSession: getSessionMock,
    },
  },
}));

vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({
    loading: false,
    session: null,
    user: null,
    profile: null,
    myVenues: [],
    myVenuesLoaded: true,
    aal: null,
    nextAal: null,
    refreshAuth: refreshAuthMock,
    signOut: vi.fn(),
  }),
}));

import { AuthConfirmPage } from '@/pages/AuthConfirmPage';
import { AuthCallbackPage } from '@/pages/AuthCallbackPage';
import { LoginPage } from '@/pages/LoginPage';

function renderWithRoutes(initialEntry: string) {
  return render(
    <LocaleProvider initialLocale="nl-BE">
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/" element={<div data-testid="landed-home">Home</div>} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="/auth/confirm" element={<AuthConfirmPage />} />
          <Route path="/me" element={<div data-testid="landed-me">Mijn profiel</div>} />
          <Route path="/v/:slug" element={<div data-testid="landed-venue">Zaak</div>} />
          <Route path="/studio/:slug" element={<div data-testid="landed-studio">Studio</div>} />
        </Routes>
      </MemoryRouter>
    </LocaleProvider>,
  );
}

describe('P03b — /auth/confirm (token_hash, mailscanner guard, redirect_to, 123456 placeholder)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockReturnValue({ matches: true }),
    });
    signInWithOtpMock.mockResolvedValue({ error: null });
    verifyOtpMock.mockResolvedValue({ error: null });
    exchangeCodeForSessionMock.mockResolvedValue({ error: null });
    getSessionMock.mockResolvedValue({ data: { session: null }, error: null });
    rpcMock.mockResolvedValue({ data: [], error: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does NOT call verifyOtp automatically on load, verifies on button click, strips query, and uses post-login redirect when next/redirect_to absent', async () => {
    window.history.replaceState(null, '', '/auth/confirm?token_hash=secret-token-hash&type=email');
    rpcMock.mockResolvedValueOnce({
      data: [
        {
          venue_id: 'v-1',
          role: 'owner',
          name: 'Café De Linde',
          slug: 'cafe-de-linde',
          primo_code: 'LINDE1',
          look_slug: 'bistro',
          accent_color: '#E07A5F',
          status: 'published',
          pilot_status: 'pilot',
          sector_name_nl: 'Café',
          sector_name_en: 'Café',
          category_id: null,
          business_type: 'horeca',
          created_at: '2026-12-01T00:00:00Z',
        },
      ],
      error: null,
    });

    renderWithRoutes('/auth/confirm?token_hash=secret-token-hash&type=email');

    const btn = screen.getByTestId('auth-confirm-btn');
    expect(btn).toHaveTextContent('Inloggen bij Primo');
    // Mailscanner protection: verifyOtp must NOT have been called on mount
    expect(verifyOtpMock).not.toHaveBeenCalled();

    fireEvent.click(btn);

    await waitFor(() => {
      expect(verifyOtpMock).toHaveBeenCalledWith({
        token_hash: 'secret-token-hash',
        type: 'email',
      });
    });

    // Owner with one active venue goes straight to their studio (same as regular login)
    expect(await screen.findByTestId('landed-studio')).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  it('passes through type=signup and type=magiclink, defaults unknown type to email, and honors allowed redirect_to', async () => {
    renderWithRoutes(
      '/auth/confirm?token_hash=hash-signup&type=signup&redirect_to=https%3A%2F%2Fprimoapp.org%2Fauth%2Fcallback%3Fnext%3D%252Fv%252Fcafe-de-linde',
    );
    fireEvent.click(screen.getByTestId('auth-confirm-btn'));

    await waitFor(() => {
      expect(verifyOtpMock).toHaveBeenCalledWith({
        token_hash: 'hash-signup',
        type: 'signup',
      });
    });
    expect(await screen.findByTestId('landed-venue')).toBeInTheDocument();
  });

  it('passes through type=magiclink and rejects disallowed redirect_to origin to /', async () => {
    renderWithRoutes(
      '/auth/confirm?token_hash=hash-magic&type=magiclink&redirect_to=https%3A%2F%2Fevil.example%2Fphish',
    );
    fireEvent.click(screen.getByTestId('auth-confirm-btn'));

    await waitFor(() => {
      expect(verifyOtpMock).toHaveBeenCalledWith({
        token_hash: 'hash-magic',
        type: 'magiclink',
      });
    });
    expect(await screen.findByTestId('landed-home')).toBeInTheDocument();
  });

  it('falls back to / when next is unsafe (protocol-relative //evil.example)', async () => {
    renderWithRoutes('/auth/confirm?token_hash=hash-x&type=weird&next=//evil.example');
    fireEvent.click(screen.getByTestId('auth-confirm-btn'));

    await waitFor(() => {
      expect(verifyOtpMock).toHaveBeenCalledWith({
        token_hash: 'hash-x',
        type: 'email',
      });
    });
    expect(await screen.findByTestId('landed-home')).toBeInTheDocument();
  });

  it('on verifyOtp failure shows exact message, code-vangnet with 123456 placeholder, resend button, strips token_hash, and never logs token_hash', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.history.replaceState(null, '', '/auth/confirm?token_hash=secret-expired-hash&type=email&next=%2Fme');

    verifyOtpMock
      .mockResolvedValueOnce({
        error: { code: 'otp_expired', status: 403, message: 'Email link is invalid or has expired' },
      })
      .mockResolvedValueOnce({ error: null });

    renderWithRoutes('/auth/confirm?token_hash=secret-expired-hash&type=email&next=%2Fme');
    fireEvent.click(screen.getByTestId('auth-confirm-btn'));

    const banner = await screen.findByTestId('auth-confirm-error');
    expect(banner).toHaveTextContent('Deze link is al gebruikt of verlopen. Vraag een nieuwe code aan.');
    expect(screen.getByTestId('auth-resend-code-btn')).toHaveTextContent('Stuur een nieuwe code');

    // token_hash must be stripped from the address bar and never logged
    expect(window.location.search).not.toContain('token_hash=');
    const loggedText = JSON.stringify(consoleSpy.mock.calls);
    expect(loggedText).toContain('otp_expired');
    expect(loggedText).not.toContain('secret-expired-hash');

    const codeInput = screen.getByTestId('auth-code-input');
    expect(codeInput).toHaveAttribute('placeholder', '123456');

    fireEvent.change(screen.getByTestId('auth-email-input'), {
      target: { value: 'klant@voorbeeld.be' },
    });
    fireEvent.change(codeInput, { target: { value: '654321' } });
    fireEvent.click(screen.getByTestId('auth-verify-code-btn'));

    await waitFor(() => {
      expect(verifyOtpMock).toHaveBeenLastCalledWith({
        email: 'klant@voorbeeld.be',
        token: '654321',
        type: 'email',
      });
    });
    expect(await screen.findByTestId('landed-me')).toBeInTheDocument();
  });

  it('shows 123456 placeholder on LoginPage and AuthCallbackPage', async () => {
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const { unmount } = renderWithRoutes('/login');
    fireEvent.click(screen.getByTestId('auth-have-code-btn'));
    expect(screen.getByTestId('auth-code-input')).toHaveAttribute('placeholder', '123456');
    unmount();
    pauseSpy.mockRestore();

    vi.spyOn(console, 'error').mockImplementation(() => {});
    rememberPendingAuthEmail('klant@voorbeeld.be');
    exchangeCodeForSessionMock.mockResolvedValueOnce({
      error: { code: 'otp_expired', status: 400, message: 'expired' },
    });
    renderWithRoutes('/auth/callback?code=bad');
    await screen.findByTestId('auth-callback-error');
    expect(screen.getByTestId('auth-code-input')).toHaveAttribute('placeholder', '123456');
  });
});
