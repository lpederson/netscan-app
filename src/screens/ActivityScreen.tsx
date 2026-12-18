import { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { normalize } from '../analysis/domains';
import type { DomainReport } from '../analysis/report';
import { Header } from '../components/ui';
import { clockTime } from '../format';
import { RCODE_NXDOMAIN, RCODE_NO_ANSWER } from '../native/netscan';
import { useNetScan } from '../state/NetScanContext';
import { useColors } from '../theme';

/** The feed shows this many of the latest lookups. */
const FEED_SIZE = 300;

export default function ActivityScreen({
  onBack,
  onOpenApp,
}: {
  onBack: () => void;
  onOpenApp: (uid: number) => void;
}) {
  const colors = useColors();
  const { events, report } = useNetScan();
  const [flaggedOnly, setFlaggedOnly] = useState(false);

  const lookup = useMemo(() => {
    const map = new Map<string, { label: string; domain: DomainReport }>();
    for (const app of report.apps) {
      for (const domain of app.domains) {
        map.set(`${app.uid} ${domain.domain}`, { label: app.label, domain });
      }
    }
    return map;
  }, [report]);

  const feed = useMemo(() => {
    const rows = [];
    for (let i = events.length - 1; i >= 0 && rows.length < FEED_SIZE; i--) {
      const event = events[i];
      const found = lookup.get(`${event.uid} ${normalize(event.domain)}`);
      const severity =
        found && !found.domain.trusted ? found.domain.severity : null;
      if (!flaggedOnly || severity) {
        rows.push({ event, label: found?.label ?? 'Unknown app', severity });
      }
    }
    return rows;
  }, [events, lookup, flaggedOnly]);

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <FlatList
        contentContainerStyle={styles.content}
        data={feed}
        keyExtractor={row => String(row.event.id)}
        ListHeaderComponent={
          <>
            <Header title="Activity" onBack={onBack} />
            <View style={styles.filter}>
              <Text style={[styles.filterText, { color: colors.text }]}>
                Flagged only
              </Text>
              <Switch
                accessibilityLabel="Flagged only"
                value={flaggedOnly}
                onValueChange={setFlaggedOnly}
              />
            </View>
          </>
        }
        ListEmptyComponent={
          <Text style={[styles.empty, { color: colors.muted }]}>
            No lookups yet.
          </Text>
        }
        renderItem={({ item: { event, label, severity } }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => onOpenApp(event.uid)}
            style={({ pressed }) => [
              styles.item,
              { borderBottomColor: colors.border },
              pressed && styles.pressed,
            ]}
          >
            <View
              style={[
                styles.dot,
                severity
                  ? { backgroundColor: colors.severity[severity] }
                  : styles.noDot,
              ]}
            />
            <View style={styles.body}>
              <Text
                style={[styles.domain, { color: colors.text }]}
                numberOfLines={1}
              >
                {event.domain}
              </Text>
              <Text
                style={[styles.meta, { color: colors.muted }]}
                numberOfLines={1}
              >
                {clockTime(event.time)} · {label} · {event.type}
                {event.rcode === RCODE_NXDOMAIN ? ' · not found' : ''}
                {event.rcode === RCODE_NO_ANSWER ? ' · no answer' : ''}
              </Text>
            </View>
          </Pressable>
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
    marginBottom: 8,
  },
  filterText: { fontSize: 16 },
  empty: { marginTop: 24, textAlign: 'center' },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pressed: { opacity: 0.6 },
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: 10 },
  noDot: { backgroundColor: 'transparent' },
  body: { flex: 1 },
  domain: { fontSize: 15 },
  meta: { marginTop: 2, fontSize: 12 },
});
