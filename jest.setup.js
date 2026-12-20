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
    blockConfig: null,
    listDownloads: {},
    // Connections; each needs a seq (the fake returns those above afterSeq).
    connections: [],
    options: {
      mode: 'all',
      reverseDns: true,
      autoStart: true,
      alerts: true,
      notificationStats: true,
    },
    notificationsAllowed: true,
    // As the native blocker has it (the notification can pause blocking).
    blockPausedUntil: 0,
    blockPausedBy: null,
    totals: null,
    watchList: null,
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
        mode: state.options.mode,
        capturing: state.running && state.options.mode === 'all',
        reverseDns: state.options.reverseDns,
        autoStart: state.options.autoStart,
        alerts: state.options.alerts,
        notificationStats: state.options.notificationStats,
        notificationsAllowed: state.notificationsAllowed,
        blockPausedUntil: state.blockPausedUntil,
        blockPausedBy: state.blockPausedBy,
        openConnections: state.connections.filter(c => c.end === null).length,
        totals: state.totals,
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
      state.connections = state.connections.filter(c => c.end === null);
    }),
    getConnections: jest.fn(async (afterSeq, limit) => {
      const flows = state.connections
        .filter(c => c.seq > afterSeq)
        .sort((a, b) => a.seq - b.seq)
        .slice(0, limit);
      return JSON.stringify({
        flows,
        seq: flows.length ? flows[flows.length - 1].seq : afterSeq,
      });
    }),
    setWatchList: jest.fn(async json => {
      state.watchList = JSON.parse(json);
    }),
    setMonitorOptions: jest.fn(async json => {
      state.options = JSON.parse(json);
    }),
    setBlockConfig: jest.fn(async json => {
      state.blockConfig = JSON.parse(json);
      state.blockPausedUntil = state.blockConfig.pausedUntil;
      state.blockPausedBy = null;
    }),
    openNotificationSettings: jest.fn(async () => {}),
    // state.listDownloads: id → {count} or {error}; default 1000 domains.
    downloadBlocklists: jest.fn(async json =>
      JSON.stringify(
        JSON.parse(json).map(({ id }) => ({
          id,
          ...(state.listDownloads[id] ?? { count: 1000 }),
          updatedAt: Date.now(),
        })),
      ),
    ),
    deleteBlocklistsExcept: jest.fn(async () => {}),
  };
  return { __esModule: true, default: fake };
});
