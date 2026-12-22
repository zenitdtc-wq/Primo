import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'primo-dev-test-endpoints',
      configureServer(server) {
        // Dev-only mirror of functions/api/test/expire-checkin.ts (never included in production builds)
        server.middlewares.use('/api/test/expire-checkin', (req, res) => {
          if (req.method !== 'POST') {
            res.statusCode = 405;
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: 'METHOD_NOT_ALLOWED' }));
            return;
          }
          const url = new URL(req.url ?? '', 'http://localhost');
          const venue = (url.searchParams.get('venue') ?? '').trim();
          if (!venue) {
            res.statusCode = 400;
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: 'MISSING_VENUE' }));
            return;
          }
          res.statusCode = 200;
          res.setHeader('content-type', 'application/json');
          res.end(
            JSON.stringify({
              ok: true,
              venue,
              expiredAt: new Date().toISOString(),
            }),
          );
        });
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(rootDir, 'src'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    // P10: the local end-to-end delivery test starts the edge runtime (which briefly restarts the local gateway) and
    // dispatches the whole local queue, so it runs alone, after every other file.
    projects: [
      {
        extends: true,
        test: {
          name: 'main',
          include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.ts'],
          exclude: [
            'tests/integration/p10LocalDelivery.test.ts',
            'tests/integration/turnstileGuestForms.test.ts',
            '**/node_modules/**',
          ],
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: true,
        test: {
          name: 'local-delivery',
          include: ['tests/integration/p10LocalDelivery.test.ts'],
          sequence: { groupOrder: 1 },
        },
      },
      {
        extends: true,
        test: {
          name: 'turnstile-edge',
          include: ['tests/integration/turnstileGuestForms.test.ts'],
          sequence: { groupOrder: 2 },
        },
      },
    ],
  },
});
