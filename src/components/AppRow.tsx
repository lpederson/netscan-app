import { StyleSheet, Text, View } from 'react-native';

import type { AppReport } from '../analysis/report';
import { plural, timeAgo } from '../format';
import { useColors } from '../theme';
import { Card, SeverityBadge } from './ui';

export default function AppRow({
  app,
  onPress,
}: {
  app: AppReport;
  onPress: () => void;
}) {
  const colors = useColors();
  const flagged = app.flaggedDomains;
  return (
    <Card onPress={onPress} accessibilityLabel={app.label}>
      <View style={styles.row}>
        <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
          {app.label}
        </Text>
        <SeverityBadge severity={app.severity} />
      </View>
      <Text style={[styles.meta, { color: colors.muted }]} numberOfLines={1}>
        {plural(app.lookups + app.connections, 'request')} ·{' '}
        {plural(app.domains.length, 'domain')}
        {flagged > 0 ? ` · ${flagged} flagged` : ''} · {timeAgo(app.lastSeen)}
      </Text>
      {app.domains[0]?.severity && !app.domains[0].trusted ? (
        <Text
          style={[
            styles.top,
            { color: colors.severity[app.domains[0].severity] },
          ]}
          numberOfLines={1}
        >
          {app.domains[0].findings[0].title}: {app.domains[0].domain}
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 17, fontWeight: '600' },
  meta: { marginTop: 4, fontSize: 13 },
  top: { marginTop: 6, fontSize: 13 },
});
