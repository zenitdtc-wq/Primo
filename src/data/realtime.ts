import { useContext, useEffect, useRef } from 'react';
import { QueryClientContext, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

/**
 * Centralized Primo Realtime subscription & TanStack Query invalidation module
 * (docs/WIRING.md §3).
 *
 * - Subscribes to channel `venue:{venueId}` (broadcast `venue_event` + postgres_changes fallback).
 * - Maps every entity strictly to the TanStack Query keys in docs/WIRING.md §3.
 * - Refetches everything on reconnect (`online`), app resume (`visibilitychange`),
 *   and every 60 seconds so changes always arrive even if a single realtime packet is missed.
 * - Exposes a live ring-buffer log consumed by `/dev/wires`.
 */

export type VenueEventEntity =
  | 'spotlight'
  | 'artist'
  | 'promo'
  | 'product'
  | 'live'
  | 'portal'
  | 'reel'
  | 'crowd'
  | 'popup'
  | 'gig'
  | 'rsvp'
  | 'page'
  | 'hours'
  | 'look'
  | 'ordering'
  | 'chat'
  | 'order'
  | 'booking'
  | 'checkin'
  | 'stamp'
  | 'membership'
  | 'invite'
  | 'memento'
  | 'notification';

export interface VenueRealtimeEvent {
  event_id?: string;
  venue_id: string;
  entity: string;
  id?: string | null;
  action: string;
  at: string;
}

export interface RealtimeLogEntry {
  id: string;
  receivedAt: string;
  source: 'broadcast' | 'postgres_changes' | 'reconnect' | 'resume' | 'poll';
  venueId: string;
  entity: string;
  entityId?: string | null;
  action: string;
  invalidatedKeys: QueryKey[];
}

const MAX_LOG_ENTRIES = 100;
let realtimeLog: RealtimeLogEntry[] = [];
const logListeners = new Set<() => void>();

function pushLog(entry: RealtimeLogEntry): void {
  realtimeLog = [entry, ...realtimeLog].slice(0, MAX_LOG_ENTRIES);
  for (const listener of logListeners) {
    listener();
  }
}

export function getRealtimeLog(): ReadonlyArray<RealtimeLogEntry> {
  return realtimeLog;
}

export function clearRealtimeLog(): void {
  realtimeLog = [];
  for (const listener of logListeners) {
    listener();
  }
}

export function subscribeRealtimeLog(listener: () => void): () => void {
  logListeners.add(listener);
  return () => {
    logListeners.delete(listener);
  };
}

/**
 * Exact entity -> TanStack Query key mapping from docs/WIRING.md §3.
 */
export function queryKeysForEntity(
  entity: string,
  venueId: string,
  entityId?: string | null,
): QueryKey[] {
  switch (entity) {
    case 'spotlight':
    case 'artist': {
      const keys: QueryKey[] = [
        ['venue', venueId, 'state'],
        ['venue', venueId, 'agenda'],
      ];
      if (entityId) keys.push(['artist', entityId]);
      return keys;
    }
    case 'promo':
    case 'product':
      return [
        ['venue', venueId, 'catalog'],
        ['venue', venueId, 'state'],
      ];
    case 'live':
    case 'portal':
    case 'reel':
    case 'crowd':
    case 'popup':
      return [['venue', venueId, 'state']];
    case 'gig':
    case 'rsvp':
      return [
        ['venue', venueId, 'agenda'],
        ['venue', venueId, 'state'],
      ];
    case 'page':
    case 'hours':
    case 'look':
      return [
        ['venue', venueId, 'page'],
        ['venue', venueId, 'state'],
      ];
    case 'ordering':
    case 'booking_settings':
    case 'chat':
      return [
        ['venue', venueId, 'settings'],
        ['venue', venueId, 'state'],
      ];
    case 'order':
    case 'booking':
    case 'checkin':
    case 'stamp':
      return [
        ['venue', venueId, 'owner'],
        ['me', 'orders'],
        ['me', 'venue', venueId],
      ];
    case 'membership':
    case 'invite':
    case 'memento':
      return [
        ['venue', venueId, 'members'],
        ['venue', venueId, 'invites'],
        ['me', 'venues'],
      ];
    case 'notification':
      return [['me', 'inbox']];
    default:
      return [['venue', venueId, 'state']];
  }
}

export function allVenueRecoveryKeys(venueId: string): QueryKey[] {
  return [
    ['venue', venueId, 'state'],
    ['venue', venueId, 'catalog'],
    ['venue', venueId, 'agenda'],
    ['venue', venueId, 'page'],
    ['venue', venueId, 'settings'],
    ['venue', venueId, 'owner'],
    ['venue', venueId, 'members'],
    ['venue', venueId, 'invites'],
    ['me', 'orders'],
    ['me', 'venue', venueId],
    ['me', 'venues'],
    ['me', 'inbox'],
  ];
}

export function invalidateForVenueEvent(
  queryClient: QueryClient | null | undefined,
  venueId: string,
  entity: string,
  action: string,
  source: RealtimeLogEntry['source'],
  entityId?: string | null,
): QueryKey[] {
  const keys =
    source === 'reconnect' || source === 'resume' || source === 'poll'
      ? allVenueRecoveryKeys(venueId)
      : queryKeysForEntity(entity, venueId, entityId);

  if (queryClient) {
    for (const queryKey of keys) {
      void queryClient.invalidateQueries({ queryKey });
    }
  }

  pushLog({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    receivedAt: new Date().toISOString(),
    source,
    venueId,
    entity,
    entityId: entityId ?? null,
    action,
    invalidatedKeys: keys,
  });

  return keys;
}

const POSTGRES_ENTITY_TABLES: ReadonlyArray<{
  table: string;
  entity: VenueEventEntity;
  filterColumn?: 'venue_id' | 'id';
}> = [
  { table: 'venue_live', entity: 'crowd' },
  { table: 'venues', entity: 'look', filterColumn: 'id' },
  { table: 'posts', entity: 'spotlight' },
  { table: 'bookings', entity: 'booking' },
  { table: 'orders', entity: 'order' },
  { table: 'products', entity: 'product' },
  { table: 'venue_settings', entity: 'ordering' },
  { table: 'venue_booking_windows', entity: 'ordering' },
  { table: 'loyalty_cards', entity: 'stamp' },
  { table: 'booking_waitlist', entity: 'booking' },
  { table: 'conversations', entity: 'chat' },
  { table: 'messages', entity: 'chat' },
];

export interface SubscribeVenueRealtimeOptions {
  onInvalidate?: (entry: { entity: string; action: string; keys: QueryKey[] }) => void;
  pollIntervalMs?: number;
}

/**
 * Subscribes to channel `venue:{venueId}` (broadcast + postgres_changes) and wires
 * reconnect (`online`), app resume (`visibilitychange`), and 60s safety poll.
 */
export function subscribeToVenueRealtime(
  venueId: string,
  queryClient: QueryClient | null | undefined,
  options?: SubscribeVenueRealtimeOptions,
): () => void {
  if (!venueId || !isSupabaseConfigured) {
    return () => {};
  }

  const pollIntervalMs = options?.pollIntervalMs ?? 60_000;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  const triggerEvent = (
    entity: string,
    action: string,
    source: RealtimeLogEntry['source'],
    entityId?: string | null,
  ) => {
    const keys = invalidateForVenueEvent(queryClient, venueId, entity, action, source, entityId);
    if (options?.onInvalidate) {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        options.onInvalidate?.({ entity, action, keys });
      }, 120);
    }
  };

  type GenericChannel = {
    on: (
      type: string,
      filter: Record<string, string>,
      handler: (payload: Record<string, unknown>) => void,
    ) => GenericChannel;
    subscribe: (statusCb?: (status: string) => void) => unknown;
  };

  const client = supabase as unknown as {
    channel?: (name: string) => GenericChannel;
    removeChannel?: (ch: unknown) => void;
  };

  let subscribedChannel: unknown = null;
  if (typeof client.channel === 'function') {
    let ch = client.channel(`venue:${venueId}`);

    // 1. Primary broadcast channel venue:{venueId} from emit_venue_event()
    ch = ch.on('broadcast', { event: 'venue_event' }, (msg) => {
      const p = (msg?.payload ?? msg) as Partial<VenueRealtimeEvent>;
      triggerEvent(String(p.entity || 'crowd'), String(p.action || 'updated'), 'broadcast', p.id);
    });

    // 2. postgres_changes on venue_events (for staff/dev) & public/domain tables (for customers)
    ch = ch.on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'venue_events', filter: `venue_id=eq.${venueId}` },
      (payload) => {
        const rec = (payload?.new ?? {}) as Partial<VenueRealtimeEvent & { entity_id?: string }>;
        triggerEvent(
          String(rec.entity || 'crowd'),
          String(rec.action || 'updated'),
          'postgres_changes',
          rec.entity_id ?? null,
        );
      },
    );

    for (const mapping of POSTGRES_ENTITY_TABLES) {
      const filterCol = mapping.filterColumn ?? 'venue_id';
      ch = ch.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: mapping.table, filter: `${filterCol}=eq.${venueId}` },
        (payload) => {
          const rec = (payload?.new ?? payload?.old ?? {}) as { id?: string };
          triggerEvent(
            mapping.entity,
            String(payload?.eventType || 'updated').toLowerCase(),
            'postgres_changes',
            rec.id ?? null,
          );
        },
      );
    }

    let wasSubscribed = false;
    subscribedChannel = ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        if (wasSubscribed) {
          triggerEvent('*', 'reconnected', 'reconnect');
        }
        wasSubscribed = true;
      }
    });
  }

  const handleOnline = () => triggerEvent('*', 'online', 'reconnect');
  const handleVisible = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      triggerEvent('*', 'resume', 'resume');
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleOnline);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisible);
  }

  const pollId = setInterval(() => {
    triggerEvent('*', 'poll_60s', 'poll');
  }, pollIntervalMs);

  return () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    clearInterval(pollId);
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', handleOnline);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisible);
    }
    if (subscribedChannel && typeof client.removeChannel === 'function') {
      client.removeChannel(subscribedChannel);
    }
  };
}

/**
 * React hook subscribing to `venue:{venueId}` and invalidating TanStack Query keys.
 */
export function useVenueRealtime(
  venueId: string | null | undefined,
  onInvalidate?: (entry: { entity: string; action: string; keys: QueryKey[] }) => void,
): void {
  const queryClient = useContext(QueryClientContext);
  const cbRef = useRef(onInvalidate);
  cbRef.current = onInvalidate;

  useEffect(() => {
    if (!venueId) return;
    return subscribeToVenueRealtime(venueId, queryClient, {
      onInvalidate: (entry) => cbRef.current?.(entry),
    });
  }, [venueId, queryClient]);
}
