/** Categories of servers that can be blocked automatically, as a group. */
export type CategoryId =
  | 'stalkerware'
  | 'location-broker'
  | 'ip-logger'
  | 'tor'
  | 'tunnel'
  | 'dynamic-dns'
  | 'paste-site'
  | 'telegram-bot'
  | 'tracker'
  | 'ip-lookup'
  | 'risky-tld'
  | 'long-name';

/** A rule the user made. */
export type UserRule = {
  id: string;
  /** A domain, or "*" for every lookup (with `uid`: cut an app off). */
  pattern: string;
  /** Also match subdomains of the pattern. */
  subdomains: boolean;
  action: 'block' | 'allow';
  /** Only for this app; null for all apps. */
  uid: number | null;
  /** The app's name when the rule was made, for showing the rule. */
  appLabel?: string;
  note?: string;
  enabled: boolean;
  createdAt: number;
};

/** A downloadable list of domains to block. */
export type Blocklist = {
  id: string;
  name: string;
  url: string;
  description?: string;
  enabled: boolean;
  /** Domains in the last download; undefined until downloaded. */
  count?: number;
  updatedAt?: number;
  error?: string | null;
};

export type BlockResponse = 'nxdomain' | 'null';

export type BlockSettings = {
  /** 2: presets include the long-name category. */
  version: 2;
  /** The master switch. */
  enabled: boolean;
  /** Blocking is paused until this time (ms since the epoch); 0: not paused. */
  pausedUntil: number;
  /** How to answer a blocked lookup: "no such domain", or the address 0.0.0.0. */
  response: BlockResponse;
  /** Also block names that are aliases (CNAMEs) of blocked ones. */
  uncloak: boolean;
  categories: CategoryId[];
  rules: UserRule[];
  lists: Blocklist[];
};

/** One rule as the native blocker applies it. */
export type NativeRule = {
  pattern: string;
  subdomains: boolean;
  allow: boolean;
  uid: number | null;
  /** Not for apps whose package name starts with one of these. */
  except: string[];
  priority: number;
  /** Shown to the user. */
  reason: string;
  /** The user rule it came from (ignored by the native side). */
  ruleId?: string;
  /**
   * Matches unusually long names (isLongName) instead of `pattern`, which is
   * then "". Never names under `exceptDomains` (or their subdomains).
   */
  longName?: boolean;
  exceptDomains?: string[];
};

/** What the native blocker gets (see BlockStore.kt). */
export type NativeConfig = {
  enabled: boolean;
  pausedUntil: number;
  response: BlockResponse;
  uncloak: boolean;
  rules: NativeRule[];
  lists: { id: string; name: string }[];
};

export type Decision = {
  block: boolean;
  reason: string;
  ruleId?: string;
};
