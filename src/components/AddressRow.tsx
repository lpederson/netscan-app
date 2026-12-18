import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { AddressReport } from '../analysis/connections';
import { formatTraffic, plural, timeAgo } from '../format';
import { useColors } from '../theme';
import { Card, SeverityBadge, Tag } from './ui';

/** Ports as "443", "443, 80" or "443, 80 +3". */
export function portList(ports: number[]): string {
  const shown = ports.slice(0, 2).join(', ');
  return ports.length > 2 ? `${shown} +${ports.length - 2}` : shown;
}

/** One address in a list: its name, the address, data, and a severity. */
export default function AddressRow({
  address,
  onPress,
  appCount,
}: {
  address: AddressReport;
  onPress: () => void;
  /** Shown in lists across apps. */
  appCount?: number;
}) {
  const colors = useColors();
  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={address.name ?? address.ip}
        onPress={onPress}
        style={({ pressed }) => pressed && styles.pressed}
      >
        <View style={styles.row}>
          <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
            {address.name ?? address.ip}
          </Text>
          {address.blocked > 0 && <Tag text="BLOCKED" color={colors.danger} />}
          {address.trusted ? (
            <Text style={[styles.trusted, { color: colors.good }]}>
              Trusted
            </Text>
          ) : (
            <SeverityBadge severity={address.severity} />
          )}
        </View>
        <Text style={[styles.meta, { color: colors.muted }]} numberOfLines={1}>
          {address.name ? `${address.ip} · ` : ''}
          {address.protocols.join('/').toUpperCase()} {portList(address.ports)}
          {address.local ? ' · local network' : ''}
        </Text>
        <Text style={[styles.meta, { color: colors.muted }]} numberOfLines={1}>
          {plural(address.connections, 'connection')}
          {address.open > 0 ? ` (${address.open} open)` : ''} ·{' '}
          {formatTraffic(address.bytesOut, address.bytesIn)} ·{' '}
          {timeAgo(address.lastSeen)}
          {appCount && appCount > 1 ? ` · ${appCount} apps` : ''}
        </Text>
      </Pressable>
    </Card>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 15, fontWeight: '600' },
  trusted: { fontSize: 12, fontWeight: '700' },
  meta: { marginTop: 3, fontSize: 13 },
});
