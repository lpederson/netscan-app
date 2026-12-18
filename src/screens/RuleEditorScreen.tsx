import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { parsePattern } from '../blocking/patterns';
import type { UserRule } from '../blocking/types';
import {
  Button,
  Card,
  Field,
  Header,
  SectionTitle,
  Segmented,
  ToggleRow,
} from '../components/ui';
import { useBlocking } from '../state/BlockingContext';
import { useNetScan } from '../state/NetScanContext';
import { useColors } from '../theme';

export type RuleDraft = Partial<
  Pick<UserRule, 'pattern' | 'subdomains' | 'action' | 'uid' | 'appLabel'>
>;

export default function RuleEditorScreen({
  ruleId,
  draft,
  onDone,
}: {
  /** Edit this rule; otherwise make a new one from `draft`. */
  ruleId?: string;
  draft?: RuleDraft;
  onDone: () => void;
}) {
  const colors = useColors();
  const { report } = useNetScan();
  const { settings, addRule, updateRule, removeRule } = useBlocking();
  const existing = settings.rules.find(r => r.id === ruleId);
  const start = existing ?? draft ?? {};

  const [pattern, setPattern] = useState(start.pattern ?? '');
  const [subdomains, setSubdomains] = useState(start.subdomains ?? true);
  const [action, setAction] = useState<'block' | 'allow'>(
    start.action ?? 'block',
  );
  const [uid, setUid] = useState<number | null>(start.uid ?? null);
  const [note, setNote] = useState(existing?.note ?? '');
  const [error, setError] = useState<string | null>(null);

  const apps = report.apps.filter(a => a.uid >= 0);
  const appLabel = (id: number) =>
    report.apps.find(a => a.uid === id)?.label ??
    (id === start.uid ? start.appLabel : undefined) ??
    `App ${id}`;

  const save = () => {
    const parsed = parsePattern(pattern);
    if (!parsed) {
      setError(
        'Enter a domain (ads.example.com), an address (203.0.113.7) or a network (203.0.113.0/24).',
      );
      return;
    }
    if (parsed.pattern === '*' && uid === null) {
      setError('“Everything” needs an app: it would cut off the whole phone.');
      return;
    }
    const rule = {
      pattern: parsed.pattern,
      subdomains: !parsed.address && (parsed.wildcard || subdomains),
      action,
      uid,
      appLabel: uid === null ? undefined : appLabel(uid),
      note: note.trim() || undefined,
    };
    if (existing) {
      updateRule(existing.id, rule);
    } else {
      addRule(rule);
    }
    onDone();
  };

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Header title={existing ? 'Edit rule' : 'New rule'} onBack={onDone} />
        <Card>
          <Segmented
            label="Action"
            options={[
              { value: 'block', label: 'Block' },
              { value: 'allow', label: 'Always allow' },
            ]}
            value={action}
            onChange={setAction}
          />
          <View style={styles.gap} />
          <Field
            label="Domain, address or network (or * for everything one app does)"
            value={pattern}
            onChangeText={text => {
              setPattern(text);
              setError(null);
            }}
            placeholder="ads.example.com"
            keyboardType="url"
          />
          {pattern.trim() !== '*' && !parsePattern(pattern)?.address && (
            <ToggleRow
              label="Include subdomains"
              detail={`Also ${
                action === 'block' ? 'block' : 'allow'
              } names ending in .${
                parsePattern(pattern)?.pattern ?? 'example.com'
              }`}
              value={subdomains}
              onChange={setSubdomains}
            />
          )}
          <Field
            label="Note (optional)"
            value={note}
            onChangeText={setNote}
            placeholder="Why this rule exists"
            autoCapitalize="sentences"
          />
          {error ? (
            <Text style={[styles.error, { color: colors.danger }]}>
              {error}
            </Text>
          ) : null}
        </Card>

        <SectionTitle>Applies to</SectionTitle>
        <Card>
          <Segmented
            label="Applies to"
            options={[
              { value: 'all', label: 'All apps' },
              { value: 'one', label: 'One app' },
            ]}
            value={uid === null ? 'all' : 'one'}
            onChange={v =>
              setUid(v === 'all' ? null : uid ?? apps[0]?.uid ?? null)
            }
          />
          {uid !== null || apps.length === 0 ? (
            apps.length === 0 ? (
              <Text style={[styles.hint, { color: colors.muted }]}>
                Apps appear here once NetScan has seen them look something up.
              </Text>
            ) : (
              apps.map(app => (
                <Pressable
                  key={app.uid}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: uid === app.uid }}
                  onPress={() => setUid(app.uid)}
                  style={styles.app}
                >
                  <Text
                    style={[styles.appName, { color: colors.text }]}
                    numberOfLines={1}
                  >
                    {app.label}
                  </Text>
                  {uid === app.uid && (
                    <Text style={{ color: colors.accent }}>✓</Text>
                  )}
                </Pressable>
              ))
            )
          ) : null}
        </Card>

        <View style={styles.actions}>
          <Button label="Save rule" onPress={save} />
          {existing && (
            <Button
              kind="plain"
              label="Delete rule"
              onPress={() => {
                removeRule(existing.id);
                onDone();
              }}
            />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 20 },
  gap: { height: 12 },
  error: { fontSize: 14 },
  hint: { marginTop: 10, fontSize: 14 },
  app: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  appName: { flex: 1, fontSize: 16 },
  actions: { marginTop: 8, gap: 8 },
});
