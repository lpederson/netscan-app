import { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  Button,
  Card,
  Header,
  SectionTitle,
  Segmented,
  ToggleRow,
} from '../components/ui';
import { useNetScan } from '../state/NetScanContext';
import {
  applyThemePreference,
  loadThemePreference,
  saveThemePreference,
  type ThemePreference,
} from '../storage/themePreference';
import { useColors } from '../theme';

const OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'Use system setting' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const LIMITS = [
  'NetScan sees who apps talk to and how much they send, never what they say: encrypted traffic stays encrypted.',
  'Capturing all connections, NetScan sees every TCP and UDP connection, with the server name apps send at the start, and pings (though not which app sent them).',
  'Names for QUIC (HTTP/3) connections come from the lookup that gave the address, not from the connection itself.',
  'In “lookups only” mode, apps that use their own encrypted DNS (some browsers) or connect straight to an IP address are not seen.',
  'With Private DNS set to a provider hostname in Android settings, lookups bypass NetScan (connections are still seen when capturing all).',
  'Only one VPN can run at a time: NetScan stops if you turn on another VPN.',
  'A flag is a reason to look closer, not proof of malware. Trackers in particular are in most free apps.',
];

export default function SettingsScreen({ onBack }: { onBack: () => void }) {
  const colors = useColors();
  const { trustedSites, setTrusted, clearHistory, report, status, setOptions } =
    useNetScan();
  const mode = status?.mode ?? 'all';
  const options = {
    mode: status?.mode ?? 'all',
    reverseDns: status?.reverseDns ?? true,
    autoStart: status?.autoStart ?? true,
    alerts: status?.alerts ?? true,
    notificationStats: status?.notificationStats ?? true,
  };
  const reverseDns = options.reverseDns;
  const [preference, setPreference] = useState<ThemePreference | null>(null);

  useEffect(() => {
    loadThemePreference()
      .then(setPreference)
      .catch(() => setPreference('system'));
  }, []);

  const choose = (value: ThemePreference) => {
    setPreference(value);
    applyThemePreference(value);
    saveThemePreference(value).catch(e =>
      console.warn('Could not save the appearance setting', e),
    );
  };

  const confirmClear = () =>
    Alert.alert(
      'Clear history?',
      `Deletes all ${report.totalLookups.toLocaleString()} recorded lookups and ${report.totalConnections.toLocaleString()} connections from this phone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear', style: 'destructive', onPress: () => clearHistory() },
      ],
    );

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Header title="Settings" onBack={onBack} />

        <SectionTitle>Service</SectionTitle>
        <Card>
          <Segmented
            label="Record"
            options={[
              { value: 'all', label: 'All connections' },
              { value: 'dns', label: 'Lookups only' },
            ]}
            value={mode}
            onChange={value => setOptions({ ...options, mode: value })}
          />
          <Text style={[styles.note, styles.modeNote, { color: colors.muted }]}>
            {mode === 'all'
              ? 'All traffic goes through NetScan on the phone, so it sees every connection: the address, the server name, and how much data goes each way. Uses a little more battery.'
              : 'Only lookups go through NetScan. Lighter, but connections straight to an address, and their data, are not seen.'}
            {status?.running ? ' Changing this restarts the service.' : ''}
          </Text>
          <ToggleRow
            label="Look up names of addresses"
            detail="Ask DNS for the reverse name (PTR) of each address, for those no lookup named. The phone’s DNS server sees which addresses it asks about."
            value={reverseDns}
            onChange={on => setOptions({ ...options, reverseDns: on })}
          />
          <ToggleRow
            label="Alert me about dangerous servers"
            detail="A notification the moment an app contacts stalkerware, a location broker, an IP logger, Tor or a tunnel, even while NetScan is closed. At most once a day per app and server."
            value={options.alerts}
            onChange={on => setOptions({ ...options, alerts: on })}
          />
          <ToggleRow
            label="Live counts in the notification"
            detail="While the service is active, its notification shows what was blocked, how many apps and connections, and the data since it started. On the lock screen it only says the service is active."
            value={options.notificationStats}
            onChange={on => setOptions({ ...options, notificationStats: on })}
          />
          <ToggleRow
            label="Start again after a restart"
            detail="If the service was active, start it again when the phone restarts or NetScan is updated. For a guarantee, also set NetScan as the always-on VPN in Android settings."
            value={options.autoStart}
            onChange={on => setOptions({ ...options, autoStart: on })}
          />
        </Card>

        <SectionTitle>Appearance</SectionTitle>
        <Card>
          {OPTIONS.map(option => (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: preference === option.value }}
              onPress={() => choose(option.value)}
              style={styles.option}
            >
              <Text style={[styles.optionText, { color: colors.text }]}>
                {option.label}
              </Text>
              {preference === option.value && (
                <Text style={{ color: colors.accent }}>✓</Text>
              )}
            </Pressable>
          ))}
        </Card>

        <SectionTitle>Trusted sites</SectionTitle>
        <Card>
          {trustedSites.size === 0 ? (
            <Text style={{ color: colors.muted }}>
              None. Open a flagged domain in an app to trust its site.
            </Text>
          ) : (
            [...trustedSites].sort().map(site => (
              <View key={site} style={styles.option}>
                <Text style={[styles.optionText, { color: colors.text }]}>
                  {site}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Stop trusting ${site}`}
                  onPress={() => {
                    setTrusted(site, false).catch(e =>
                      console.warn('Could not save trusted sites', e),
                    );
                  }}
                  hitSlop={8}
                >
                  <Text style={{ color: colors.danger }}>Remove</Text>
                </Pressable>
              </View>
            ))
          )}
        </Card>

        <SectionTitle>History</SectionTitle>
        <Card>
          <Text style={[styles.note, { color: colors.muted }]}>
            The latest 20,000 lookups and 5,000 connections are kept on this
            phone only.
          </Text>
          <Button kind="danger" label="Clear history" onPress={confirmClear} />
        </Card>

        <SectionTitle>What NetScan can and can’t see</SectionTitle>
        <Card>
          {LIMITS.map(text => (
            <Text key={text} style={[styles.limit, { color: colors.text }]}>
              • {text}
            </Text>
          ))}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 20 },
  option: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
  },
  optionText: { fontSize: 16 },
  note: { marginBottom: 12, fontSize: 14 },
  modeNote: { marginTop: 10, marginBottom: 4, lineHeight: 19 },
  limit: { marginBottom: 8, fontSize: 14, lineHeight: 20 },
});
