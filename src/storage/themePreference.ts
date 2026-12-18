import { createAsyncStorage } from '@react-native-async-storage/async-storage';
import { Appearance } from 'react-native';

import { STORAGE_NAME } from './launchState';

export type ThemePreference = 'system' | 'light' | 'dark';

const THEME_KEY = 'themePreference';

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

/**
 * Sets the colour scheme for the whole app. Every screen reads it through
 * useColorScheme(), and native views (alerts, keyboards) follow it too.
 */
export function applyThemePreference(preference: ThemePreference): void {
  Appearance.setColorScheme(
    preference === 'system' ? 'unspecified' : preference,
  );
}

export async function loadThemePreference(): Promise<ThemePreference> {
  const saved = await createAsyncStorage(STORAGE_NAME).getItem(THEME_KEY);
  return isThemePreference(saved) ? saved : 'system';
}

export async function saveThemePreference(
  preference: ThemePreference,
): Promise<void> {
  await createAsyncStorage(STORAGE_NAME).setItem(THEME_KEY, preference);
}
