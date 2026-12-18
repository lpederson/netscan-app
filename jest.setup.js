/* eslint-env jest */

// Native modules have no implementation under Jest; use the libraries' mocks.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest'),
);
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);

// A fake of NetScan's own native module (the VPN monitor). Tests set its
// state through `__state` and restore it with `__reset()`.
jest.mock('./src/native/NativeNetScan', () => {
  const initial = () => ({
    running: false,
    permission: true,
    events: [],
    apps: {},
    privateDnsStrict: false,
    lastError: null,
  });
  const state = initial();
  const fake = {
    __state: state,
    __reset: () => Object.assign(state, initial()),
    requestPermission: jest.fn(async () => state.permission),
    start: jest.fn(async () => {
      state.running = true;
    }),
    stop: jest.fn(async () => {
      state.running = false;
    }),
    getStatus: jest.fn(async () =>
      JSON.stringify({
        running: state.running,
        startedAt: state.running ? Date.now() - 60_000 : null,
        lastError: state.lastError,
        upstream: ['192.168.1.1'],
        privateDnsStrict: state.privateDnsStrict,
        sdk: 35,
      }),
    ),
    getEvents: jest.fn(async (afterId, limit) =>
      JSON.stringify(state.events.filter(e => e.id > afterId).slice(0, limit)),
    ),
    getApps: jest.fn(async uids =>
      JSON.stringify(
        uids.filter(uid => state.apps[uid]).map(uid => state.apps[uid]),
      ),
    ),
    clearEvents: jest.fn(async () => {
      state.events = [];
    }),
  };
  return { __esModule: true, default: fake };
});
