import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { AuthProvider } from '@/auth/AuthProvider';
import { PrimoThemeProvider } from '@/theme/PrimoThemeProvider';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { LandingPage } from '@/pages/LandingPage';
import { GuestClaimPrompt } from '@/components/account/GuestClaimPrompt';
import { useServiceWorkerNavigation } from '@/lib/push/appBadge';

function ServiceWorkerNavigation() {
  useServiceWorkerNavigation();
  return null;
}

// Code-split secondary routes so prerendered `/` stays lean for mobile LCP/Performance (§11.2)
const InstallHelpPage = lazy(() =>
  import('@/pages/InstallHelpPage').then((m) => ({ default: m.InstallHelpPage })),
);
const LoginPage = lazy(() =>
  import('@/pages/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const AuthCallbackPage = lazy(() =>
  import('@/pages/AuthCallbackPage').then((m) => ({ default: m.AuthCallbackPage })),
);
const AuthConfirmPage = lazy(() =>
  import('@/pages/AuthConfirmPage').then((m) => ({ default: m.AuthConfirmPage })),
);
const VenueHubPage = lazy(() =>
  import('@/pages/VenueHubPage').then((m) => ({ default: m.VenueHubPage })),
);
const StudioPage = lazy(() =>
  import('@/pages/StudioPage').then((m) => ({ default: m.StudioPage })),
);
const OwnerAppPage = lazy(() =>
  import('@/pages/OwnerAppPage').then((m) => ({ default: m.OwnerAppPage })),
);
const ProfilePage = lazy(() =>
  import('@/pages/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);
const SignupPage = lazy(() =>
  import('@/pages/SignupPage').then((m) => ({ default: m.SignupPage })),
);
const SectorsPage = lazy(() =>
  import('@/pages/SectorsPage').then((m) => ({ default: m.SectorsPage })),
);
const SectorDetailPage = lazy(() =>
  import('@/pages/SectorDetailPage').then((m) => ({ default: m.SectorDetailPage })),
);
const AdminPage = lazy(() =>
  import('@/pages/AdminPage').then((m) => ({ default: m.AdminPage })),
);
const MyCodePage = lazy(() =>
  import('@/pages/MyCodePage').then((m) => ({ default: m.MyCodePage })),
);
const PrimoCodeResolvePage = lazy(() =>
  import('@/pages/PrimoCodeResolvePage').then((m) => ({ default: m.PrimoCodeResolvePage })),
);
// P14: guest links from the confirmation mail (no login)
const GuestBookingPage = lazy(() =>
  import('@/pages/GuestBookingPage').then((m) => ({ default: m.GuestBookingPage })),
);
const GuestOrderPage = lazy(() =>
  import('@/pages/GuestOrderPage').then((m) => ({ default: m.GuestOrderPage })),
);

// Dev & staging only: never bundled or mounted in production builds (docs/WIRING.md §4, prompts/03d_bedrading.md)
const ENABLE_DEV_WIRES =
  import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEV_WIRES === 'true';
const LazyDevWiresPage = ENABLE_DEV_WIRES
  ? lazy(() => import('@/pages/DevWiresPage'))
  : null;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <LocaleProvider>
        <PrimoThemeProvider>
          <ErrorBoundary>
            <AuthProvider>
              <BrowserRouter>
                <Suspense fallback={null}>
                  <Routes>
                    <Route path="/" element={<LandingPage />} />
                    <Route path="/gsm" element={<InstallHelpPage />} />
                    <Route path="/hulp/gsm" element={<Navigate to="/gsm" replace />} />
                    <Route path="/login" element={<LoginPage />} />
                    <Route path="/auth/callback" element={<AuthCallbackPage />} />
                    <Route path="/auth/confirm" element={<AuthConfirmPage />} />
                    <Route path="/signup" element={<SignupPage />} />
                    <Route path="/sectoren" element={<SectorsPage />} />
                    <Route path="/sectoren/:slug" element={<SectorDetailPage />} />
                    <Route path="/admin" element={<AdminPage />} />
                    <Route path="/v/:slug" element={<VenueHubPage />} />
                    <Route path="/v/:slug/mijn-code" element={<MyCodePage />} />
                    <Route path="/q/:code" element={<PrimoCodeResolvePage />} />
                    <Route path="/reservatie/:token" element={<GuestBookingPage />} />
                    <Route path="/bestelling/:token" element={<GuestOrderPage />} />
                    <Route path="/studio/:slug" element={<StudioPage />} />
                    <Route path="/zaak/:slug" element={<OwnerAppPage />} />
                    <Route path="/me" element={<ProfilePage />} />
                    {LazyDevWiresPage && (
                      <Route path="/dev/wires" element={<LazyDevWiresPage />} />
                    )}
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </Suspense>
                {/* P14: renders nothing until a signed-in user has guest records to link (no hydration impact on /) */}
                <GuestClaimPrompt />
                {/* P10: a notification tap routes the already open app window in place */}
                <ServiceWorkerNavigation />
              </BrowserRouter>
            </AuthProvider>
          </ErrorBoundary>
        </PrimoThemeProvider>
      </LocaleProvider>
    </QueryClientProvider>
  );
}

export default App;
