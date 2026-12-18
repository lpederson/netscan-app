import type { UserRule } from './types';

/** "Block ads.example.com and its subdomains", for lists of rules. */
export function describeRule(rule: UserRule): { title: string; scope: string } {
  const what =
    rule.pattern === '*'
      ? 'Every lookup'
      : rule.subdomains
      ? `${rule.pattern} + subdomains`
      : rule.pattern;
  return {
    title: what,
    scope: rule.uid === null ? 'All apps' : rule.appLabel ?? `App ${rule.uid}`,
  };
}
