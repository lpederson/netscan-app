import { buildReport, isSideloaded } from '../../src/analysis/report';
import type { AppInfo, LookupEvent } from '../../src/native/netscan';

let nextId = 1;
function event(uid: number, domain: string, more: Partial<LookupEvent> = {}) {
  return {
    id: nextId++,
    time: 1000 + nextId,
    uid,
    domain,
    type: 'A',
    rcode: 0,
    addresses: ['1.2.3.4'],
    cnames: [],
    ...more,
  };
}

const app = (uid: number, more: Partial<AppInfo> = {}): AppInfo => ({
  uid,
  label: `App ${uid}`,
  packages: [`com.example.app${uid}`],
  system: false,
  installer: 'com.android.vending',
  ...more,
});

const apps = (...list: AppInfo[]) => new Map(list.map(a => [a.uid, a]));

it('groups lookups by app and domain', () => {
  const report = buildReport(
    [
      event(10, 'api.example.com'),
      event(10, 'API.example.com', { addresses: ['5.6.7.8'] }),
      event(10, 'cdn.example.com'),
      event(11, 'api.example.com'),
    ],
    apps(app(10), app(11)),
  );
  expect(report.totalLookups).toBe(4);
  expect(report.apps).toHaveLength(2);
  const first = report.apps.find(a => a.uid === 10)!;
  expect(first.lookups).toBe(3);
  expect(first.domains[0]).toMatchObject({
    domain: 'api.example.com',
    site: 'example.com',
    lookups: 2,
    addresses: ['1.2.3.4', '5.6.7.8'],
    severity: null,
  });
  expect(report.flaggedApps).toBe(0);
});

it('ranks apps by severity, and domains within an app', () => {
  const report = buildReport(
    [
      event(10, 'www.example.com'),
      event(10, 'www.example.com'),
      event(11, 'app-measurement.com'),
      event(12, 'api.mspy.com'),
      event(12, 'www.example.com'),
      event(12, 'www.example.com'),
    ],
    apps(app(10), app(11), app(12)),
  );
  expect(report.apps.map(a => a.uid)).toEqual([12, 11, 10]);
  expect(report.apps[0].domains[0].domain).toBe('api.mspy.com');
  expect(report.apps[0].severity).toBe('high');
  expect(report.flaggedApps).toBe(2);
  expect(report.flaggedDomains).toBe(2);
});

it('leaves trusted sites out of the verdict', () => {
  const report = buildReport(
    [event(10, 'api.mspy.com')],
    apps(app(10)),
    new Set(['mspy.com']),
  );
  const only = report.apps[0];
  expect(only.domains[0].trusted).toBe(true);
  expect(only.domains[0].findings).not.toHaveLength(0);
  expect(only.severity).toBeNull();
  expect(report.flaggedDomains).toBe(0);
});

it('flags apps looking up many domains that do not exist', () => {
  const events = Array.from({ length: 12 }, (_, i) =>
    event(10, `host${i}.example.com`, { rcode: 3, addresses: [] }),
  );
  const report = buildReport(events, apps(app(10)));
  expect(report.apps[0].findings.map(f => f.rule)).toEqual([
    'many-missing-domains',
  ]);
  expect(report.apps[0].severity).toBe('high');
  expect(report.apps[0].domains[0].missing).toBe(1);

  // A few failures among many successes are normal.
  const mixed = [
    ...events,
    ...Array.from({ length: 20 }, (_, i) => event(10, `ok${i}.example.com`)),
  ];
  expect(buildReport(mixed, apps(app(10))).apps[0].findings).toEqual([]);
});

describe('sideloaded apps', () => {
  it('are noted, and escalated when they also look suspicious', () => {
    const sideloaded = app(10, { installer: null });
    const quiet = buildReport([event(10, 'www.example.com')], apps(sideloaded));
    expect(quiet.apps[0].findings[0]).toMatchObject({
      rule: 'sideloaded',
      severity: 'low',
    });
    expect(quiet.apps[0].severity).toBeNull();

    const loud = buildReport([event(10, 'x.duckdns.org')], apps(sideloaded));
    expect(loud.apps[0].findings[0]).toMatchObject({
      rule: 'sideloaded',
      severity: 'high',
    });
    expect(loud.apps[0].severity).toBe('high');
  });

  it('exclude store and system apps', () => {
    expect(isSideloaded(app(1))).toBe(false);
    expect(isSideloaded(app(1, { installer: null, system: true }))).toBe(false);
    expect(isSideloaded(app(1, { installer: 'com.whatever' }))).toBe(true);
    expect(isSideloaded(null)).toBe(false);
  });
});

it('names apps it knows nothing about', () => {
  const report = buildReport(
    [event(-1, 'www.example.com'), event(10123, 'www.example.com')],
    new Map(),
  );
  const labels = report.apps.map(a => a.label).sort();
  expect(labels).toEqual(['App 10123', 'Unknown app']);
  const unknown = report.apps.find(a => a.uid === -1)!;
  expect(unknown.findings.map(f => f.rule)).toEqual(['unknown-app']);
});

it('counts blocked lookups apart from missing domains', () => {
  const events = Array.from({ length: 12 }, (_, i) =>
    event(10, `t${i}.tracker.example`, {
      rcode: 3,
      addresses: [],
      blocked: 'Your rule: block tracker.example',
    }),
  );
  const report = buildReport(events, apps(app(10)));
  const only = report.apps[0];
  // Blocking answers "no such domain", but that is not the app's doing.
  expect(only.findings).toEqual([]);
  expect(only.domains[0]).toMatchObject({
    missing: 0,
    blocked: 1,
    lastBlocked: true,
    blockedReason: 'Your rule: block tracker.example',
  });
  expect(only.blocked).toBe(12);
  expect(report.totalBlocked).toBe(12);
});
