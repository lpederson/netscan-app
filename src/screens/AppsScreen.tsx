import { useState } from 'react';
import { FlatList, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import AppRow from '../components/AppRow';
import { Header } from '../components/ui';
import { useNetScan } from '../state/NetScanContext';
import { useColors } from '../theme';

export default function AppsScreen({
  onBack,
  onOpenApp,
  flagged = false,
}: {
  onBack: () => void;
  onOpenApp: (uid: number) => void;
  /** Start with only the flagged apps shown. */
  flagged?: boolean;
}) {
  const colors = useColors();
  const { report } = useNetScan();
  const [flaggedOnly, setFlaggedOnly] = useState(flagged);
  const apps = flaggedOnly ? report.apps.filter(a => a.severity) : report.apps;

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <FlatList
        contentContainerStyle={styles.content}
        data={apps}
        keyExtractor={app => String(app.uid)}
        ListHeaderComponent={
          <>
            <Header title="Apps" onBack={onBack} />
            <View style={styles.filter}>
              <Text style={[styles.filterText, { color: colors.text }]}>
                Suspicious only
              </Text>
              <Switch
                accessibilityLabel="Suspicious only"
                value={flaggedOnly}
                onValueChange={setFlaggedOnly}
              />
            </View>
          </>
        }
        ListEmptyComponent={
          <Text style={[styles.empty, { color: colors.muted }]}>
            {flaggedOnly ? 'No suspicious apps.' : 'No apps recorded yet.'}
          </Text>
        }
        renderItem={({ item }) => (
          <AppRow app={item} onPress={() => onOpenApp(item.uid)} />
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 20 },
  filter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  filterText: { fontSize: 16 },
  empty: { marginTop: 24, textAlign: 'center' },
});
