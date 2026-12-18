import { useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { describeRule } from '../blocking/describe';
import { Button, Header, Segmented, Tag } from '../components/ui';
import { useBlocking } from '../state/BlockingContext';
import { useColors } from '../theme';

type Filter = 'all' | 'block' | 'allow';

export default function RulesScreen({
  onBack,
  onEditRule,
}: {
  onBack: () => void;
  /** No id: a new rule. */
  onEditRule: (id?: string) => void;
}) {
  const colors = useColors();
  const { settings, updateRule } = useBlocking();
  const [filter, setFilter] = useState<Filter>('all');
  const rules = [...settings.rules]
    .filter(r => filter === 'all' || r.action === filter)
    .sort((a, b) => b.createdAt - a.createdAt);

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <FlatList
        contentContainerStyle={styles.content}
        data={rules}
        keyExtractor={r => r.id}
        ListHeaderComponent={
          <>
            <Header
              title="Your rules"
              onBack={onBack}
              right={
                <Button kind="plain" label="Add" onPress={() => onEditRule()} />
              }
            />
            <Text style={[styles.intro, { color: colors.muted }]}>
              Your rules win over automatic blocking and blocklists. A rule for
              one app wins over a rule for all apps.
            </Text>
            <Segmented
              label="Show"
              options={[
                { value: 'all', label: 'All' },
                { value: 'block', label: 'Block' },
                { value: 'allow', label: 'Allow' },
              ]}
              value={filter}
              onChange={setFilter}
            />
            <View style={styles.gap} />
          </>
        }
        ListEmptyComponent={
          <Text style={[styles.empty, { color: colors.muted }]}>
            No rules yet. Add one here, or from a domain in any app.
          </Text>
        }
        renderItem={({ item }) => {
          const { title, scope } = describeRule(item);
          const color = item.action === 'block' ? colors.danger : colors.good;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.action} ${title}, ${scope}`}
              onPress={() => onEditRule(item.id)}
              style={({ pressed }) => [
                styles.rule,
                { backgroundColor: colors.card },
                pressed && styles.pressed,
                !item.enabled && styles.off,
              ]}
            >
              <View style={styles.ruleText}>
                <Tag
                  text={item.action === 'block' ? 'BLOCK' : 'ALLOW'}
                  color={color}
                />
                <Text
                  style={[styles.ruleTitle, { color: colors.text }]}
                  numberOfLines={1}
                >
                  {title}
                </Text>
                <Text
                  style={[styles.ruleScope, { color: colors.muted }]}
                  numberOfLines={1}
                >
                  {scope}
                  {item.note ? ` · ${item.note}` : ''}
                </Text>
              </View>
              <Switch
                accessibilityLabel={`Rule on: ${title}`}
                value={item.enabled}
                onValueChange={enabled => updateRule(item.id, { enabled })}
              />
            </Pressable>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 20 },
  intro: { marginBottom: 12, fontSize: 14, lineHeight: 19 },
  gap: { height: 12 },
  empty: { marginTop: 24, textAlign: 'center' },
  rule: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    marginBottom: 10,
    borderRadius: 12,
    gap: 12,
  },
  ruleText: { flex: 1, gap: 4 },
  ruleTitle: { fontSize: 16, fontWeight: '600' },
  ruleScope: { fontSize: 13 },
  pressed: { opacity: 0.6 },
  off: { opacity: 0.5 },
});
