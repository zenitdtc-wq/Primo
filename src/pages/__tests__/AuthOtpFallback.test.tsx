import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

import { AuthCallbackPage } from '@/pages/AuthCallbackPage';
import { LoginPage } from '@/pages/LoginPage';

function renderWithRoutes(initialEntry: string) {
  return render(
    <LocaleProvider initialLocale="nl-BE">
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="/me" element={<div data-testid="landed-me">Mijn profiel</div>} />
          <Route path="/v/:slug" element={<div data-testid="landed-venue">Zaak</div>} />
        </Routes>
      </MemoryRouter>
    </LocaleProvider>,
  );
}

describe('P03 — Auth code fallback, 6–10 digit OTP, clear errors & logging', () => {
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
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('AuthCallbackPage shows code fallback on missing PKCE verifier, strips ?code=, never logs sensitive data, and redirects to next', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.history.replaceState(null, '', '/auth/callback?code=secret-pkce-code&next=%2Fv%2Fcafe-de-linde');
    exchangeCodeForSessionMock.mockResolvedValue({
      error: {
        code: 'pkce_code_verifier_not_found',
        status: 400,
        message: 'both auth code and code verifier should be non-empty',
      },
    });

    renderWithRoutes('/auth/callback?code=secret-pkce-code&next=%2Fv%2Fcafe-de-linde');

    const banner = await screen.findByTestId('auth-callback-error');
    expect(banner).toHaveTextContent(
      'Deze link werkt niet in deze browser. Typ de code uit je mail hieronder, of open de link in de browser waar je hem aanvroeg.',
    );
    // Raw Supabase error must NOT be shown to the user
    expect(document.body.textContent).not.toContain('code verifier');

    // ?code= must be removed from the address bar while preserving ?next=
    expect(window.location.search).not.toContain('code=');
    expect(window.location.search).toContain('next=%2Fv%2Fcafe-de-linde');

    // Console log must contain error code & message, never the ?code= value
    expect(consoleSpy).toHaveBeenCalled();
    const loggedText = JSON.stringify(consoleSpy.mock.calls);
    expect(loggedText).toContain('pkce_code_verifier_not_found');
    expect(loggedText).toContain('both auth code and code verifier should be non-empty');
    expect(loggedText).not.toContain('secret-pkce-code');

    // Unknown email (other browser) -> shows BOTH email input and code input + resend button
    const emailInput = screen.getByTestId('auth-email-input');
    const codeInput = screen.getByTestId('auth-code-input');
    expect(codeInput.getAttribute('maxlength')).toBeNull();
    expect(codeInput).toHaveAttribute('inputmode', 'numeric');
    expect(codeInput).toHaveAttribute('autocomplete', 'one-time-code');
    expect(screen.getByTestId('auth-resend-code-btn')).toHaveTextContent('Stuur een nieuwe code');

    fireEvent.change(emailInput, { target: { value: 'klant@voorbeeld.be' } });
    fireEvent.change(codeInput, { target: { value: '1234 5678' } });
    fireEvent.click(screen.getByTestId('auth-verify-code-btn'));

    await waitFor(() => {
      expect(verifyOtpMock).toHaveBeenCalledWith({
        email: 'klant@voorbeeld.be',
        token: '12345678',
        type: 'email',
      });
    });

    expect(await screen.findByTestId('landed-venue')).toBeInTheDocument();
  });

  it('AuthCallbackPage hides email field when email is remembered in sessionStorage (same browser) and submits only the code', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    rememberPendingAuthEmail('bekend@voorbeeld.be');
    exchangeCodeForSessionMock.mockResolvedValue({
      error: { code: 'otp_expired', status: 400, message: 'Token has expired' },
    });

    renderWithRoutes('/auth/callback?code=expired-code&next=%2Fme');

    await screen.findByTestId('auth-callback-error');
    expect(screen.queryByTestId('auth-email-input')).not.toBeInTheDocument();

    const codeInput = screen.getByTestId('auth-code-input');
    fireEvent.change(codeInput, { target: { value: '87654321' } });
    fireEvent.click(screen.getByTestId('auth-verify-code-btn'));

    await waitFor(() => {
      expect(verifyOtpMock).toHaveBeenCalledWith({
        email: 'bekend@voorbeeld.be',
        token: '87654321',
        type: 'email',
      });
    });

    expect(await screen.findByTestId('landed-me')).toBeInTheDocument();
  });

  it('AuthCallbackPage logs URL error/error_description without showing raw description and opens code fallback', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    renderWithRoutes(
      '/auth/callback?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
    );

    const banner = await screen.findByTestId('auth-callback-error');
    expect(banner).toHaveTextContent('Deze link werkt niet in deze browser.');
    expect(document.body.textContent).not.toContain('Email link is invalid or has expired');

    const loggedText = JSON.stringify(consoleSpy.mock.calls);
    expect(loggedText).toContain('otp_expired');
    expect(loggedText).toContain('Email link is invalid or has expired');
  });

  it('LoginPage shows code input on the same screen with spam hint, 60s resend countdown, and forwards full 6- and 8-digit codes to verifyOtp', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    renderWithRoutes('/login');

    fireEvent.change(screen.getByTestId('auth-email-input'), {
      target: { value: 'klant@voorbeeld.be' },
    });
    fireEvent.click(screen.getByTestId('auth-send-code-btn'));

    await waitFor(() => {
      expect(signInWithOtpMock).toHaveBeenCalledTimes(1);
    });

    // Only email stored in sessionStorage (no tokens/codes)
    expect(window.sessionStorage.getItem('primo:pending-auth-email')).toBe('klant@voorbeeld.be');

    // Same screen: email input remains present, code input + spam hint appear directly
    expect(screen.getByTestId('auth-email-input')).toHaveValue('klant@voorbeeld.be');
    expect(screen.getByTestId('auth-spam-hint')).toHaveTextContent(
      'Niets gekregen? Kijk ook in je spam.',
    );

    const resendBtn = await screen.findByTestId('auth-resend-code-btn');
    expect(resendBtn).toBeDisabled();
    expect(resendBtn).toHaveTextContent(/Stuur een nieuwe code \(\d+s\)/);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(resendBtn).toBeDisabled();
    expect(resendBtn).toHaveTextContent(/Stuur een nieuwe code \(5[0-5]s\)/);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(resendBtn).not.toBeDisabled();
    expect(resendBtn).toHaveTextContent('Stuur een nieuwe code');

    const codeInput = screen.getByTestId('auth-code-input');
    expect(codeInput.getAttribute('maxlength')).toBeNull();
    expect(codeInput).toHaveAttribute('inputmode', 'numeric');
    expect(codeInput).toHaveAttribute('autocomplete', 'one-time-code');

    // 1) 6-digit code with spaces -> full 6 digits sent to verifyOtp
    verifyOtpMock.mockResolvedValueOnce({
      error: { status: 429, code: 'over_request_rate_limit', message: 'Rate limit exceeded' },
    });
    fireEvent.paste(codeInput, {
      clipboardData: { getData: () => '123 456' },
    });
    expect(codeInput).toHaveValue('123456');
    fireEvent.click(screen.getByTestId('auth-verify-code-btn'));

    await waitFor(() => {
      expect(verifyOtpMock).toHaveBeenCalledWith({
        email: 'klant@voorbeeld.be',
        token: '123456',
        type: 'email',
      });
    });
    // Non invalid/expired error must NOT retry with type 'signup'
    expect(verifyOtpMock).toHaveBeenCalledTimes(1);

    // 2) 8-digit code with spaces -> full 8 digits sent to verifyOtp (not truncated to 6)
    verifyOtpMock.mockResolvedValueOnce({ error: null });
    fireEvent.paste(codeInput, {
      clipboardData: { getData: () => '1234 5678' },
    });
    expect(codeInput).toHaveValue('12345678');
    fireEvent.click(screen.getByTestId('auth-verify-code-btn'));

    await waitFor(() => {
      expect(verifyOtpMock).toHaveBeenLastCalledWith({
        email: 'klant@voorbeeld.be',
        token: '12345678',
        type: 'email',
      });
    });

    expect(await screen.findByTestId('landed-me')).toBeInTheDocument();
    pauseSpy.mockRestore();
  });

  it('verifyOtp retries exactly once with type signup ONLY on invalid/expired error and never logs email or code', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    verifyOtpMock
      .mockResolvedValueOnce({
        error: { code: 'otp_expired', status: 403, message: 'Token has expired or is invalid' },
      })
      .mockResolvedValueOnce({ error: null });

    renderWithRoutes('/login');
    fireEvent.click(screen.getByTestId('auth-have-code-btn'));
    fireEvent.change(screen.getByTestId('auth-email-input'), {
      target: { value: 'nieuw@voorbeeld.be' },
    });
    fireEvent.change(screen.getByTestId('auth-code-input'), {
      target: { value: '99887766' },
    });
    fireEvent.click(screen.getByTestId('auth-verify-code-btn'));

    await waitFor(() => {
      expect(verifyOtpMock).toHaveBeenCalledTimes(2);
    });
    expect(verifyOtpMock).toHaveBeenNthCalledWith(1, {
      email: 'nieuw@voorbeeld.be',
      token: '99887766',
      type: 'email',
    });
    expect(verifyOtpMock).toHaveBeenNthCalledWith(2, {
      email: 'nieuw@voorbeeld.be',
      token: '99887766',
      type: 'signup',
    });

    const loggedText = JSON.stringify(consoleSpy.mock.calls);
    expect(loggedText).toContain('otp_expired');
    expect(loggedText).not.toContain('nieuw@voorbeeld.be');
    expect(loggedText).not.toContain('99887766');

    expect(await screen.findByTestId('landed-me')).toBeInTheDocument();
    pauseSpy.mockRestore();
  });

  it('LoginPage shows dedicated retry-in-a-minute message on HTTP 500 from /otp and logs the real error without email', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    signInWithOtpMock.mockResolvedValue({
      error: {
        status: 500,
        code: 'unexpected_failure',
        message: 'Error sending magic link email',
      },
    });

    renderWithRoutes('/login');
    fireEvent.change(screen.getByTestId('auth-email-input'), {
      target: { value: 'gebruiker@voorbeeld.be' },
    });
    fireEvent.click(screen.getByTestId('auth-send-code-btn'));

    const errBanner = await screen.findByTestId('auth-error-banner');
    expect(errBanner).toHaveTextContent(
      'We konden je mail nu niet versturen. Probeer het over een minuut opnieuw.',
    );
    expect(document.body.textContent).not.toContain('Error sending magic link email');

    const loggedText = JSON.stringify(consoleSpy.mock.calls);
    expect(loggedText).toContain('unexpected_failure');
    expect(loggedText).toContain('500');
    expect(loggedText).not.toContain('gebruiker@voorbeeld.be');

    pauseSpy.mockRestore();
  });
});
