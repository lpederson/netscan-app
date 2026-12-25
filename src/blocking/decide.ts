import { networkContains, parseIp, parseNetwork } from '../analysis/addresses';
import { normalize } from '../analysis/domains';
import { isLongName } from '../analysis/rules';
import type { Decision, NativeConfig, NativeRule } from './types';

/**
 * The same decisions as BlockPolicy.kt, for explaining on screen why a
 * lookup or connection is (or would be) blocked. Blocklists live only on the
 * native side, so they aren't considered here. Null: no rule applies.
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
  return pick(
    config.rules,
    uid,
    packages,
    rule => rule.pattern === '*' || nameMatches(rule, name),
  );
}

/**
 * For a connection to `ip`: rules for the address or its network, rules for
 * everything ("*"), and rules for its names. `sureNames` (the name the app
 * sent in the connection) count fully; `hintNames` (names whose lookups gave
 * the address, which other sites may share) can only allow.
 */
export function decideConnection(
  config: NativeConfig,
  ip: string,
  sureNames: string[],
  hintNames: string[],
  uid: number,
  packages: string[],
  now = Date.now(),
): Decision | null {
  if (!isActive(config, now)) {
    return null;
  }
  const address = parseIp(ip);
  const sure = sureNames.map(normalize);
  const hints = hintNames.map(normalize);
  return pick(config.rules, uid, packages, rule => {
    if (rule.pattern === '*') {
      return true;
    }
    const network = parseNetwork(rule.pattern);
    if (network) {
      return !!address && networkContains(network, address);
    }
    return (
      sure.some(n => nameMatches(rule, n)) ||
      (rule.allow && hints.some(n => nameMatches(rule, n)))
    );
  });
}

export function isActive(config: NativeConfig, now = Date.now()): boolean {
  return config.enabled && now >= config.pausedUntil;
}

/** The highest-priority rule that applies; on a tie, allowing wins. */
function pick(
  rules: NativeRule[],
  uid: number,
  packages: string[],
  hits: (rule: NativeRule) => boolean,
): Decision | null {
  let best: NativeRule | null = null;
  for (const rule of rules) {
    if (!appliesTo(rule, uid, packages) || !hits(rule)) {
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

function appliesTo(rule: NativeRule, uid: number, packages: string[]) {
  if (rule.uid !== null && rule.uid !== uid) {
    return false;
  }
  return (
    rule.except.length === 0 ||
    !packages.some(pkg => rule.except.some(prefix => pkg.startsWith(prefix)))
  );
}

/** A domain rule for `name` (an address rule never matches a name). */
function nameMatches(rule: NativeRule, name: string): boolean {
  if (rule.longName) {
    return (
      isLongName(name) &&
      !(rule.exceptDomains ?? []).some(
        d => name === d || name.endsWith(`.${d}`),
      )
    );
  }
  return (
    rule.pattern !== '*' &&
    parseNetwork(rule.pattern) === null &&
    (name === rule.pattern ||
      (rule.subdomains && name.endsWith(`.${rule.pattern}`)))
  );
}
