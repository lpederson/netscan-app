/**
 * @format
 */

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Linking,
  StatusBar,
  StyleSheet,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import ActivityScreen from './src/screens/ActivityScreen';
import AddressScreen from './src/screens/AddressScreen';
import AddressesScreen from './src/screens/AddressesScreen';
import BlockedScreen from './src/screens/BlockedScreen';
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
import { BlockingProvider, useBlocking } from './src/state/BlockingContext';
import { NetScanProvider, useNetScan } from './src/state/NetScanContext';
import { checkAndMarkFirstLaunch } from './src/storage/launchState';
import {
  applyThemePreference,
  loadThemePreference,
} from './src/storage/themePreference';

/** Opened by the notification's "Show blocked" button. */
const BLOCKED_URL = 'netscan://blocked';

type Route =
  | { name: 'dashboard' }
  | { name: 'apps'; flagged?: boolean }
  | { name: 'app'; uid: number }
  | { name: 'activity'; show?: 'all' | 'flagged' | 'blocked' }
  | { name: 'addresses'; show?: 'all' | 'flagged' | 'blocked' }
  | { name: 'address'; ip: string; uid?: number }
  | { name: 'settings' }
  | { name: 'blocking' }
  | { name: 'blocked' }
  | { name: 'rules' }
  | { name: 'rule'; id?: string; draft?: RuleDraft }
  | { name: 'lists' };

/** A blank screen in the app's background colour. */
function Blank() {
  const isDarkMode = useColorScheme() === 'dark';
  return (
    <View style={[styles.fill, isDarkMode ? styles.darkBg : styles.lightBg]} />
  );
}

/**
 * Shows the screens once the first numbers and settings are read, so the
 * dashboard doesn't flash zeros before they arrive.
 */
function WhenLoaded({ children }: { children: ReactNode }) {
  const { loaded } = useNetScan();
  const { loaded: blockingLoaded } = useBlocking();
  return loaded && blockingLoaded ? <>{children}</> : <Blank />;
}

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

  // "Show blocked" in the service notification opens netscan://blocked.
  useEffect(() => {
    if (phase !== 'main') return;
    const open = (url?: string | null) => {
      if (url === BLOCKED_URL) {
        setStack([{ name: 'dashboard' }, { name: 'blocked' }]);
      }
    };
    Linking.getInitialURL()
      .then(open)
      .catch(() => {});
    const subscription = Linking.addEventListener('url', e => open(e.url));
    return () => subscription.remove();
  }, [phase]);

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
            <WhenLoaded>
              {route.name === 'dashboard' && (
                <DashboardScreen
                  onOpenBlocking={() => push({ name: 'blocking' })}
                  onOpenBlocked={() => push({ name: 'blocked' })}
                  onOpenApps={flagged => push({ name: 'apps', flagged })}
                  onOpenApp={openApp}
                  onOpenActivity={show => push({ name: 'activity', show })}
                  onOpenAddresses={show => push({ name: 'addresses', show })}
                  onOpenSettings={() => push({ name: 'settings' })}
                />
              )}
              {route.name === 'apps' && (
                <AppsScreen
                  onBack={back}
                  onOpenApp={openApp}
                  flagged={route.flagged}
                />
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
                  initialShow={route.show}
                  onBack={back}
                  onOpenApp={openApp}
                  onOpenAddress={openAddress}
                />
              )}
              {route.name === 'addresses' && (
                <AddressesScreen
                  initialShow={route.show}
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
                  onOpenBlocked={() => push({ name: 'blocked' })}
                />
              )}
              {route.name === 'blocked' && (
                <BlockedScreen
                  onBack={back}
                  onOpenApp={openApp}
                  onOpenAddress={openAddress}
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
            </WhenLoaded>
          </BlockingProvider>
        </NetScanProvider>
      )}
      {phase === 'loading' && <Blank />}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  lightBg: { backgroundColor: '#f2f2f7' },
  darkBg: { backgroundColor: '#000' },
});

export default App;
