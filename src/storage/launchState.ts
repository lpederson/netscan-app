import { createAsyncStorage } from '@react-native-async-storage/async-storage';

export const STORAGE_NAME = 'app-state';
const HAS_LAUNCHED_KEY = 'hasLaunchedBefore';

/**
 * Returns true only the first time the app is opened after install, and
 * records that it has now been opened so later launches return false.
 */
export async function checkAndMarkFirstLaunch(): Promise<boolean> {
  const storage = createAsyncStorage(STORAGE_NAME);
  const hasLaunched = await storage.getItem(HAS_LAUNCHED_KEY);
  if (hasLaunched !== null) {
    return false;
  }

  try {
    await storage.setItem(HAS_LAUNCHED_KEY, 'true');
  } catch (error) {
    // Still show the first-launch screen; it will just show again next time.
    console.warn('Could not record first launch', error);
  }
  return true;
}
