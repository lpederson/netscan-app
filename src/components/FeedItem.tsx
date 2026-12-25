import { Pressable, StyleSheet, Text, View } from 'react-native';

import { connectionService } from '../analysis/connections';
import type { Severity } from '../analysis/rules';
import { clockTime, formatTraffic } from '../format';
import {
  RCODE_NXDOMAIN,
  RCODE_NO_ANSWER,
  type Connection,
  type LookupEvent,
} from '../native/netscan';
import { useColors } from '../theme';
import { Tag } from './ui';

/** The name a connection is shown by: TLS name, looked-up name, PTR, or IP. */
export function connectionTitle(c: Connection): string {
  return c.sni ?? c.lookup ?? c.ptr ?? c.ip;
}

export function lookupMeta(event: LookupEvent, label: string): string {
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

export function connectionMeta(c: Connection, label: string): string {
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

export function FeedItem({
  severity,
  title,
  struck,
  tag,
  meta,
  count = 1,
  onPress,
}: {
  severity: Severity | null;
  title: string;
  struck: boolean;
  tag: 'BLOCKED' | 'OPEN' | null;
  meta: string;
  /** How many like requests this row stands for. */
  count?: number;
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
          {count > 1 ? (
            <Text style={[styles.count, { color: colors.muted }]}>
              ×{count}
            </Text>
          ) : null}
          {tag ? (
            // Pushed to the right edge, so tags line up down the list.
            <View style={styles.tag}>
              <Tag
                text={tag}
                color={tag === 'BLOCKED' ? colors.danger : colors.good}
              />
            </View>
          ) : null}
        </View>
        <Text style={[styles.meta, { color: colors.muted }]} numberOfLines={1}>
          {meta}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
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
  count: { fontSize: 13, fontWeight: '600' },
  tag: { marginLeft: 'auto', paddingLeft: 6 },
});
