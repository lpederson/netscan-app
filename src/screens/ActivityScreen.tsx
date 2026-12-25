import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { normalize } from '../analysis/domains';
import type { AddressReport } from '../analysis/connections';
import type { DomainReport } from '../analysis/report';
import { maxSeverity, type Severity } from '../analysis/rules';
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
  rowUid,
  type FeedRow,
  type Group,
} from '../components/feed';
import { Header, Segmented } from '../components/ui';
import { useNetScan } from '../state/NetScanContext';
import { useColors } from '../theme';

/** The feed shows this many rows. */
const FEED_SIZE = 300;
/** Requests read to fill the feed (several can share a row). */
const SCAN_SIZE = FEED_SIZE * 4;
/** Requests for one name by one app this close together share a row. */
const GROUP_MS = 10_000;

type Row = FeedRow & { label: string; severity: Severity | null };

export default function ActivityScreen({
  onBack,
  onOpenApp,
  onOpenAddress,
  initialShow = 'all',
}: {
  onBack: () => void;
  onOpenApp: (uid: number) => void;
  onOpenAddress: (ip: string, uid: number) => void;
  initialShow?: 'all' | 'flagged' | 'blocked';
}) {
  const colors = useColors();
  const { events, connections, report } = useNetScan();
  const [show, setShow] = useState(initialShow);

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

  // DNS and IP requests in one feed, newest first.
  const feed = useMemo((): Group<Row>[] => {
    const rows: Row[] = [];
    let e = events.length - 1;
    let c = connections.length - 1;
    while ((e >= 0 || c >= 0) && rows.length < SCAN_SIZE) {
      const takeEvent =
        c < 0 || (e >= 0 && events[e].time >= connections[c].time);
      if (takeEvent) {
        const event = events[e--];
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
            label:
              found?.label ?? lookup.labels.get(event.uid) ?? 'Unknown app',
            severity,
          });
        }
      } else {
        const connection = connections[c--];
        const address = lookup.addresses.get(
          `${connection.uid} ${connection.ip}`,
        );
        const severity = address && !address.trusted ? address.severity : null;
        if (
          show === 'all' ||
          (show === 'flagged' && severity) ||
          (show === 'blocked' && connection.blocked)
        ) {
          rows.push({
            kind: 'connection',
            key: `c${connection.id}`,
            connection,
            label: lookup.labels.get(connection.uid) ?? 'Unknown app',
            severity,
          });
        }
      }
    }
    // An app's A, AAAA and IP requests for one name become one row.
    return groupRows(
      rows,
      row => `${rowUid(row)} ${rowName(row)}`,
      GROUP_MS,
      FEED_SIZE,
    );
  }, [events, connections, lookup, show]);

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <FlatList
        contentContainerStyle={styles.content}
        data={feed}
        keyExtractor={visit => visit.key}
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
            {show === 'blocked'
              ? 'Nothing blocked yet.'
              : show === 'flagged'
              ? 'Nothing flagged yet.'
              : 'No requests yet. They are recorded while the service is active.'}
          </Text>
        }
        renderItem={({ item: visit }) => {
          const severity = maxSeverity(visit.rows.map(r => r.severity));
          const blocked = visit.rows.some(rowBlocked);
          // The IP request says the most (address, port, data); else DNS.
          const ip = visit.rows.find(r => r.kind === 'connection');
          if (ip && ip.kind === 'connection') {
            const c = ip.connection;
            return (
              <FeedItem
                severity={severity}
                title={connectionTitle(c)}
                struck={blocked}
                tag={blocked ? 'BLOCKED' : c.end === null ? 'OPEN' : null}
                meta={connectionMeta(c, ip.label)}
                onPress={() => onOpenAddress(c.ip, c.uid)}
              />
            );
          }
          const first = visit.rows[0];
          if (first.kind !== 'lookup') return null;
          const types = lookupTypes(visit.rows);
          return (
            <FeedItem
              severity={severity}
              title={first.event.domain}
              struck={blocked}
              tag={blocked ? 'BLOCKED' : null}
              meta={lookupMeta({ ...first.event, type: types }, first.label)}
              onPress={() => onOpenApp(first.event.uid)}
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
  filter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  empty: { marginTop: 24, textAlign: 'center' },
});
