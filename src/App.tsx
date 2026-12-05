import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { AuthProvider } from '@/auth/AuthProvider';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { LandingPage } from '@/pages/LandingPage';
import { LoginPage } from '@/pages/LoginPage';
import { AuthCallbackPage } from '@/pages/AuthCallbackPage';
import { VenueHubPage } from '@/pages/VenueHubPage';
import { StudioPage } from '@/pages/StudioPage';
import { ProfilePage } from '@/pages/ProfilePage';
import { SignupPage } from '@/pages/SignupPage';
import { SectorsPage } from '@/pages/SectorsPage';
import { SectorDetailPage } from '@/pages/SectorDetailPage';
import { AdminPage } from '@/pages/AdminPage';
import { MyCodePage } from '@/pages/MyCodePage';
import { PrimoCodeResolvePage } from '@/pages/PrimoCodeResolvePage';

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
        <ErrorBoundary>
          <AuthProvider>
            <BrowserRouter>
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/auth/callback" element={<AuthCallbackPage />} />
                <Route path="/signup" element={<SignupPage />} />
                <Route path="/sectoren" element={<SectorsPage />} />
                <Route path="/sectoren/:slug" element={<SectorDetailPage />} />
                <Route path="/admin" element={<AdminPage />} />
                <Route path="/v/:slug" element={<VenueHubPage />} />
                <Route path="/v/:slug/mijn-code" element={<MyCodePage />} />
                <Route path="/q/:code" element={<PrimoCodeResolvePage />} />
                <Route path="/studio/:slug" element={<StudioPage />} />
                <Route path="/me" element={<ProfilePage />} />
                {LazyDevWiresPage && (
                  <Route
                    path="/dev/wires"
                    element={
                      <Suspense fallback={null}>
                        <LazyDevWiresPage />
                      </Suspense>
                    }
                  />
                )}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </BrowserRouter>
          </AuthProvider>
        </ErrorBoundary>
      </LocaleProvider>
    </QueryClientProvider>
  );
}

export default App;
