import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../components/ui';
import { useColors } from '../theme';

const POINTS = [
  {
    title: 'See who your apps talk to',
    body: 'Every time an app connects to a server, it first asks DNS for the server’s address. NetScan records each DNS request and which app made it.',
  },
  {
    title: 'Spot suspicious behaviour',
    body: 'DNS requests are checked against known trackers, location-data brokers, stalkerware and servers malware favours, and for patterns malware leaves.',
  },
  {
    title: 'Stays on your phone',
    body: 'NetScan uses Android’s VPN feature only to see DNS requests on the phone itself. Nothing is sent to anyone, and your other traffic is untouched.',
  },
];

/** Shown on the first launch only. */
export default function WelcomeScreen({
  onContinue,
}: {
  onContinue: () => void;
}) {
  const colors = useColors();
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.icon}>🛡️</Text>
        <Text style={[styles.title, { color: colors.text }]}>NetScan</Text>
        <Text style={[styles.subtitle, { color: colors.muted }]}>
          Network activity monitor for your phone
        </Text>
        {POINTS.map(point => (
          <View key={point.title} style={styles.point}>
            <Text style={[styles.pointTitle, { color: colors.text }]}>
              {point.title}
            </Text>
            <Text style={[styles.pointBody, { color: colors.muted }]}>
              {point.body}
            </Text>
          </View>
        ))}
        <View style={styles.button}>
          <Button label="Get started" onPress={onContinue} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 24, paddingTop: 48 },
  icon: { fontSize: 56, textAlign: 'center' },
  title: {
    marginTop: 12,
    fontSize: 32,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  subtitle: { marginTop: 4, fontSize: 16, textAlign: 'center' },
  point: { marginTop: 28 },
  pointTitle: { fontSize: 17, fontWeight: '600' },
  pointBody: { marginTop: 4, fontSize: 15, lineHeight: 21 },
  button: { marginTop: 40 },
});
