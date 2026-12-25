import { parseNetwork } from '../analysis/addresses';
import { CATEGORIES } from './categories';
import type { BlockSettings, NativeConfig, NativeRule } from './types';

/**
 * Priorities: the most specific kind of rule wins. Within a kind, a longer
 * (more specific) pattern wins; on a tie, allowing beats blocking.
 */
export const PRIORITY = {
  /** Downloaded blocklists (fixed in BlockPolicy.kt). */
  list: 900,
  category: 1000,
  trusted: 1500,
  userAllApps: 2000,
  userOneApp: 3000,
} as const;

/**
 * More labels, and an exact match, beat a broader pattern. "*" is broadest.
 * For an address or network, a longer prefix is more specific.
 */
export function specificity(pattern: string, subdomains: boolean): number {
  if (pattern === '*') {
    return 0;
  }
  const network = parseNetwork(pattern);
  if (network) {
    return 1 + network.prefix;
  }
  return pattern.split('.').length * 10 + (subdomains ? 0 : 5);
}

/** The rules the native blocker applies, from the user's settings. */
export function compileConfig(
  settings: BlockSettings,
  trustedSites: Iterable<string> = [],
): NativeConfig {
  const rules: NativeRule[] = [];

  for (const id of settings.categories) {
    const category = CATEGORIES.find(c => c.id === id);
    for (const entry of category?.entries() ?? []) {
      rules.push({
        pattern: entry.pattern,
        subdomains: true,
        allow: false,
        uid: null,
        except: entry.except ?? [],
        // A long-name rule is about no domain in particular: least specific.
        priority:
          PRIORITY.category +
          (entry.longName ? 0 : specificity(entry.pattern, true)),
        reason: category!.title + (entry.name ? ` · ${entry.name}` : ''),
        ...(entry.longName
          ? { longName: true, exceptDomains: entry.exceptDomains ?? [] }
          : {}),
      });
    }
  }

  for (const site of trustedSites) {
    rules.push({
      pattern: site,
      subdomains: true,
      allow: true,
      uid: null,
      except: [],
      priority: PRIORITY.trusted + specificity(site, true),
      reason: 'Trusted site',
    });
  }

  for (const rule of settings.rules) {
    if (!rule.enabled) {
      continue;
    }
    const base = rule.uid === null ? PRIORITY.userAllApps : PRIORITY.userOneApp;
    const who = rule.uid === null ? '' : ` for ${rule.appLabel ?? 'this app'}`;
    rules.push({
      pattern: rule.pattern,
      subdomains: rule.subdomains,
      allow: rule.action === 'allow',
      uid: rule.uid,
      except: [],
      priority: base + specificity(rule.pattern, rule.subdomains),
      reason:
        rule.pattern === '*'
          ? `Your rule: everything${who}`
          : `Your rule: ${rule.action === 'allow' ? 'allow' : 'block'} ${
              rule.subdomains || parseNetwork(rule.pattern) ? '' : 'only '
            }${rule.pattern}${who}`,
      ruleId: rule.id,
    });
  }

  return {
    enabled: settings.enabled,
    pausedUntil: settings.pausedUntil,
    response: settings.response,
    uncloak: settings.uncloak,
    rules,
    lists: settings.lists
      .filter(list => list.enabled && (list.count ?? 0) > 0)
      .map(list => ({ id: list.id, name: list.name })),
  };
}
