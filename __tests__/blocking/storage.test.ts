import { createAsyncStorage } from '@react-native-async-storage/async-storage';

import { SUGGESTED_LISTS } from '../../src/blocking/categories';
import {
  defaultBlockSettings,
  exportBlockSettings,
  importBlockSettings,
  loadBlockSettings,
  readBlockSettings,
  saveBlockSettings,
} from '../../src/storage/blockSettings';
import { STORAGE_NAME } from '../../src/storage/launchState';

beforeEach(async () => {
  await createAsyncStorage(STORAGE_NAME).clear();
});

it('starts on, with nothing chosen, and the suggested lists off', async () => {
  const settings = await loadBlockSettings();
  expect(settings).toEqual(defaultBlockSettings());
  expect(settings.enabled).toBe(true);
  expect(settings.categories).toEqual([]);
  expect(settings.lists.map(l => l.id)).toEqual(SUGGESTED_LISTS.map(l => l.id));
  expect(settings.lists.every(l => !l.enabled)).toBe(true);
});

it('saves and loads', async () => {
  const settings = {
    ...defaultBlockSettings(),
    categories: ['tracker' as const],
    uncloak: true,
  };
  await saveBlockSettings(settings);
  expect(await loadBlockSettings()).toEqual(settings);
});

it('falls back to defaults for damaged data', async () => {
  await createAsyncStorage(STORAGE_NAME).setItem('blockSettings', '{oops');
  expect(await loadBlockSettings()).toEqual(defaultBlockSettings());
  expect(readBlockSettings(null)).toEqual(defaultBlockSettings());
});

it('drops invalid entries', () => {
  const read = readBlockSettings({
    enabled: false,
    response: 'null',
    categories: ['tracker', 'nonsense', 3],
    rules: [
      { id: 'ok', pattern: 'Ads.Example.com', action: 'allow', uid: 5 },
      { id: 'bad', pattern: 'not a domain' },
      { id: 'all', pattern: '*', uid: null },
      { id: 'quarantine', pattern: '*', uid: 9 },
      'junk',
    ],
    lists: [
      { id: 'x', name: 'X', url: 'https://x.test/list', enabled: true, count: 4 },
      { id: 'y', name: 'Y', url: 'file:///etc/hosts' },
    ],
  });
  expect(read.enabled).toBe(false);
  expect(read.response).toBe('null');
  expect(read.categories).toEqual(['tracker']);
  expect(read.rules.map(r => r.id)).toEqual(['ok', 'quarantine']);
  expect(read.rules[0]).toMatchObject({
    pattern: 'ads.example.com',
    action: 'allow',
    subdomains: true,
    enabled: true,
  });
  expect(read.lists[0]).toMatchObject({ id: 'x', count: 4, enabled: true });
  expect(read.lists.some(l => l.id === 'y')).toBe(false);
  // Suggested lists are always offered.
  expect(read.lists.length).toBe(1 + SUGGESTED_LISTS.length);
}); // prettier-ignore

it('exports and imports, merging rules and keeping downloads', () => {
  const mine = {
    ...defaultBlockSettings(),
    rules: [
      { id: 'a', pattern: 'a.com', subdomains: true, action: 'block' as const, uid: null, enabled: true, createdAt: 1 },
    ],
    lists: defaultBlockSettings().lists.map(l =>
      l.id === 'stevenblack' ? { ...l, count: 90000, updatedAt: 5 } : l,
    ),
  };
  const theirs = {
    ...defaultBlockSettings(),
    categories: ['stalkerware' as const],
    uncloak: true,
    rules: [
      { id: 'b', pattern: 'b.com', subdomains: false, action: 'allow' as const, uid: null, enabled: true, createdAt: 2 },
    ],
    lists: defaultBlockSettings().lists.map(l =>
      l.id === 'stevenblack' ? { ...l, enabled: true } : l,
    ),
  };
  const text = exportBlockSettings(theirs);
  expect(text).not.toContain('pausedUntil');
  const merged = importBlockSettings(text, mine);
  expect(merged.categories).toEqual(['stalkerware']);
  expect(merged.uncloak).toBe(true);
  expect(merged.rules.map(r => r.id).sort()).toEqual(['a', 'b']);
  const steven = merged.lists.find(l => l.id === 'stevenblack')!;
  expect(steven).toMatchObject({ enabled: true, count: 90000 });
}); // prettier-ignore

it('refuses text that is not exported settings', () => {
  const current = defaultBlockSettings();
  expect(() => importBlockSettings('hello', current)).toThrow(/not JSON/);
  expect(() => importBlockSettings('{"a":1}', current)).toThrow(
    /isn’t NetScan/,
  );
});

it('adds Unusually long names to settings saved with a preset, once', () => {
  const security = [
    'stalkerware',
    'location-broker',
    'ip-logger',
    'tor',
    'tunnel',
    'telegram-bot',
  ];
  // Saved by an older version with the Security preset.
  const upgraded = readBlockSettings({ version: 1, categories: security });
  expect(upgraded.categories).toContain('long-name');
  expect(upgraded.version).toBe(2);
  // A custom choice is left alone.
  expect(
    readBlockSettings({ version: 1, categories: ['tracker'] }).categories,
  ).toEqual(['tracker']);
  // Turned off after the upgrade: stays off.
  expect(
    readBlockSettings({ version: 2, categories: security }).categories,
  ).not.toContain('long-name');
});
