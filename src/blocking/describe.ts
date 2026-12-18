import { isAddressPattern } from './patterns';
import type { UserRule } from './types';

/** "Block ads.example.com and its subdomains", for lists of rules. */
export function describeRule(rule: UserRule): { title: string; scope: string } {
  const what =
    rule.pattern === '*'
      ? 'Everything'
      : isAddressPattern(rule.pattern)
      ? rule.pattern.includes('/')
        ? `Network ${rule.pattern}`
        : `Address ${rule.pattern}`
      : rule.subdomains
      ? `${rule.pattern} + subdomains`
      : rule.pattern;
  return {
    title: what,
    scope: rule.uid === null ? 'All apps' : rule.appLabel ?? `App ${rule.uid}`,
  };
}
