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
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue('netscan://blocked');
  const app = await renderApp();
  expect(hasText(app, '3 blocked')).toBe(true);
  await pressLabel(app, 'Back');
  expect(hasText(app, 'Service active')).toBe(true);
  await unmount(app);
});
