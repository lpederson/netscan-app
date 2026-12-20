import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import AppRow from '../components/AppRow';
import { Button, Card, Header, SectionTitle } from '../components/ui';
import {
  clockTime,
  formatTraffic,
  plural,
  shortDate,
  timeAgo,
} from '../format';
import * as NetScan from '../native/netscan';
import { useBlocking } from '../state/BlockingContext';
import {
  MAX_CONNECTIONS,
  MAX_EVENTS,
  useNetScan,
} from '../state/NetScanContext';
import { useColors } from '../theme';

/** Apps shown on the dashboard; the rest are under All apps. */
const TOP_APPS = 5;

export default function DashboardScreen({
  onOpenBlocking,
  onOpenBlocked,
  onOpenApps,
  onOpenApp,
  onOpenActivity,
  onOpenAddresses,
  onOpenSettings,
}: {
  onOpenBlocking: () => void;
  onOpenBlocked: () => void;
  onOpenApps: (flagged?: boolean) => void;
  onOpenApp: (uid: number) => void;
  onOpenActivity: (
    view?: 'lookups' | 'connections',
    show?: 'all' | 'flagged' | 'blocked',
  ) => void;
  onOpenAddresses: (show?: 'all' | 'flagged' | 'blocked') => void;
  onOpenSettings: () => void;
}) {
  const colors = useColors();
  const { status, report, error, busy, start, stop, refresh } = useNetScan();
  const { settings: blockSettings } = useBlocking();
  const blockPaused =
    blockSettings.enabled && blockSettings.pausedUntil > Date.now();
  const blockSummary = !blockSettings.enabled
    ? 'Off'
    : blockPaused
    ? `Paused until ${clockTime(blockSettings.pausedUntil).slice(0, 5)}`
    : [
        plural(blockSettings.categories.length, 'category', 'categories'),
        plural(blockSettings.lists.filter(l => l.enabled).length, 'list'),
        plural(blockSettings.rules.filter(r => r.enabled).length, 'rule'),
      ].join(' · ');
  const running = !!status?.running;
  const flagged = report.apps.filter(a => a.severity).slice(0, TOP_APPS);

  // Sums come from the native totals, which count past the kept history.
  const totals = status?.totals ?? null;
  const sums = {
    apps: Math.max(report.apps.length, totals?.apps ?? 0),
    lookups: Math.max(report.totalLookups, totals?.lookups ?? 0),
    connections: Math.max(report.totalConnections, totals?.connections ?? 0),
    blocked: Math.max(
      report.totalBlocked,
      totals ? totals.lookupsBlocked + totals.connectionsBlocked : 0,
    ),
    bytesOut: Math.max(report.bytesOut, totals?.bytesOut ?? 0),
    bytesIn: Math.max(report.bytesIn, totals?.bytesIn ?? 0),
  };
  const trimmed =
    sums.lookups > report.totalLookups ||
    sums.connections > report.totalConnections;

  // Each number opens the screen that lists what it counts.
  const stats: {
    label: string;
    value: number;
    alert?: boolean;
    open: () => void;
  }[] = [
    { label: 'Apps seen', value: sums.apps, open: () => onOpenApps() },
    {
      label: 'Lookups',
      value: sums.lookups,
      open: () => onOpenActivity('lookups'),
    },
    {
      label: 'Suspicious apps',
      value: report.flaggedApps,
      alert: true,
      open: () => onOpenApps(true),
    },
    {
      label: 'Flagged domains',
      value: report.flaggedDomains,
      alert: true,
      open: () => onOpenActivity('lookups', 'flagged'),
    },
  ];
  // Connections are recorded in "All connections" mode.
  const showConnections = sums.connections > 0 || status?.mode !== 'dns';
  if (showConnections) {
    stats.push(
      {
        label: 'Connections',
        value: sums.connections,
        open: () => onOpenActivity('connections'),
      },
      {
        label: 'Flagged addresses',
        value: report.flaggedAddresses,
        alert: true,
        open: () => onOpenAddresses('flagged'),
      },
    );
  }

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Header
          title="NetScan"
          right={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Settings"
              onPress={onOpenSettings}
              hitSlop={8}
              style={({ pressed }) => [
                styles.iconButton,
                { backgroundColor: colors.card },
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.icon}>⚙️</Text>
            </Pressable>
          }
        />

        <Card>
          <View style={styles.statusRow}>
            <View
              style={[
                styles.dot,
                { backgroundColor: running ? colors.good : colors.muted },
              ]}
            />
            <Text style={[styles.statusText, { color: colors.text }]}>
              {status && !status.available
                ? 'NetScan needs Android'
                : running
                ? 'Service active'
                : 'Service off'}
            </Text>
          </View>
          <Text style={[styles.statusDetail, { color: colors.muted }]}>
            {running && status?.startedAt
              ? `Started ${timeAgo(status.startedAt)}. ${
                  status.capturing
                    ? 'Every connection from every app'
                    : 'Every lookup by every app'
                } passes through NetScan, is recorded and can be blocked.`
              : 'Start the service to see which servers your apps contact and to block them.'}
          </Text>
          {status?.privateDnsStrict && running ? (
            <Text style={[styles.warning, { color: colors.severity.medium }]}>
              Private DNS is set to a provider in Android settings, so most
              lookups bypass NetScan. Set Settings › Network › Private DNS to
              Off or Automatic while the service is active.
            </Text>
          ) : null}
          {running && status && !status.notificationsAllowed ? (
            <View style={styles.notice}>
              <Text style={[styles.warning, { color: colors.severity.medium }]}>
                Notifications are off for NetScan, so you won’t see that the
                service is active, its numbers and buttons, or alerts.
              </Text>
              <Button
                kind="plain"
                label="Turn on notifications"
                onPress={async () => {
                  if (!(await NetScan.requestNotifications())) {
                    await NetScan.openNotificationSettings();
                  }
                  await refresh();
                }}
              />
            </View>
          ) : null}
          {status?.lastError ? (
            <Text style={[styles.warning, { color: colors.danger }]}>
              {status.lastError}
            </Text>
          ) : null}
          {error ? (
            <Text style={[styles.warning, { color: colors.danger }]}>
              {error}
            </Text>
          ) : null}
          {status?.available !== false && (
            <View style={styles.statusButton}>
              <Button
                label={running ? 'Stop service' : 'Start service'}
                kind={running ? 'danger' : 'primary'}
                disabled={busy || !status}
                onPress={running ? stop : start}
              />
            </View>
          )}
        </Card>

        <View style={styles.grid}>
          {stats.map(stat => (
            <Card
              key={stat.label}
              style={styles.stat}
              onPress={stat.open}
              accessibilityLabel={`${stat.label}: ${stat.value}`}
            >
              <Text style={[styles.statLabel, { color: colors.muted }]}>
                {stat.label} ›
              </Text>
              <Text
                style={[
                  styles.statValue,
                  {
                    color:
                      stat.alert && stat.value > 0
                        ? colors.severity.high
                        : colors.text,
                  },
                ]}
              >
                {stat.value.toLocaleString()}
              </Text>
            </Card>
          ))}
        </View>

        {trimmed && totals ? (
          <Text style={[styles.totalsNote, { color: colors.muted }]}>
            Totals since {shortDate(totals.since)}. Details are kept for the
            latest {MAX_EVENTS.toLocaleString()} lookups and{' '}
            {MAX_CONNECTIONS.toLocaleString()} connections.
          </Text>
        ) : null}

        <Card onPress={onOpenBlocking} accessibilityLabel="Blocking">
          <View style={styles.blockingRow}>
            <Text style={[styles.linkText, { color: colors.text }]}>
              Blocking ›
            </Text>
            <Text
              style={[
                styles.blockedCount,
                {
                  color: sums.blocked > 0 ? colors.danger : colors.muted,
                },
              ]}
            >
              {plural(sums.blocked, 'blocked', 'blocked')}
            </Text>
          </View>
          <Text style={[styles.statusDetail, { color: colors.muted }]}>
            {blockSummary}
          </Text>
        </Card>

        <Card onPress={onOpenBlocked} style={styles.link}>
          <Text style={[styles.linkText, { color: colors.text }]}>
            Blocked requests ›
          </Text>
        </Card>

        <SectionTitle>Apps to review</SectionTitle>
        {flagged.length === 0 ? (
          <Card>
            <Text style={{ color: colors.muted }}>
              {report.totalLookups === 0
                ? 'Nothing recorded yet. Start the service and use your phone as usual.'
                : 'Nothing suspicious so far.'}
            </Text>
          </Card>
        ) : (
          flagged.map(app => (
            <AppRow
              key={app.uid}
              app={app}
              onPress={() => onOpenApp(app.uid)}
            />
          ))
        )}

        <Card onPress={() => onOpenApps()} style={styles.link}>
          <Text style={[styles.linkText, { color: colors.text }]}>
            All apps ›
          </Text>
        </Card>
        {showConnections && (
          <Card onPress={() => onOpenAddresses()} style={styles.link}>
            <View style={styles.blockingRow}>
              <Text style={[styles.linkText, { color: colors.text }]}>
                Addresses ›
              </Text>
              <Text style={[styles.traffic, { color: colors.muted }]}>
                {formatTraffic(sums.bytesOut, sums.bytesIn)}
              </Text>
            </View>
          </Card>
        )}
        <Card onPress={() => onOpenActivity()} style={styles.link}>
          <Text style={[styles.linkText, { color: colors.text }]}>
            Live activity ›
          </Text>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  totalsNote: { fontSize: 12, marginBottom: 12, marginHorizontal: 4 },
  fill: { flex: 1 },
  content: { padding: 20 },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: { fontSize: 20 },
  pressed: { opacity: 0.6 },
  statusRow: { flexDirection: 'row', alignItems: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5, marginRight: 8 },
  statusText: { fontSize: 20, fontWeight: '600' },
  statusDetail: { marginTop: 6, fontSize: 14 },
  warning: { marginTop: 10, fontSize: 14, lineHeight: 19 },
  notice: { alignItems: 'flex-start' },
  statusButton: { marginTop: 16 },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  stat: { width: '48.5%' },
  statLabel: { fontSize: 14 },
  statValue: { marginTop: 6, fontSize: 26, fontWeight: '600' },
  link: { marginTop: 4 },
  linkText: { fontSize: 17, fontWeight: '600' },
  blockingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  blockedCount: { fontSize: 15, fontWeight: '600' },
  traffic: { fontSize: 14 },
});
