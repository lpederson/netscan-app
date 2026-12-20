/**
 * @format
 */

import { Linking } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import { createAsyncStorage } from '@react-native-async-storage/async-storage';

import { STORAGE_NAME } from '../src/storage/launchState';
import {
  appInfo,
  connection,
  hasText,
  lookup,
  native,
  pressLabel,
  pressText,
  renderApp,
  texts,
  toggle,
  type Renderer,
} from './support/render';

beforeEach(async () => {
  jest.useFakeTimers();
  await createAsyncStorage(STORAGE_NAME).clear();
  await createAsyncStorage(STORAGE_NAME).setItem('hasLaunchedBefore', 'true');
  native.__reset();
  jest.clearAllMocks();
  native.__state.running = true;
  native.__state.apps = {
    10100: appInfo(10100, 'Flashlight', { installer: null }),
    10200: appInfo(10200, 'News'),
  };
  const now = Date.now();
  native.__state.events = [
    lookup(10200, 'www.news.example', { time: now - 5000 }),
    lookup(10200, 't.appsflyer.com', {
      time: now - 4000,
      blocked: 'Ads & tracking',
    }),
    lookup(10100, 't.appsflyer.com', {
      time: now - 2000,
      blocked: 'Ads & tracking',
    }),
  ];
  native.__state.connections = [
    connection(10100, '203.0.113.9', {
      time: now - 3000,
      port: 4444,
      blocked: 'Address 203.0.113.9',
    }),
    connection(10200, '93.184.216.34', { sni: 'www.news.example' }),
  ];
});

afterEach(() => {
  jest.useRealTimers();
});

async function unmount(app: Renderer) {
  await ReactTestRenderer.act(async () => app.unmount());
}

test('lists blocked lookups and connections, newest first', async () => {
  const app = await renderApp();
  await pressText(app, 'Blocked requests ›');
  expect(hasText(app, '3 blocked')).toBe(true);
  expect(hasText(app, /^2 lookups · 1 connection/)).toBe(true);
  // Most blocked: the tracker, tried by both apps.
  expect(hasText(app, '2× · 2 apps')).toBe(true);

  const all = texts(app);
  const rows = all.filter(t =>
    ['t.appsflyer.com', '203.0.113.9', 'www.news.example'].includes(t),
  );
  // After the "most blocked" list: tracker (newest), the address, tracker.
  expect(rows.slice(-3)).toEqual([
    't.appsflyer.com',
    '203.0.113.9',
    't.appsflyer.com',
  ]);
  expect(hasText(app, 'www.news.example')).toBe(false);
  expect(hasText(app, /Address 203\.0\.113\.9/)).toBe(true);

  await pressText(app, 'Connections');
  expect(texts(app).filter(t => t === 't.appsflyer.com')).toHaveLength(1);
  await pressText(app, '203.0.113.9');
  expect(hasText(app, /203\.0\.113\.9/)).toBe(true);
  await unmount(app);
});

test('says when nothing new is blocked', async () => {
  native.__state.events = [];
  native.__state.connections = [];
  const app = await renderApp();
  await pressLabel(app, 'Blocking');
  await pressLabel(app, 'All blocked requests');
  expect(hasText(app, 'Nothing blocked yet')).toBe(true);
  expect(hasText(app, /it shows here/)).toBe(true);
  await pressLabel(app, 'Back');
  await toggle(app, 'Block requests', false);
  await pressLabel(app, 'All blocked requests');
  expect(hasText(app, 'Blocking is off, so nothing new is blocked.')).toBe(
    true,
  );
  await unmount(app);
});

test('the notification’s Show blocked button opens the list', async () => {
  jest
    .spyOn(Linking, 'getInitialURL')
    .mockResolvedValueOnce('netscan://blocked');
  const app = await renderApp();
  expect(hasText(app, '3 blocked')).toBe(true);
  await pressLabel(app, 'Back');
  expect(hasText(app, 'Service active')).toBe(true);
  await unmount(app);
});

test('repeats of one blocked request show as one row with a count', async () => {
  const now = Date.now();
  const tracker = (time: number, type: string) =>
    lookup(10200, 'app-measurement.com', {
      time,
      type,
      blocked: 'Ads & tracking',
    });
  native.__state.events = [
    // Ten minutes earlier: a separate visit.
    tracker(now - 600_000, 'A'),
    tracker(now - 3000, 'A'),
    tracker(now - 2500, 'AAAA'),
    // Another server in between doesn't split the run.
    lookup(10200, 'cdn.tracker.example', {
      time: now - 2200,
      blocked: 'Ads & tracking',
    }),
    tracker(now - 2000, 'HTTPS'),
    tracker(now - 1000, 'A'),
  ];
  native.__state.connections = [];
  const app = await renderApp();
  await pressText(app, 'Blocked requests ›');
  expect(hasText(app, '6 blocked')).toBe(true);
  expect(texts(app).filter(t => t === 'app-measurement.com')).toHaveLength(
    // Once under "Blocked most", then the two rows.
    3,
  );
  expect(hasText(app, '×4')).toBe(true);
  expect(hasText(app, /· News · A, HTTPS, AAAA · Ads & tracking$/)).toBe(true);
  expect(hasText(app, /· News · A · Ads & tracking$/)).toBe(true);
  await unmount(app);
});

test('the dashboard sums past what the history keeps', async () => {
  native.__state.totals = {
    lookups: 123_456,
    lookupsBlocked: 4_000,
    connections: 54_321,
    connectionsBlocked: 321,
    bytesOut: 5 * 1024 * 1024,
    bytesIn: 3 * 1024 * 1024 * 1024,
    apps: 42,
    since: new Date(2026, 11, 1, 12).getTime(),
  };
  const app = await renderApp();
  expect(hasText(app, (123_456).toLocaleString())).toBe(true);
  expect(hasText(app, (54_321).toLocaleString())).toBe(true);
  expect(hasText(app, '42')).toBe(true);
  expect(hasText(app, `${(4_321).toLocaleString()} blocked`)).toBe(true);
  expect(hasText(app, /^Totals since 1 Dec\. Details are kept/)).toBe(true);
  expect(hasText(app, /3\.0 GB/)).toBe(true);
  await unmount(app);
});

test('with nothing trimmed, the dashboard has no totals note', async () => {
  native.__state.totals = {
    lookups: 3,
    lookupsBlocked: 2,
    connections: 2,
    connectionsBlocked: 1,
    bytesOut: 0,
    bytesIn: 0,
    apps: 2,
    since: Date.now(),
  };
  const app = await renderApp();
  expect(hasText(app, '3 blocked')).toBe(true);
  expect(hasText(app, /^Totals since/)).toBe(false);
  await unmount(app);
});

test('a name blocked on connection (no new lookup) shows as blocked', async () => {
  const now = Date.now();
  // Looked up before the rule; then the app connected with the cached address.
  native.__state.events = [
    lookup(10200, 'www.news.example', { time: now - 60_000 }),
  ];
  native.__state.connections = [
    connection(10200, '93.184.216.34', {
      time: now - 1000,
      sni: 'www.news.example',
      lookup: 'www.news.example',
      bytesOut: 0,
      bytesIn: 0,
      blocked: 'Your rule: block news.example',
    }),
  ];
  const app = await renderApp();
  await pressLabel(app, 'Apps seen: 1');
  await pressText(app, 'News');
  const row = app.root.findAll(
    n =>
      n.props.accessibilityLabel === 'www.news.example' &&
      typeof n.props.onPress === 'function',
  )[0];
  const inRow = row
    .findAll(n => typeof n.props.children === 'string')
    .map(n => n.props.children);
  expect(inRow).toContain('BLOCKED');
  expect(hasText(app, /1 connection blocked/)).toBe(true);
  await unmount(app);
});
