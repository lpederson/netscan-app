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

it('makes distinct rule ids', () => {
  const ids = new Set(Array.from({ length: 50 }, () => newRuleId(42)));
  expect(ids.size).toBe(50);
});
