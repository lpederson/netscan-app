import type { Connection, LookupEvent } from '../native/netscan';
import { isLocalAddress } from './addresses';
import { normalize, registrableDomain } from './domains';
import {
  classifyDomainCached,
  maxSeverity,
  type Finding,
  type Severity,
} from './rules';

export type NameSource = 'sni' | 'lookup' | 'ptr';

/** What is known about one address (for one app, or for all of them). */
export type AddressReport = {
  ip: string;
  /** The best name: the one the app sent, else the one it looked up, else reverse DNS. */
  name: string | null;
  names: { name: string; source: NameSource }[];
  /** On the phone or local network, not the internet. */
  local: boolean;
  ports: number[];
  protocols: ('tcp' | 'udp' | 'icmp')[];
  uids: number[];
  connections: number;
  open: number;
  bytesOut: number;
  bytesIn: number;
  firstSeen: number;
  lastSeen: number;
  blocked: number;
  blockedReason: string | null;
  /** Some connection went to the bare address: no lookup, no name sent. */
  direct: boolean;
  findings: Finding[];
  severity: Severity | null;
  /** The site of its name is trusted: findings are kept but not counted. */
  trusted: boolean;
};

/** Ports ordinary apps use; others are worth a look (with other signs). */
const COMMON_PORTS = new Set([
  53, 80, 123, 443, 853, 993, 995, 465, 587, 143, 110, 25, 8080, 8443, 5222,
  5223, 5228, 5229, 5230, 3478, 3479, 3480, 3481, 1935, 4070, 5353, 1900, 8009,
  8008, 7000, 554, 4500, 500,
]);

function isCommonPort(port: number): boolean {
  // STUN/TURN and WebRTC (calls) use these ranges.
  return (
    COMMON_PORTS.has(port) ||
    (port >= 19302 && port <= 19309) ||
    (port >= 50000 && port <= 65535)
  );
}

const MB = 1024 * 1024;
/** Uploading more than this, and more than downloading, stands out. */
export const LARGE_UPLOAD_BYTES = 50 * MB;
/** Contacting this many devices on the local network looks like a scan. */
export const LAN_SCAN_ADDRESSES = 10;

/** Uids of Android's own DNS resolver (its encrypted DNS is the phone's, not an app's). */
const RESOLVER_UIDS = new Set([1051, 1073]);

/**
 * Groups connections by address (`perApp`: by app and address) and judges
 * each. `lookedUp` holds, per uid, the domains the app looked up (their
 * findings are on the domain already, so aren't repeated here).
 */
export function buildAddressReports(
  connections: Iterable<Connection>,
  packagesOf: (uid: number) => string[],
  trustedSites: ReadonlySet<string>,
  lookedUp: (uid: number, domain: string) => boolean,
  perApp: boolean,
): Map<string, AddressReport> {
  const out = new Map<string, AddressReport>();
  for (const c of connections) {
    const key = perApp ? `${c.uid} ${c.ip}` : c.ip;
    let r = out.get(key);
    if (!r) {
      r = {
        ip: c.ip,
        name: null,
        names: [],
        local: isLocalAddress(c.ip),
        ports: [],
        protocols: [],
        uids: [],
        connections: 0,
        open: 0,
        bytesOut: 0,
        bytesIn: 0,
        firstSeen: c.time,
        lastSeen: c.time,
        blocked: 0,
        blockedReason: null,
        direct: false,
        findings: [],
        severity: null,
        trusted: false,
      };
      out.set(key, r);
    }
    r.connections++;
    if (c.end === null) {
      r.open++;
    }
    r.bytesOut += c.bytesOut;
    r.bytesIn += c.bytesIn;
    r.firstSeen = Math.min(r.firstSeen, c.time);
    r.lastSeen = Math.max(r.lastSeen, c.end ?? c.time);
    if (c.blocked) {
      r.blocked++;
      r.blockedReason = c.blocked;
    }
    for (const [name, source] of [
      [c.sni, 'sni'],
      [c.lookup, 'lookup'],
      [c.ptr, 'ptr'],
    ] as const) {
      const n = name && normalize(name);
      if (n && !r.names.some(known => known.name === n)) {
        r.names.push({ name: n, source });
      }
    }
    // One that never got through (failed, blocked) had no chance to send a name.
    // Pinging an address by number is ordinary.
    if (
      c.protocol !== 'icmp' &&
      !c.sni &&
      !c.lookup &&
      !c.error &&
      !c.blocked
    ) {
      r.direct = true;
    }
    if (c.protocol !== 'icmp' && !r.ports.includes(c.port)) {
      r.ports.push(c.port);
    }
    if (!r.protocols.includes(c.protocol)) {
      r.protocols.push(c.protocol);
    }
    if (!r.uids.includes(c.uid)) {
      r.uids.push(c.uid);
    }
  }

  const rank: Record<NameSource, number> = { sni: 0, lookup: 1, ptr: 2 };
  for (const r of out.values()) {
    r.names.sort((a, b) => rank[a.source] - rank[b.source]);
    r.name = r.names[0]?.name ?? null;
    r.ports.sort((a, b) => a - b);
    const own = r.names.find(n => n.source !== 'ptr');
    r.trusted = !!own && trustedSites.has(registrableDomain(own.name));
    r.findings = judgeAddress(r, packagesOf, lookedUp);
    r.severity = maxSeverity(r.findings.map(f => f.severity));
  }
  return out;
}

/** "TCP/UDP 443", "Ping", "Ping · TCP 443, 80 +3": how an address was reached. */
export function serviceText(
  protocols: AddressReport['protocols'],
  ports: number[],
  maxPorts = 2,
): string {
  const parts = [];
  const transport = protocols.filter(p => p !== 'icmp');
  if (transport.length > 0) {
    const shown = ports.slice(0, maxPorts).join(', ');
    const more = ports.length > maxPorts ? ` +${ports.length - maxPorts}` : '';
    parts.push(`${transport.join('/').toUpperCase()} ${shown}${more}`);
  }
  if (protocols.includes('icmp')) {
    parts.push('Ping');
  }
  return parts.join(' · ');
}

/** "TCP 443", "UDP 53" or "Ping". */
export function connectionService(c: Connection): string {
  return c.protocol === 'icmp'
    ? 'Ping'
    : `${c.protocol.toUpperCase()} ${c.port}`;
}

function judgeAddress(
  r: AddressReport,
  packagesOf: (uid: number) => string[],
  lookedUp: (uid: number, domain: string) => boolean,
): Finding[] {
  const findings: Finding[] = [];
  const uid = r.uids.length === 1 ? r.uids[0] : -2;
  // A name the app sent but never looked up (its lookups were hidden, or
  // went elsewhere): judge the name here.
  for (const { name, source } of r.names) {
    if (source === 'sni' && !(uid >= -1 && lookedUp(uid, name))) {
      findings.push(
        ...classifyDomainCached(name, uid >= -1 ? packagesOf(uid) : []),
      );
    }
  }
  if (r.local) {
    return findings;
  }
  const unusual = r.ports.filter(p => !isCommonPort(p));
  const direct = r.direct && r.ports.some(p => p !== 53 && p !== 123);
  if (direct) {
    findings.push({
      rule: 'direct-ip',
      severity: unusual.length > 0 ? 'medium' : 'low',
      title: 'Connects straight to an address',
      detail:
        'No DNS request gave this address and no server name was sent, so the app had it built in or got it some other way. Normal for some services (games, calls); also how malware reaches servers that have no name to block.',
    });
  }
  if (unusual.length > 0) {
    findings.push({
      rule: 'unusual-port',
      severity: 'low',
      title: `Unusual port ${unusual.slice(0, 3).join(', ')}`,
      detail:
        'Most apps talk to servers on a handful of standard ports (443 above all). Other ports are used by games and some services, and by remote-control malware.',
    });
  }
  if (r.ports.includes(80) && r.bytesOut > 0) {
    findings.push({
      rule: 'plain-http',
      severity: 'low',
      title: 'Unencrypted traffic',
      detail:
        'Data to this server (port 80) is not encrypted: anyone on the network can read or change it.',
    });
  }
  if (r.ports.includes(853) && !r.uids.some(u => RESOLVER_UIDS.has(u))) {
    findings.push(ownDns('encrypted DNS (port 853)'));
  }
  return findings;
}

function ownDns(how: string): Finding {
  return {
    rule: 'own-dns',
    severity: 'low',
    title: 'Uses its own DNS server',
    detail: `This app sends its DNS requests to a server of its own choosing (${how}) instead of the phone's. That gets around filters on your network and the phone, and some of its requests may be hidden from NetScan.`,
  };
}

/** About an app's connections as a whole. */
export function judgeAppConnections(
  addresses: AddressReport[],
  events: LookupEvent[],
): Finding[] {
  const findings: Finding[] = [];
  const out = addresses.reduce((sum, a) => sum + a.bytesOut, 0);
  const into = addresses.reduce((sum, a) => sum + a.bytesIn, 0);
  if (out >= LARGE_UPLOAD_BYTES && out > into) {
    findings.push({
      rule: 'large-upload',
      severity: 'medium',
      title: `Uploaded ${Math.round(out / MB)} MB`,
      detail:
        'This app sent more data than it received. Expected for backups and uploads you started; otherwise something may be sending your files or recordings away.',
    });
  }
  const lan = addresses.filter(a => a.local && !a.ip.startsWith('10.111.222.'));
  if (lan.length >= LAN_SCAN_ADDRESSES) {
    findings.push({
      rule: 'lan-scan',
      severity: 'medium',
      title: `Contacted ${lan.length} devices on your network`,
      detail:
        'Reaching many local addresses looks like a scan of your network. Casting and smart-home apps do this to find devices; others have no reason to.',
    });
  }
  const servers = [...new Set(events.map(e => e.server).filter(Boolean))];
  if (servers.length > 0) {
    findings.push(ownDns(servers.slice(0, 2).join(', ')));
  }
  return findings;
}
