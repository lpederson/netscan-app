import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { AddressReport, NameSource } from '../analysis/connections';
import { registrableDomain } from '../analysis/domains';
import FindingText from '../components/FindingText';
import {
  Button,
  Card,
  Header,
  SectionTitle,
  SeverityBadge,
  Tag,
} from '../components/ui';
import { clockTime, formatTraffic, plural, timeAgo } from '../format';
import { useBlocking } from '../state/BlockingContext';
import { useNetScan } from '../state/NetScanContext';
import { useColors } from '../theme';

const SOURCE: Record<NameSource, string> = {
  sni: 'sent by the app',
  lookup: 'looked up',
  ptr: 'reverse DNS',
};

/** The latest connections shown. */
const RECENT = 30;

/** Whether connections to the address are blocked, and buttons to change it. */
function AddressBlocking({
  address,
  app,
}: {
  address: AddressReport;
  app: { uid: number; label: string; packages: string[] } | null;
}) {
  const colors = useColors();
  const blocking = useBlocking();
  const sure = address.names.filter(n => n.source === 'sni').map(n => n.name);
  const hints = address.names
    .filter(n => n.source === 'lookup')
    .map(n => n.name);
  // Across apps, only rules for every app are considered.
  const decision = blocking.explainConnection(
    address.ip,
    sure,
    hints,
    app?.uid ?? -2,
    app?.packages ?? [],
  );
  const blocked = !!decision?.block;
  const forApp = app && { uid: app.uid, label: app.label };
  return (
    <Card>
      <Text
        style={[
          styles.blockState,
          { color: blocked ? colors.danger : colors.muted },
        ]}
      >
        {decision
          ? `${blocked ? 'Blocked' : 'Allowed'} · ${decision.reason}`
          : address.blockedReason
          ? `Last blocked · ${address.blockedReason}`
          : 'Not blocked'}
      </Text>
      <View style={styles.buttons}>
        {decision?.ruleId ? (
          <Button
            kind="plain"
            label="Remove your rule"
            onPress={() => blocking.removeRule(decision.ruleId!)}
          />
        ) : null}
        {!blocked && forApp && (
          <Button
            kind="plain"
            label="Block for this app"
            onPress={() => blocking.setAddressRule(address.ip, 'block', forApp)}
          />
        )}
        {!blocked && (
          <Button
            kind="plain"
            label="Block everywhere"
            onPress={() => blocking.setAddressRule(address.ip, 'block', null)}
          />
        )}
        {blocked && (
          <Button
            kind="plain"
            label={forApp ? 'Allow for this app' : 'Allow everywhere'}
            onPress={() => blocking.setAddressRule(address.ip, 'allow', forApp)}
          />
        )}
      </View>
      <Text style={[styles.line, { color: colors.muted }]}>
        Blocks new connections to this address
        {blocking.settings.enabled ? '' : ' (when blocking is on)'}. Sites often
        share addresses: to block a site, block its domain instead.
      </Text>
    </Card>
  );
}

export default function AddressScreen({
  ip,
  uid,
  onBack,
  onOpenApp,
}: {
  ip: string;
  /** Only this app's connections; all apps' if undefined. */
  uid?: number;
  onBack: () => void;
  onOpenApp: (uid: number) => void;
}) {
  const colors = useColors();
  const { report, connections, setTrusted } = useNetScan();
  const app = uid === undefined ? null : report.apps.find(a => a.uid === uid);
  const address = (app ? app.addresses : report.addresses).find(
    a => a.ip === ip,
  );
  const label = (id: number) =>
    report.apps.find(a => a.uid === id)?.label ?? `App ${id}`;

  if (!address) {
    return (
      <SafeAreaView
        style={[styles.fill, { backgroundColor: colors.background }]}
      >
        <View style={styles.content}>
          <Header title={ip} onBack={onBack} />
          <Text style={{ color: colors.muted }}>
            No connections to this address recorded.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const recent = connections
    .filter(c => c.ip === ip && (uid === undefined || c.uid === uid))
    .slice(-RECENT)
    .reverse();
  const site = address.names.find(n => n.source !== 'ptr')?.name;

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Header title={address.name ?? ip} onBack={onBack} />
        <Card>
          <View style={styles.row}>
            <Text style={[styles.ip, { color: colors.text }]} selectable>
              {ip}
            </Text>
            <SeverityBadge
              severity={address.trusted ? null : address.severity}
            />
          </View>
          <Text style={[styles.line, { color: colors.muted }]}>
            {address.local
              ? 'On your phone or local network'
              : 'On the internet'}
            {app ? ` · ${app.label}` : ''}
          </Text>
          {address.names.length === 0 ? (
            <Text style={[styles.line, { color: colors.muted }]}>
              No name: no lookup gave this address, no name was sent, and it has
              no reverse-DNS name (yet).
            </Text>
          ) : (
            address.names.map(n => (
              <Text
                key={`${n.source} ${n.name}`}
                style={[styles.line, { color: colors.text }]}
              >
                {n.name}{' '}
                <Text style={{ color: colors.muted }}>
                  ({SOURCE[n.source]})
                </Text>
              </Text>
            ))
          )}
          <Text style={[styles.line, { color: colors.muted }]}>
            {address.protocols.join('/').toUpperCase()} port
            {address.ports.length > 1 ? 's' : ''} {address.ports.join(', ')}
          </Text>
          <Text style={[styles.line, { color: colors.muted }]}>
            {plural(address.connections, 'connection')}
            {address.open > 0 ? ` (${address.open} open)` : ''} ·{' '}
            {formatTraffic(address.bytesOut, address.bytesIn)}
          </Text>
          <Text style={[styles.line, { color: colors.muted }]}>
            First {timeAgo(address.firstSeen)}, last {timeAgo(address.lastSeen)}
          </Text>
          {address.findings.map(f => (
            <FindingText key={f.rule + f.title} finding={f} />
          ))}
          {site && (address.severity || address.trusted) ? (
            <View style={styles.trust}>
              <Button
                kind="plain"
                label={
                  address.trusted
                    ? `Stop trusting ${registrableDomain(site)}`
                    : `Trust ${registrableDomain(site)}`
                }
                onPress={() => {
                  setTrusted(site, !address.trusted).catch(e =>
                    console.warn('Could not save trusted sites', e),
                  );
                }}
              />
            </View>
          ) : null}
        </Card>

        <SectionTitle>Blocking</SectionTitle>
        <AddressBlocking
          address={address}
          app={
            app
              ? {
                  uid: app.uid,
                  label: app.label,
                  packages: app.info?.packages ?? [],
                }
              : null
          }
        />

        {!app && (
          <>
            <SectionTitle>Apps</SectionTitle>
            <Card>
              {address.uids.map(id => (
                <Pressable
                  key={id}
                  accessibilityRole="button"
                  onPress={() => onOpenApp(id)}
                  style={styles.appRow}
                >
                  <Text style={[styles.appName, { color: colors.text }]}>
                    {label(id)} ›
                  </Text>
                </Pressable>
              ))}
            </Card>
          </>
        )}

        <SectionTitle>Recent connections</SectionTitle>
        <Card>
          {recent.map(c => (
            <View
              key={c.id}
              style={[styles.connection, { borderBottomColor: colors.border }]}
            >
              <View style={styles.row}>
                <Text style={[styles.connectionTitle, { color: colors.text }]}>
                  {clockTime(c.time)} · {c.protocol.toUpperCase()} {c.port}
                  {app ? '' : ` · ${label(c.uid)}`}
                </Text>
                {c.blocked ? (
                  <Tag text="BLOCKED" color={colors.danger} />
                ) : null}
                {!c.blocked && c.end === null ? (
                  <Tag text="OPEN" color={colors.good} />
                ) : null}
              </View>
              <Text style={[styles.line, { color: colors.muted }]}>
                {c.blocked ??
                  `${formatTraffic(c.bytesOut, c.bytesIn)}${
                    c.sni ? ` · ${c.sni}` : ''
                  }${c.error ? ` · ${c.error}` : ''}`}
              </Text>
            </View>
          ))}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ip: { flex: 1, fontSize: 17, fontWeight: '600' },
  line: { marginTop: 6, fontSize: 13, lineHeight: 18 },
  blockState: { fontSize: 14, fontWeight: '600' },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 2 },
  trust: { marginTop: 8, alignItems: 'flex-start' },
  appRow: { paddingVertical: 8 },
  appName: { fontSize: 15, fontWeight: '600' },
  connection: {
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  connectionTitle: { flex: 1, fontSize: 14 },
});
