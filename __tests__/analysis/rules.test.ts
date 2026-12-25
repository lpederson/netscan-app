import {
  classifyDomain,
  classifyDomainCached,
  maxSeverity,
} from '../../src/analysis/rules';

const rules = (
  domain: string,
  packages: string[] = [],
  cnames: string[] = [],
) => classifyDomain(domain, packages, cnames).map(f => f.rule);

it('finds nothing in ordinary domains', () => {
  for (const domain of [
    'www.google.com',
    'api.spotify.com',
    'en.wikipedia.org',
    'd1a2b3c4d5e6f7.cloudfront.net',
    'rr3---sn-4g5edn7s.googlevideo.com',
  ]) {
    expect(classifyDomain(domain)).toEqual([]);
  }
});

it('ignores local and reverse lookups', () => {
  expect(rules('printer.local')).toEqual([]);
  expect(rules('router')).toEqual([]);
  expect(rules('localhost')).toEqual([]);
  expect(rules('1.0.168.192.in-addr.arpa')).toEqual([]);
});

it('flags trackers, except in their owners’ own apps', () => {
  expect(rules('app-measurement.com', ['com.example.game'])).toEqual([
    'tracker',
  ]);
  expect(rules('app-measurement.com', ['com.google.android.youtube'])).toEqual(
    [],
  );
  expect(rules('graph.facebook.com', ['com.instagram.android'])).toEqual([]);
  expect(rules('t.appsflyer.com')).toEqual(['tracker']);
});

it('flags a tracker hidden behind an alias', () => {
  const findings = classifyDomain(
    'metrics.shop.example',
    [],
    ['shop.example.sc.omtrdc.net'],
  );
  expect(findings.map(f => f.rule)).toEqual(['disguised-tracker']);
  expect(findings[0].severity).toBe('medium');
  // An alias within the same site is not disguise.
  expect(rules('x.doubleclick.net', [], ['y.doubleclick.net'])).toEqual([
    'tracker',
  ]);
  // Nor is an owner's alias to its own tracker.
  expect(
    rules('a.example.com', ['com.google.x'], ['ssl.google-analytics.com']),
  ).toEqual([]);
});

it.each([
  ['api.mspy.com', 'stalkerware', 'high'],
  ['sdk.cuebiq.com', 'location-broker', 'high'],
  ['grabify.link', 'ip-logger', 'high'],
  ['abc.onion.ws', 'tor', 'high'],
  ['abcd-12-34.ngrok-free.app', 'tunnel', 'high'],
  ['myhome.duckdns.org', 'dynamic-dns', 'medium'],
  ['pastebin.com', 'paste-site', 'medium'],
  ['api.ipify.org', 'ip-lookup', 'low'],
])('flags %s as %s', (domain, rule, severity) => {
  const findings = classifyDomain(domain);
  expect(findings.map(f => f.rule)).toContain(rule);
  expect(findings.find(f => f.rule === rule)?.severity).toBe(severity);
  expect(findings.every(f => f.title && f.detail)).toBe(true);
});

it('flags the Telegram bot API outside Telegram clients', () => {
  expect(rules('api.telegram.org', ['com.example.flashlight'])).toEqual([
    'telegram-bot',
  ]);
  expect(rules('api.telegram.org', ['com.instagram.android'])).toEqual([
    'telegram-bot',
  ]);
  expect(rules('api.telegram.org', ['org.telegram.messenger'])).toEqual([]);
});

it('flags .onion lookups', () => {
  expect(rules('abcdefghijklmnop.onion')).toContain('tor');
});

it('flags risky top-level domains', () => {
  expect(rules('free-prizes.top')).toEqual(['risky-tld']);
});

it('flags random-looking names, but not known or noisy ones', () => {
  expect(rules('xjwqkzrtpvbn.com')).toEqual(['generated-name']);
  expect(rules('xjwqkzrtpvbn.top')).toEqual(['risky-tld']);
  expect(rules('xjwqkzrtpvbn.cloudfront.net')).toEqual([]);
});

it('flags very long names', () => {
  const label = 'a'.repeat(30) + 'b'.repeat(30);
  expect(rules(`${label}.example.com`)).toContain('long-name');
  expect(rules(`${label}.s3.amazonaws.com`)).toEqual([]);
});

it('picks the most severe', () => {
  expect(maxSeverity([])).toBeNull();
  expect(maxSeverity(['low', null, 'high', 'medium'])).toBe('high');
});

it('remembers findings, with the same answers as classifyDomain', () => {
  for (const [domain, packages] of [
    ['abcd.ngrok-free.app', []],
    ['graph.facebook.com', ['com.facebook.katana']],
    ['graph.facebook.com', ['com.example.news']],
    [`${'x'.repeat(60)}.example.com`, []],
  ] as [string, string[]][]) {
    const first = classifyDomainCached(domain, packages);
    expect(first).toEqual(classifyDomain(domain, packages));
    // The second time, the same answer without judging again.
    expect(classifyDomainCached(domain, packages)).toBe(first);
  }
});
