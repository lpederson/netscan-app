import {
  looksGenerated,
  lookupSuffix,
  normalize,
  registrableDomain,
  shannonEntropy,
  siteLabel,
  topLevelDomain,
} from '../../src/analysis/domains';

describe('registrableDomain', () => {
  it.each([
    ['www.example.com', 'example.com'],
    ['a.b.c.example.co.uk', 'example.co.uk'],
    ['example.com', 'example.com'],
    ['localhost', 'localhost'],
    ['API.Example.COM.', 'example.com'],
    ['x.y.com.au', 'y.com.au'],
  ])('%s → %s', (domain, site) => {
    expect(registrableDomain(domain)).toBe(site);
  });
});

it('normalizes case, spaces and the trailing dot', () => {
  expect(normalize(' Foo.Bar. ')).toBe('foo.bar');
});

it('gives the site label and top-level domain', () => {
  expect(siteLabel('cdn.example.co.uk')).toBe('example');
  expect(topLevelDomain('a.b.top')).toBe('top');
});

describe('lookupSuffix', () => {
  const table = { 'example.com': 1, 'ads.other.net': 2 };
  it('matches the domain and its subdomains', () => {
    expect(lookupSuffix('example.com', table)).toEqual({
      suffix: 'example.com',
      value: 1,
    });
    expect(lookupSuffix('x.y.example.com', table)?.value).toBe(1);
    expect(lookupSuffix('x.ads.other.net', table)?.value).toBe(2);
  });
  it('does not match lookalikes or parents', () => {
    expect(lookupSuffix('notexample.com', table)).toBeNull();
    expect(lookupSuffix('other.net', table)).toBeNull();
    expect(lookupSuffix('toString', table)).toBeNull();
  });
});

it('measures entropy', () => {
  expect(shannonEntropy('')).toBe(0);
  expect(shannonEntropy('aaaa')).toBe(0);
  expect(shannonEntropy('abcd')).toBe(2);
});

describe('looksGenerated', () => {
  it.each(['xjwqkzrtpvbn', 'q8x7z9k2m4p1', 'kxmzqvbtwrplhd'])(
    'flags %s',
    label => expect(looksGenerated(label)).toBe(true),
  );
  it.each([
    'google',
    'googleapis',
    'facebook',
    'cloudflare',
    'wikipedia',
    'instagram',
    'microsoftonline',
    'stackoverflow',
    'washingtonpost',
    'spotify',
    'spotifycdn',
    'msftconnecttest',
    'googletagmanager',
    'scorecardresearch',
    'samsungcloudsolution',
    'githubusercontent',
  ])('does not flag %s', label => expect(looksGenerated(label)).toBe(false));
});
