import { useMemo, useState } from 'react';
import { Alert, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  CATEGORIES,
  matchingPreset,
  PRESETS,
  type PresetId,
} from '../blocking/categories';
import {
  Button,
  Card,
  Field,
  Header,
  SectionTitle,
  Segmented,
  SeverityBadge,
  ToggleRow,
} from '../components/ui';
import { clockTime, plural } from '../format';
import { useBlocking } from '../state/BlockingContext';
import { useNetScan } from '../state/NetScanContext';
import { exportBlockSettings } from '../storage/blockSettings';
import { useColors } from '../theme';

const PAUSES = [
  { label: '5 min', ms: 5 * 60_000 },
  { label: '30 min', ms: 30 * 60_000 },
  { label: '1 hour', ms: 60 * 60_000 },
];

/** Blocked domains shown under "Most blocked". */
const TOP_BLOCKED = 5;

export default function BlockingScreen({
  onBack,
  onOpenRules,
  onOpenLists,
  onOpenBlocked,
}: {
  onBack: () => void;
  onOpenRules: () => void;
  onOpenLists: () => void;
  onOpenBlocked: () => void;
}) {
  const colors = useColors();
  const { report, status, start, busy } = useNetScan();
  const blocking = useBlocking();
  const { settings } = blocking;
  const [importing, setImporting] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  const now = Date.now();
  const paused = settings.enabled && settings.pausedUntil > now;
  const preset = matchingPreset(settings.categories, settings.uncloak);
  const listsOn = settings.lists.filter(l => l.enabled).length;
  const activeRules = settings.rules.filter(r => r.enabled).length;

  const topBlocked = useMemo(() => {
    const counts = new Map<string, { count: number; reason: string }>();
    for (const app of report.apps) {
      for (const d of app.domains) {
        const blocked = d.blocked + d.blockedConnections;
        if (blocked > 0) {
          const old = counts.get(d.domain);
          counts.set(d.domain, {
            count: (old?.count ?? 0) + blocked,
            reason: d.blockedReason ?? old?.reason ?? '',
          });
        }
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, TOP_BLOCKED);
  }, [report]);

  const exportSettings = () => {
    Share.share({
      title: 'NetScan blocking settings',
      message: exportBlockSettings(settings),
    }).catch(e => console.warn('Could not share', e));
  };

  const runImport = () => {
    try {
      blocking.importText(importText);
      setImporting(false);
      setImportText('');
      setImportError(null);
    } catch (e) {
      setImportError(e instanceof Error ? e.message : String(e));
    }
  };

  const choosePreset = (id: PresetId) => {
    const target = PRESETS.find(p => p.id === id)!;
    if (id === 'strict') {
      Alert.alert(
        'Use Strict blocking?',
        'Strict blocks everything NetScan flags, including trackers some apps need to work. You can allow single sites again afterwards.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Use Strict', onPress: () => blocking.applyPreset(id) },
        ],
      );
    } else {
      blocking.applyPreset(target.id);
    }
  };

  let state: string;
  if (!settings.enabled) {
    state = 'Off: nothing is blocked.';
  } else if (paused) {
    state = `Paused until ${clockTime(settings.pausedUntil).slice(0, 5)}.`;
  } else if (!status?.running) {
    state =
      'On, but the service is off: nothing passes through NetScan, so nothing is blocked.';
  } else {
    state = 'On: blocking as set below.';
  }

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Header title="Blocking" onBack={onBack} />

        <Card>
          <ToggleRow
            label="Block requests"
            detail={state}
            value={settings.enabled}
            onChange={blocking.setEnabled}
          />
          {settings.enabled && !status?.running && (
            <View style={styles.row}>
              <Button label="Start service" onPress={start} disabled={busy} />
            </View>
          )}
          {settings.enabled &&
            (paused ? (
              <View style={styles.row}>
                <Button
                  kind="plain"
                  label="Resume now"
                  onPress={blocking.resume}
                />
              </View>
            ) : (
              <View style={styles.row}>
                <Text style={[styles.pauseLabel, { color: colors.muted }]}>
                  Pause for
                </Text>
                {PAUSES.map(p => (
                  <Button
                    key={p.label}
                    kind="plain"
                    label={p.label}
                    onPress={() => blocking.pause(p.ms)}
                  />
                ))}
              </View>
            ))}
          <Text style={[styles.note, { color: colors.muted }]}>
            {plural(report.totalBlocked, 'request')} blocked in the recorded
            history.
          </Text>
        </Card>

        <SectionTitle>Automatic blocking</SectionTitle>
        <Card>
          <Segmented
            label="Preset"
            options={PRESETS.map(p => ({ value: p.id, label: p.title }))}
            value={preset}
            onChange={choosePreset}
          />
          <Text style={[styles.note, { color: colors.muted }]}>
            {preset
              ? PRESETS.find(p => p.id === preset)!.description
              : 'Custom: your own choice of categories.'}
          </Text>
          {CATEGORIES.map(category => (
            <ToggleRow
              key={category.id}
              label={category.title}
              detail={
                category.description +
                (category.mayBreakApps ? ' May stop some app features.' : '')
              }
              badge={<SeverityBadge severity={category.severity} />}
              value={settings.categories.includes(category.id)}
              onChange={on => blocking.setCategory(category.id, on)}
            />
          ))}
          <ToggleRow
            label="Unmask disguised trackers"
            detail="Also block names that turn out to be aliases of blocked ones, such as a tracker given an app's own domain."
            value={settings.uncloak}
            onChange={uncloak => blocking.update(s => ({ ...s, uncloak }))}
          />
        </Card>

        <Card onPress={onOpenRules} accessibilityLabel="Your rules">
          <Text style={[styles.linkTitle, { color: colors.text }]}>
            Your rules ›
          </Text>
          <Text style={[styles.note, { color: colors.muted }]}>
            {settings.rules.length === 0
              ? 'Block or allow single domains, for every app or just one.'
              : `${plural(activeRules, 'rule')} on${
                  settings.rules.length > activeRules
                    ? `, ${settings.rules.length - activeRules} off`
                    : ''
                }`}
          </Text>
        </Card>
        <Card onPress={onOpenLists} accessibilityLabel="Blocklists">
          <Text style={[styles.linkTitle, { color: colors.text }]}>
            Blocklists ›
          </Text>
          <Text style={[styles.note, { color: colors.muted }]}>
            {listsOn === 0
              ? 'Subscribe to community lists of ad, tracking and malware domains.'
              : `${plural(listsOn, 'list')} on`}
          </Text>
        </Card>

        {topBlocked.length > 0 && (
          <>
            <SectionTitle>Most blocked</SectionTitle>
            <Card>
              {topBlocked.map(([domain, info]) => (
                <View key={domain} style={styles.blockedRow}>
                  <Text
                    style={[styles.blockedDomain, { color: colors.text }]}
                    numberOfLines={1}
                  >
                    {domain}
                  </Text>
                  <Text
                    style={[styles.note, { color: colors.muted }]}
                    numberOfLines={1}
                  >
                    {plural(info.count, 'time')} · {info.reason}
                  </Text>
                </View>
              ))}
            </Card>
          </>
        )}
        <Card onPress={onOpenBlocked} accessibilityLabel="All blocked requests">
          <Text style={{ color: colors.text }}>All blocked requests ›</Text>
        </Card>

        <SectionTitle>Blocked DNS requests get</SectionTitle>
        <Card>
          <Segmented
            label="Blocked DNS requests get"
            options={[
              { value: 'nxdomain', label: 'No such domain' },
              { value: 'null', label: 'Address 0.0.0.0' },
            ]}
            value={settings.response}
            onChange={response => blocking.update(s => ({ ...s, response }))}
          />
          <Text style={[styles.note, { color: colors.muted }]}>
            {settings.response === 'nxdomain'
              ? 'Apps are told the server doesn’t exist. Most give up quickly.'
              : 'Apps get an address that goes nowhere. Try this if an app keeps retrying.'}
          </Text>
        </Card>

        <SectionTitle>Share settings</SectionTitle>
        <Card>
          <Text style={[styles.note, styles.noteGap, { color: colors.muted }]}>
            Export your categories, rules and lists as text, or import them on
            another phone. Imported rules are added to yours.
          </Text>
          {importing ? (
            <>
              <Field
                label="Exported settings"
                value={importText}
                onChangeText={setImportText}
                multiline
                placeholder='{"netscanBlocking": 1, …}'
                style={styles.importBox}
              />
              {importError ? (
                <Text style={[styles.note, { color: colors.danger }]}>
                  {importError}
                </Text>
              ) : null}
              <View style={styles.row}>
                <Button label="Import" onPress={runImport} />
                <Button
                  kind="plain"
                  label="Cancel"
                  onPress={() => {
                    setImporting(false);
                    setImportError(null);
                  }}
                />
              </View>
            </>
          ) : (
            <View style={styles.row}>
              <Button kind="plain" label="Export" onPress={exportSettings} />
              <Button
                kind="plain"
                label="Import"
                onPress={() => setImporting(true)}
              />
            </View>
          )}
        </Card>

        <Text style={[styles.footer, { color: colors.muted }]}>
          Blocking works on DNS requests, so it can’t stop apps that use their
          own encrypted DNS or connect to addresses directly. New blocks apply
          as apps look names up again, usually within a minute.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 20 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
  },
  pauseLabel: { fontSize: 14 },
  note: { marginTop: 6, fontSize: 13, lineHeight: 18 },
  noteGap: { marginTop: 0, marginBottom: 8 },
  linkTitle: { fontSize: 17, fontWeight: '600' },
  blockedRow: { paddingVertical: 6 },
  blockedDomain: { fontSize: 15, fontWeight: '600' },
  importBox: { minHeight: 100, textAlignVertical: 'top' },
  footer: { marginTop: 8, fontSize: 13, lineHeight: 18 },
});
