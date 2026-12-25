import type { Severity } from '../analysis/rules';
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
} from '../analysis/lists';
import type { Blocklist, CategoryId } from './types';

/** A rule a category blocks with; compile.ts adds priority and reason. */
export type CategoryEntry = {
  pattern: string;
  /** Who runs it, added to the reason. */
  name?: string;
  except?: string[];
  /** Matches unusually long names instead of `pattern` (see NativeRule). */
  longName?: boolean;
  exceptDomains?: string[];
};

export type Category = {
  id: CategoryId;
  title: string;
  description: string;
  severity: Severity;
  /** Blocking it can stop features of ordinary apps. */
  mayBreakApps?: boolean;
  entries: () => CategoryEntry[];
};

function fromTable(table: Record<string, ListEntry>): CategoryEntry[] {
  return Object.entries(table).map(([pattern, entry]) => ({
    pattern,
    name: entry.name,
    except: entry.owners,
  }));
}

export const CATEGORIES: Category[] = [
  {
    id: 'stalkerware',
    title: 'Stalkerware',
    description: 'Vendors of apps that secretly forward your messages and location.',
    severity: 'high',
    entries: () => fromTable(STALKERWARE),
  },
  {
    id: 'location-broker',
    title: 'Location data brokers',
    description: 'Companies that buy location data from apps and sell it on.',
    severity: 'high',
    entries: () => fromTable(LOCATION_BROKERS),
  },
  {
    id: 'ip-logger',
    title: 'IP loggers',
    description: 'Links that record who opened them and from where.',
    severity: 'high',
    entries: () => fromTable(IP_LOGGERS),
  },
  {
    id: 'tor',
    title: 'Tor gateways',
    description: 'Relays to hidden servers, and requests for .onion addresses.',
    severity: 'high',
    entries: () => [...fromTable(TOR_GATEWAYS), { pattern: 'onion', name: '.onion' }],
  },
  {
    id: 'tunnel',
    title: 'Tunnels to private computers',
    description: 'ngrok and similar services, favoured by remote-access malware.',
    severity: 'high',
    entries: () => fromTable(TUNNEL_SERVICES),
  },
  {
    id: 'long-name',
    title: 'Unusually long names',
    description: 'Names long enough to hide data inside the DNS request itself (DNS tunnelling), a way malware sneaks data out.',
    severity: 'medium',
    entries: () => [{ pattern: '', longName: true, exceptDomains: Object.keys(NOISY_INFRASTRUCTURE) }],
  },
  {
    id: 'dynamic-dns',
    title: 'Dynamic DNS hosts',
    description: 'Free hostnames for home connections; also used by malware servers.',
    severity: 'medium',
    mayBreakApps: true,
    entries: () => fromTable(DYNAMIC_DNS),
  },
  {
    id: 'paste-site',
    title: 'Paste and file-drop sites',
    description: 'Anonymous hosting malware uses to fetch orders or upload data.',
    severity: 'medium',
    mayBreakApps: true,
    entries: () => fromTable(PASTE_AND_FILE_DROPS),
  },
  {
    id: 'telegram-bot',
    title: 'Telegram bots (from other apps)',
    description: "Telegram's bot service, when used by apps that aren't Telegram.",
    severity: 'medium',
    entries: () => [
      { pattern: 'api.telegram.org', name: 'Telegram bot API', except: TELEGRAM_CLIENTS },
    ],
  },
  {
    id: 'tracker',
    title: 'Trackers and ads',
    description: "Advertising, analytics and attribution services (not in their owners' own apps).",
    severity: 'low',
    mayBreakApps: true,
    entries: () => fromTable(TRACKERS),
  },
  {
    id: 'ip-lookup',
    title: 'Public-IP checks',
    description: 'Services that tell apps your IP address and rough location.',
    severity: 'low',
    mayBreakApps: true,
    entries: () => fromTable(IP_LOOKUP),
  },
  {
    id: 'risky-tld',
    title: 'Risky domain endings',
    description: `Cheap endings used mostly for abuse, such as .zip, .top and .tk (${RISKY_TLDS.size} in all).`,
    severity: 'low',
    mayBreakApps: true,
    entries: () => [...RISKY_TLDS].map(tld => ({ pattern: tld, name: `.${tld}` })),
  },
]; // prettier-ignore

export const CATEGORY_BY_ID = Object.fromEntries(
  CATEGORIES.map(c => [c.id, c]),
) as Record<CategoryId, Category>;

export type PresetId = 'off' | 'security' | 'privacy' | 'strict';

export const PRESETS: {
  id: PresetId;
  title: string;
  description: string;
  categories: CategoryId[];
  uncloak: boolean;
}[] = [
  {
    id: 'off',
    title: 'Off',
    description: 'Only your own rules and lists.',
    categories: [],
    uncloak: false,
  },
  {
    id: 'security',
    title: 'Security',
    description: 'Stalkerware, data brokers and malware infrastructure.',
    categories: ['stalkerware', 'location-broker', 'ip-logger', 'tor', 'tunnel', 'telegram-bot', 'long-name'],
    uncloak: false,
  },
  {
    id: 'privacy',
    title: 'Privacy',
    description: 'Security, plus trackers, ads and disguised trackers.',
    categories: ['stalkerware', 'location-broker', 'ip-logger', 'tor', 'tunnel', 'telegram-bot', 'long-name', 'tracker', 'ip-lookup'],
    uncloak: true,
  },
  {
    id: 'strict',
    title: 'Strict',
    description: 'Everything NetScan flags. Some apps may stop working.',
    categories: CATEGORIES.map(c => c.id),
    uncloak: true,
  },
]; // prettier-ignore

/** Which preset the settings match, if any. */
export function matchingPreset(
  categories: CategoryId[],
  uncloak: boolean,
): PresetId | null {
  const key = (ids: CategoryId[]) => [...ids].sort().join(',');
  const found = PRESETS.find(
    p => key(p.categories) === key(categories) && p.uncloak === uncloak,
  );
  return found?.id ?? null;
}

/** Well-known blocklists offered in the app; off until switched on. */
export const SUGGESTED_LISTS: Blocklist[] = [
  {
    id: 'hagezi-tif-mini',
    name: 'HaGeZi Threat Intelligence (mini)',
    url: 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/tif.mini-onlydomains.txt',
    description: 'Malware, phishing and scam servers. About 125,000 domains.',
    enabled: false,
  },
  {
    id: 'hagezi-light',
    name: 'HaGeZi Light',
    url: 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/light-onlydomains.txt',
    description: 'Ads, tracking and malware; rarely breaks anything. About 90,000 domains.',
    enabled: false,
  },
  {
    id: 'hagezi-pro',
    name: 'HaGeZi Pro',
    url: 'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/pro-onlydomains.txt',
    description: 'Stricter ads and tracking. About 235,000 domains.',
    enabled: false,
  },
  {
    id: 'stevenblack',
    name: 'StevenBlack Unified hosts',
    url: 'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts',
    description: 'Ads and malware, a long-standing classic. About 90,000 domains.',
    enabled: false,
  },
]; // prettier-ignore
