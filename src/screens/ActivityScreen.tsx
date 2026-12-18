import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { normalize } from '../analysis/domains';
import type { DomainReport } from '../analysis/report';
import { Header, Segmented, Tag } from '../components/ui';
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
  const [show, setShow] = useState<'all' | 'flagged' | 'blocked'>('all');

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
      if (
        show === 'all' ||
        (show === 'flagged' && severity) ||
        (show === 'blocked' && event.blocked)
      ) {
        rows.push({ event, label: found?.label ?? 'Unknown app', severity });
      }
    }
    return rows;
  }, [events, lookup, show]);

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
              <Segmented
                label="Show"
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'flagged', label: 'Flagged' },
                  { value: 'blocked', label: 'Blocked' },
                ]}
                value={show}
                onChange={setShow}
              />
            </View>
          </>
        }
        ListEmptyComponent={
          <Text style={[styles.empty, { color: colors.muted }]}>
            {show === 'blocked' ? 'Nothing blocked yet.' : 'No lookups yet.'}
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
              <View style={styles.domainRow}>
                <Text
                  style={[
                    styles.domain,
                    { color: colors.text },
                    !!event.blocked && styles.struck,
                  ]}
                  numberOfLines={1}
                >
                  {event.domain}
                </Text>
                {event.blocked ? (
                  <Tag text="BLOCKED" color={colors.danger} />
                ) : null}
              </View>
              <Text
                style={[styles.meta, { color: colors.muted }]}
                numberOfLines={1}
              >
                {clockTime(event.time)} · {label} · {event.type}
                {event.blocked ? ` · ${event.blocked}` : ''}
                {!event.blocked && event.rcode === RCODE_NXDOMAIN
                  ? ' · not found'
                  : ''}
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
  domainRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  domain: { flexShrink: 1, fontSize: 15 },
  struck: { textDecorationLine: 'line-through' },
  meta: { marginTop: 2, fontSize: 12 },
});
