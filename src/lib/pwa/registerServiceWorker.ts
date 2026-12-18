/**
 * P10 Part A — registers /sw.js (app shell only, see public/sw.js).
 * Production builds only; never for the sales demo; a missing API never breaks the app.
 */
export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || !import.meta.env.PROD) return;
  if (!('serviceWorker' in navigator)) return;
  const path = window.location.pathname;
  if (path === '/demo' || path.startsWith('/demo/')) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // Installability degrades gracefully; nothing else depends on the worker.
    });
  });
}
