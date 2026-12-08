import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { PrimoHeader } from '@/components/PrimoHeader';
import {
  clearRealtimeLog,
  getRealtimeLog,
  subscribeRealtimeLog,
  useVenueRealtime,
} from '@/data/realtime';
import {
  crowdLabelFor,
  nowTiles,
  portalItems,
  reelSlides,
  type VenuePublicState,
} from '@/logic/surfaces';
import wiringCatalog from '../../seed/wiring.json';

interface WireCatalogItem {
  id: string;
  by: string;
  action: string;
  write: string;
  entity: string;
  effects: string[];
  notify: string;
  max_delay_s: number;
  spec: string;
  phase: string;
}

interface VenueEventRow {
  id: string;
  venue_id: string;
  entity: string;
  entity_id: string | null;
  action: string;
  by_user: string | null;
  at: string;
}

interface TestVenueOption {
  id: string;
  slug: string;
  name: string;
}

interface WireTestResult {
  wireId: string;
  ok: boolean;
  ms: number;
  detail: string;
}

function resolveEntityForWire(wire: WireCatalogItem): string {
  return wire.entity || 'booking';
}

function formatAge(iso: string | undefined): string {
  if (!iso) return '—';
  const sec = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m`;
  return `${Math.floor(sec / 3600)}u`;
}

/**
 * Dev & staging only wiring diagnostics page (`/dev/wires`, docs/WIRING.md §4).
 * Never mounted or bundled in production builds (`import.meta.env.DEV || VITE_ENABLE_DEV_WIRES === 'true'`).
 */
export function DevWiresPage() {
  const intl = useIntl();
  const queryClient = useQueryClient();

  const wires = useMemo(() => (wiringCatalog.wires ?? []) as WireCatalogItem[], []);
  const [venues, setVenues] = useState<TestVenueOption[]>([]);
  const [selectedVenueId, setSelectedVenueId] = useState<string>('');
  const [events, setEvents] = useState<VenueEventRow[]>([]);
  const [testResults, setTestResults] = useState<Record<string, WireTestResult>>({});
  const [runningWireId, setRunningWireId] = useState<string | null>(null);
  const [serverCompare, setServerCompare] = useState<VenuePublicState | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);

  const realtimeEntries = useSyncExternalStore(subscribeRealtimeLog, getRealtimeLog);

  // Load venues (defaulting to cafe-de-linde test venue)
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    void (async () => {
      const { data } = await supabase
        .from('venues')
        .select('id, slug, name')
        .order('slug', { ascending: true })
        .limit(20);
      const list = (data as TestVenueOption[] | null) ?? [];
      setVenues(list);
      const cafe = list.find((v) => v.slug === 'cafe-de-linde') ?? list[0];
      if (cafe) setSelectedVenueId(cafe.id);
    })();
  }, []);

  const loadEvents = useCallback(async () => {
    if (!isSupabaseConfigured || !selectedVenueId) return;
    const { data } = await supabase
      .from('venue_events')
      .select('id, venue_id, entity, entity_id, action, by_user, at')
      .eq('venue_id', selectedVenueId)
      .order('at', { ascending: false })
      .limit(50);
    setEvents((data as VenueEventRow[] | null) ?? []);
  }, [selectedVenueId]);

  const { data: clientPublicState, refetch: refetchClientState } = useQuery({
    queryKey: ['venue', selectedVenueId, 'state'],
    enabled: Boolean(selectedVenueId && isSupabaseConfigured),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('venue_public_state', {
        p_venue_id: selectedVenueId,
      });
      if (error) throw error;
      return data as VenuePublicState | null;
    },
  });

  useVenueRealtime(selectedVenueId || null, () => {
    void loadEvents();
  });

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const latestByEntity = useMemo(() => {
    const map: Record<string, VenueEventRow> = {};
    for (const ev of events) {
      if (!map[ev.entity]) map[ev.entity] = ev;
    }
    return map;
  }, [events]);

  const handleRunWireTest = async (wire: WireCatalogItem) => {
    if (!selectedVenueId) return;
    setRunningWireId(wire.id);
    const start = performance.now();

    try {
      if (wire.id === 'W17') {
        const nextLevel = ((clientPublicState?.crowd.level ?? 1) + 1) % 4;
        const { error } = await supabase.rpc('set_crowd', {
          p_venue_id: selectedVenueId,
          p_level: nextLevel,
          p_bubble: `Wire test ${new Date().toISOString().slice(11, 19)}`,
        });
        const elapsed = Math.round(performance.now() - start);
        if (error) {
          setTestResults((prev) => ({
            ...prev,
            [wire.id]: { wireId: wire.id, ok: false, ms: elapsed, detail: error.message },
          }));
        } else {
          await Promise.all([loadEvents(), refetchClientState()]);
          setTestResults((prev) => ({
            ...prev,
            [wire.id]: {
              wireId: wire.id,
              ok: elapsed <= wire.max_delay_s * 1000,
              ms: elapsed,
              detail: `crowd -> ${crowdLabelFor(nextLevel)}`,
            },
          }));
        }
      } else if (wire.id === 'W20') {
        const nextScheme = clientPublicState?.look?.scheme === 'lagune' ? 'mango' : 'lagune';
        const { error } = await supabase.rpc('save_look', {
          p_venue_id: selectedVenueId,
          p_scheme: nextScheme,
          p_mode: 'publish',
        });
        const elapsed = Math.round(performance.now() - start);
        if (error) {
          setTestResults((prev) => ({
            ...prev,
            [wire.id]: { wireId: wire.id, ok: false, ms: elapsed, detail: error.message },
          }));
        } else {
          await Promise.all([loadEvents(), refetchClientState()]);
          setTestResults((prev) => ({
            ...prev,
            [wire.id]: {
              wireId: wire.id,
              ok: elapsed <= wire.max_delay_s * 1000,
              ms: elapsed,
              detail: `scheme -> ${nextScheme}`,
            },
          }));
        }
      } else {
        // Trigger fresh state + event check for other wires
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['venue', selectedVenueId, 'state'] }),
          loadEvents(),
        ]);
        const elapsed = Math.round(performance.now() - start);
        const entity = resolveEntityForWire(wire);
        const lastEv = latestByEntity[entity];
        setTestResults((prev) => ({
          ...prev,
          [wire.id]: {
            wireId: wire.id,
            ok: Boolean(lastEv),
            ms: elapsed,
            detail: lastEv ? `${lastEv.entity}:${lastEv.action}` : 'No event yet (run Playwright wire)',
          },
        }));
      }
    } finally {
      setRunningWireId(null);
    }
  };

  const handleCompare = async () => {
    if (!selectedVenueId) return;
    setCompareLoading(true);
    const { data } = await supabase.rpc('venue_public_state', {
      p_venue_id: selectedVenueId,
    });
    setServerCompare((data as VenuePublicState | null) ?? null);
    setCompareLoading(false);
  };

  const compareDiffs = useMemo(() => {
    if (!serverCompare || !clientPublicState) return [];
    const rows: Array<{ field: string; server: string; client: string; match: boolean }> = [
      {
        field: 'crowd.level',
        server: `${serverCompare.crowd.level} (${serverCompare.crowd.label})`,
        client: `${clientPublicState.crowd.level} (${clientPublicState.crowd.label})`,
        match: serverCompare.crowd.level === clientPublicState.crowd.level,
      },
      {
        field: 'crowd.bubble',
        server: serverCompare.crowd.bubble || '—',
        client: clientPublicState.crowd.bubble || '—',
        match: (serverCompare.crowd.bubble || '') === (clientPublicState.crowd.bubble || ''),
      },
      {
        field: 'products.count',
        server: String(serverCompare.products.length),
        client: String(clientPublicState.products.length),
        match: serverCompare.products.length === clientPublicState.products.length,
      },
      {
        field: 'nowTiles',
        server: nowTiles(serverCompare).map((t) => `${t.id}:${t.value}`).join(', '),
        client: nowTiles(clientPublicState).map((t) => `${t.id}:${t.value}`).join(', '),
        match:
          nowTiles(serverCompare).map((t) => `${t.id}:${t.value}`).join(',') ===
          nowTiles(clientPublicState).map((t) => `${t.id}:${t.value}`).join(','),
      },
      {
        field: 'reelSlides / portalItems',
        server: `${reelSlides(serverCompare).length} / ${portalItems(serverCompare).length}`,
        client: `${reelSlides(clientPublicState).length} / ${portalItems(clientPublicState).length}`,
        match:
          reelSlides(serverCompare).length === reelSlides(clientPublicState).length &&
          portalItems(serverCompare).length === portalItems(clientPublicState).length,
      },
    ];
    return rows;
  }, [serverCompare, clientPublicState]);

  return (
    <div className="primo-stage" data-skin="werkplaats">
      <PrimoHeader />
      <main className="primo-shell primo-shell--wide" data-testid="dev-wires-page">
        <section className="primo-card primo-card--with-ribbon primo-stack">
          <div className="primo-card-ribbon">
            <FormattedMessage id="devWires.title" />
          </div>

          <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <label className="primo-field" style={{ minWidth: 220 }}>
              <FormattedMessage id="devWires.testVenue" />
              <select
                className="primo-select"
                data-testid="dev-wires-venue"
                value={selectedVenueId}
                onChange={(ev) => setSelectedVenueId(ev.target.value)}
              >
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.slug})
                  </option>
                ))}
              </select>
            </label>

            <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="primo-btn primo-btn-primary"
                data-testid="dev-wires-compare"
                disabled={!selectedVenueId || compareLoading}
                onClick={() => void handleCompare()}
              >
                <FormattedMessage id="devWires.compare" />
              </button>
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                onClick={() => clearRealtimeLog()}
              >
                <FormattedMessage id="devWires.clearLog" />
              </button>
            </div>
          </div>

          {/* Vergelijk (server venue_public_state vs client TanStack cache) */}
          {compareDiffs.length > 0 && (
            <div className="primo-card primo-card--calm primo-stack" data-testid="dev-wires-compare-panel">
              <h2 className="primo-heading" style={{ fontSize: 17 }}>
                <FormattedMessage id="devWires.compareResult" />
              </h2>
              <ul className="primo-list">
                {compareDiffs.map((row) => (
                  <li
                    key={row.field}
                    className="primo-list-item"
                    style={
                      row.match
                        ? undefined
                        : { background: '#ffe4e6', color: '#881337', borderColor: '#be123c' }
                    }
                  >
                    <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                      <code>{row.field}</code>
                      <span className={row.match ? 'primo-badge' : 'primo-banner primo-banner--err'}>
                        {row.match ? 'OK' : 'DIFF'}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, overflowWrap: 'anywhere' }}>
                      <strong><FormattedMessage id="devWires.colServer" />:</strong> {row.server}
                    </div>
                    <div style={{ fontSize: 12, overflowWrap: 'anywhere', color: row.match ? 'var(--primo-ink-soft)' : 'inherit' }}>
                      <strong><FormattedMessage id="devWires.colClient" />:</strong> {row.client}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Live Realtime log + invalidated TanStack Query keys */}
          <div className="primo-card primo-card--calm primo-stack" data-testid="dev-wires-realtime-log">
            <h2 className="primo-heading" style={{ fontSize: 17 }}>
              <FormattedMessage id="devWires.realtimeLog" /> ({realtimeEntries.length})
            </h2>
            {realtimeEntries.length === 0 ? (
              <p style={{ margin: 0, fontSize: 14, color: 'var(--primo-ink-soft)' }}>
                <FormattedMessage id="devWires.noRealtimeYet" />
              </p>
            ) : (
              <ul className="primo-list">
                {realtimeEntries.slice(0, 15).map((entry) => (
                  <li key={entry.id} className="primo-list-item" data-testid="dev-wires-log-entry">
                    <div>
                      <strong>
                        {entry.entity}:{entry.action}
                      </strong>{' '}
                      <span className="primo-badge">{entry.source}</span> ·{' '}
                      <span style={{ fontSize: 12 }}>{entry.receivedAt.slice(11, 19)}</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--primo-ink-soft)', overflowWrap: 'anywhere' }}>
                      <FormattedMessage id="devWires.invalidatedLabel" />{' '}
                      <code>
                        {entry.invalidatedKeys.map((k) => JSON.stringify(k)).join(' · ')}
                      </code>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* All wires with last venue_events row + "Test op de testzaak" (mobile-first cards) */}
          <div className="primo-card primo-card--calm primo-stack" data-testid="dev-wires-list">
            <h2 className="primo-heading" style={{ fontSize: 17 }}>
              <FormattedMessage id="devWires.allWires" values={{ count: wires.length }} />
            </h2>
            <ul className="primo-list">
              {wires.map((wire) => {
                const entity = resolveEntityForWire(wire);
                const lastEv = latestByEntity[entity];
                const res = testResults[wire.id];

                return (
                  <li key={wire.id} className="primo-list-item" data-testid={`dev-wire-row-${wire.id}`}>
                    <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                      <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <strong>{wire.id}</strong>
                        <span className="primo-badge">{wire.phase}</span>
                        <span className="primo-badge">{wire.max_delay_s}s</span>
                      </div>
                      <span style={{ fontSize: 12, color: 'var(--primo-ink-soft)' }}>
                        <code>{entity}</code> · {formatAge(lastEv?.at)}
                        {lastEv ? ` (${lastEv.action})` : ''}
                      </span>
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{wire.action}</div>
                    <div style={{ fontSize: 12, color: 'var(--primo-ink-soft)', overflowWrap: 'anywhere' }}>
                      {wire.write}
                    </div>
                    <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                      <button
                        type="button"
                        className="primo-btn primo-btn-secondary"
                        data-testid={`dev-wire-test-${wire.id}`}
                        disabled={runningWireId === wire.id || !selectedVenueId}
                        style={{ padding: '6px 12px', fontSize: 13 }}
                        onClick={() => void handleRunWireTest(wire)}
                      >
                        {intl.formatMessage({ id: 'devWires.testAction' })}
                      </button>
                      {res && (
                        <span
                          data-testid={`dev-wire-result-${wire.id}`}
                          className={
                            res.ok
                              ? 'primo-banner primo-banner--ok'
                              : 'primo-banner primo-banner--err'
                          }
                          style={{ padding: '4px 10px', fontSize: 12 }}
                        >
                          {res.ok ? 'OK' : 'FAIL'} ({res.ms}ms) · {res.detail}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      </main>
    </div>
  );
}

export default DevWiresPage;
