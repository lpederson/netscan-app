/**
 * The native module (android/app/src/main/java/com/netscan/NetScanModule.kt).
 * Structured results come back as JSON text; src/native/netscan.ts parses them.
 */
import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export interface Spec extends TurboModule {
  /** Asks for VPN permission if needed. True once it is granted. */
  requestPermission(): Promise<boolean>;
  start(): Promise<void>;
  stop(): Promise<void>;
  /** JSON: MonitorStatus. */
  getStatus(): Promise<string>;
  /** JSON: up to `limit` LookupEvents with an id above `afterId`. */
  getEvents(afterId: number, limit: number): Promise<string>;
  /** JSON: an AppInfo per uid. */
  getApps(uids: Array<number>): Promise<string>;
  /** Clears the history: lookups and finished connections. */
  clearEvents(): Promise<void>;
  /**
   * JSON: {flows: Connection[], seq} with the connections that changed
   * after `afterSeq` (up to `limit`), and the last one's seq.
   */
  getConnections(afterSeq: number, limit: number): Promise<string>;
  /**
   * JSON in: MonitorOptions. Saved; a running monitor restarts if the mode
   * changed.
   */
  setMonitorOptions(json: string): Promise<void>;
  /** JSON: WatchEntry[] (src/alerts/watchList.ts), saved for alerts. */
  setWatchList(json: string): Promise<void>;
  /** Opens Android's notification settings for NetScan. */
  openNotificationSettings(): Promise<void>;
  /** Applies and saves compiled blocking settings (src/blocking/compile.ts). */
  setBlockConfig(json: string): Promise<void>;
  /**
   * JSON in: [{id, url}]. Downloads and saves each blocklist. JSON out:
   * [{id, count, updatedAt}] or [{id, error}] per list.
   */
  downloadBlocklists(json: string): Promise<string>;
  /** Deletes saved blocklists other than these ids (JSON array). */
  deleteBlocklistsExcept(json: string): Promise<void>;
}

// Null where the module is missing (iOS, tests): the app shows that
// monitoring is unavailable rather than crashing.
export default TurboModuleRegistry.get<Spec>('NetScan');
