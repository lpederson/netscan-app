import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { normalize } from '../analysis/domains';
import { connectionService, type AddressReport } from '../analysis/connections';
import type { DomainReport } from '../analysis/report';
import { Header, Segmented, Tag } from '../components/ui';
import { clockTime, formatTraffic } from '../format';
import {
  RCODE_NXDOMAIN,
  RCODE_NO_ANSWER,
  type Connection,
  type LookupEvent,
} from '../native/netscan';
import type { Severity } from '../analysis/rules';
import { useNetScan } from '../state/NetScanContext';
import { useColors } from '../theme';

/** The feed shows this many of the latest lookups. */
const FEED_SIZE = 300;

type Row =
  | {
      kind: 'lookup';
      key: string;
      event: LookupEvent;
      label: string;
      severity: Severity | null;
    }
  | {
      kind: 'connection';
      key: string;
      connection: Connection;
      label: string;
      severity: Severity | null;
    };

function lookupMeta(event: LookupEvent, label: string): string {
  return [
    clockTime(event.time),
    label,
    event.type,
    event.blocked,
    !event.blocked && event.rcode === RCODE_NXDOMAIN ? 'not found' : null,
    event.rcode === RCODE_NO_ANSWER ? 'no answer' : null,
    event.server ? `via ${event.server}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

function connectionMeta(c: Connection, label: string): string {
  const named = c.sni ?? c.lookup ?? c.ptr;
  return [
    clockTime(c.time),
    label,
    `${named ? `${c.ip} ` : ''}${connectionService(c)}`,
    c.blocked ?? formatTraffic(c.bytesOut, c.bytesIn),
    c.error,
  ]
    .filter(Boolean)
    .join(' · ');
}

function FeedItem({
  severity,
  title,
  struck,
  tag,
  meta,
  onPress,
}: {
  severity: Severity | null;
  title: string;
  struck: boolean;
  tag: 'BLOCKED' | 'OPEN' | null;
  meta: string;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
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
              struck && styles.struck,
            ]}
            numberOfLines={1}
          >
            {title}
          </Text>
          {tag ? (
            <Tag
              text={tag}
              color={tag === 'BLOCKED' ? colors.danger : colors.good}
            />
          ) : null}
        </View>
        <Text style={[styles.meta, { color: colors.muted }]} numberOfLines={1}>
          {meta}
        </Text>
      </View>
    </Pressable>
  );
}

export default function ActivityScreen({
  onBack,
  onOpenApp,
  onOpenAddress,
}: {
  onBack: () => void;
  onOpenApp: (uid: number) => void;
  onOpenAddress: (ip: string, uid: number) => void;
}) {
  const colors = useColors();
  const { events, connections, report } = useNetScan();
  const [show, setShow] = useState<'all' | 'flagged' | 'blocked'>('all');
  const [view, setView] = useState<'lookups' | 'connections'>('lookups');

  const lookup = useMemo(() => {
    const map = new Map<string, { label: string; domain: DomainReport }>();
    const addresses = new Map<string, AddressReport>();
    for (const app of report.apps) {
      for (const domain of app.domains) {
        map.set(`${app.uid} ${domain.domain}`, { label: app.label, domain });
      }
      for (const address of app.addresses) {
        addresses.set(`${app.uid} ${address.ip}`, address);
      }
    }
    const labels = new Map(report.apps.map(a => [a.uid, a.label]));
    return { domains: map, addresses, labels };
  }, [report]);

  const feed = useMemo((): Row[] => {
    const rows: Row[] = [];
    if (view === 'connections') {
      for (
        let i = connections.length - 1;
        i >= 0 && rows.length < FEED_SIZE;
        i--
      ) {
        const c = connections[i];
        const address = lookup.addresses.get(`${c.uid} ${c.ip}`);
        const severity = address && !address.trusted ? address.severity : null;
        if (
          show === 'all' ||
          (show === 'flagged' && severity) ||
          (show === 'blocked' && c.blocked)
        ) {
          rows.push({
            kind: 'connection',
            key: `c${c.id}`,
            connection: c,
            label: lookup.labels.get(c.uid) ?? 'Unknown app',
            severity,
          });
        }
      }
      return rows;
    }
    for (let i = events.length - 1; i >= 0 && rows.length < FEED_SIZE; i--) {
      const event = events[i];
      const found = lookup.domains.get(
        `${event.uid} ${normalize(event.domain)}`,
      );
      const severity =
        found && !found.domain.trusted ? found.domain.severity : null;
      if (
        show === 'all' ||
        (show === 'flagged' && severity) ||
        (show === 'blocked' && event.blocked)
      ) {
        rows.push({
          kind: 'lookup',
          key: `l${event.id}`,
          event,
          label: found?.label ?? 'Unknown app',
          severity,
        });
      }
    }
    return rows;
  }, [events, connections, lookup, show, view]);

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <FlatList
        contentContainerStyle={styles.content}
        data={feed}
        keyExtractor={row => row.key}
        ListHeaderComponent={
          <>
            <Header title="Activity" onBack={onBack} />
            <View style={styles.filter}>
              <Segmented
                label="View"
                options={[
                  { value: 'lookups', label: 'Lookups' },
                  { value: 'connections', label: 'Connections' },
                ]}
                value={view}
                onChange={setView}
              />
            </View>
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
            {show === 'blocked'
              ? 'Nothing blocked yet.'
              : view === 'lookups'
              ? 'No lookups yet.'
              : 'No connections yet. They are recorded while monitoring in “All connections” mode.'}
          </Text>
        }
        renderItem={({ item }) =>
          item.kind === 'connection' ? (
            <FeedItem
              severity={item.severity}
              title={
                item.connection.sni ??
                item.connection.lookup ??
                item.connection.ptr ??
                item.connection.ip
              }
              struck={!!item.connection.blocked}
              tag={
                item.connection.blocked
                  ? 'BLOCKED'
                  : item.connection.end === null
                  ? 'OPEN'
                  : null
              }
              meta={connectionMeta(item.connection, item.label)}
              onPress={() =>
                onOpenAddress(item.connection.ip, item.connection.uid)
              }
            />
          ) : (
            <FeedItem
              severity={item.severity}
              title={item.event.domain}
              struck={!!item.event.blocked}
              tag={item.event.blocked ? 'BLOCKED' : null}
              meta={lookupMeta(item.event, item.label)}
              onPress={() => onOpenApp(item.event.uid)}
            />
          )
        }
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
