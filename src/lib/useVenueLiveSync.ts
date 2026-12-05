import { useEffect, useRef } from 'react';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

const SYNC_TABLES = [
  'bookings',
  'orders',
  'products',
  'venue_settings',
  'venue_booking_windows',
  'booking_waitlist',
] as const;

/**
 * Lightweight Phase 04 live-wiring hook (docs/WIRING.md rule 3).
 * Subscribes to Supabase Realtime postgres_changes scoped by venue_id, plus
 * visibilitychange, online reconnect, and a 60s safety poll so changes always
 * arrive within the wire SLA even if a single realtime event is dropped.
 */
export function useVenueLiveSync(
  venueId: string | null | undefined,
  onSync: () => void | Promise<void>,
): void {
  const cbRef = useRef(onSync);
  cbRef.current = onSync;

  useEffect(() => {
    if (!venueId || !isSupabaseConfigured) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleSync = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void cbRef.current();
      }, 180);
    };

    const channelName = `phase04-venue-${venueId}-${Math.random().toString(36).slice(2, 8)}`;
    const client = supabase as unknown as {
      channel?: (name: string) => {
        on: (
          event: string,
          filter: Record<string, string>,
          handler: () => void,
        ) => ReturnType<NonNullable<typeof client.channel>>;
        subscribe: () => unknown;
      };
      removeChannel?: (ch: unknown) => void;
    };

    let subscribedChannel: unknown = null;
    if (typeof client.channel === 'function') {
      let ch = client.channel(channelName);
      for (const table of SYNC_TABLES) {
        ch = ch.on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table,
            filter: `venue_id=eq.${venueId}`,
          },
          scheduleSync,
        );
      }
      subscribedChannel = ch.subscribe();
    }

    const handleVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        scheduleSync();
      }
    };
    const handleOnline = () => scheduleSync();

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisible);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
    }

    const fallbackInterval = setInterval(() => {
      void cbRef.current();
    }, 60_000);

    return () => {
      if (timer) clearTimeout(timer);
      clearInterval(fallbackInterval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisible);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
      }
      if (subscribedChannel && typeof client.removeChannel === 'function') {
        client.removeChannel(subscribedChannel);
      }
    };
  }, [venueId]);
}
