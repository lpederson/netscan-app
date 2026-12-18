import {
  newRuleId,
  parsePattern,
  rulePatternFor,
} from '../../src/blocking/patterns';

it.each([
  ['example.com', { pattern: 'example.com', wildcard: false }],
  ['  Ads.Example.COM. ', { pattern: 'ads.example.com', wildcard: false }],
  ['*.example.com', { pattern: 'example.com', wildcard: true }],
  ['https://t.example.com/path?q=1', { pattern: 't.example.com', wildcard: false }],
  ['http://example.com:8080', { pattern: 'example.com', wildcard: false }],
  ['*', { pattern: '*', wildcard: true }],
  ['localhost', { pattern: 'localhost', wildcard: false }],
  ['203.0.113.7', { pattern: '203.0.113.7', wildcard: false, address: true }],
  ['10.1.2.3/8', { pattern: '10.0.0.0/8', wildcard: false, address: true }],
  ['[2001:DB8::1]', { pattern: '2001:db8::1', wildcard: false, address: true }],
])('reads %s', (input, expected) => {
  expect(parsePattern(input)).toEqual(expected);
}); // prettier-ignore

it.each(['', 'not a domain', 'a..b', '-bad.com', 'x'.repeat(260)])(
  'rejects %p',
  input => expect(parsePattern(input)).toBeNull(),
);

it('targets the known service, never a shared site', () => {
  expect(rulePatternFor('adservice.google.com')).toBe('adservice.google.com');
  expect(rulePatternFor('pagead.adservice.google.com')).toBe(
    'adservice.google.com',
  );
  expect(rulePatternFor('t.appsflyer.com')).toBe('appsflyer.com');
  expect(rulePatternFor('abcd.ngrok-free.app')).toBe('ngrok-free.app');
  expect(rulePatternFor('API.Example.com')).toBe('api.example.com');
});

it('describes address and network rules', () => {
  const { describeRule } = require('../../src/blocking/describe');
  const rule = (pattern: string) => ({ pattern, subdomains: false, uid: null });
  expect(describeRule(rule('1.2.3.4')).title).toBe('Address 1.2.3.4');
  expect(describeRule(rule('10.0.0.0/8')).title).toBe('Network 10.0.0.0/8');
  expect(describeRule(rule('*')).title).toBe('Everything');
});

it('makes distinct rule ids', () => {
  const ids = new Set(Array.from({ length: 50 }, () => newRuleId(42)));
  expect(ids.size).toBe(50);
});
