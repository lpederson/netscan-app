import { StyleSheet, Text, View } from 'react-native';

import type { Finding } from '../analysis/rules';
import { useColors } from '../theme';

/** A finding's title (in its severity's colour) and explanation. */
export default function FindingText({ finding }: { finding: Finding }) {
  const colors = useColors();
  return (
    <View style={styles.finding}>
      <Text
        style={[styles.title, { color: colors.severity[finding.severity] }]}
      >
        {finding.title}
      </Text>
      <Text style={[styles.detail, { color: colors.text }]}>
        {finding.detail}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  finding: { marginTop: 10 },
  title: { fontSize: 14, fontWeight: '700' },
  detail: { marginTop: 2, fontSize: 14, lineHeight: 19 },
});
