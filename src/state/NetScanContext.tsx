import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';

import { buildReport, type Report } from '../analysis/report';
import { registrableDomain } from '../analysis/domains';
import { watchList } from '../alerts/watchList';
import * as NetScan from '../native/netscan';
import type {
  AppInfo,
  Connection,
  LookupEvent,
  MonitorOptions,
  MonitorStatus,
} from '../native/netscan';
import { loadTrustedSites, saveTrustedSites } from '../storage/trustedSites';

/** How often to fetch new lookups while the app is open. */
export const POLL_MS = 2000;
/** The most lookups kept in memory (the phone keeps the same number). */
export const MAX_EVENTS = 20_000;
/** The most connections kept in memory (as on the phone). */
export const MAX_CONNECTIONS = 5_000;

type NetScanState = {
  status: MonitorStatus | null;
  /** True once the first read of the monitor has finished. */
  loaded: boolean;
  events: LookupEvent[];
  /** Oldest first. */
  connections: Connection[];
  report: Report;
  trustedSites: ReadonlySet<string>;
  /** Error from the last start or stop, for the user. */
  error: string | null;
  busy: boolean;
  start: () => Promise<void>;
  stop: () => Promise<void>;
  clearHistory: () => Promise<void>;
  setTrusted: (domain: string, trusted: boolean) => Promise<void>;
  refresh: () => Promise<void>;
  /** Saves the options; a running monitor restarts if the mode changed. */
  setOptions: (options: MonitorOptions) => Promise<void>;
};

const NetScanContext = createContext<NetScanState | null>(null);

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function NetScanProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<MonitorStatus | null>(null);
  const [events, setEvents] = useState<LookupEvent[]>([]);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [apps, setApps] = useState<ReadonlyMap<number, AppInfo>>(new Map());
  const [trustedSites, setTrustedSites] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const lastId = useRef(0);
  const lastSeq = useRef(0);
  const connectionsById = useRef(new Map<number, Connection>());
  const knownUids = useRef(new Set<number>());
  const polling = useRef(false);

  const refresh = useCallback(async () => {
    if (polling.current) {
      return;
    }
    polling.current = true;
    try {
      setStatus(await NetScan.getStatus());
      // Read everything new, in pages.
      const fresh: LookupEvent[] = [];
      for (;;) {
        const page = await NetScan.getEvents(lastId.current);
        if (page.length === 0) {
          break;
        }
        fresh.push(...page);
        lastId.current = page[page.length - 1].id;
      }
      // Connections that are new or changed (bytes, names, closing).
      const changed: Connection[] = [];
      for (;;) {
        const page = await NetScan.getConnections(lastSeq.current);
        if (page.flows.length === 0) {
          break;
        }
        changed.push(...page.flows);
        lastSeq.current = page.seq;
      }
      if (changed.length > 0) {
        const byId = connectionsById.current;
        changed.forEach(c => byId.set(c.id, c));
        const all = [...byId.values()].sort((a, b) => a.id - b.id);
        for (const old of all.slice(
          0,
          Math.max(0, all.length - MAX_CONNECTIONS),
        )) {
          byId.delete(old.id);
        }
        setConnections(all.slice(-MAX_CONNECTIONS));
      }
      if (fresh.length > 0) {
        setEvents(old => [...old, ...fresh].slice(-MAX_EVENTS));
      }
      if (fresh.length > 0 || changed.length > 0) {
        const newUids = [
          ...new Set([...fresh, ...changed].map(e => e.uid)),
        ].filter(uid => !knownUids.current.has(uid));
        if (newUids.length > 0) {
          newUids.forEach(uid => knownUids.current.add(uid));
          const infos = await NetScan.getApps(newUids);
          setApps(old => {
            const next = new Map(old);
            infos.forEach(info => next.set(info.uid, info));
            return next;
          });
        }
      }
    } catch (e) {
      console.warn('Could not read the monitor', e);
    } finally {
      polling.current = false;
      setLoaded(true);
    }
  }, []);

  // The servers alerts watch for, kept by the native side.
  useEffect(() => {
    NetScan.setWatchList(watchList()).catch(e =>
      console.warn('Could not set the watch list', e),
    );
  }, []);

  useEffect(() => {
    loadTrustedSites()
      .then(sites => setTrustedSites(new Set(sites)))
      .catch(e => console.warn('Could not read trusted sites', e));
  }, []);

  // Poll while NetScan is on screen; Android keeps recording in between.
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const resume = () => {
      if (!timer) {
        refresh();
        timer = setInterval(refresh, POLL_MS);
      }
    };
    const pause = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };
    resume();
    const sub = AppState.addEventListener('change', state =>
      state === 'active' ? resume() : pause(),
    );
    return () => {
      pause();
      sub.remove();
    };
  }, [refresh]);

  const run = useCallback(
    async (action: () => Promise<unknown>) => {
      setBusy(true);
      setError(null);
      try {
        await action();
      } catch (e) {
        setError(messageOf(e));
      } finally {
        setBusy(false);
        await refresh();
      }
    },
    [refresh],
  );

  const start = useCallback(
    () =>
      run(async () => {
        if (!(await NetScan.startMonitoring())) {
          throw new Error(
            'NetScan needs permission to set up its local VPN to see your apps’ traffic.',
          );
        }
        // For alerts and the "monitoring" notification; fine if refused.
        await NetScan.requestNotifications();
      }),
    [run],
  );

  const stop = useCallback(() => run(NetScan.stopMonitoring), [run]);

  const clearHistory = useCallback(
    () =>
      run(async () => {
        await NetScan.clearEvents();
        setEvents([]);
        const byId = connectionsById.current;
        for (const [id, c] of byId) {
          if (c.end !== null) {
            byId.delete(id);
          }
        }
        setConnections([...byId.values()]);
      }),
    [run],
  );

  const setTrusted = useCallback(
    async (domain: string, trusted: boolean) => {
      const site = registrableDomain(domain);
      const next = new Set(trustedSites);
      if (trusted) {
        next.add(site);
      } else {
        next.delete(site);
      }
      setTrustedSites(next);
      await saveTrustedSites([...next]);
    },
    [trustedSites],
  );

  const setOptions = useCallback(
    (options: MonitorOptions) =>
      run(async () => {
        await NetScan.setMonitorOptions(options);
        if (options.alerts && !status?.alerts) {
          await NetScan.requestNotifications();
        }
      }),
    [run, status?.alerts],
  );

  const report = useMemo(
    () => buildReport(events, apps, trustedSites, connections),
    [events, apps, trustedSites, connections],
  );

  const value = useMemo(
    () => ({
      status,
      loaded,
      events,
      connections,
      report,
      trustedSites,
      error,
      busy,
      start,
      stop,
      clearHistory,
      setTrusted,
      refresh,
      setOptions,
    }),
    [
      status,
      loaded,
      events,
      connections,
      report,
      trustedSites,
      error,
      busy,
      start,
      stop,
      clearHistory,
      setTrusted,
      refresh,
      setOptions,
    ],
  );

  return (
    <NetScanContext.Provider value={value}>{children}</NetScanContext.Provider>
  );
}

export function useNetScan(): NetScanState {
  const state = useContext(NetScanContext);
  if (!state) {
    throw new Error('useNetScan must be used inside NetScanProvider');
  }
  return state;
}
