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
};

export type AppInfo = {
  uid: number;
  label: string;
  packages: string[];
  system: boolean;
  /** Package that installed the app (com.android.vending: Play Store). */
  installer: string | null;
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
