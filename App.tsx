/**
 * @format
 */

import { useCallback, useEffect, useState } from 'react';
import { StatusBar, StyleSheet, useColorScheme, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import ActivityScreen from './src/screens/ActivityScreen';
import AddressScreen from './src/screens/AddressScreen';
import AddressesScreen from './src/screens/AddressesScreen';
import BlockingScreen from './src/screens/BlockingScreen';
import BlocklistsScreen from './src/screens/BlocklistsScreen';
import RuleEditorScreen, {
  type RuleDraft,
} from './src/screens/RuleEditorScreen';
import RulesScreen from './src/screens/RulesScreen';
import AppDetailScreen from './src/screens/AppDetailScreen';
import AppsScreen from './src/screens/AppsScreen';
import DashboardScreen from './src/screens/DashboardScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import WelcomeScreen from './src/screens/WelcomeScreen';
import { BlockingProvider } from './src/state/BlockingContext';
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
  | { name: 'addresses' }
  | { name: 'address'; ip: string; uid?: number }
  | { name: 'settings' }
  | { name: 'blocking' }
  | { name: 'rules' }
  | { name: 'rule'; id?: string; draft?: RuleDraft }
  | { name: 'lists' };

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
  const openAddress = useCallback(
    (ip: string, uid?: number) => push({ name: 'address', ip, uid }),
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
          <BlockingProvider>
            {route.name === 'dashboard' && (
              <DashboardScreen
                onOpenBlocking={() => push({ name: 'blocking' })}
                onOpenApps={() => push({ name: 'apps' })}
                onOpenApp={openApp}
                onOpenActivity={() => push({ name: 'activity' })}
                onOpenAddresses={() => push({ name: 'addresses' })}
                onOpenSettings={() => push({ name: 'settings' })}
              />
            )}
            {route.name === 'apps' && (
              <AppsScreen onBack={back} onOpenApp={openApp} />
            )}
            {route.name === 'app' && (
              <AppDetailScreen
                uid={route.uid}
                onBack={back}
                onOpenAddress={openAddress}
              />
            )}
            {route.name === 'activity' && (
              <ActivityScreen
                onBack={back}
                onOpenApp={openApp}
                onOpenAddress={openAddress}
              />
            )}
            {route.name === 'addresses' && (
              <AddressesScreen
                onBack={back}
                onOpenAddress={ip => openAddress(ip)}
              />
            )}
            {route.name === 'address' && (
              <AddressScreen
                key={`${route.ip} ${route.uid}`}
                ip={route.ip}
                uid={route.uid}
                onBack={back}
                onOpenApp={openApp}
              />
            )}
            {route.name === 'settings' && <SettingsScreen onBack={back} />}
            {route.name === 'blocking' && (
              <BlockingScreen
                onBack={back}
                onOpenRules={() => push({ name: 'rules' })}
                onOpenLists={() => push({ name: 'lists' })}
              />
            )}
            {route.name === 'rules' && (
              <RulesScreen
                onBack={back}
                onEditRule={id => push({ name: 'rule', id })}
              />
            )}
            {route.name === 'rule' && (
              <RuleEditorScreen
                key={route.id ?? 'new'}
                ruleId={route.id}
                draft={route.draft}
                onDone={back}
              />
            )}
            {route.name === 'lists' && <BlocklistsScreen onBack={back} />}
          </BlockingProvider>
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
