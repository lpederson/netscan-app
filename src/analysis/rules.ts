import {
  looksGenerated,
  lookupSuffix,
  normalize,
  registrableDomain,
  siteLabel,
  topLevelDomain,
} from './domains';
import {
  DYNAMIC_DNS,
  IP_LOGGERS,
  IP_LOOKUP,
  LOCATION_BROKERS,
  NOISY_INFRASTRUCTURE,
  PASTE_AND_FILE_DROPS,
  RISKY_TLDS,
  STALKERWARE,
  TELEGRAM_CLIENTS,
  TOR_GATEWAYS,
  TRACKERS,
  TUNNEL_SERVICES,
  type ListEntry,
} from './lists';

/** A label this long, or a whole name this long, can carry hidden data. */
export const LONG_LABEL = 50;
export const LONG_NAME = 140;

/**
 * Whether a name is long enough to smuggle data in (DNS tunnelling). The
 * blocking category "Unusually long names" uses the same test, as does
 * BlockPolicy.kt.
 */
export function isLongName(domain: string): boolean {
  return (
    domain.length >= LONG_NAME ||
    domain.split('.').some(label => label.length >= LONG_LABEL)
  );
}

export type Severity = 'low' | 'medium' | 'high';

export const SEVERITY_RANK: Record<Severity, number> = {
  low: 1,
  medium: 2,
  high: 3,
};

export type RuleId =
  | 'tracker'
  | 'disguised-tracker'
  | 'location-broker'
  | 'stalkerware'
  | 'tunnel'
  | 'dynamic-dns'
  | 'paste-site'
  | 'ip-lookup'
  | 'ip-logger'
  | 'tor'
  | 'telegram-bot'
  | 'risky-tld'
  | 'generated-name'
  | 'long-name'
  | 'many-missing-domains'
  | 'sideloaded'
  | 'unknown-app'
  | 'direct-ip'
  | 'unusual-port'
  | 'plain-http'
  | 'own-dns'
  | 'large-upload'
  | 'lan-scan';

export type Finding = {
  rule: RuleId;
  severity: Severity;
  title: string;
  detail: string;
};

export function maxSeverity(
  severities: Iterable<Severity | null>,
): Severity | null {
  let best: Severity | null = null;
  for (const s of severities) {
    if (s && (!best || SEVERITY_RANK[s] > SEVERITY_RANK[best])) {
      best = s;
    }
  }
  return best;
}

/** Names that never leave the local network. */
function isLocalName(domain: string): boolean {
  return (
    !domain.includes('.') ||
    /\.(local|lan|home|internal|localdomain|localhost)$/.test(domain) ||
    domain === 'localhost'
  );
}

function isOwnedBy(entry: ListEntry, packages: string[]): boolean {
  return (entry.owners ?? []).some(owner =>
    packages.some(pkg => pkg.startsWith(owner)),
  );
}

type ListRule = {
  rule: RuleId;
  table: Record<string, ListEntry>;
  severity: Severity;
  title: string;
  detail: (entry: ListEntry) => string;
};

const LIST_RULES: ListRule[] = [
  {
    rule: 'stalkerware',
    table: STALKERWARE,
    severity: 'high',
    title: 'Stalkerware vendor',
    detail: e =>
      `${e.name} sells apps that secretly forward messages, calls and location to someone else. If you did not install this yourself, treat the phone as compromised.`,
  },
  {
    rule: 'location-broker',
    table: LOCATION_BROKERS,
    severity: 'high',
    title: 'Location data broker',
    detail: e =>
      `${e.name} buys location data gathered by apps and sells it on. An app talking to it is likely sharing where you go.`,
  },
  {
    rule: 'ip-logger',
    table: IP_LOGGERS,
    severity: 'high',
    title: 'IP logger',
    detail: e =>
      `${e.name} links record the address and device of whoever opens them. Opening one tells its creator your IP address and rough location.`,
  },
  {
    rule: 'tor',
    table: TOR_GATEWAYS,
    severity: 'high',
    title: 'Tor hidden-service gateway',
    detail: e =>
      `${e.name} relays to sites on the Tor network. Malware uses such gateways to reach servers that are hard to trace or take down.`,
  },
  {
    rule: 'tunnel',
    table: TUNNEL_SERVICES,
    severity: 'high',
    title: 'Tunnel to a private computer',
    detail: e =>
      `${e.name} exposes a server running on someone's own computer. Ordinary apps don't use it; remote-access malware often does.`,
  },
  {
    rule: 'dynamic-dns',
    table: DYNAMIC_DNS,
    severity: 'medium',
    title: 'Dynamic DNS host',
    detail: e =>
      `A free ${e.name} hostname, usually pointing at a home connection. Common for hobby servers, and for malware command servers.`,
  },
  {
    rule: 'paste-site',
    table: PASTE_AND_FILE_DROPS,
    severity: 'medium',
    title: 'Anonymous paste or file drop',
    detail: e =>
      `${e.name} hosts anonymous text or files. Malware uses such sites to fetch instructions or upload stolen data.`,
  },
  {
    rule: 'ip-lookup',
    table: IP_LOOKUP,
    severity: 'low',
    title: 'Checks your public IP address',
    detail: e =>
      `${e.name} tells the app your public IP address and rough location. Some apps do this for good reasons; it is also a common first step for spyware.`,
  },
];

/**
 * What is suspicious about one domain looked up by one app. `packages` are
 * the app's package names (to tell first-party traffic from tracking);
 * `cnames` are the names the domain turned out to be an alias for.
 */
export function classifyDomain(
  rawDomain: string,
  packages: string[] = [],
  cnames: string[] = [],
): Finding[] {
  const domain = normalize(rawDomain);
  if (isLocalName(domain) || domain.endsWith('.arpa')) {
    return [];
  }
  const findings: Finding[] = [];

  for (const rule of LIST_RULES) {
    const match = lookupSuffix(domain, rule.table);
    if (match) {
      findings.push({
        rule: rule.rule,
        severity: rule.severity,
        title: rule.title,
        detail: rule.detail(match.value),
      });
    }
  }

  const tracker = lookupSuffix(domain, TRACKERS);
  if (tracker && !isOwnedBy(tracker.value, packages)) {
    findings.push({
      rule: 'tracker',
      severity: 'low',
      title: 'Tracker',
      detail: `${tracker.value.name}: collects data about you and how you use the app, usually for advertising.`,
    });
  } else if (!tracker) {
    // An alias to a tracker under another name: hides it from blockers.
    for (const cname of cnames) {
      const hidden = lookupSuffix(cname, TRACKERS);
      if (
        hidden &&
        registrableDomain(cname) !== registrableDomain(domain) &&
        !isOwnedBy(hidden.value, packages)
      ) {
        findings.push({
          rule: 'disguised-tracker',
          severity: 'medium',
          title: 'Disguised tracker',
          detail: `This name is an alias for ${cname} (${hidden.value.name}), a tracker given a different name so blockers miss it.`,
        });
        break;
      }
    }
  }

  if (domain === 'api.telegram.org' || domain.endsWith('.api.telegram.org')) {
    const isClient = packages.some(pkg =>
      TELEGRAM_CLIENTS.some(prefix => pkg.startsWith(prefix)),
    );
    if (!isClient) {
      findings.push({
        rule: 'telegram-bot',
        severity: 'medium',
        title: 'Telegram bot API',
        detail:
          "This app is not a Telegram client but talks to Telegram's bot service. Data-stealing malware often sends what it collects to a Telegram bot.",
      });
    }
  }

  if (domain.endsWith('.onion')) {
    findings.push({
      rule: 'tor',
      severity: 'high',
      title: 'Tor hidden service',
      detail:
        'The app asked for a Tor address. That only makes sense inside Tor; outside it, it suggests software trying to reach a hidden server.',
    });
  }

  if (RISKY_TLDS.has(topLevelDomain(domain))) {
    findings.push({
      rule: 'risky-tld',
      severity: 'low',
      title: `Unusual .${topLevelDomain(domain)} domain`,
      detail: `.${topLevelDomain(
        domain,
      )} names are cheap or free and used far more often than most for spam, phishing and malware.`,
    });
  }

  const noisy = lookupSuffix(domain, NOISY_INFRASTRUCTURE);
  const known = findings.length > 0 || tracker;
  if (!noisy && !known && looksGenerated(siteLabel(domain))) {
    findings.push({
      rule: 'generated-name',
      severity: 'medium',
      title: 'Random-looking name',
      detail:
        'The site name looks machine-generated. Malware generates names like this to find its server in a way that is hard to block.',
    });
  }

  if (!noisy && isLongName(domain)) {
    findings.push({
      rule: 'long-name',
      severity: 'medium',
      title: 'Unusually long name',
      detail:
        'Very long names can carry data hidden inside the DNS request itself (DNS tunnelling), a way to sneak data out that most firewalls miss.',
    });
  }

  return findings;
}

/** Answers of classifyDomain kept between reports; cleared when this full. */
const CACHE_MAX = 50_000;
const cache = new Map<string, readonly Finding[]>();

/**
 * classifyDomain, remembered: it depends only on its arguments, and judging
 * every name again on each refresh is most of the cost of a report. The
 * answers are shared, so they must not be changed.
 */
export function classifyDomainCached(
  domain: string,
  packages: string[] = [],
  cnames: string[] = [],
): readonly Finding[] {
  const key = `${domain}\n${packages.join(' ')}\n${cnames.join(' ')}`;
  let findings = cache.get(key);
  if (!findings) {
    if (cache.size >= CACHE_MAX) {
      cache.clear();
    }
    findings = classifyDomain(domain, packages, cnames);
    cache.set(key, findings);
  }
  return findings;
}
