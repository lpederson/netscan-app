import type { AppInfo, Connection, LookupEvent } from '../native/netscan';
import { RCODE_NXDOMAIN } from '../native/netscan';
import {
  buildAddressReports,
  judgeAppConnections,
  type AddressReport,
} from './connections';
import { normalize, registrableDomain } from './domains';
import {
  classifyDomainCached,
  maxSeverity,
  SEVERITY_RANK,
  type Finding,
  type Severity,
} from './rules';

export type DomainReport = {
  domain: string;
  site: string;
  lookups: number;
  /** Lookups answered "no such domain" (not counting ones NetScan blocked). */
  missing: number;
  /** Lookups NetScan blocked. */
  blocked: number;
  /** Why the latest blocked lookup was blocked. */
  blockedReason: string | null;
  /** Connections to this name (by TLS name or lookup) NetScan blocked. */
  blockedConnections: number;
  /** Whether the latest lookup or connection to it was blocked. */
  lastBlocked: boolean;
  firstSeen: number;
  lastSeen: number;
  addresses: string[];
  cnames: string[];
  /** Shared between reports (cached): never change it. */
  findings: readonly Finding[];
  severity: Severity | null;
  /** The user marked the site as trusted: findings are kept but not counted. */
  trusted: boolean;
};

export type AppReport = {
  uid: number;
  label: string;
  info: AppInfo | null;
  lookups: number;
  lastSeen: number;
  /** Sorted: most severe first, then most looked up. */
  domains: DomainReport[];
  /** About the app as a whole, not one domain. */
  findings: Finding[];
  severity: Severity | null;
  /** Ranks apps of the same severity. */
  score: number;
  flaggedDomains: number;
  /** Lookups and connections NetScan blocked. */
  blocked: number;
  /** Sorted like domains: most severe first, then most data. */
  addresses: AddressReport[];
  connections: number;
  bytesOut: number;
  bytesIn: number;
  flaggedAddresses: number;
};

export type Report = {
  apps: AppReport[];
  totalLookups: number;
  flaggedApps: number;
  flaggedDomains: number;
  totalBlocked: number;
  /** Every address, across apps. */
  addresses: AddressReport[];
  totalConnections: number;
  bytesOut: number;
  bytesIn: number;
  flaggedAddresses: number;
};

/** Package names of app stores whose apps are reviewed before release. */
const KNOWN_STORES = new Set([
  'com.android.vending', // Google Play
  'com.sec.android.app.samsungapps', // Galaxy Store
  'com.huawei.appmarket',
  'com.xiaomi.market',
  'com.amazon.venezia',
  'com.google.android.packageinstaller.ota',
]);

/** At least this many different missing domains, and half or more of all. */
const MISSING_DOMAINS_MIN = 10;

const WEIGHT: Record<Severity, number> = { low: 1, medium: 5, high: 20 };
const MAX_ADDRESSES = 10;

export function isSideloaded(info: AppInfo | null): boolean {
  return (
    !!info &&
    !info.system &&
    info.packages.length > 0 &&
    !(info.installer && KNOWN_STORES.has(info.installer))
  );
}

function compareDomains(a: DomainReport, b: DomainReport): number {
  const rank = (d: DomainReport) =>
    d.trusted || !d.severity ? 0 : SEVERITY_RANK[d.severity];
  return rank(b) - rank(a) || b.lookups - a.lookups;
}

export function compareAddresses(a: AddressReport, b: AddressReport): number {
  const rank = (r: AddressReport) =>
    r.trusted || !r.severity ? 0 : SEVERITY_RANK[r.severity];
  return (
    rank(b) - rank(a) ||
    b.bytesIn + b.bytesOut - (a.bytesIn + a.bytesOut) ||
    b.lastSeen - a.lastSeen
  );
}

function compareApps(a: AppReport, b: AppReport): number {
  const rank = (r: AppReport) => (r.severity ? SEVERITY_RANK[r.severity] : 0);
  return rank(b) - rank(a) || b.score - a.score || b.lookups - a.lookups;
}

function addUnique(list: string[], values: string[], max = Infinity) {
  for (const value of values) {
    if (list.length >= max) {
      return;
    }
    if (!list.includes(value)) {
      list.push(value);
    }
  }
}

/**
 * Groups lookups by app and domain, and connections by app and address,
 * and judges each.
 */
export function buildReport(
  events: LookupEvent[],
  apps: ReadonlyMap<number, AppInfo>,
  trustedSites: ReadonlySet<string> = new Set(),
  connections: Connection[] = [],
): Report {
  const byApp = new Map<number, Map<string, DomainReport>>();
  const eventsByApp = new Map<number, LookupEvent[]>();
  for (const event of events) {
    const list = eventsByApp.get(event.uid);
    if (list) {
      list.push(event);
    } else {
      eventsByApp.set(event.uid, [event]);
    }
    let domains = byApp.get(event.uid);
    if (!domains) {
      domains = new Map();
      byApp.set(event.uid, domains);
    }
    const name = normalize(event.domain);
    let report = domains.get(name);
    if (!report) {
      const site = registrableDomain(name);
      report = {
        domain: name,
        site,
        lookups: 0,
        missing: 0,
        blocked: 0,
        blockedReason: null,
        blockedConnections: 0,
        lastBlocked: false,
        firstSeen: event.time,
        lastSeen: event.time,
        addresses: [],
        cnames: [],
        findings: [],
        severity: null,
        trusted: trustedSites.has(site),
      };
      domains.set(name, report);
    }
    report.lookups++;
    if (event.blocked) {
      report.blocked++;
      report.blockedReason = event.blocked;
    } else if (event.rcode === RCODE_NXDOMAIN) {
      report.missing++;
    }
    if (event.time >= report.lastSeen) {
      report.lastBlocked = !!event.blocked;
    }
    report.firstSeen = Math.min(report.firstSeen, event.time);
    report.lastSeen = Math.max(report.lastSeen, event.time);
    addUnique(report.addresses, event.addresses ?? [], MAX_ADDRESSES);
    addUnique(report.cnames, event.cnames ?? []);
  }

  // A connection blocked by name counts for that name too: an app with the
  // address cached connects without a new lookup, and is blocked by its
  // TLS name (or, for QUIC, the name it looked up).
  for (const c of connections) {
    const name = c.sni ?? c.lookup;
    const report = name ? byApp.get(c.uid)?.get(normalize(name)) : undefined;
    if (!report) {
      continue;
    }
    if (c.blocked) {
      report.blockedConnections++;
      report.blockedReason = c.blocked;
    }
    if (c.time >= report.lastSeen) {
      report.lastBlocked = !!c.blocked;
      report.lastSeen = c.time;
    }
  }

  const packagesOf = (uid: number) => apps.get(uid)?.packages ?? [];
  const lookedUp = (uid: number, domain: string) =>
    !!byApp.get(uid)?.has(normalize(domain));
  const perApp = buildAddressReports(
    connections,
    packagesOf,
    trustedSites,
    lookedUp,
    true,
  );
  const addressesByApp = new Map<number, AddressReport[]>();
  for (const address of perApp.values()) {
    const uid = address.uids[0];
    const list = addressesByApp.get(uid);
    if (list) {
      list.push(address);
    } else {
      addressesByApp.set(uid, [address]);
    }
    if (!byApp.has(uid)) {
      byApp.set(uid, new Map()); // an app seen only by its connections
    }
  }

  const appReports: AppReport[] = [];
  for (const [uid, domainMap] of byApp) {
    const info = apps.get(uid) ?? null;
    const addresses = (addressesByApp.get(uid) ?? []).sort(compareAddresses);
    const countedAddresses = addresses.filter(a => !a.trusted && a.severity);
    const packages = info?.packages ?? [];
    const domains = [...domainMap.values()];
    for (const d of domains) {
      d.findings = classifyDomainCached(d.domain, packages, d.cnames);
      d.severity = maxSeverity(d.findings.map(f => f.severity));
    }
    domains.sort(compareDomains);

    const counted = domains.filter(d => !d.trusted && d.severity);
    const findings: Finding[] = [];

    const missing = domains.filter(d => d.missing > 0 && !d.trusted).length;
    if (
      missing >= MISSING_DOMAINS_MIN &&
      missing * 2 >= domains.filter(d => !d.trusted).length
    ) {
      findings.push({
        rule: 'many-missing-domains',
        severity: 'high',
        title: 'Many DNS requests for sites that don’t exist',
        detail: `${missing} of the ${domains.length} domains this app requested don't exist. Malware that generates server names tries many until one answers.`,
      });
    }

    findings.push(
      ...judgeAppConnections(addresses, eventsByApp.get(uid) ?? []),
    );

    let severity = maxSeverity([
      ...counted.map(d => d.severity),
      ...countedAddresses.map(a => a.severity),
      ...findings.map(f => f.severity),
    ]);

    if (isSideloaded(info)) {
      const escalate = severity === 'medium';
      findings.push({
        rule: 'sideloaded',
        severity: escalate ? 'high' : 'low',
        title: 'Installed from outside an app store',
        detail: escalate
          ? 'This app was not installed from an app store, so no store has reviewed it, and it talks to suspicious servers. Check you know where it came from.'
          : 'This app was not installed from an app store, so no store has reviewed it. Fine if you installed it on purpose.',
      });
      severity = escalate ? 'high' : severity;
    }

    if (uid < 0) {
      findings.push({
        rule: 'unknown-app',
        severity: 'low',
        title: 'App could not be identified',
        detail:
          'Android did not say which app made these requests (Android 9 and older never does).',
      });
    }

    const score =
      counted.reduce((sum, d) => sum + WEIGHT[d.severity!], 0) +
      countedAddresses.reduce((sum, a) => sum + WEIGHT[a.severity!], 0) +
      findings.reduce((sum, f) => sum + WEIGHT[f.severity], 0);

    appReports.push({
      uid,
      label: info?.label ?? (uid < 0 ? 'Unknown app' : `App ${uid}`),
      info,
      lookups: domains.reduce((sum, d) => sum + d.lookups, 0),
      lastSeen: Math.max(
        ...domains.map(d => d.lastSeen),
        ...addresses.map(a => a.lastSeen),
      ),
      domains,
      findings,
      severity,
      score,
      flaggedDomains: counted.length,
      blocked:
        domains.reduce((sum, d) => sum + d.blocked, 0) +
        addresses.reduce((sum, a) => sum + a.blocked, 0),
      addresses,
      connections: addresses.reduce((sum, a) => sum + a.connections, 0),
      bytesOut: addresses.reduce((sum, a) => sum + a.bytesOut, 0),
      bytesIn: addresses.reduce((sum, a) => sum + a.bytesIn, 0),
      flaggedAddresses: countedAddresses.length,
    });
  }

  const allAddresses = [
    ...buildAddressReports(
      connections,
      packagesOf,
      trustedSites,
      lookedUp,
      false,
    ).values(),
  ].sort(compareAddresses);

  appReports.sort(compareApps);
  return {
    apps: appReports,
    totalLookups: events.length,
    totalBlocked:
      events.filter(e => e.blocked).length +
      connections.filter(c => c.blocked).length,
    addresses: allAddresses,
    totalConnections: connections.length,
    bytesOut: connections.reduce((sum, c) => sum + c.bytesOut, 0),
    bytesIn: connections.reduce((sum, c) => sum + c.bytesIn, 0),
    flaggedAddresses: allAddresses.filter(a => !a.trusted && a.severity).length,
    flaggedApps: appReports.filter(a => a.severity).length,
    flaggedDomains: new Set(
      appReports.flatMap(a =>
        a.domains.filter(d => !d.trusted && d.severity).map(d => d.domain),
      ),
    ).size,
  };
}
