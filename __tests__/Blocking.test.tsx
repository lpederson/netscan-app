/**
 * @format
 */

import { Alert, Share } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import { createAsyncStorage } from '@react-native-async-storage/async-storage';

import { STORAGE_NAME } from '../src/storage/launchState';
import {
  appInfo,
  hasLabel,
  hasText,
  lookup,
  native,
  openTile,
  pressLabel,
  pressText,
  renderApp,
  switchValue,
  texts,
  toggle,
  typeInto,
  type Renderer,
} from './support/render';

async function unmount(app: Renderer) {
  await ReactTestRenderer.act(async () => app.unmount());
}

/** The rules the native blocker was last given. */
const config = () => native.__state.blockConfig;
const rulesFor = (pattern: string) =>
  config().rules.filter((r: any) => r.pattern === pattern);

async function openBlocking() {
  const app = await renderApp();
  await pressLabel(app, 'Blocking');
  return app;
}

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
  native.__state.events = [
    lookup(10100, 'abcd.ngrok-free.app'),
    lookup(10200, 'app-measurement.com'),
    lookup(10200, 't.appsflyer.com'),
    lookup(10200, 'www.news.example'),
  ];
});

afterEach(() => {
  jest.useRealTimers();
});

test('hands the native blocker settings on start, with nothing chosen', async () => {
  const app = await renderApp();
  expect(native.setBlockConfig).toHaveBeenCalled();
  expect(config()).toMatchObject({ enabled: true, rules: [], lists: [] });
  expect(hasText(app, '0 categories · 0 lists · 0 rules')).toBe(true);
  await unmount(app);
});

test('presets and categories choose what is blocked', async () => {
  const app = await openBlocking();
  await pressLabel(app, 'Preset: Security');
  expect(rulesFor('mspy.com')).toHaveLength(1);
  expect(rulesFor('doubleclick.net')).toHaveLength(0);
  expect(hasText(app, /^Stalkerware, data brokers/)).toBe(true);
  expect(switchValue(app, 'Stalkerware')).toBe(true);

  await toggle(app, 'Trackers and ads', true);
  expect(rulesFor('doubleclick.net')).toHaveLength(1);
  expect(hasText(app, 'Custom: your own choice of categories.')).toBe(true);

  await pressLabel(app, 'Preset: Privacy');
  expect(config().uncloak).toBe(true);
  expect(switchValue(app, 'Unmask disguised trackers')).toBe(true);

  // Strict asks first.
  const alert = jest.spyOn(Alert, 'alert');
  await pressLabel(app, 'Preset: Strict');
  expect(rulesFor('top')).toHaveLength(0);
  const buttons = alert.mock.calls[0][2]!;
  await ReactTestRenderer.act(async () =>
    buttons.find(b => b.text === 'Use Strict')!.onPress!(),
  );
  expect(rulesFor('top')).toHaveLength(1);

  await pressLabel(app, 'Preset: Off');
  expect(config().rules).toEqual([]);
  await unmount(app);
});

test('blocking can be switched off, paused and resumed', async () => {
  const app = await openBlocking();
  expect(hasText(app, 'On: blocking as set below.')).toBe(true);
  await pressText(app, '30 min');
  expect(config().pausedUntil).toBeGreaterThan(Date.now() + 29 * 60_000);
  expect(hasText(app, /^Paused until \d\d:\d\d\.$/)).toBe(true);
  await pressText(app, 'Resume now');
  expect(config().pausedUntil).toBe(0);

  await toggle(app, 'Block requests', false);
  expect(config().enabled).toBe(false);
  expect(hasText(app, 'Off: nothing is blocked.')).toBe(true);
  await pressLabel(app, 'Back');
  expect(hasText(app, 'Off')).toBe(true);
  await unmount(app);
});

test('blocking needs the service, and says so', async () => {
  native.__state.running = false;
  const app = await openBlocking();
  expect(
    hasText(
      app,
      'On, but the service is off: nothing passes through NetScan, so nothing is blocked.',
    ),
  ).toBe(true);
  await pressText(app, 'Start service');
  expect(native.start).toHaveBeenCalled();
  expect(hasText(app, 'On: blocking as set below.')).toBe(true);
  expect(hasText(app, 'Start service')).toBe(false);
  await unmount(app);
});

test('settings survive a restart', async () => {
  const first = await openBlocking();
  await toggle(first, 'Location data brokers', true);
  await unmount(first);
  const second = await openBlocking();
  expect(switchValue(second, 'Location data brokers')).toBe(true);
  expect(rulesFor('cuebiq.com')).toHaveLength(1);
  await unmount(second);
});

describe('blocklists', () => {
  test('switching one on downloads it and hands it to the blocker', async () => {
    native.__state.listDownloads = { stevenblack: { count: 91975 } };
    const app = await openBlocking();
    await pressLabel(app, 'Blocklists');
    expect(hasText(app, /StevenBlack/)).toBe(true);
    await toggle(app, 'StevenBlack Unified hosts', true);
    expect(native.downloadBlocklists).toHaveBeenCalledWith(
      expect.stringContaining('StevenBlack/hosts'),
    );
    expect(hasText(app, /91,975 domains · updated just now/)).toBe(true);
    expect(config().lists).toEqual([
      { id: 'stevenblack', name: 'StevenBlack Unified hosts' },
    ]);
    await toggle(app, 'StevenBlack Unified hosts', false);
    expect(config().lists).toEqual([]);
    await unmount(app);
  });

  test('shows download errors', async () => {
    native.__state.listDownloads = {
      'hagezi-light': { error: 'The server answered 404' },
    };
    const app = await openBlocking();
    await pressLabel(app, 'Blocklists');
    await toggle(app, 'HaGeZi Light', true);
    expect(hasText(app, /Could not download: The server answered 404/)).toBe(
      true,
    );
    expect(config().lists).toEqual([]);
    await unmount(app);
  });

  test('custom lists can be added, updated and removed', async () => {
    const app = await openBlocking();
    await pressLabel(app, 'Blocklists');
    await typeInto(app, 'Name', 'Mine');
    await typeInto(app, 'Web address', 'not a url');
    await pressText(app, 'Add and download');
    expect(hasText(app, /starting with https/)).toBe(true);

    await typeInto(app, 'Web address', 'https://lists.example/hosts.txt');
    await pressText(app, 'Add and download');
    expect(hasText(app, 'Mine')).toBe(true);
    expect(hasText(app, /1,000 domains/)).toBe(true);
    expect(config().lists.map((l: any) => l.name)).toEqual(['Mine']);

    native.downloadBlocklists.mockClear();
    await pressText(app, 'Update all');
    expect(native.downloadBlocklists).toHaveBeenCalledTimes(1);

    await pressText(app, 'Remove');
    expect(hasText(app, 'Mine')).toBe(false);
    expect(native.deleteBlocklistsExcept).toHaveBeenCalled();
    expect(config().lists).toEqual([]);
    await unmount(app);
  });
});

describe('rules', () => {
  test('are added, edited, switched off and deleted', async () => {
    const app = await openBlocking();
    await pressLabel(app, 'Your rules');
    expect(hasText(app, /No rules yet/)).toBe(true);
    await pressText(app, 'Add');

    await pressText(app, 'Save rule');
    expect(hasText(app, /Enter a domain/)).toBe(true);
    await typeInto(
      app,
      'Domain, address or network (or * for everything one app does)',
      '*',
    );
    await pressText(app, 'Save rule');
    expect(hasText(app, /needs an app/)).toBe(true);

    await typeInto(
      app,
      'Domain, address or network (or * for everything one app does)',
      'https://Tracker.Example.com/pixel',
    );
    await typeInto(app, 'Note (optional)', 'seen in News');
    await pressText(app, 'Save rule');
    expect(hasText(app, 'tracker.example.com + subdomains')).toBe(true);
    expect(hasText(app, 'All apps · seen in News')).toBe(true);
    expect(rulesFor('tracker.example.com')[0]).toMatchObject({
      allow: false,
      uid: null,
      subdomains: true,
    });

    // Edit: allow it for one app, exact name only.
    await pressLabel(app, 'block tracker.example.com + subdomains, All apps');
    await pressLabel(app, 'Action: Always allow');
    await toggle(app, 'Include subdomains', false);
    await pressLabel(app, 'Applies to: One app');
    await pressText(app, 'News');
    await pressText(app, 'Save rule');
    expect(hasText(app, 'News · seen in News')).toBe(true);
    expect(rulesFor('tracker.example.com')[0]).toMatchObject({
      allow: true,
      uid: 10200,
      subdomains: false,
    });

    await toggle(app, 'Rule on: tracker.example.com', false);
    expect(rulesFor('tracker.example.com')).toHaveLength(0);

    await pressLabel(app, 'Show: Block');
    expect(hasText(app, /No rules yet/)).toBe(true);
    await pressLabel(app, 'Show: All');

    await pressLabel(app, 'allow tracker.example.com, News');
    await pressText(app, 'Delete rule');
    expect(hasText(app, /No rules yet/)).toBe(true);
    await unmount(app);
  });
});

describe('from an app', () => {
  test('cut it off, block its trackers, or block one domain', async () => {
    const app = await renderApp();
    await pressText(app, 'All apps ›');
    await pressLabel(app, 'News');

    await toggle(app, 'Cut off this app', true);
    expect(rulesFor('*')).toEqual([
      expect.objectContaining({ uid: 10200, allow: false }),
    ]);
    await toggle(app, 'Cut off this app', false);
    expect(rulesFor('*')).toEqual([]);

    await pressText(app, "Block this app's trackers (2)");
    expect(rulesFor('appsflyer.com')[0]).toMatchObject({ uid: 10200 });
    expect(rulesFor('app-measurement.com')[0]).toMatchObject({ uid: 10200 });
    expect(texts(app).some(t => t.startsWith('Block this app'))).toBe(false);

    await pressLabel(app, 'app-measurement.com');
    expect(
      hasText(app, 'Blocked · Your rule: block app-measurement.com for News'),
    ).toBe(true);
    await pressText(app, 'Remove your rule');
    expect(hasText(app, 'Not blocked')).toBe(true);
    await pressText(app, 'Block everywhere');
    expect(rulesFor('app-measurement.com')[0]).toMatchObject({ uid: null });
    await pressText(app, 'Allow for this app');
    expect(
      hasText(app, 'Allowed · Your rule: allow app-measurement.com for News'),
    ).toBe(true);
    await unmount(app);
  });
});

test('the activity feed marks and filters blocked lookups', async () => {
  native.__state.events.push(
    lookup(10200, 'ads.blocked.example', {
      rcode: 3,
      addresses: [],
      blocked: 'Blocklist: StevenBlack Unified hosts',
    }),
  );
  const app = await renderApp();
  expect(hasLabel(app, 'Blocked: 1')).toBe(true);
  await openTile(app, 'Requests');
  expect(hasText(app, 'BLOCKED')).toBe(true);
  expect(hasText(app, /News · A · Blocklist: StevenBlack Unified hosts$/)).toBe(
    true,
  );
  await pressLabel(app, 'Show: Blocked');
  expect(hasText(app, 'www.news.example')).toBe(false);
  expect(hasText(app, 'ads.blocked.example')).toBe(true);

  // The app screen explains list blocks it can't evaluate itself.
  await pressText(app, 'ads.blocked.example');
  await pressLabel(app, 'ads.blocked.example');
  expect(hasText(app, 'Blocked · Blocklist: StevenBlack Unified hosts')).toBe(
    true,
  );
  await unmount(app);
});

test('settings can be exported and imported', async () => {
  const share = jest.spyOn(Share, 'share').mockResolvedValue({} as never);
  const app = await openBlocking();
  await toggle(app, 'IP loggers', true);
  await pressText(app, 'Export');
  const exported = (share.mock.calls[0][0] as { message: string }).message;
  expect(JSON.parse(exported)).toMatchObject({
    netscanBlocking: 1,
    categories: ['ip-logger'],
  });

  await toggle(app, 'IP loggers', false);
  await pressText(app, 'Import');
  await typeInto(app, 'Exported settings', 'nonsense');
  await pressText(app, 'Import');
  expect(hasText(app, /not JSON/)).toBe(true);
  await typeInto(app, 'Exported settings', exported);
  await pressText(app, 'Import');
  expect(switchValue(app, 'IP loggers')).toBe(true);
  expect(rulesFor('grabify.link')).toHaveLength(1);
  await unmount(app);
});
