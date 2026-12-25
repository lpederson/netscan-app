import { useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SUGGESTED_LISTS } from '../blocking/categories';
import type { Blocklist } from '../blocking/types';
import {
  Button,
  Card,
  Field,
  Header,
  SectionTitle,
  ToggleRow,
} from '../components/ui';
import { timeAgo } from '../format';
import { useBlocking } from '../state/BlockingContext';
import { useColors } from '../theme';

function listStatus(list: Blocklist, downloading: boolean): string {
  if (downloading) {
    return 'Downloading…';
  }
  if (list.error) {
    return `Could not download: ${list.error}`;
  }
  if (list.count === undefined) {
    return 'Not downloaded yet';
  }
  return `${list.count.toLocaleString()} domains · updated ${timeAgo(
    list.updatedAt ?? 0,
  )}`;
}

export default function BlocklistsScreen({ onBack }: { onBack: () => void }) {
  const colors = useColors();
  const {
    settings,
    downloading,
    setListEnabled,
    refreshLists,
    addList,
    removeList,
  } = useBlocking();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const suggested = new Set(SUGGESTED_LISTS.map(l => l.id));

  const add = () => {
    // Android blocks plain http downloads in release builds.
    if (!/^https:\/\/\S+$/i.test(url.trim())) {
      setError('Enter the list’s web address, starting with https://');
      return;
    }
    addList(name, url);
    setName('');
    setUrl('');
    setError(null);
  };

  const renderList = (list: Blocklist) => {
    const busy = downloading.has(list.id);
    return (
      <View key={list.id} style={styles.list}>
        <ToggleRow
          label={list.name}
          detail={[list.description, listStatus(list, busy)]
            .filter(Boolean)
            .join('\n')}
          value={list.enabled}
          onChange={on => {
            setListEnabled(list.id, on).catch(() => {});
          }}
        />
        <View style={styles.listActions}>
          {busy ? (
            <ActivityIndicator />
          ) : (
            <Button
              kind="plain"
              label={list.count === undefined ? 'Download' : 'Update'}
              onPress={() => {
                refreshLists([list.id]).catch(() => {});
              }}
            />
          )}
          {!suggested.has(list.id) && (
            <Button
              kind="plain"
              label="Remove"
              onPress={() => removeList(list.id)}
            />
          )}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Header
          title="Blocklists"
          onBack={onBack}
          right={
            <Button
              kind="plain"
              label="Update all"
              onPress={() => {
                refreshLists().catch(() => {});
              }}
            />
          }
        />
        <Text style={[styles.intro, { color: colors.muted }]}>
          Lists are downloaded to the phone and checked there; nothing about
          your DNS requests is sent anywhere. Your rules can allow anything a
          list blocks.
        </Text>

        <SectionTitle>Lists</SectionTitle>
        <Card>{settings.lists.map(renderList)}</Card>

        <SectionTitle>Add a list</SectionTitle>
        <Card>
          <Field
            label="Name"
            value={name}
            onChangeText={setName}
            placeholder="My list"
            autoCapitalize="words"
          />
          <Field
            label="Web address"
            value={url}
            onChangeText={text => {
              setUrl(text);
              setError(null);
            }}
            placeholder="https://example.com/hosts.txt"
            keyboardType="url"
          />
          <Text style={[styles.intro, { color: colors.muted }]}>
            Hosts files, plain domain lists and Adblock-style ||domain^ lists
            all work.
          </Text>
          {error ? (
            <Text style={[styles.intro, { color: colors.danger }]}>
              {error}
            </Text>
          ) : null}
          <Button label="Add and download" onPress={add} />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 20 },
  intro: { marginBottom: 8, fontSize: 14, lineHeight: 19 },
  list: { paddingBottom: 4 },
  listActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
  },
});
