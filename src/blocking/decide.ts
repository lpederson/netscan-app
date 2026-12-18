import { normalize } from '../analysis/domains';
import type { Decision, NativeConfig, NativeRule } from './types';

/**
 * The same decision as BlockPolicy.kt, for explaining on screen why a
 * lookup is (or would be) blocked. Blocklists live only on the native side,
 * so they aren't considered here. Null: no rule applies.
 */
export function decide(
  config: NativeConfig,
  domain: string,
  uid: number,
  packages: string[],
  now = Date.now(),
): Decision | null {
  if (!isActive(config, now)) {
    return null;
  }
  const name = normalize(domain);
  let best: NativeRule | null = null;
  for (const rule of config.rules) {
    if (!matches(rule, name, uid, packages)) {
      continue;
    }
    if (
      !best ||
      rule.priority > best.priority ||
      (rule.priority === best.priority && rule.allow && !best.allow)
    ) {
      best = rule;
    }
  }
  return best
    ? { block: !best.allow, reason: best.reason, ruleId: best.ruleId }
    : null;
}

export function isActive(config: NativeConfig, now = Date.now()): boolean {
  return config.enabled && now >= config.pausedUntil;
}

function matches(
  rule: NativeRule,
  name: string,
  uid: number,
  packages: string[],
): boolean {
  if (rule.uid !== null && rule.uid !== uid) {
    return false;
  }
  if (
    rule.except.length > 0 &&
    packages.some(pkg => rule.except.some(prefix => pkg.startsWith(prefix)))
  ) {
    return false;
  }
  return (
    rule.pattern === '*' ||
    name === rule.pattern ||
    (rule.subdomains && name.endsWith(`.${rule.pattern}`))
  );
}
