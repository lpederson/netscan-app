import { PermissionsAndroid, Platform } from 'react-native';

import type { WatchEntry } from '../alerts/watchList';
import type { NativeConfig } from '../blocking/types';
import NativeNetScan from './NativeNetScan';

/** One DNS lookup made by an app, as recorded by the monitor. */
export type LookupEvent = {
  id: number;
  /** Milliseconds since the epoch. */
  time: number;
  /** Android uid of the app; -1 when Android could not say. */
  uid: number;
  domain: string;
  /** Record type asked for: A, AAAA, HTTPS, … */
  type: string;
  /** DNS response code: 0 found, 3 no such domain, -1 no answer. */
  rcode: number;
  addresses: string[];
  /** Names the domain is an alias for. */
  cnames: string[];
  /** Why NetScan blocked it; null (or missing, before blocking) if it went ahead. */
  blocked?: string | null;
  /** The DNS server the app sent it to, when it chose its own. */
  server?: string;
};

/** One connection (TCP) or exchange of datagrams (UDP), when capturing all traffic. */
export type Connection = {
  id: number;
  /** Bumped on every change: bytes, names, closing. */
  seq: number;
  time: number;
  /** When it closed; null while open. */
  end: number | null;
  uid: number;
  /** "icmp": a run of pings (Android can't say which app sent them). */
  protocol: 'tcp' | 'udp' | 'icmp';
  ip: string;
  port: number;
  bytesOut: number;
  bytesIn: number;
  /** The server name the app sent (TLS SNI or HTTP Host). */
  sni: string | null;
  /** The name the app looked up that gave this address. */
  lookup: string | null;
  /** The address's reverse-DNS name. */
  ptr: string | null;
  blocked: string | null;
  error: string | null;
};

export type MonitorMode = 'all' | 'dns';

export type MonitorOptions = {
  /** "all": every connection goes through NetScan; "dns": only lookups. */
  mode: MonitorMode;
  /** Look up the reverse-DNS names of addresses. */
  reverseDns: boolean;
  /** Start monitoring again after a reboot or update, if it was on. */
  autoStart: boolean;
  /** Notify when an app contacts a dangerous server. */
  alerts: boolean;
  /** Live counts in the monitoring notification. */
  notificationStats: boolean;
};

export type AppInfo = {
  uid: number;
  label: string;
  packages: string[];
  system: boolean;
  /** Package that installed the app (com.android.vending: Play Store). */
  installer: string | null;
};

/**
 * Running totals kept by the native side. The history it keeps is capped
 * (the latest lookups and connections); these counts are not.
 */
export type Totals = {
  lookups: number;
  lookupsBlocked: number;
  connections: number;
  connectionsBlocked: number;
  bytesOut: number;
  bytesIn: number;
  /** Distinct apps seen. */
  apps: number;
  /** When counting started (the last clear). */
  since: number;
};

export type MonitorStatus = {
  available: boolean;
  running: boolean;
  startedAt: number | null;
  lastError: string | null;
  upstream: string[];
  /** Private DNS is set to a provider hostname, which bypasses the monitor. */
  privateDnsStrict: boolean;
  sdk: number;
  /** The chosen mode (applies from the next start). */
  mode: MonitorMode;
  /** Running and capturing all connections. */
  capturing: boolean;
  reverseDns: boolean;
  autoStart: boolean;
  alerts: boolean;
  notificationStats: boolean;
  /** Android lets NetScan show notifications (it asks on Android 13+). */
  notificationsAllowed: boolean;
  /** Blocking is paused until this time, as the native blocker has it. */
  blockPausedUntil: number;
  /** "notification" when the notification's button paused or resumed it. */
  blockPausedBy: string | null;
  openConnections: number;
  /** Counts since the history was last cleared, never trimmed; null if unknown. */
  totals: Totals | null;
};

export const RCODE_NXDOMAIN = 3;
export const RCODE_NO_ANSWER = -1;

const UNAVAILABLE: MonitorStatus = {
  available: false,
  running: false,
  startedAt: null,
  lastError: null,
  upstream: [],
  privateDnsStrict: false,
  sdk: 0,
  mode: 'all',
  capturing: false,
  reverseDns: true,
  autoStart: true,
  alerts: true,
  notificationStats: true,
  notificationsAllowed: true,
  blockPausedUntil: 0,
  blockPausedBy: null,
  openConnections: 0,
  totals: null,
};

function parseArray<T>(json: string): T[] {
  const value: unknown = JSON.parse(json);
  return Array.isArray(value) ? (value as T[]) : [];
}

export const isAvailable = () => NativeNetScan != null;

export async function getStatus(): Promise<MonitorStatus> {
  if (!NativeNetScan) {
    return UNAVAILABLE;
  }
  const raw = JSON.parse(await NativeNetScan.getStatus());
  return { ...UNAVAILABLE, ...raw, available: true };
}

/** Asks for VPN permission if needed, then starts monitoring. */
export async function startMonitoring(): Promise<boolean> {
  if (!NativeNetScan) {
    return false;
  }
  if (!(await NativeNetScan.requestPermission())) {
    return false;
  }
  await NativeNetScan.start();
  return true;
}

export async function stopMonitoring(): Promise<void> {
  await NativeNetScan?.stop();
}

export async function getEvents(
  afterId: number,
  limit = 2000,
): Promise<LookupEvent[]> {
  if (!NativeNetScan) {
    return [];
  }
  return parseArray<LookupEvent>(await NativeNetScan.getEvents(afterId, limit));
}

export async function getApps(uids: number[]): Promise<AppInfo[]> {
  if (!NativeNetScan || uids.length === 0) {
    return [];
  }
  return parseArray<AppInfo>(await NativeNetScan.getApps(uids));
}

/** Connections that changed after `afterSeq`, and the seq to ask after next. */
export async function getConnections(
  afterSeq: number,
  limit = 2000,
): Promise<{ flows: Connection[]; seq: number }> {
  if (!NativeNetScan) {
    return { flows: [], seq: afterSeq };
  }
  const raw = JSON.parse(await NativeNetScan.getConnections(afterSeq, limit));
  return {
    flows: Array.isArray(raw?.flows) ? raw.flows : [],
    seq: typeof raw?.seq === 'number' ? raw.seq : afterSeq,
  };
}

export async function setMonitorOptions(
  options: MonitorOptions,
): Promise<void> {
  await NativeNetScan?.setMonitorOptions(JSON.stringify(options));
}

export async function setWatchList(entries: WatchEntry[]): Promise<void> {
  await NativeNetScan?.setWatchList(JSON.stringify(entries));
}

/**
 * Asks for permission to show notifications (Android 13+), for alerts and
 * the monitoring notification. True if allowed.
 */
export async function requestNotifications(): Promise<boolean> {
  if (Platform.OS !== 'android' || Platform.Version < 33) {
    return true;
  }
  const result = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
  );
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

export async function openNotificationSettings(): Promise<void> {
  await NativeNetScan?.openNotificationSettings();
}

/** Clears lookups and finished connections. */
export async function clearEvents(): Promise<void> {
  await NativeNetScan?.clearEvents();
}

export async function setBlockConfig(config: NativeConfig): Promise<void> {
  await NativeNetScan?.setBlockConfig(JSON.stringify(config));
}

export type ListDownload = {
  id: string;
  count?: number;
  updatedAt?: number;
  error?: string;
};

export async function downloadBlocklists(
  lists: { id: string; url: string }[],
): Promise<ListDownload[]> {
  if (!NativeNetScan || lists.length === 0) {
    return [];
  }
  return parseArray<ListDownload>(
    await NativeNetScan.downloadBlocklists(JSON.stringify(lists)),
  );
}

export async function deleteBlocklistsExcept(ids: string[]): Promise<void> {
  await NativeNetScan?.deleteBlocklistsExcept(JSON.stringify(ids));
}
