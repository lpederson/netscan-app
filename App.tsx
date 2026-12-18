/**
 * @format
 */

import { useCallback, useEffect, useState } from 'react';
import { StatusBar, StyleSheet, useColorScheme, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import ActivityScreen from './src/screens/ActivityScreen';
import AppDetailScreen from './src/screens/AppDetailScreen';
import AppsScreen from './src/screens/AppsScreen';
import DashboardScreen from './src/screens/DashboardScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import WelcomeScreen from './src/screens/WelcomeScreen';
import { NetScanProvider } from './src/state/NetScanContext';
import { checkAndMarkFirstLaunch } from './src/storage/launchState';
import {
  applyThemePreference,
  loadThemePreference,
} from './src/storage/themePreference';

type Route =
  | { name: 'dashboard' }
  | { name: 'apps' }
  | { name: 'app'; uid: number }
  | { name: 'activity' }
  | { name: 'settings' };

function App() {
  const isDarkMode = useColorScheme() === 'dark';
  const [phase, setPhase] = useState<'loading' | 'welcome' | 'main'>('loading');
  // Screens opened from the dashboard; back returns to the one before.
  const [stack, setStack] = useState<Route[]>([{ name: 'dashboard' }]);
  const route = stack[stack.length - 1];

  const push = useCallback(
    (next: Route) => setStack(old => [...old, next]),
    [],
  );
  const back = useCallback(
    () => setStack(old => (old.length > 1 ? old.slice(0, -1) : old)),
    [],
  );
  const openApp = useCallback(
    (uid: number) => push({ name: 'app', uid }),
    [push],
  );

  useEffect(() => {
    // Apply the saved light/dark choice before the first screen shows.
    loadThemePreference()
      .then(applyThemePreference)
      .catch(error => console.warn('Could not read appearance setting', error))
      .then(checkAndMarkFirstLaunch)
      .then(isFirstLaunch => setPhase(isFirstLaunch ? 'welcome' : 'main'))
      .catch(error => {
        console.warn('Could not read launch state', error);
        setPhase('main');
      });
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      {phase === 'welcome' && (
        <WelcomeScreen onContinue={() => setPhase('main')} />
      )}
      {phase === 'main' && (
        <NetScanProvider>
          {route.name === 'dashboard' && (
            <DashboardScreen
              onOpenApps={() => push({ name: 'apps' })}
              onOpenApp={openApp}
              onOpenActivity={() => push({ name: 'activity' })}
              onOpenSettings={() => push({ name: 'settings' })}
            />
          )}
          {route.name === 'apps' && (
            <AppsScreen onBack={back} onOpenApp={openApp} />
          )}
          {route.name === 'app' && (
            <AppDetailScreen uid={route.uid} onBack={back} />
          )}
          {route.name === 'activity' && (
            <ActivityScreen onBack={back} onOpenApp={openApp} />
          )}
          {route.name === 'settings' && <SettingsScreen onBack={back} />}
        </NetScanProvider>
      )}
      {phase === 'loading' && (
        <View
          style={[styles.fill, isDarkMode ? styles.darkBg : styles.lightBg]}
        />
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  lightBg: { backgroundColor: '#f2f2f7' },
  darkBg: { backgroundColor: '#000' },
});

export default App;
