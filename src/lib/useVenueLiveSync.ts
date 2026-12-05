import { useVenueRealtime } from '@/data/realtime';

/**
 * Compatibility wrapper delegating to the centralized Phase 03d Realtime module (`src/data/realtime.ts`).
 * Subscribes to `venue:{venueId}`, invalidates mapped TanStack Query keys per docs/WIRING.md §3,
 * and invokes `onSync` so imperative state loaders stay live on reconnect, resume, and 60s poll.
 */
export function useVenueLiveSync(
  venueId: string | null | undefined,
  onSync: () => void | Promise<void>,
): void {
  useVenueRealtime(venueId, () => {
    void onSync();
  });
}
