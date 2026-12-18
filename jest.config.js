module.exports = {
  // The first render of the app in a suite is slow on CI runners.
  testTimeout: 20000,
  preset: '@react-native/jest-preset',
  setupFiles: ['./jest.setup.js'],
  // Shared test helpers, not tests.
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/__tests__/support/'],
  // Also transform AsyncStorage, which ships as ES modules.
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-native-async-storage)/)',
  ],

  // Coverage (npm run test:coverage). Every source file counts, tested or not,
  // except the native module spec, which is only a type declaration.
  collectCoverageFrom: [
    'App.tsx',
    'src/**/*.{ts,tsx}',
    '!**/*.d.ts',
    '!src/native/NativeNetScan.ts',
  ],
  coverageReporters: ['text-summary', 'lcov', 'json-summary'],
  // CI fails if coverage of the whole app drops below 80%.
  coverageThreshold: {
    global: { statements: 80, branches: 80, functions: 80, lines: 80 },
  },
};
