import * as NetScan from '../../src/native/netscan';
import { native } from '../support/render';

beforeEach(() => {
  native.__reset();
  jest.clearAllMocks();
});

it('reads status, events and apps from the native module', async () => {
  expect(NetScan.isAvailable()).toBe(true);
  expect(await NetScan.getStatus()).toMatchObject({
    available: true,
    running: false,
    upstream: ['192.168.1.1'],
  });
  native.__state.events = [
    {
      id: 1,
      time: 1,
      uid: 5,
      domain: 'a.example',
      type: 'A',
      rcode: 0,
      addresses: [],
      cnames: [],
    },
    {
      id: 2,
      time: 2,
      uid: 5,
      domain: 'b.example',
      type: 'A',
      rcode: 0,
      addresses: [],
      cnames: [],
    },
  ];
  expect((await NetScan.getEvents(1)).map(e => e.id)).toEqual([2]);
  expect(await NetScan.getApps([])).toEqual([]);
  expect(native.getApps).not.toHaveBeenCalled();
});

it('reads changed connections and saves monitor options', async () => {
  const flow = { id: 1, seq: 7, uid: 5, ip: '1.2.3.4', end: null };
  native.__state.connections = [flow as any];
  expect(await NetScan.getConnections(0)).toEqual({ flows: [flow], seq: 7 });
  expect(await NetScan.getConnections(7)).toEqual({ flows: [], seq: 7 });
  native.getConnections.mockResolvedValueOnce('{}');
  expect(await NetScan.getConnections(3)).toEqual({ flows: [], seq: 3 });
  await NetScan.setMonitorOptions({
    mode: 'dns',
    reverseDns: false,
    autoStart: true,
    alerts: true,
    notificationStats: true,
  });
  expect(native.__state.options).toMatchObject({
    mode: 'dns',
    reverseDns: false,
  });
  expect(await NetScan.getStatus()).toMatchObject({
    mode: 'dns',
    capturing: false,
    openConnections: 1,
  });
});

it('asks for notification permission on Android 13 and later', async () => {
  const { Platform, PermissionsAndroid } = require('react-native');
  const request = jest
    .spyOn(PermissionsAndroid, 'request')
    .mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
  expect(await NetScan.requestNotifications()).toBe(true); // iOS in tests
  expect(request).not.toHaveBeenCalled();
  jest.replaceProperty(Platform, 'OS', 'android');
  const version = jest.spyOn(Platform, 'Version', 'get').mockReturnValue(34);
  expect(await NetScan.requestNotifications()).toBe(true);
  request.mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
  expect(await NetScan.requestNotifications()).toBe(false);
  version.mockReturnValue(31);
  expect(await NetScan.requestNotifications()).toBe(true);
  expect(request).toHaveBeenCalledTimes(2);
  jest.restoreAllMocks();
});

it('only starts once permission is granted', async () => {
  native.__state.permission = false;
  expect(await NetScan.startMonitoring()).toBe(false);
  expect(native.start).not.toHaveBeenCalled();
  native.__state.permission = true;
  expect(await NetScan.startMonitoring()).toBe(true);
  expect(native.start).toHaveBeenCalled();
});

it('treats malformed lists as empty', async () => {
  native.getEvents.mockResolvedValueOnce('{"not":"a list"}');
  expect(await NetScan.getEvents(0)).toEqual([]);
});

describe('without the native module (iOS)', () => {
  const mod = require('../../src/native/NativeNetScan');
  const fake = mod.default;
  beforeEach(() => {
    mod.default = null;
  });
  afterEach(() => {
    mod.default = fake;
  });

  it('reports monitoring as unavailable and does nothing', async () => {
    expect(NetScan.isAvailable()).toBe(false);
    expect((await NetScan.getStatus()).available).toBe(false);
    expect(await NetScan.startMonitoring()).toBe(false);
    expect(await NetScan.getEvents(0)).toEqual([]);
    expect(await NetScan.getApps([1])).toEqual([]);
    await expect(NetScan.stopMonitoring()).resolves.toBeUndefined();
    await expect(NetScan.clearEvents()).resolves.toBeUndefined();
    expect(await NetScan.getConnections(4)).toEqual({ flows: [], seq: 4 });
    await expect(NetScan.setWatchList([])).resolves.toBeUndefined();
    await expect(
      NetScan.setMonitorOptions({
        mode: 'all',
        reverseDns: true,
        autoStart: true,
        alerts: true,
        notificationStats: true,
      }),
    ).resolves.toBeUndefined();
  });
});
