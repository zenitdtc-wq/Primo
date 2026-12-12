import '@fontsource/luckiest-guy/latin-400.css';
import '@fontsource/lilita-one/latin-400.css';
import '@fontsource/space-grotesk/latin-500.css';
import '@fontsource/space-grotesk/latin-700.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import '@/styles/tokens.css';
import '@/styles/surfaces.css';
import '@/styles/landing.css';

import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { App } from '@/App';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Missing #root mount element');
}

const app = (
  <StrictMode>
    <App />
  </StrictMode>
);

// Hydrate build-time prerendered `/` cleanly; mount fresh on SPA subroutes.
if (rootEl.hasChildNodes() && window.location.pathname === '/') {
  hydrateRoot(rootEl, app);
} else {
  if (rootEl.hasChildNodes()) {
    rootEl.innerHTML = '';
  }
  createRoot(rootEl).render(app);
}
