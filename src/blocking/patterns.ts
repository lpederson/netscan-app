import { parseNetwork } from '../analysis/addresses';
import { lookupSuffix, normalize } from '../analysis/domains';
import {
  DYNAMIC_DNS,
  IP_LOGGERS,
  IP_LOOKUP,
  LOCATION_BROKERS,
  PASTE_AND_FILE_DROPS,
  STALKERWARE,
  TOR_GATEWAYS,
  TRACKERS,
  TUNNEL_SERVICES,
} from '../analysis/lists';

const DOMAIN =
  /^([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\.)*[a-z0-9_]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** "1.2.3.4", "10.0.0.0/8", "2001:db8::/32": a rule for addresses. */
export function isAddressPattern(pattern: string): boolean {
  return parseNetwork(pattern) !== null;
}

/**
 * Reads what the user typed as a rule pattern: "example.com",
 * "*.example.com" (subdomains only implied), "https://example.com/path" (the
 * host is used), an address or network ("1.2.3.4", "10.0.0.0/8") or "*"
 * (everything). Null if it is none of those.
 */
export function parsePattern(
  input: string,
): { pattern: string; wildcard: boolean; address?: boolean } | null {
  let text = input.trim().toLowerCase();
  if (text === '*') {
    return { pattern: '*', wildcard: true };
  }
  const network = parseNetwork(text.replace(/^\[|\]$/g, ''));
  if (network) {
    return { pattern: network.text, wildcard: false, address: true };
  }
  text = text.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#:].*$/, '');
  const wildcard = text.startsWith('*.');
  text = normalize(text.replace(/^\*\./, '').replace(/^\.+/, ''));
  if (!text || text.length > 253 || !DOMAIN.test(text)) {
    return null;
  }
  return { pattern: text, wildcard };
}

let counter = 0;
export function newRuleId(now = Date.now()): string {
  counter = (counter + 1) % 1296;
  return `r${now.toString(36)}${counter.toString(36).padStart(2, '0')}`;
}

const KNOWN_TABLES = [
  TRACKERS,
  LOCATION_BROKERS,
  STALKERWARE,
  TUNNEL_SERVICES,
  DYNAMIC_DNS,
  PASTE_AND_FILE_DROPS,
  IP_LOOKUP,
  IP_LOGGERS,
  TOR_GATEWAYS,
];

/**
 * What a one-tap rule for a domain should cover: the known service it
 * belongs to ("t.appsflyer.com" → "appsflyer.com"), else the domain itself
 * and its subdomains. Never the whole site of a shared domain: blocking
 * "adservice.google.com" must not block google.com.
 */
export function rulePatternFor(domain: string): string {
  const name = normalize(domain);
  for (const table of KNOWN_TABLES) {
    const match = lookupSuffix(name, table);
    if (match) {
      return match.suffix;
    }
  }
  return name;
}
