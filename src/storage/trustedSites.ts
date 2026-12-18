import { createAsyncStorage } from '@react-native-async-storage/async-storage';

import { STORAGE_NAME } from './launchState';

const TRUSTED_KEY = 'trustedSites';

/** Sites (registrable domains) the user said not to flag. */
export async function loadTrustedSites(): Promise<string[]> {
  const saved = await createAsyncStorage(STORAGE_NAME).getItem(TRUSTED_KEY);
  if (!saved) {
    return [];
  }
  try {
    const value: unknown = JSON.parse(saved);
    return Array.isArray(value)
      ? value.filter((v): v is string => typeof v === 'string')
      : [];
  } catch {
    return [];
  }
}

export async function saveTrustedSites(sites: string[]): Promise<void> {
  await createAsyncStorage(STORAGE_NAME).setItem(
    TRUSTED_KEY,
    JSON.stringify([...new Set(sites)].sort()),
  );
}
