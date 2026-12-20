import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  FeedItem,
  connectionMeta,
  connectionTitle,
  lookupMeta,
} from '../components/FeedItem';
import { Card, Header, Segmented, SectionTitle } from '../components/ui';
import type { Connection, LookupEvent } from '../native/netscan';
import { useBlocking } from '../state/BlockingContext';
import { useNetScan } from '../state/NetScanContext';
import { useColors } from '../theme';

/** At most this many blocked requests are listed. */
const LIST_SIZE = 300;

type Row =
  | { kind: 'lookup'; key: string; time: number; event: LookupEvent }
  | { kind: 'connection'; key: string; time: number; connection: Connection };

const rowName = (row: Row) =>
  row.kind === 'lookup' ? row.event.domain : connectionTitle(row.connection);
const rowUid = (row: Row) =>
  row.kind === 'lookup' ? row.event.uid : row.connection.uid;
const rowReason = (row: Row) =>
  row.kind === 'lookup' ? row.event.blocked : row.connection.blocked;

/** Like requests this close together are shown as one row. */
const MERGE_MS = 60_000;

/** One row on screen: the newest request, and how many like it came just before. */
type Group = { row: Row; count: number; types: string[]; oldest: number };

/**
 * Merges the same request (same kind, server, app and reason) made again
 * within [MERGE_MS], even with others in between, so one visit to a site
 * doesn't fill the screen. [rows] are newest first.
 */
export function mergeRepeats(rows: Row[], limit: number): Group[] {
  const groups: Group[] = [];
  const open = new Map<string, Group>();
  for (const row of rows) {
    const key = [row.kind, rowName(row), rowUid(row), rowReason(row)].join(
      '\n',
    );
    const group = open.get(key);
    if (group && group.oldest - row.time <= MERGE_MS) {
      group.count++;
      group.oldest = row.time;
      if (row.kind === 'lookup' && !group.types.includes(row.event.type)) {
        group.types.push(row.event.type);
      }
      continue;
    }
    if (groups.length === limit) break;
    const fresh: Group = {
      row,
      count: 1,
      types: row.kind === 'lookup' ? [row.event.type] : [],
      oldest: row.time,
    };
    groups.push(fresh);
    open.set(key, fresh);
  }
  return groups;
}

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
  const [show, setShow] = useState<'all' | 'lookups' | 'connections'>('all');

  const labels = useMemo(
    () => new Map(report.apps.map(a => [a.uid, a.label])),
    [report],
  );

  const all = useMemo((): Row[] => {
    const rows: Row[] = [];
    for (const event of events) {
      if (event.blocked) {
        rows.push({
          kind: 'lookup',
          key: `l${event.id}`,
          time: event.time,
          event,
        });
      }
    }
    for (const connection of connections) {
      if (connection.blocked) {
        rows.push({
          kind: 'connection',
          key: `c${connection.id}`,
          time: connection.time,
          connection,
        });
      }
    }
    return rows.sort((a, b) => b.time - a.time);
  }, [events, connections]);

  const lookups = all.filter(r => r.kind === 'lookup').length;
  const blockedConnections = all.length - lookups;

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

  const list = useMemo(
    () =>
      mergeRepeats(
        all.filter(
          r =>
            show === 'all' ||
            (show === 'lookups' ? r.kind === 'lookup' : r.kind !== 'lookup'),
        ),
        LIST_SIZE,
      ),
    [all, show],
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
        keyExtractor={group => group.row.key}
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
                {`${lookups} ${
                  lookups === 1 ? 'lookup' : 'lookups'
                } · ${blockedConnections} ${
                  blockedConnections === 1 ? 'connection' : 'connections'
                }, of what NetScan has kept.`}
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
            <View style={styles.filter}>
              <Segmented
                label="Show"
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'lookups', label: 'Lookups' },
                  { value: 'connections', label: 'Connections' },
                ]}
                value={show}
                onChange={setShow}
              />
            </View>
          </>
        }
        ListEmptyComponent={
          <Text style={[styles.empty, { color: colors.muted }]}>
            {all.length === 0
              ? 'When NetScan blocks a lookup or a connection, it shows here.'
              : 'None of this kind.'}
          </Text>
        }
        renderItem={({ item: group }) => {
          const item = group.row;
          const label = labels.get(rowUid(item)) ?? 'Unknown app';
          return item.kind === 'lookup' ? (
            <FeedItem
              severity={null}
              title={item.event.domain}
              struck
              tag="BLOCKED"
              count={group.count}
              meta={lookupMeta(
                { ...item.event, type: group.types.join(', ') },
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
              count={group.count}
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
  filter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginVertical: 8,
  },
  empty: { marginTop: 24, textAlign: 'center' },
});
