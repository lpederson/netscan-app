import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  isSideloaded,
  type AppReport,
  type DomainReport,
} from '../analysis/report';
import { rulePatternFor } from '../blocking/patterns';
import AddressRow from '../components/AddressRow';
import FindingText from '../components/FindingText';
import {
  Button,
  Card,
  Header,
  SectionTitle,
  SeverityBadge,
  Tag,
  ToggleRow,
} from '../components/ui';
import { formatTraffic, plural, timeAgo } from '../format';
import type { AppInfo } from '../native/netscan';
import { useBlocking } from '../state/BlockingContext';
import { useNetScan } from '../state/NetScanContext';
import { useColors } from '../theme';

const STORES: Record<string, string> = {
  'com.android.vending': 'Google Play',
  'com.sec.android.app.samsungapps': 'Galaxy Store',
  'com.huawei.appmarket': 'Huawei AppGallery',
  'com.xiaomi.market': 'Xiaomi GetApps',
  'com.amazon.venezia': 'Amazon Appstore',
};

export function installSource(info: AppInfo | null): string {
  if (!info || info.packages.length === 0) {
    return 'Unknown';
  }
  if (info.installer && STORES[info.installer]) {
    return STORES[info.installer];
  }
  if (isSideloaded(info)) {
    return info.installer ? `Sideloaded (by ${info.installer})` : 'Sideloaded';
  }
  return 'Built into the phone';
}

type AppRef = { uid: number; label: string; packages: string[] };

/** Whether the domain is blocked now, and the buttons to change that. */
function BlockControls({ domain, app }: { domain: DomainReport; app: AppRef }) {
  const colors = useColors();
  const blocking = useBlocking();
  const decision = blocking.explain(domain.domain, app.uid, app.packages);
  // Lists are only known natively: fall back to what happened last time.
  const listBlock =
    !decision &&
    domain.lastBlocked &&
    domain.blockedReason?.startsWith('Blocklist')
      ? domain.blockedReason
      : null;
  const blocked = decision?.block ?? !!listBlock;
  const reason = decision?.reason ?? listBlock;
  const forApp = { uid: app.uid, label: app.label };
  return (
    <View style={styles.blockBox}>
      <Text
        style={[
          styles.blockState,
          { color: blocked ? colors.danger : colors.muted },
        ]}
      >
        {blocked
          ? `Blocked · ${reason}`
          : reason
          ? `Allowed · ${reason}`
          : 'Not blocked'}
      </Text>
      <View style={styles.blockButtons}>
        {decision?.ruleId ? (
          <Button
            kind="plain"
            label="Remove your rule"
            onPress={() => blocking.removeRule(decision.ruleId!)}
          />
        ) : null}
        {!blocked && (
          <>
            <Button
              kind="plain"
              label="Block for this app"
              onPress={() =>
                blocking.setDomainRule(domain.domain, 'block', forApp)
              }
            />
            <Button
              kind="plain"
              label="Block everywhere"
              onPress={() =>
                blocking.setDomainRule(domain.domain, 'block', null)
              }
            />
          </>
        )}
        {blocked && (
          <Button
            kind="plain"
            label="Allow for this app"
            onPress={() =>
              blocking.setDomainRule(domain.domain, 'allow', forApp)
            }
          />
        )}
      </View>
    </View>
  );
}

function DomainRow({ domain, app }: { domain: DomainReport; app: AppRef }) {
  const colors = useColors();
  const { setTrusted } = useNetScan();
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={domain.domain}
        onPress={() => setOpen(o => !o)}
      >
        <View style={styles.row}>
          <Text
            style={[styles.domain, { color: colors.text }]}
            numberOfLines={open ? undefined : 1}
          >
            {domain.domain}
          </Text>
          {domain.lastBlocked && <Tag text="BLOCKED" color={colors.danger} />}
          {domain.trusted ? (
            <Text style={[styles.trusted, { color: colors.good }]}>
              Trusted
            </Text>
          ) : (
            <SeverityBadge severity={domain.severity} />
          )}
        </View>
        <Text style={[styles.meta, { color: colors.muted }]}>
          {plural(domain.lookups, 'lookup')} · {timeAgo(domain.lastSeen)}
          {domain.blocked > 0 ? ` · ${domain.blocked} blocked` : ''}
          {domain.blockedConnections > 0
            ? ` · ${plural(domain.blockedConnections, 'connection')} blocked`
            : ''}
          {domain.missing > 0 ? ` · ${domain.missing} not found` : ''}
        </Text>
      </Pressable>
      {open && (
        <View style={styles.more}>
          {domain.findings.map(f => (
            <FindingText key={f.rule} finding={f} />
          ))}
          {domain.cnames.length > 0 && (
            <Text style={[styles.detailLine, { color: colors.muted }]}>
              Alias for: {domain.cnames.join(' → ')}
            </Text>
          )}
          <Text style={[styles.detailLine, { color: colors.muted }]}>
            Addresses:{' '}
            {domain.addresses.length > 0
              ? domain.addresses.join(', ')
              : 'none returned'}
          </Text>
          <Text style={[styles.detailLine, { color: colors.muted }]}>
            First seen {timeAgo(domain.firstSeen)}
          </Text>
          <BlockControls domain={domain} app={app} />
          {(domain.severity || domain.trusted) && (
            <View style={styles.trustButton}>
              <Button
                kind="plain"
                label={
                  domain.trusted
                    ? `Stop trusting ${domain.site}`
                    : `Trust ${domain.site}`
                }
                onPress={() => {
                  setTrusted(domain.site, !domain.trusted).catch(e =>
                    console.warn('Could not save trusted sites', e),
                  );
                }}
              />
            </View>
          )}
        </View>
      )}
    </Card>
  );
}

/** "2 of 30 domains, 1 of 12 addresses flagged". */
function flaggedSummary(app: AppReport): string {
  const parts = [];
  if (app.flaggedDomains > 0 || app.addresses.length === 0) {
    parts.push(
      `${app.flaggedDomains} of ${plural(app.domains.length, 'domain')}`,
    );
  }
  if (app.flaggedAddresses > 0 || app.domains.length === 0) {
    parts.push(
      `${app.flaggedAddresses} of ${plural(
        app.addresses.length,
        'address',
        'addresses',
      )}`,
    );
  }
  return app.severity ? `${parts.join(', ')} flagged` : 'Nothing flagged';
}

/** Addresses shown in the app's summary; the most notable first. */
const TOP_ADDRESSES = 15;

export default function AppDetailScreen({
  uid,
  onBack,
  onOpenAddress,
}: {
  uid: number;
  onBack: () => void;
  onOpenAddress: (ip: string, uid: number) => void;
}) {
  const colors = useColors();
  const { report } = useNetScan();
  const blocking = useBlocking();
  const app = report.apps.find(a => a.uid === uid);

  const appRef: AppRef = {
    uid,
    label: app?.label ?? `App ${uid}`,
    packages: app?.info?.packages ?? [],
  };
  // Trackers not yet blocked for this app, as the patterns to block.
  const trackerSites = [
    ...new Set(
      (app?.domains ?? [])
        .filter(
          d =>
            !d.trusted &&
            d.findings.some(
              f => f.rule === 'tracker' || f.rule === 'disguised-tracker',
            ) &&
            !blocking.explain(d.domain, uid, appRef.packages)?.block,
        )
        .map(d => rulePatternFor(d.domain)),
    ),
  ];

  if (!app) {
    return (
      <SafeAreaView
        style={[styles.fill, { backgroundColor: colors.background }]}
      >
        <View style={styles.content}>
          <Header title="App" onBack={onBack} />
          <Text style={{ color: colors.muted }}>
            Nothing recorded for this app.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <FlatList
        contentContainerStyle={styles.content}
        data={app.domains}
        keyExtractor={d => d.domain}
        ListHeaderComponent={
          <>
            <Header title={app.label} onBack={onBack} />
            <Card>
              <View style={styles.row}>
                <Text style={[styles.summary, { color: colors.text }]}>
                  {flaggedSummary(app)}
                </Text>
                <SeverityBadge severity={app.severity} />
              </View>
              {app.info?.packages[0] ? (
                <Text style={[styles.detailLine, { color: colors.muted }]}>
                  {app.info.packages.join(', ')}
                </Text>
              ) : null}
              <Text style={[styles.detailLine, { color: colors.muted }]}>
                Installed from: {installSource(app.info)}
              </Text>
              <Text style={[styles.detailLine, { color: colors.muted }]}>
                {plural(app.lookups, 'lookup')}
                {app.connections > 0
                  ? `, ${plural(
                      app.connections,
                      'connection',
                    )} (${formatTraffic(app.bytesOut, app.bytesIn)})`
                  : ''}
                , last {timeAgo(app.lastSeen)}
              </Text>
              {app.findings.map(f => (
                <FindingText key={f.rule} finding={f} />
              ))}
            </Card>
            {app.uid >= 0 && (
              <>
                <SectionTitle>Blocking</SectionTitle>
                <Card>
                  <ToggleRow
                    label="Cut off this app"
                    detail="Block every lookup and connection it makes. Its internet stops working; your allow rules for it still apply."
                    value={blocking.isQuarantined(app.uid)}
                    onChange={on =>
                      blocking.setAppQuarantined(app.uid, app.label, on)
                    }
                  />
                  {trackerSites.length > 0 && (
                    <View style={styles.trackerButton}>
                      <Button
                        kind="plain"
                        label={`Block this app's trackers (${trackerSites.length})`}
                        onPress={() =>
                          trackerSites.forEach(site =>
                            blocking.setDomainRule(site, 'block', appRef),
                          )
                        }
                      />
                    </View>
                  )}
                  <Text style={[styles.detailLine, { color: colors.muted }]}>
                    {app.blocked > 0
                      ? `${plural(
                          app.blocked,
                          'lookup or connection',
                          'lookups and connections',
                        )} by this app blocked so far.`
                      : 'Nothing blocked for this app yet. Open a domain or address below to block it.'}
                  </Text>
                </Card>
              </>
            )}
            {app.addresses.length > 0 && (
              <>
                <SectionTitle>
                  {`Addresses (${app.addresses.length})`}
                </SectionTitle>
                {app.addresses.slice(0, TOP_ADDRESSES).map(a => (
                  <AddressRow
                    key={a.ip}
                    address={a}
                    onPress={() => onOpenAddress(a.ip, app.uid)}
                  />
                ))}
              </>
            )}
            <SectionTitle>{`Domains (${app.domains.length})`}</SectionTitle>
          </>
        }
        renderItem={({ item }) => <DomainRow domain={item} app={appRef} />}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  summary: { flex: 1, fontSize: 17, fontWeight: '600' },
  domain: { flex: 1, fontSize: 15, fontWeight: '600' },
  trusted: { fontSize: 12, fontWeight: '700' },
  meta: { marginTop: 4, fontSize: 13 },
  more: { marginTop: 8 },
  detailLine: { marginTop: 6, fontSize: 13 },
  blockBox: { marginTop: 10 },
  blockState: { fontSize: 14, fontWeight: '600' },
  blockButtons: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 2 },
  trackerButton: { alignItems: 'flex-start' },
  trustButton: { marginTop: 8, alignItems: 'flex-start' },
});
