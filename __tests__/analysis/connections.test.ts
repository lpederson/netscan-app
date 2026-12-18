import { LARGE_UPLOAD_BYTES } from '../../src/analysis/connections';
import { buildReport } from '../../src/analysis/report';
import { formatBytes, formatTraffic } from '../../src/format';
import { appInfo, connection, lookup } from '../support/render';

const apps = new Map([
  [10100, appInfo(10100, 'Flashlight')],
  [10200, appInfo(10200, 'News')],
]);
const rules = (findings: { rule: string }[]) => findings.map(f => f.rule);

it('groups connections by app and address, naming each address', () => {
  const report = buildReport([], apps, new Set(), [
    connection(10200, '93.184.216.34', { ptr: 'edge.example.net' }),
    connection(10200, '93.184.216.34', {
      sni: 'www.news.example',
      lookup: 'news.example',
      end: null,
    }),
    connection(10100, '93.184.216.34', { lookup: 'cdn.example', port: 80 }),
  ]);
  const news = report.apps.find(a => a.uid === 10200)!;
  expect(news.connections).toBe(2);
  expect(news.bytesIn).toBe(40_000);
  const address = news.addresses[0];
  expect(address.name).toBe('www.news.example');
  expect(address.names.map(n => n.source)).toEqual(['sni', 'lookup', 'ptr']);
  expect(address.open).toBe(1);
  // Across apps: one address, both apps.
  expect(report.addresses).toHaveLength(1);
  expect(report.addresses[0].uids.sort()).toEqual([10100, 10200]);
  expect(report.totalConnections).toBe(3);
  expect(report.bytesOut).toBe(3000);
});

it('lists an app seen only by its connections', () => {
  const report = buildReport([], apps, new Set(), [
    connection(10100, '203.0.113.9', { port: 4444 }),
  ]);
  const app = report.apps[0];
  expect(app.label).toBe('Flashlight');
  expect(app.domains).toEqual([]);
  const findings = app.addresses[0].findings;
  // Straight to an address on an odd port: worth a look.
  expect(rules(findings)).toEqual(['direct-ip', 'unusual-port']);
  expect(findings[0].severity).toBe('medium');
  expect(app.severity).toBe('medium');
  expect(app.flaggedAddresses).toBe(1);
  expect(report.flaggedAddresses).toBe(1);
});

it('judges names the app sent but never looked up', () => {
  const report = buildReport(
    [lookup(10200, 'www.news.example')],
    apps,
    new Set(),
    [
      // Looked up: its findings are on the domain, not repeated.
      connection(10200, '1.1.1.1', { sni: 'www.news.example' }),
      // Not looked up (hidden lookups): judged here.
      connection(10200, '2.2.2.2', { sni: 'abcd.ngrok-free.app' }),
    ],
  );
  const news = report.apps[0];
  const hidden = news.addresses.find(a => a.ip === '2.2.2.2')!;
  expect(rules(hidden.findings)).toContain('tunnel');
  expect(hidden.severity).toBe('high');
  expect(news.addresses[0].ip).toBe('2.2.2.2'); // most severe first
  expect(news.severity).toBe('high');
});

it('flags plain HTTP, own DNS, big uploads and LAN scans', () => {
  const lan = Array.from({ length: 10 }, (_, i) =>
    connection(10100, `192.168.1.${i + 2}`, { port: 8009 }),
  );
  const report = buildReport(
    [lookup(10100, 'x.example', { server: '8.8.8.8' })],
    apps,
    new Set(),
    [
      ...lan,
      connection(10100, '5.5.5.5', { port: 80, lookup: 'plain.example' }),
      connection(10100, '9.9.9.9', { port: 853 }),
      connection(10100, '6.6.6.6', {
        lookup: 'upload.example',
        bytesOut: LARGE_UPLOAD_BYTES,
        bytesIn: 10,
      }),
    ],
  );
  const app = report.apps[0];
  expect(rules(app.findings)).toEqual(['large-upload', 'lan-scan', 'own-dns']);
  const byIp = (ip: string) => app.addresses.find(a => a.ip === ip)!;
  expect(rules(byIp('5.5.5.5').findings)).toEqual(['plain-http']);
  expect(rules(byIp('9.9.9.9').findings)).toContain('own-dns');
  // Local addresses and named ones on usual ports raise nothing.
  expect(byIp('192.168.1.2').findings).toEqual([]);
  expect(byIp('6.6.6.6').findings).toEqual([]);
});

it('keeps findings of trusted sites out of the count', () => {
  const report = buildReport([], apps, new Set(['ngrok-free.app']), [
    connection(10200, '2.2.2.2', { sni: 'abcd.ngrok-free.app' }),
  ]);
  expect(report.apps[0].addresses[0].trusted).toBe(true);
  expect(report.apps[0].severity).toBeNull();
  expect(report.flaggedAddresses).toBe(0);
});

it('counts blocked connections', () => {
  const report = buildReport(
    [lookup(10200, 'a.example', { blocked: 'x' })],
    apps,
    new Set(),
    [connection(10200, '2.2.2.2', { blocked: 'Your rule', bytesIn: 0 })],
  );
  expect(report.totalBlocked).toBe(2);
  expect(report.apps[0].blocked).toBe(2);
  expect(report.addresses[0].blockedReason).toBe('Your rule');
});

it('formats amounts of data', () => {
  expect(formatBytes(512)).toBe('512 B');
  expect(formatBytes(1536)).toBe('1.5 KB');
  expect(formatBytes(50 * 1024 * 1024)).toBe('50 MB');
  expect(formatBytes(3 * 1024 ** 4)).toBe('3.0 TB');
  expect(formatTraffic(0, 2048)).toBe('↑ 0 B ↓ 2.0 KB');
});

it('does not call a failed attempt a direct connection', () => {
  const report = buildReport([], apps, new Set(), [
    connection(10200, '2600:9000::1', {
      bytesIn: 0,
      bytesOut: 0,
      error: 'Could not connect: No route to host',
    }),
  ]);
  expect(report.apps[0].addresses[0].findings).toEqual([]);
});

it('records pings without calling them direct connections', () => {
  const report = buildReport([], apps, new Set(), [
    connection(-1, '8.8.8.8', { protocol: 'icmp', port: 0, bytesOut: 56 }),
    connection(-1, '8.8.8.8', { port: 443, lookup: 'dns.google' }),
  ]);
  const address = report.addresses[0];
  expect(address.ports).toEqual([443]);
  expect(address.findings).toEqual([]);
  const {
    connectionService,
    serviceText,
  } = require('../../src/analysis/connections');
  expect(serviceText(address.protocols, address.ports)).toBe('TCP 443 · Ping');
  expect(serviceText(['icmp'], [])).toBe('Ping');
  expect(serviceText(['tcp', 'udp'], [443, 80, 8080, 5228])).toBe(
    'TCP/UDP 443, 80 +2',
  );
  expect(connectionService({ protocol: 'icmp', port: 0 })).toBe('Ping');
  expect(connectionService({ protocol: 'udp', port: 53 })).toBe('UDP 53');
});
