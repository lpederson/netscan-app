import {
  IP_LOGGERS,
  LOCATION_BROKERS,
  STALKERWARE,
  TOR_GATEWAYS,
  TUNNEL_SERVICES,
  type ListEntry,
} from '../analysis/lists';

/** A domain (and its subdomains) worth an alert the moment an app contacts it. */
export type WatchEntry = { suffix: string; what: string; name: string };

/** The high-severity lists, with how an alert describes each. */
const WATCHED: [Record<string, ListEntry>, string][] = [
  [STALKERWARE, 'a stalkerware vendor'],
  [LOCATION_BROKERS, 'a location data broker'],
  [IP_LOGGERS, 'an IP logger'],
  [TOR_GATEWAYS, 'a Tor gateway'],
  [TUNNEL_SERVICES, 'a tunnel to a private computer'],
];

/**
 * What the native side watches for (Alerts.kt), so alerts come even while
 * NetScan is closed. ".onion" lookups are watched there too.
 */
export function watchList(): WatchEntry[] {
  return WATCHED.flatMap(([table, what]) =>
    Object.entries(table).map(([suffix, entry]) => ({
      suffix,
      what,
      name: entry.name,
    })),
  );
}
