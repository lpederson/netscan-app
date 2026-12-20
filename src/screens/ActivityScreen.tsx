import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { normalize } from '../analysis/domains';
import type { AddressReport } from '../analysis/connections';
import type { DomainReport } from '../analysis/report';
import {
  FeedItem,
  connectionMeta,
  connectionTitle,
  lookupMeta,
} from '../components/FeedItem';
import { Header, Segmented } from '../components/ui';
import type { Connection, LookupEvent } from '../native/netscan';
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

export default function ActivityScreen({
  onBack,
  onOpenApp,
  onOpenAddress,
  initialView = 'lookups',
  initialShow = 'all',
}: {
  onBack: () => void;
  onOpenApp: (uid: number) => void;
  onOpenAddress: (ip: string, uid: number) => void;
  initialView?: 'lookups' | 'connections';
  initialShow?: 'all' | 'flagged' | 'blocked';
}) {
  const colors = useColors();
  const { events, connections, report } = useNetScan();
  const [show, setShow] = useState(initialShow);
  const [view, setView] = useState(initialView);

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
              : 'No connections yet. They are recorded while the service is active in “All connections” mode (Settings).'}
          </Text>
        }
        renderItem={({ item }) =>
          item.kind === 'connection' ? (
            <FeedItem
              severity={item.severity}
              title={connectionTitle(item.connection)}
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
});
