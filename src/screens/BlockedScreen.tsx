import { useMemo } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  FeedItem,
  connectionMeta,
  connectionTitle,
  lookupMeta,
} from '../components/FeedItem';
import {
  groupRows,
  lookupTypes,
  rowBlocked,
  rowName,
  rowTime,
  rowUid,
  type FeedRow,
} from '../components/feed';
import { Card, Header, SectionTitle } from '../components/ui';
import { useBlocking } from '../state/BlockingContext';
import { useNetScan } from '../state/NetScanContext';
import { useColors } from '../theme';

/** At most this many blocked requests are listed. */
const LIST_SIZE = 300;

/** Like requests this close together are shown as one row. */
const MERGE_MS = 60_000;

/** The same request again: same kind, server, app and reason. */
const repeatKey = (row: FeedRow) =>
  [row.kind, rowName(row), rowUid(row), rowBlocked(row)].join('\n');

/** Everything that was blocked, lookups and connections, newest first. */
export default function BlockedScreen({
  onBack,
  onOpenApp,
  onOpenAddress,
}: {
  onBack: () => void;
  onOpenApp: (uid: number) => void;
  onOpenAddress: (ip: string, uid: number) => void;
}) {
  const colors = useColors();
  const { events, connections, report, status } = useNetScan();
  const { settings } = useBlocking();

  const labels = useMemo(
    () => new Map(report.apps.map(a => [a.uid, a.label])),
    [report],
  );

  const all = useMemo((): FeedRow[] => {
    const rows: FeedRow[] = [];
    for (const event of events) {
      if (event.blocked) {
        rows.push({ kind: 'lookup', key: `l${event.id}`, event });
      }
    }
    for (const connection of connections) {
      if (connection.blocked) {
        rows.push({ kind: 'connection', key: `c${connection.id}`, connection });
      }
    }
    return rows.sort((a, b) => rowTime(b) - rowTime(a));
  }, [events, connections]);

  /** The servers blocked most often, and how many apps tried them. */
  const top = useMemo(() => {
    const counts = new Map<string, { count: number; apps: Set<number> }>();
    for (const row of all) {
      const name = rowName(row);
      const entry = counts.get(name) ?? { count: 0, apps: new Set() };
      entry.count++;
      entry.apps.add(rowUid(row));
      counts.set(name, entry);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
      .slice(0, 5);
  }, [all]);

  // One visit to a site doesn't fill the screen.
  const list = useMemo(
    () => groupRows(all, repeatKey, MERGE_MS, LIST_SIZE),
    [all],
  );

  let note: string | null = null;
  if (!settings.enabled) {
    note = 'Blocking is off, so nothing new is blocked.';
  } else if (!status?.running) {
    note = 'The service is off, so nothing new is blocked.';
  }

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <FlatList
        contentContainerStyle={styles.content}
        data={list}
        keyExtractor={group => group.key}
        ListHeaderComponent={
          <>
            <Header title="Blocked" onBack={onBack} />
            <Card>
              <Text style={[styles.total, { color: colors.text }]}>
                {all.length === 0
                  ? 'Nothing blocked yet'
                  : `${all.length} blocked`}
              </Text>
              <Text style={[styles.detail, { color: colors.muted }]}>
                Of the requests NetScan has kept.
              </Text>
              {note ? (
                <Text
                  style={[styles.detail, { color: colors.severity.medium }]}
                >
                  {note}
                </Text>
              ) : null}
            </Card>
            {top.length > 0 && (
              <>
                <SectionTitle>Blocked most</SectionTitle>
                <Card>
                  {top.map(([name, entry]) => (
                    <View key={name} style={styles.topRow}>
                      <Text
                        style={[styles.topName, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {name}
                      </Text>
                      <Text style={[styles.detail, { color: colors.muted }]}>
                        {`${entry.count}× · ${entry.apps.size} ${
                          entry.apps.size === 1 ? 'app' : 'apps'
                        }`}
                      </Text>
                    </View>
                  ))}
                </Card>
              </>
            )}
            {all.length > 0 && <SectionTitle>Latest</SectionTitle>}
          </>
        }
        ListEmptyComponent={
          <Text style={[styles.empty, { color: colors.muted }]}>
            When NetScan blocks a request, it shows here.
          </Text>
        }
        renderItem={({ item: group }) => {
          const item = group.rows[0];
          const label = labels.get(rowUid(item)) ?? 'Unknown app';
          return item.kind === 'lookup' ? (
            <FeedItem
              severity={null}
              title={item.event.domain}
              struck
              tag="BLOCKED"
              count={group.rows.length}
              meta={lookupMeta(
                { ...item.event, type: lookupTypes(group.rows) },
                label,
              )}
              onPress={() => onOpenApp(item.event.uid)}
            />
          ) : (
            <FeedItem
              severity={null}
              title={connectionTitle(item.connection)}
              struck
              tag="BLOCKED"
              count={group.rows.length}
              meta={connectionMeta(item.connection, label)}
              onPress={() =>
                onOpenAddress(item.connection.ip, item.connection.uid)
              }
            />
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 20 },
  total: { fontSize: 20, fontWeight: '600' },
  detail: { marginTop: 4, fontSize: 13 },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 4,
  },
  topName: { flexShrink: 1, fontSize: 15 },
  empty: { marginTop: 24, textAlign: 'center' },
});
