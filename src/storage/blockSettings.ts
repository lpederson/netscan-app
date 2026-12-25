import { createAsyncStorage } from '@react-native-async-storage/async-storage';

import { CATEGORIES, PRESETS, SUGGESTED_LISTS } from '../blocking/categories';
import { parsePattern } from '../blocking/patterns';
import type {
  Blocklist,
  BlockSettings,
  CategoryId,
  UserRule,
} from '../blocking/types';
import { STORAGE_NAME } from './launchState';

const KEY = 'blockSettings';

/** Blocking on, but with nothing chosen to block. */
export function defaultBlockSettings(): BlockSettings {
  return {
    version: 2,
    enabled: true,
    pausedUntil: 0,
    response: 'nxdomain',
    uncloak: false,
    categories: [],
    rules: [],
    lists: SUGGESTED_LISTS.map(list => ({ ...list })),
  };
}

const CATEGORY_IDS = new Set<string>(CATEGORIES.map(c => c.id));

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readRule(value: unknown): UserRule | null {
  if (!isObject(value) || typeof value.pattern !== 'string') {
    return null;
  }
  const parsed = parsePattern(value.pattern);
  if (!parsed) {
    return null;
  }
  const uid = typeof value.uid === 'number' ? value.uid : null;
  // "*" for all apps would block every lookup on the phone: refuse it.
  if (parsed.pattern === '*' && uid === null) {
    return null;
  }
  return {
    id: typeof value.id === 'string' ? value.id : `imported-${parsed.pattern}`,
    pattern: parsed.pattern,
    subdomains: value.subdomains !== false,
    action: value.action === 'allow' ? 'allow' : 'block',
    uid,
    appLabel: typeof value.appLabel === 'string' ? value.appLabel : undefined,
    note: typeof value.note === 'string' ? value.note : undefined,
    enabled: value.enabled !== false,
    createdAt: typeof value.createdAt === 'number' ? value.createdAt : 0,
  };
}

function readList(value: unknown): Blocklist | null {
  if (
    !isObject(value) ||
    typeof value.id !== 'string' ||
    typeof value.name !== 'string' ||
    typeof value.url !== 'string' ||
    !/^https?:\/\//.test(value.url)
  ) {
    return null;
  }
  return {
    id: value.id,
    name: value.name,
    url: value.url,
    description:
      typeof value.description === 'string' ? value.description : undefined,
    enabled: value.enabled === true,
    count: typeof value.count === 'number' ? value.count : undefined,
    updatedAt:
      typeof value.updatedAt === 'number' ? value.updatedAt : undefined,
    error: typeof value.error === 'string' ? value.error : undefined,
  };
}

/** Categories added to presets after a release, with what they joined. */
const ADDED_TO_PRESETS: CategoryId[] = ['long-name'];

/**
 * Settings saved (version 1) with a preset from before a category joined it
 * get the new category too, so they still match the preset. Only once: a
 * version 2 save keeps the user's own choice.
 */
function upgradePreset(categories: CategoryId[]): CategoryId[] {
  const key = (ids: CategoryId[]) => [...ids].sort().join(',');
  for (const preset of PRESETS) {
    const added = ADDED_TO_PRESETS.filter(
      id => preset.categories.includes(id) && !categories.includes(id),
    );
    const before = preset.categories.filter(id => !added.includes(id));
    if (added.length > 0 && key(before) === key(categories)) {
      return [...categories, ...added];
    }
  }
  return categories;
}

/** Settings from untrusted JSON (storage or an import), with defaults. */
export function readBlockSettings(value: unknown): BlockSettings {
  const base = defaultBlockSettings();
  if (!isObject(value)) {
    return base;
  }
  const lists = Array.isArray(value.lists)
    ? value.lists.map(readList).filter((l): l is Blocklist => !!l)
    : base.lists;
  // Offer suggested lists added in later versions too.
  for (const suggested of base.lists) {
    if (!lists.some(l => l.id === suggested.id)) {
      lists.push(suggested);
    }
  }
  return {
    version: 2,
    enabled: value.enabled !== false,
    pausedUntil: typeof value.pausedUntil === 'number' ? value.pausedUntil : 0,
    response: value.response === 'null' ? 'null' : 'nxdomain',
    uncloak: value.uncloak === true,
    categories: Array.isArray(value.categories)
      ? (value.version === 2 ? (ids: CategoryId[]) => ids : upgradePreset)(
          value.categories.filter(
            c => typeof c === 'string' && CATEGORY_IDS.has(c),
          ) as CategoryId[],
        )
      : [],
    rules: Array.isArray(value.rules)
      ? value.rules.map(readRule).filter((r): r is UserRule => !!r)
      : [],
    lists,
  };
}

export async function loadBlockSettings(): Promise<BlockSettings> {
  const saved = await createAsyncStorage(STORAGE_NAME).getItem(KEY);
  if (!saved) {
    return defaultBlockSettings();
  }
  try {
    return readBlockSettings(JSON.parse(saved));
  } catch {
    return defaultBlockSettings();
  }
}

export async function saveBlockSettings(settings: BlockSettings) {
  await createAsyncStorage(STORAGE_NAME).setItem(KEY, JSON.stringify(settings));
}

/** Text to share: the choices, not download state or pauses. */
export function exportBlockSettings(settings: BlockSettings): string {
  return JSON.stringify(
    {
      netscanBlocking: 1,
      enabled: settings.enabled,
      response: settings.response,
      uncloak: settings.uncloak,
      categories: settings.categories,
      rules: settings.rules,
      lists: settings.lists.map(({ id, name, url, description, enabled }) => ({
        id,
        name,
        url,
        description,
        enabled,
      })),
    },
    null,
    2,
  );
}

/**
 * Settings from exported text. Rules and lists are added to the current ones
 * (same id: replaced); the other choices are taken from the import.
 */
export function importBlockSettings(
  text: string,
  current: BlockSettings,
): BlockSettings {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('That isn’t NetScan blocking settings (not JSON).');
  }
  if (!isObject(value) || value.netscanBlocking !== 1) {
    throw new Error('That isn’t NetScan blocking settings.');
  }
  const imported = readBlockSettings(value);
  const rules = new Map(current.rules.map(r => [r.id, r]));
  imported.rules.forEach(r => rules.set(r.id, r));
  const lists = new Map(current.lists.map(l => [l.id, l]));
  for (const list of imported.lists) {
    const existing = lists.get(list.id);
    // Keep what's downloaded if it's the same list.
    lists.set(
      list.id,
      existing && existing.url === list.url
        ? { ...existing, enabled: list.enabled, name: list.name }
        : list,
    );
  }
  return {
    ...current,
    enabled: imported.enabled,
    response: imported.response,
    uncloak: imported.uncloak,
    categories: imported.categories,
    rules: [...rules.values()],
    lists: [...lists.values()],
  };
}
