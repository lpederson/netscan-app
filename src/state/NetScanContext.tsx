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
import * as NetScan from '../native/netscan';
import type { AppInfo, LookupEvent, MonitorStatus } from '../native/netscan';
import { loadTrustedSites, saveTrustedSites } from '../storage/trustedSites';

/** How often to fetch new lookups while the app is open. */
export const POLL_MS = 2000;
/** The most lookups kept in memory (the phone keeps the same number). */
const MAX_EVENTS = 20_000;

type NetScanState = {
  status: MonitorStatus | null;
  events: LookupEvent[];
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
};

const NetScanContext = createContext<NetScanState | null>(null);

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function NetScanProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<MonitorStatus | null>(null);
  const [events, setEvents] = useState<LookupEvent[]>([]);
  const [apps, setApps] = useState<ReadonlyMap<number, AppInfo>>(new Map());
  const [trustedSites, setTrustedSites] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const lastId = useRef(0);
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
      if (fresh.length > 0) {
        setEvents(old => [...old, ...fresh].slice(-MAX_EVENTS));
        const newUids = [...new Set(fresh.map(e => e.uid))].filter(
          uid => !knownUids.current.has(uid),
        );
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
    }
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
            'NetScan needs permission to set up its local VPN to see lookups.',
          );
        }
      }),
    [run],
  );

  const stop = useCallback(() => run(NetScan.stopMonitoring), [run]);

  const clearHistory = useCallback(
    () =>
      run(async () => {
        await NetScan.clearEvents();
        setEvents([]);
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

  const report = useMemo(
    () => buildReport(events, apps, trustedSites),
    [events, apps, trustedSites],
  );

  const value = useMemo(
    () => ({
      status,
      events,
      report,
      trustedSites,
      error,
      busy,
      start,
      stop,
      clearHistory,
      setTrusted,
      refresh,
    }),
    [
      status,
      events,
      report,
      trustedSites,
      error,
      busy,
      start,
      stop,
      clearHistory,
      setTrusted,
      refresh,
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
