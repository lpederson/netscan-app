/**
 * @format
 */

import ReactTestRenderer from 'react-test-renderer';
import { createAsyncStorage } from '@react-native-async-storage/async-storage';

import { STORAGE_NAME } from '../src/storage/launchState';
import {
  appInfo,
  changed,
  connection,
  hasText,
  lookup,
  native,
  openTile,
  poll,
  pressLabel,
  pressText,
  renderApp,
  switchValue,
  texts,
  toggle,
  typeInto,
  type Renderer,
} from './support/render';

const rulesFor = (pattern: string) =>
  native.__state.blockConfig.rules.filter((r: any) => r.pattern === pattern);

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
  native.__state.events = [lookup(10200, 'www.news.example')];
  native.__state.connections = [
    connection(10200, '93.184.216.34', {
      sni: 'www.news.example',
      lookup: 'www.news.example',
      bytesIn: 2 * 1024 * 1024,
    }),
    connection(10100, '203.0.113.9', {
      port: 4444,
      ptr: 'host9.example.net',
      end: null,
    }),
  ];
});

afterEach(() => {
  jest.useRealTimers();
});

async function unmount(app: Renderer) {
  await ReactTestRenderer.act(async () => app.unmount());
}

it('shows connections on the dashboard and lists addresses', async () => {
  const app = await renderApp();
  expect(
    hasText(app, /Every request from every app passes through NetScan/),
  ).toBe(true);
  expect(hasText(app, 'Requests ›')).toBe(true);
  expect(hasText(app, 'Flagged ›')).toBe(true);
  // Flashlight went straight to an address on an odd port.
  expect(hasText(app, 'Flashlight')).toBe(true);

  await pressText(app, 'Data ›');
  expect(hasText(app, /2 addresses · 2 requests/)).toBe(true);
  // The flagged one first, named by reverse DNS.
  const all = texts(app);
  expect(all.indexOf('host9.example.net')).toBeLessThan(
    all.indexOf('www.news.example'),
  );
  await pressText(app, 'Flagged');
  expect(hasText(app, 'www.news.example')).toBe(false);
  await pressText(app, 'Blocked');
  expect(hasText(app, 'None.')).toBe(true);
  await unmount(app);
});

it('picks up new and changed connections as they come', async () => {
  const app = await renderApp();
  await pressText(app, 'Data ›');
  const open = native.__state.connections[1];
  native.__state.connections = [
    changed(open, { bytesOut: 5 * 1024 * 1024, end: Date.now() }),
    connection(10200, '198.51.100.4', { lookup: 'img.news.example' }),
  ];
  await poll();
  expect(hasText(app, /3 addresses · 3 requests/)).toBe(true);
  expect(hasText(app, /↑ 5.0 MB/)).toBe(true);
  await unmount(app);
});

it('shows an address and blocks it', async () => {
  const app = await renderApp();
  await pressText(app, 'Data ›');
  await pressLabel(app, 'host9.example.net');
  expect(hasText(app, '203.0.113.9')).toBe(true);
  expect(hasText(app, 'Connects straight to an address')).toBe(true);
  expect(hasText(app, /reverse DNS/)).toBe(true);
  expect(hasText(app, 'OPEN')).toBe(true);
  expect(hasText(app, 'Flashlight ›')).toBe(true);

  await pressText(app, 'Block everywhere');
  expect(rulesFor('203.0.113.9')).toEqual([
    expect.objectContaining({ allow: false, uid: null, subdomains: false }),
  ]);
  expect(hasText(app, /Blocked · Your rule: block 203.0.113.9/)).toBe(true);
  await pressText(app, 'Remove your rule');
  expect(rulesFor('203.0.113.9')).toEqual([]);

  // To the app, then its own view of the address.
  await pressText(app, 'Flashlight ›');
  expect(hasText(app, /Addresses \(1\)/)).toBe(true);
  await pressLabel(app, 'host9.example.net');
  await pressText(app, 'Block for this app');
  expect(rulesFor('203.0.113.9')).toEqual([
    expect.objectContaining({ allow: false, uid: 10100 }),
  ]);
  // The allow replaces the block (one rule per address and app).
  await pressText(app, 'Allow for this app');
  expect(rulesFor('203.0.113.9')).toEqual([
    expect.objectContaining({ allow: true, uid: 10100 }),
  ]);
  await unmount(app);
});

it('trusts the site of a flagged address', async () => {
  native.__state.connections = [
    connection(10200, '2.2.2.2', { sni: 'abcd.ngrok-free.app' }),
  ];
  const app = await renderApp();
  await pressText(app, 'Data ›');
  await pressLabel(app, 'abcd.ngrok-free.app');
  expect(hasText(app, /sent by the app/)).toBe(true);
  await pressText(app, 'Trust ngrok-free.app');
  expect(hasText(app, 'Stop trusting ngrok-free.app')).toBe(true);
  await unmount(app);
});

it('says when an address is unknown', async () => {
  native.__state.connections = [];
  const app = await renderApp();
  await pressText(app, 'Data ›');
  expect(hasText(app, /No requests yet/)).toBe(true);
  await unmount(app);
});

it('shows connections in the activity feed', async () => {
  native.__state.connections.push(
    connection(10100, '203.0.113.50', {
      blocked: 'Your rule: block 203.0.113.0/24',
    }),
  );
  // A DNS request with no IP request after it.
  native.__state.events.push(
    lookup(10200, 'cdn.news.example', { type: 'AAAA' }),
    lookup(10200, 'cdn.news.example', { type: 'A' }),
  );
  const app = await renderApp();
  await openTile(app, 'Requests');
  // DNS and IP requests in one feed; a name's DNS and IP requests share a row.
  expect(texts(app).filter(t => t === 'www.news.example')).toHaveLength(1);
  expect(hasText(app, /News · 93\.184\.216\.34 TCP 443/)).toBe(true);
  expect(texts(app).filter(t => t === 'cdn.news.example')).toHaveLength(1);
  expect(hasText(app, /News · A, AAAA$/)).toBe(true);
  expect(hasText(app, 'host9.example.net')).toBe(true);
  expect(hasText(app, /203.0.113.9 TCP 4444/)).toBe(true);
  expect(hasText(app, 'OPEN')).toBe(true);
  await pressText(app, 'Blocked');
  expect(hasText(app, '203.0.113.50')).toBe(true);
  expect(hasText(app, 'host9.example.net')).toBe(false);
  await pressText(app, 'Flagged');
  expect(hasText(app, 'host9.example.net')).toBe(true);
  await pressText(app, 'All');
  await pressText(app, 'www.news.example');
  expect(hasText(app, /sent by the app/)).toBe(true);
  await unmount(app);
});

it('settings has no DNS/IP mode switch, and its toggles save', async () => {
  const app = await renderApp();
  await pressLabel(app, 'Settings');
  expect(hasText(app, 'DNS only')).toBe(false);
  expect(hasText(app, /It sees every DNS request and every TCP and UDP/)).toBe(
    true,
  );
  expect(switchValue(app, 'Find names for addresses')).toBe(true);
  await toggle(app, 'Find names for addresses', false);
  expect(native.__state.options).toMatchObject({
    mode: 'all',
    reverseDns: false,
    autoStart: true,
  });
  await toggle(app, 'Alert me about dangerous servers', false);
  expect(native.__state.options.alerts).toBe(false);
  await toggle(app, 'Live counts in the notification', false);
  expect(native.__state.options.notificationStats).toBe(false);
  await toggle(app, 'Start again after a restart', false);
  expect(native.__state.options.autoStart).toBe(false);
  await unmount(app);
});

it('makes address and network rules in the editor', async () => {
  const app = await renderApp();
  await pressLabel(app, 'Blocking');
  await pressText(app, 'Your rules ›');
  await pressText(app, 'Add');
  const field = 'Domain, address or network (or * for everything one app does)';
  await typeInto(app, field, '203.0.113.77/24');
  expect(hasText(app, 'Include subdomains')).toBe(false);
  await pressText(app, 'Save rule');
  expect(rulesFor('203.0.113.0/24')).toEqual([
    expect.objectContaining({
      allow: false,
      subdomains: false,
      priority: 2025,
    }),
  ]);
  expect(hasText(app, 'Network 203.0.113.0/24')).toBe(true);
  await unmount(app);
});

it('gives the native side the servers to alert about', async () => {
  const app = await renderApp();
  const list = native.__state.watchList!;
  expect(list).toContainEqual({
    suffix: 'mspy.com',
    what: 'a stalkerware vendor',
    name: 'mSpy',
  });
  // Trackers are too common to alert about.
  expect(list.some(e => e.suffix === 'appsflyer.com')).toBe(false);
  await unmount(app);
});

it('adopts a pause made from the notification', async () => {
  native.__state.blockPausedUntil = Date.now() + 15 * 60_000;
  native.__state.blockPausedBy = 'notification';
  const app = await renderApp();
  await pressLabel(app, 'Blocking');
  expect(hasText(app, /Paused until/)).toBe(true);
  // Handed back to the native side as the app's own setting.
  expect(native.__state.blockConfig.pausedUntil).toBe(
    native.__state.blockPausedUntil,
  );
  expect(native.__state.blockPausedBy).toBeNull();

  // Resumed from the notification while the app is open.
  native.__state.blockPausedUntil = 0;
  native.__state.blockPausedBy = 'notification';
  await poll();
  expect(native.__state.blockConfig.pausedUntil).toBe(0);
  expect(hasText(app, /Paused until/)).toBe(false);
  await unmount(app);
});

it('says when notifications are off and offers to turn them on', async () => {
  native.__state.notificationsAllowed = false;
  const app = await renderApp();
  expect(hasText(app, /Notifications are off for NetScan/)).toBe(true);
  // Tests run as iOS, where asking always "succeeds": no settings needed.
  await pressText(app, 'Turn on notifications');
  expect(native.openNotificationSettings).not.toHaveBeenCalled();
  const { PermissionsAndroid, Platform } = require('react-native');
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(34);
  jest
    .spyOn(PermissionsAndroid, 'request')
    .mockResolvedValue(PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN);
  await pressText(app, 'Turn on notifications');
  expect(native.openNotificationSettings).toHaveBeenCalled();
  jest.restoreAllMocks();
  await unmount(app);
});

it('each dashboard number opens what it counts', async () => {
  native.__state.events.push(lookup(10100, 'abcd.ngrok-free.app'));
  const app = await renderApp();
  const open = async (label: string) => {
    const stat = app.root.findAll(
      n =>
        typeof n.props.accessibilityLabel === 'string' &&
        n.props.accessibilityLabel.startsWith(`${label}: `) &&
        typeof n.props.onPress === 'function',
    )[0];
    await ReactTestRenderer.act(async () => stat.props.onPress());
  };
  const isOn = (label: string) =>
    app.root.findAll(
      n =>
        n.props.accessibilityLabel === label &&
        n.props.accessibilityState?.checked === true,
    ).length > 0;

  await open('Apps seen');
  expect(hasText(app, 'Apps')).toBe(true);
  expect(hasText(app, 'News')).toBe(true);
  await pressLabel(app, 'Back');

  await open('Suspicious apps');
  expect(hasText(app, 'Flashlight')).toBe(true);
  expect(hasText(app, 'News')).toBe(false);
  await pressLabel(app, 'Back');

  await open('Requests');
  expect(hasText(app, 'Activity')).toBe(true);
  expect(isOn('Show: All')).toBe(true);
  expect(hasText(app, 'www.news.example')).toBe(true);
  expect(hasText(app, 'host9.example.net')).toBe(true);
  await pressLabel(app, 'Back');

  // Flagged domains and flagged addresses together.
  await open('Flagged');
  expect(isOn('Show: Flagged')).toBe(true);
  expect(hasText(app, 'abcd.ngrok-free.app')).toBe(true);
  expect(hasText(app, 'host9.example.net')).toBe(true);
  expect(hasText(app, 'www.news.example')).toBe(false);
  await pressLabel(app, 'Back');

  await open('Data');
  expect(hasText(app, 'Addresses')).toBe(true);
  expect(isOn('Show: All')).toBe(true);
  await pressLabel(app, 'Back');

  await open('Blocked');
  expect(hasText(app, /^\d+ blocked$|^Nothing blocked yet$/)).toBe(true);
  await unmount(app);
});
