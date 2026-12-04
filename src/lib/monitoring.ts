export function captureError(error: unknown, context?: Record<string, unknown>): void {
  const message = error instanceof Error ? error.message : String(error);
  console.error('[primo-monitor]', message, context ?? {});
  // Optional Sentry / remote beacon stays inert unless VITE_SENTRY_DSN is explicitly configured.
}
