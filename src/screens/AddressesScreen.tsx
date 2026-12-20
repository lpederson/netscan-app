import { useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import AddressRow from '../components/AddressRow';
import { Header, Segmented } from '../components/ui';
import { formatTraffic, plural } from '../format';
import { useNetScan } from '../state/NetScanContext';
import { useColors } from '../theme';

/** Every address apps have connected to. */
export default function AddressesScreen({
  onBack,
  onOpenAddress,
  initialShow = 'all',
}: {
  onBack: () => void;
  onOpenAddress: (ip: string) => void;
  initialShow?: 'all' | 'flagged' | 'blocked';
}) {
  const colors = useColors();
  const { report } = useNetScan();
  const [show, setShow] = useState(initialShow);
  const addresses = report.addresses.filter(
    a =>
      show === 'all' ||
      (show === 'flagged' && a.severity && !a.trusted) ||
      (show === 'blocked' && a.blocked > 0),
  );
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <FlatList
        contentContainerStyle={styles.content}
        data={addresses}
        keyExtractor={a => a.ip}
        ListHeaderComponent={
          <>
            <Header title="Addresses" onBack={onBack} />
            <Text style={[styles.summary, { color: colors.muted }]}>
              {plural(report.addresses.length, 'address', 'addresses')} ·{' '}
              {plural(report.totalConnections, 'connection')} ·{' '}
              {formatTraffic(report.bytesOut, report.bytesIn)}
            </Text>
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
            {report.totalConnections === 0
              ? 'No connections yet. Connections are recorded while the service is active in “All connections” mode (Settings).'
              : 'None.'}
          </Text>
        }
        renderItem={({ item }) => (
          <AddressRow
            address={item}
            appCount={item.uids.length}
            onPress={() => onOpenAddress(item.ip)}
          />
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 20 },
  summary: { marginBottom: 12, fontSize: 14 },
  filter: { marginBottom: 8 },
  empty: { marginTop: 24, textAlign: 'center', lineHeight: 20 },
});
