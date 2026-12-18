import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isSideloaded, type DomainReport } from '../analysis/report';
import type { Finding } from '../analysis/rules';
import {
  Button,
  Card,
  Header,
  SectionTitle,
  SeverityBadge,
} from '../components/ui';
import { plural, timeAgo } from '../format';
import type { AppInfo } from '../native/netscan';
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

function FindingText({ finding }: { finding: Finding }) {
  const colors = useColors();
  return (
    <View style={styles.finding}>
      <Text
        style={[
          styles.findingTitle,
          { color: colors.severity[finding.severity] },
        ]}
      >
        {finding.title}
      </Text>
      <Text style={[styles.findingDetail, { color: colors.text }]}>
        {finding.detail}
      </Text>
    </View>
  );
}

function DomainRow({ domain }: { domain: DomainReport }) {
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

export default function AppDetailScreen({
  uid,
  onBack,
}: {
  uid: number;
  onBack: () => void;
}) {
  const colors = useColors();
  const { report } = useNetScan();
  const app = report.apps.find(a => a.uid === uid);

  if (!app) {
    return (
      <SafeAreaView
        style={[styles.fill, { backgroundColor: colors.background }]}
      >
        <View style={styles.content}>
          <Header title="App" onBack={onBack} />
          <Text style={{ color: colors.muted }}>
            No lookups recorded for this app.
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
                  {app.severity
                    ? `${app.flaggedDomains} of ${plural(
                        app.domains.length,
                        'domain',
                      )} flagged`
                    : `${plural(app.domains.length, 'domain')}, none flagged`}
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
                {plural(app.lookups, 'lookup')}, last {timeAgo(app.lastSeen)}
              </Text>
              {app.findings.map(f => (
                <FindingText key={f.rule} finding={f} />
              ))}
            </Card>
            <SectionTitle>Domains</SectionTitle>
          </>
        }
        renderItem={({ item }) => <DomainRow domain={item} />}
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
  finding: { marginTop: 10 },
  findingTitle: { fontSize: 14, fontWeight: '700' },
  findingDetail: { marginTop: 2, fontSize: 14, lineHeight: 19 },
  detailLine: { marginTop: 6, fontSize: 13 },
  trustButton: { marginTop: 8, alignItems: 'flex-start' },
});
