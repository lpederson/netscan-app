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
  });
});
