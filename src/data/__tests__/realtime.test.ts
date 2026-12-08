import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { mockChannel, mockRemoveChannel } = vi.hoisted(() => ({
  mockChannel: vi.fn(),
  mockRemoveChannel: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    channel: mockChannel,
    removeChannel: mockRemoveChannel,
  },
}));

import {
  allVenueRecoveryKeys,
  clearRealtimeLog,
  getRealtimeLog,
  invalidateForVenueEvent,
  queryKeysForEntity,
  subscribeRealtimeLog,
  subscribeToVenueRealtime,
} from '@/data/realtime';

const VENUE_ID = '11111111-1111-4111-8111-111111111101';

describe('src/data/realtime.ts (docs/WIRING.md §3 mapping & invalidation)', () => {
  afterEach(() => {
    clearRealtimeLog();
  });

  it('maps every entity in docs/WIRING.md §3 to its exact TanStack Query keys', () => {
    expect(queryKeysForEntity('spotlight', VENUE_ID, 'art-1')).toEqual([
      ['venue', VENUE_ID, 'state'],
      ['venue', VENUE_ID, 'agenda'],
      ['artist', 'art-1'],
    ]);
    expect(queryKeysForEntity('artist', VENUE_ID, 'art-2')).toEqual([
      ['venue', VENUE_ID, 'state'],
      ['venue', VENUE_ID, 'agenda'],
      ['artist', 'art-2'],
    ]);
    expect(queryKeysForEntity('promo', VENUE_ID)).toEqual([
      ['venue', VENUE_ID, 'catalog'],
      ['venue', VENUE_ID, 'state'],
    ]);
    expect(queryKeysForEntity('product', VENUE_ID)).toEqual([
      ['venue', VENUE_ID, 'catalog'],
      ['venue', VENUE_ID, 'state'],
    ]);

    for (const stateOnly of ['live', 'portal', 'reel', 'crowd', 'popup']) {
      expect(queryKeysForEntity(stateOnly, VENUE_ID)).toEqual([['venue', VENUE_ID, 'state']]);
    }

    for (const agendaEntity of ['gig', 'rsvp']) {
      expect(queryKeysForEntity(agendaEntity, VENUE_ID)).toEqual([
        ['venue', VENUE_ID, 'agenda'],
        ['venue', VENUE_ID, 'state'],
      ]);
    }

    for (const pageEntity of ['page', 'hours', 'look']) {
      expect(queryKeysForEntity(pageEntity, VENUE_ID)).toEqual([
        ['venue', VENUE_ID, 'page'],
        ['venue', VENUE_ID, 'state'],
      ]);
    }

    for (const settingsEntity of ['ordering', 'booking_settings', 'chat']) {
      expect(queryKeysForEntity(settingsEntity, VENUE_ID)).toEqual([
        ['venue', VENUE_ID, 'settings'],
        ['venue', VENUE_ID, 'state'],
      ]);
    }

    for (const opEntity of ['order', 'booking', 'checkin', 'stamp']) {
      expect(queryKeysForEntity(opEntity, VENUE_ID)).toEqual([
        ['venue', VENUE_ID, 'owner'],
        ['me', 'orders'],
        ['me', 'venue', VENUE_ID],
      ]);
    }

    for (const memberEntity of ['membership', 'invite', 'memento']) {
      expect(queryKeysForEntity(memberEntity, VENUE_ID)).toEqual([
        ['venue', VENUE_ID, 'members'],
        ['venue', VENUE_ID, 'invites'],
        ['me', 'venues'],
      ]);
    }

    expect(queryKeysForEntity('notification', VENUE_ID)).toEqual([['me', 'inbox']]);
  });

  it('invalidates the mapped QueryClient keys and records entries in the observable realtime log', () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const listener = vi.fn();
    const unsub = subscribeRealtimeLog(listener);

    const keys = invalidateForVenueEvent(qc, VENUE_ID, 'crowd', 'updated', 'broadcast', VENUE_ID);
    expect(keys).toEqual([['venue', VENUE_ID, 'state']]);
    expect(spy).toHaveBeenCalledWith({ queryKey: ['venue', VENUE_ID, 'state'] });
    expect(listener).toHaveBeenCalledTimes(1);

    const log = getRealtimeLog();
    expect(log).toHaveLength(1);
    expect(log[0]?.entity).toBe('crowd');
    expect(log[0]?.source).toBe('broadcast');
    expect(log[0]?.invalidatedKeys).toEqual([['venue', VENUE_ID, 'state']]);

    unsub();
  });

  it('invalidates all recovery keys on reconnect, resume, and 60s poll', () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const expected = allVenueRecoveryKeys(VENUE_ID);

    for (const source of ['reconnect', 'resume', 'poll'] as const) {
      spy.mockClear();
      const keys = invalidateForVenueEvent(qc, VENUE_ID, '*', source, source);
      expect(keys).toEqual(expected);
      expect(spy).toHaveBeenCalledTimes(expected.length);
    }
  });

  it('subscribes to postgres_changes using id=eq for venues and venue_id=eq for venue_settings', () => {
    const registrations: Array<{ type: string; filter: Record<string, string> }> = [];
    const fakeChannel = {
      on(type: string, filter: Record<string, string>) {
        registrations.push({ type, filter });
        return fakeChannel;
      },
      subscribe() {
        return fakeChannel;
      },
    };
    mockChannel.mockReturnValueOnce(fakeChannel);

    const qc = new QueryClient();
    const unsub = subscribeToVenueRealtime(VENUE_ID, qc);

    const venuesReg = registrations.find(
      (r) => r.type === 'postgres_changes' && r.filter.table === 'venues',
    );
    const settingsReg = registrations.find(
      (r) => r.type === 'postgres_changes' && r.filter.table === 'venue_settings',
    );

    expect(mockChannel).toHaveBeenCalledWith(`venue:${VENUE_ID}`);
    expect(venuesReg?.filter.filter).toBe(`id=eq.${VENUE_ID}`);
    expect(settingsReg?.filter.filter).toBe(`venue_id=eq.${VENUE_ID}`);

    unsub();
    expect(mockRemoveChannel).toHaveBeenCalledWith(fakeChannel);
  });
});
