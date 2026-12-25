/**
 * @format
 */

import { Alert, Appearance, BackHandler } from 'react-native';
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
  poll,
  pressLabel,
  pressText,
  renderApp,
  texts,
  type Renderer,
} from './support/render';

async function skipWelcome() {
  await createAsyncStorage(STORAGE_NAME).setItem('hasLaunchedBefore', 'true');
}

async function unmount(app: Renderer) {
  await ReactTestRenderer.act(async () => app.unmount());
}

beforeEach(async () => {
  jest.useFakeTimers();
  await createAsyncStorage(STORAGE_NAME).clear();
  native.__reset();
  jest.clearAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
});

test('shows the welcome screen on first launch only', async () => {
  const first = await renderApp();
  expect(hasText(first, 'See who your apps talk to')).toBe(true);
  await pressText(first, 'Get started');
  expect(hasText(first, 'NetScan')).toBe(true);
  expect(hasText(first, 'Service off')).toBe(true);
  await unmount(first);

  const second = await renderApp();
  expect(hasText(second, 'See who your apps talk to')).toBe(false);
  expect(hasText(second, 'Service off')).toBe(true);
  await unmount(second);
});

test('starts and stops the service', async () => {
  await skipWelcome();
  const app = await renderApp();
  expect(hasText(app, /Nothing recorded yet/)).toBe(true);

  await pressText(app, 'Start service');
  expect(native.requestPermission).toHaveBeenCalled();
  expect(native.start).toHaveBeenCalled();
  expect(hasText(app, 'Service active')).toBe(true);
  expect(hasText(app, /^Started 1 min ago/)).toBe(true);

  await pressText(app, 'Stop service');
  expect(native.stop).toHaveBeenCalled();
  expect(hasText(app, 'Service off')).toBe(true);
  await unmount(app);
});

test('explains when VPN permission is refused', async () => {
  await skipWelcome();
  native.__state.permission = false;
  const app = await renderApp();
  await pressText(app, 'Start service');
  expect(native.start).not.toHaveBeenCalled();
  expect(hasText(app, /needs permission/)).toBe(true);
  await unmount(app);
});

test('warns about Private DNS and native errors', async () => {
  await skipWelcome();
  native.__state.running = true;
  native.__state.privateDnsStrict = true;
  native.__state.lastError = 'Android did not allow the VPN to start';
  const app = await renderApp();
  expect(hasText(app, /Private DNS is set to a provider/)).toBe(true);
  expect(hasText(app, 'Android did not allow the VPN to start')).toBe(true);
  await unmount(app);
});

describe('with recorded lookups', () => {
  beforeEach(async () => {
    await skipWelcome();
    native.__state.running = true;
    native.__state.apps = {
      10100: appInfo(10100, 'Flashlight', { installer: null }),
      10200: appInfo(10200, 'News'),
      10300: appInfo(10300, 'Notes'),
    };
    native.__state.events = [
      lookup(10100, 'abcd.ngrok-free.app'),
      lookup(10100, 'api.telegram.org'),
      lookup(10200, 'app-measurement.com'),
      lookup(10200, 'www.news.example'),
      lookup(10300, 'sync.notes.example', { rcode: 3, addresses: [] }),
    ];
  });

  test('the dashboard lists apps to review', async () => {
    const app = await renderApp();
    expect(hasText(app, 'Apps to review')).toBe(true);
    expect(hasText(app, 'Flashlight')).toBe(true);
    expect(hasText(app, 'News')).toBe(true);
    // Not flagged, so only under All apps.
    expect(hasText(app, 'Notes')).toBe(false);
    expect(
      texts(app).some(t => t.startsWith('Tunnel to a private computer: ')),
    ).toBe(true);
    await unmount(app);
  });

  test('new lookups appear as the monitor records them', async () => {
    const app = await renderApp();
    expect(hasText(app, 'Location data broker: sdk.cuebiq.com')).toBe(false);
    native.__state.events.push(lookup(10300, 'sdk.cuebiq.com'));
    await poll();
    expect(hasText(app, 'Location data broker: sdk.cuebiq.com')).toBe(true);
    expect(native.getApps).toHaveBeenCalledTimes(1);
    await unmount(app);
  });

  test('an app shows its domains and findings, and a site can be trusted', async () => {
    const app = await renderApp();
    await pressLabel(app, 'Flashlight');
    expect(hasText(app, 'Installed from: Sideloaded')).toBe(true);
    expect(hasText(app, 'Installed from outside an app store')).toBe(true);
    expect(hasText(app, 'abcd.ngrok-free.app')).toBe(true);

    await pressLabel(app, 'abcd.ngrok-free.app');
    expect(hasText(app, 'Tunnel to a private computer')).toBe(true);
    expect(hasText(app, 'Addresses: 93.184.216.34')).toBe(true);

    await pressText(app, 'Trust ngrok-free.app');
    expect(hasText(app, 'Trusted')).toBe(true);
    expect(hasText(app, 'Stop trusting ngrok-free.app')).toBe(true);
    const saved = await createAsyncStorage(STORAGE_NAME).getItem(
      'trustedSites',
    );
    expect(JSON.parse(saved!)).toEqual(['ngrok-free.app']);

    await pressLabel(app, 'Back');
    expect(hasText(app, 'Apps to review')).toBe(true);
    await unmount(app);
  });

  test('All apps can be filtered to suspicious ones', async () => {
    const app = await renderApp();
    await pressText(app, 'All apps ›');
    expect(hasText(app, 'Notes')).toBe(true);
    const toggle = app.root.findByProps({
      accessibilityLabel: 'Suspicious only',
    });
    await ReactTestRenderer.act(async () => toggle.props.onValueChange(true));
    expect(hasText(app, 'Notes')).toBe(false);
    expect(hasText(app, 'Flashlight')).toBe(true);

    await pressLabel(app, 'News');
    expect(hasText(app, 'app-measurement.com')).toBe(true);
    // Back from the app returns to the list, not the dashboard.
    await pressLabel(app, 'Back');
    expect(hasText(app, 'Apps')).toBe(true);
    await unmount(app);
  });

  test('the activity feed shows the latest lookups', async () => {
    const app = await renderApp();
    await openTile(app, 'Requests');
    expect(hasText(app, 'sync.notes.example')).toBe(true);
    expect(hasText(app, /· Notes · A · not found$/)).toBe(true);
    await pressLabel(app, 'Show: Flagged');
    expect(hasText(app, 'sync.notes.example')).toBe(false);
    expect(hasText(app, 'api.telegram.org')).toBe(true);

    await pressText(app, 'api.telegram.org');
    expect(hasText(app, 'Flashlight')).toBe(true);
    expect(hasText(app, 'Telegram bot API')).toBe(false); // collapsed
    await unmount(app);
  });

  test('Android back goes to the previous screen', async () => {
    type Handler = Parameters<typeof BackHandler.addEventListener>[1];
    const handlers: Handler[] = [];
    const add = jest
      .spyOn(BackHandler, 'addEventListener')
      .mockImplementation((_event, handler) => {
        handlers.push(handler);
        return {
          remove: () => handlers.splice(handlers.indexOf(handler), 1),
        };
      });
    const app = await renderApp();
    await openTile(app, 'Requests');
    expect(hasText(app, 'Activity')).toBe(true);
    let handled: ReturnType<Handler> | undefined;
    await ReactTestRenderer.act(async () => {
      handled = handlers[handlers.length - 1]({} as never);
    });
    expect(handled).toBe(true);
    expect(hasText(app, 'Apps to review')).toBe(true);
    // The dashboard leaves back to Android (which closes the app).
    expect(handlers).toHaveLength(0);
    add.mockRestore();
    await unmount(app);
  });

  test('settings clear history and manage trusted sites', async () => {
    await createAsyncStorage(STORAGE_NAME).setItem(
      'trustedSites',
      JSON.stringify(['example.org']),
    );
    const alert = jest.spyOn(Alert, 'alert');
    const app = await renderApp();
    await pressLabel(app, 'Settings');
    expect(hasText(app, 'example.org')).toBe(true);

    await pressLabel(app, 'Stop trusting example.org');
    expect(hasText(app, 'example.org')).toBe(false);

    await pressText(app, 'Clear history');
    const buttons = alert.mock.calls[0][2]!;
    await ReactTestRenderer.act(async () =>
      buttons.find(b => b.text === 'Clear')!.onPress!(),
    );
    expect(native.clearEvents).toHaveBeenCalled();
    await pressLabel(app, 'Back');
    expect(hasText(app, /Nothing recorded yet/)).toBe(true);
    await unmount(app);
  });
});

test('settings change the appearance', async () => {
  await skipWelcome();
  const setColorScheme = jest.spyOn(Appearance, 'setColorScheme');
  const app = await renderApp();
  await pressLabel(app, 'Settings');
  await pressText(app, 'Dark');
  expect(setColorScheme).toHaveBeenLastCalledWith('dark');
  expect(
    await createAsyncStorage(STORAGE_NAME).getItem('themePreference'),
  ).toBe('dark');
  await pressText(app, 'Use system setting');
  expect(setColorScheme).toHaveBeenLastCalledWith('unspecified');
  await unmount(app);
});

test('the dashboard waits for the first numbers instead of showing zeros', async () => {
  await skipWelcome();
  native.__state.events = [lookup(10200, 'www.news.example')];
  native.__state.apps = { 10200: appInfo(10200, 'News') };
  let release!: () => void;
  const held = new Promise<void>(resolve => (release = resolve));
  const real = native.getEvents.getMockImplementation();
  native.getEvents.mockImplementationOnce(async (...args: unknown[]) => {
    await held;
    return real(...args);
  });
  const app = await renderApp();
  expect(hasText(app, 'Requests ›')).toBe(false);
  await ReactTestRenderer.act(async () => release());
  expect(hasText(app, 'Requests ›')).toBe(true);
  expect(hasLabel(app, 'Requests: 1')).toBe(true);
  await unmount(app);
});
