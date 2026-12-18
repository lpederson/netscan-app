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

import { Button, Card, Header, SectionTitle } from '../components/ui';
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
  'NetScan sees the names apps look up, not what they send. It shows who an app talks to, not what it says.',
  'Apps that use their own encrypted DNS (some browsers) or connect straight to an IP address are not seen.',
  'With Private DNS set to a provider hostname in Android settings, lookups bypass NetScan.',
  'Only one VPN can run at a time: NetScan stops if you turn on another VPN.',
  'A flag is a reason to look closer, not proof of malware. Trackers in particular are in most free apps.',
];

export default function SettingsScreen({ onBack }: { onBack: () => void }) {
  const colors = useColors();
  const { trustedSites, setTrusted, clearHistory, report } = useNetScan();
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
      `Deletes all ${report.totalLookups.toLocaleString()} recorded lookups from this phone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear', style: 'destructive', onPress: () => clearHistory() },
      ],
    );

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Header title="Settings" onBack={onBack} />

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
            The latest 20,000 lookups are kept on this phone only.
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
  limit: { marginBottom: 8, fontSize: 14, lineHeight: 20 },
});
