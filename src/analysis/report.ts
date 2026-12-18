import type { AppInfo, LookupEvent } from '../native/netscan';
import { RCODE_NXDOMAIN } from '../native/netscan';
import { normalize, registrableDomain } from './domains';
import {
  classifyDomain,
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
  /** Whether the latest lookup was blocked. */
  lastBlocked: boolean;
  firstSeen: number;
  lastSeen: number;
  addresses: string[];
  cnames: string[];
  findings: Finding[];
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
  blocked: number;
};

export type Report = {
  apps: AppReport[];
  totalLookups: number;
  flaggedApps: number;
  flaggedDomains: number;
  totalBlocked: number;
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

/** Groups lookups by app and domain, and judges each. */
export function buildReport(
  events: LookupEvent[],
  apps: ReadonlyMap<number, AppInfo>,
  trustedSites: ReadonlySet<string> = new Set(),
): Report {
  const byApp = new Map<number, Map<string, DomainReport>>();
  for (const event of events) {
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

  const appReports: AppReport[] = [];
  for (const [uid, domainMap] of byApp) {
    const info = apps.get(uid) ?? null;
    const packages = info?.packages ?? [];
    const domains = [...domainMap.values()];
    for (const d of domains) {
      d.findings = classifyDomain(d.domain, packages, d.cnames);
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
        title: 'Many lookups of domains that don’t exist',
        detail: `${missing} of the ${domains.length} domains this app looked up don't exist. Malware that generates server names tries many until one answers.`,
      });
    }

    let severity = maxSeverity([
      ...counted.map(d => d.severity),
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
          'Android did not say which app made these lookups (Android 9 and older never does).',
      });
    }

    const score =
      counted.reduce((sum, d) => sum + WEIGHT[d.severity!], 0) +
      findings.reduce((sum, f) => sum + WEIGHT[f.severity], 0);

    appReports.push({
      uid,
      label: info?.label ?? (uid < 0 ? 'Unknown app' : `App ${uid}`),
      info,
      lookups: domains.reduce((sum, d) => sum + d.lookups, 0),
      lastSeen: Math.max(...domains.map(d => d.lastSeen)),
      domains,
      findings,
      severity,
      score,
      flaggedDomains: counted.length,
      blocked: domains.reduce((sum, d) => sum + d.blocked, 0),
    });
  }

  appReports.sort(compareApps);
  return {
    apps: appReports,
    totalLookups: events.length,
    totalBlocked: events.filter(e => e.blocked).length,
    flaggedApps: appReports.filter(a => a.severity).length,
    flaggedDomains: new Set(
      appReports.flatMap(a =>
        a.domains.filter(d => !d.trusted && d.severity).map(d => d.domain),
      ),
    ).size,
  };
}
