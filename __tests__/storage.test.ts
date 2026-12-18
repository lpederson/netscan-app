import { createAsyncStorage } from '@react-native-async-storage/async-storage';

import { timeAgo, plural, clockTime } from '../src/format';
import { STORAGE_NAME } from '../src/storage/launchState';
import {
  loadTrustedSites,
  saveTrustedSites,
} from '../src/storage/trustedSites';

beforeEach(async () => {
  await createAsyncStorage(STORAGE_NAME).clear();
});

it('saves trusted sites sorted and without repeats', async () => {
  expect(await loadTrustedSites()).toEqual([]);
  await saveTrustedSites(['b.com', 'a.com', 'b.com']);
  expect(await loadTrustedSites()).toEqual(['a.com', 'b.com']);
});

it('ignores a damaged trusted-sites entry', async () => {
  const storage = createAsyncStorage(STORAGE_NAME);
  await storage.setItem('trustedSites', 'not json');
  expect(await loadTrustedSites()).toEqual([]);
  await storage.setItem('trustedSites', '{"a":1}');
  expect(await loadTrustedSites()).toEqual([]);
  await storage.setItem('trustedSites', '["a.com", 3]');
  expect(await loadTrustedSites()).toEqual(['a.com']);
});

it('formats times and counts', () => {
  const now = Date.UTC(2026, 0, 2, 12);
  expect(timeAgo(now - 10_000, now)).toBe('just now');
  expect(timeAgo(now - 5 * 60_000, now)).toBe('5 min ago');
  expect(timeAgo(now - 3 * 3600_000, now)).toBe('3 h ago');
  expect(timeAgo(now - 3 * 86400_000, now)).toBe(
    new Date(now - 3 * 86400_000).toLocaleDateString(),
  );
  expect(plural(1, 'lookup')).toBe('1 lookup');
  expect(plural(2, 'lookup')).toBe('2 lookups');
  expect(clockTime(new Date(2026, 0, 1, 9, 5, 3).getTime())).toBe('09:05:03');
});
