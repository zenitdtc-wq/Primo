import { Suspense } from 'react';
import { renderToString } from 'react-dom/server';
import { Route, Routes, StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { LandingPage } from '@/pages/LandingPage';

/**
 * Build-time SSR renderer for route `/` (primoapp.org, PRIMO_SPEC.md §11.2).
 * Matches the client <App /> provider & Suspense tree so React 19 hydrates with zero warnings.
 */
export function renderLandingHtml(): string {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return renderToString(
    <QueryClientProvider client={queryClient}>
      <LocaleProvider initialLocale="nl-BE">
        <ErrorBoundary>
          <StaticRouter location="/">
            <Suspense fallback={null}>
              <Routes>
                <Route path="/" element={<LandingPage prerender />} />
              </Routes>
            </Suspense>
          </StaticRouter>
        </ErrorBoundary>
      </LocaleProvider>
    </QueryClientProvider>,
  );
}
