import {
  CATEGORIES,
  matchingPreset,
  PRESETS,
} from '../../src/blocking/categories';
import {
  compileConfig,
  PRIORITY,
  specificity,
} from '../../src/blocking/compile';
import { decide, decideConnection, isActive } from '../../src/blocking/decide';
import type { BlockSettings, NativeConfig } from '../../src/blocking/types';
import { defaultBlockSettings } from '../../src/storage/blockSettings';

const fixture = require('../../shared/block-policy-cases.json') as {
  config: NativeConfig;
  cases: {
    domain: string;
    uid: number;
    packages: string[];
    expect: { block: boolean; reason: string } | null;
  }[];
  connections: {
    ip: string;
    sure: string[];
    hints: string[];
    uid: number;
    packages: string[];
    expect: { block: boolean; reason: string } | null;
  }[];
};

describe('shared cases (also run by BlockPolicyTest.kt)', () => {
  it.each(fixture.cases.map(c => [`${c.domain} by ${c.uid}`, c] as const))(
    '%s',
    (_name, c) => {
      const result = decide(fixture.config, c.domain, c.uid, c.packages);
      expect(result && { block: result.block, reason: result.reason }).toEqual(
        c.expect,
      );
    },
  );
});

describe('shared connection cases (also run by BlockPolicyTest.kt)', () => {
  it.each(
    fixture.connections.map(
      c => [`${c.ip} ${c.sure} ${c.hints} by ${c.uid}`, c] as const,
    ),
  )('%s', (_name, c) => {
    const result = decideConnection(
      fixture.config,
      c.ip,
      c.sure,
      c.hints,
      c.uid,
      c.packages,
    );
    expect(result && { block: result.block, reason: result.reason }).toEqual(
      c.expect,
    );
  });

  it('never matches an address rule to a lookup', () => {
    expect(decide(fixture.config, '203.0.113.5', 10200, [])).toBeNull();
  });

  it('does nothing while off', () => {
    const off = { ...fixture.config, enabled: false };
    expect(decideConnection(off, '203.0.113.5', [], [], 1, [])).toBeNull();
  });
});

it('does nothing while off or paused', () => {
  const now = 1_000_000;
  const off = { ...fixture.config, enabled: false };
  expect(decide(off, 'example.org', 1, [], now)).toBeNull();
  const paused = { ...fixture.config, pausedUntil: now + 1 };
  expect(isActive(paused, now)).toBe(false);
  expect(decide(paused, 'example.org', 1, [], now)).toBeNull();
  expect(decide(paused, 'example.org', 1, [], now + 1)?.block).toBe(true);
});

const settings = (more: Partial<BlockSettings> = {}): BlockSettings => ({
  ...defaultBlockSettings(),
  ...more,
});

describe('compileConfig', () => {
  it('turns categories into rules that spare their owners', () => {
    const config = compileConfig(settings({ categories: ['tracker'] }));
    const ga = config.rules.find(r => r.pattern === 'google-analytics.com')!;
    expect(ga).toMatchObject({
      allow: false,
      uid: null,
      reason: 'Trackers and ads · Google Analytics',
    });
    expect(ga.except).toContain('com.google.');
    expect(
      decide(config, 'ssl.google-analytics.com', 5, ['com.x'])?.block,
    ).toBe(true);
    expect(
      decide(config, 'ssl.google-analytics.com', 5, ['com.google.android.gm']),
    ).toBeNull();
  });

  it('covers every category with at least one rule', () => {
    const all = compileConfig(
      settings({ categories: CATEGORIES.map(c => c.id) }),
    );
    for (const category of CATEGORIES) {
      expect(all.rules.some(r => r.reason.startsWith(category.title))).toBe(
        true,
      );
    }
    expect(decide(all, 'abc.onion', 1, [])?.reason).toBe(
      'Tor gateways · .onion',
    );
    expect(
      decide(all, 'api.telegram.org', 1, ['org.telegram.messenger']),
    ).toBeNull();
    expect(
      decide(all, 'api.telegram.org', 1, ['com.evil.flashlight'])?.block,
    ).toBe(true);
  });

  it('lets trusted sites through category blocks, but not past your rules', () => {
    const config = compileConfig(
      settings({
        categories: ['dynamic-dns'],
        rules: [
          {
            id: 'r1',
            pattern: 'bad.duckdns.org',
            subdomains: true,
            action: 'block',
            uid: null,
            enabled: true,
            createdAt: 0,
          },
        ],
      }),
      ['duckdns.org'],
    );
    expect(decide(config, 'home.duckdns.org', 1, [])).toMatchObject({
      block: false,
      reason: 'Trusted site',
    });
    expect(decide(config, 'bad.duckdns.org', 1, [])).toMatchObject({
      block: true,
      ruleId: 'r1',
    });
  });

  it('ranks one-app rules over all-app rules, and skips disabled ones', () => {
    const config = compileConfig(
      settings({
        rules: [
          { id: 'a', pattern: 'x.com', subdomains: true, action: 'block', uid: null, enabled: true, createdAt: 0 },
          { id: 'b', pattern: 'x.com', subdomains: true, action: 'allow', uid: 7, appLabel: 'Seven', enabled: true, createdAt: 0 },
          { id: 'c', pattern: 'y.com', subdomains: true, action: 'block', uid: null, enabled: false, createdAt: 0 },
          { id: 'd', pattern: '*', subdomains: true, action: 'block', uid: 8, appLabel: 'Eight', enabled: true, createdAt: 0 },
        ],
      }),
    );
    expect(decide(config, 'x.com', 7, [])).toMatchObject({
      block: false,
      reason: 'Your rule: allow x.com for Seven',
    });
    expect(decide(config, 'x.com', 9, [])?.reason).toBe('Your rule: block x.com');
    expect(decide(config, 'y.com', 9, [])).toBeNull();
    expect(decide(config, 'z.org', 8, [])?.reason).toBe(
      'Your rule: everything for Eight',
    );
    expect(config.rules.find(r => r.ruleId === 'b')!.priority).toBe(
      PRIORITY.userOneApp + specificity('x.com', true),
    );
  }); // prettier-ignore

  it('describes exact-match rules', () => {
    const config = compileConfig(
      settings({
        rules: [
          { id: 'a', pattern: 'x.com', subdomains: false, action: 'block', uid: null, enabled: true, createdAt: 0 },
        ],
      }),
    );
    expect(decide(config, 'x.com', 1, [])?.reason).toBe('Your rule: block only x.com');
    expect(decide(config, 'a.x.com', 1, [])).toBeNull();
  }); // prettier-ignore

  it('only passes downloaded, enabled lists', () => {
    const config = compileConfig(
      settings({
        lists: [
          { id: 'a', name: 'A', url: 'https://a', enabled: true, count: 10 },
          { id: 'b', name: 'B', url: 'https://b', enabled: true },
          { id: 'c', name: 'C', url: 'https://c', enabled: false, count: 10 },
        ],
      }),
    );
    expect(config.lists).toEqual([{ id: 'a', name: 'A' }]);
  });

  it('ranks more specific patterns higher', () => {
    expect(specificity('*', true)).toBe(0);
    expect(specificity('a.b.com', true)).toBeGreaterThan(
      specificity('b.com', true),
    );
    expect(specificity('b.com', false)).toBeGreaterThan(
      specificity('b.com', true),
    );
  });
});

it('recognises presets', () => {
  for (const preset of PRESETS) {
    expect(matchingPreset(preset.categories, preset.uncloak)).toBe(preset.id);
  }
  expect(matchingPreset(['tracker'], false)).toBeNull();
});

it('the long-name category blocks what the long-name flag flags', () => {
  const config = compileConfig(settings({ categories: ['long-name'] }));
  const long = `${'x'.repeat(60)}.t.example.com`;
  expect(decide(config, long, 10200, [])).toEqual({
    block: true,
    reason: 'Unusually long names',
    ruleId: undefined,
  });
  expect(decide(config, 'www.example.com', 10200, [])).toBeNull();
  // Busy infrastructure with long generated names is spared, as by the flag.
  expect(
    decide(config, `${'x'.repeat(60)}.cloudfront.net`, 10200, []),
  ).toBeNull();
  // Connections: only by the name the app sent.
  expect(
    decideConnection(config, '198.51.100.1', [long], [], 10200, [])?.block,
  ).toBe(true);
  expect(
    decideConnection(config, '198.51.100.1', [], [long], 10200, []),
  ).toBeNull();
  // In the Security preset and up.
  for (const id of ['security', 'privacy', 'strict']) {
    expect(PRESETS.find(p => p.id === id)!.categories).toContain('long-name');
  }
});
