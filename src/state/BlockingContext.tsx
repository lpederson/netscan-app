import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { PRESETS, type PresetId } from '../blocking/categories';
import { compileConfig } from '../blocking/compile';
import { decide, decideConnection } from '../blocking/decide';
import { newRuleId, parsePattern, rulePatternFor } from '../blocking/patterns';
import type {
  Blocklist,
  BlockSettings,
  CategoryId,
  Decision,
  NativeConfig,
  UserRule,
} from '../blocking/types';
import * as NetScan from '../native/netscan';
import {
  defaultBlockSettings,
  importBlockSettings,
  loadBlockSettings,
  saveBlockSettings,
} from '../storage/blockSettings';
import { useNetScan } from './NetScanContext';

export type NewRule = Omit<UserRule, 'id' | 'createdAt' | 'enabled'> & {
  enabled?: boolean;
};

type BlockingState = {
  settings: BlockSettings;
  config: NativeConfig;
  loaded: boolean;
  /** Ids of lists being downloaded. */
  downloading: ReadonlySet<string>;
  update: (change: (s: BlockSettings) => BlockSettings) => void;
  setEnabled: (enabled: boolean) => void;
  pause: (ms: number) => void;
  resume: () => void;
  setCategory: (id: CategoryId, on: boolean) => void;
  applyPreset: (id: PresetId) => void;
  addRule: (rule: NewRule) => UserRule;
  updateRule: (id: string, patch: Partial<UserRule>) => void;
  removeRule: (id: string) => void;
  /** Blocks or allows a domain (see rulePatternFor), for one app or all. */
  setDomainRule: (
    domain: string,
    action: 'block' | 'allow',
    app: { uid: number; label: string } | null,
  ) => void;
  /** Blocks or allows an address (for one app, or all). */
  setAddressRule: (
    ip: string,
    action: 'block' | 'allow',
    app: { uid: number; label: string } | null,
  ) => void;
  /** Cuts an app off (blocks every lookup it makes), or lets it back. */
  setAppQuarantined: (uid: number, label: string, on: boolean) => void;
  isQuarantined: (uid: number) => boolean;
  explain: (domain: string, uid: number, packages: string[]) => Decision | null;
  /** Why a connection to `ip` (named `names`, sent by the app) would be blocked. */
  explainConnection: (
    ip: string,
    sureNames: string[],
    hintNames: string[],
    uid: number,
    packages: string[],
  ) => Decision | null;
  addList: (name: string, url: string) => Blocklist;
  setListEnabled: (id: string, on: boolean) => Promise<void>;
  removeList: (id: string) => void;
  refreshLists: (ids?: string[]) => Promise<void>;
  importText: (text: string) => void;
};

const BlockingContext = createContext<BlockingState | null>(null);

function quarantineRule(rules: UserRule[], uid: number) {
  return rules.find(
    r => r.pattern === '*' && r.uid === uid && r.action === 'block',
  );
}

export function BlockingProvider({ children }: { children: ReactNode }) {
  const { trustedSites, status } = useNetScan();
  const [settings, setSettings] = useState<BlockSettings>(defaultBlockSettings);
  const [loaded, setLoaded] = useState(false);
  const [downloading, setDownloading] = useState<ReadonlySet<string>>(
    new Set(),
  );
  // The latest settings, for async work that outlives a render.
  const latest = useRef(settings);
  latest.current = settings;

  useEffect(() => {
    Promise.all([loadBlockSettings(), NetScan.getStatus().catch(() => null)])
      .then(([saved, native]) => {
        // Paused or resumed from the notification while the app was closed.
        if (native?.blockPausedBy === 'notification') {
          saved = { ...saved, pausedUntil: native.blockPausedUntil };
          saveBlockSettings(saved).catch(() => {});
        }
        latest.current = saved;
        setSettings(saved);
      })
      .catch(e => console.warn('Could not read blocking settings', e))
      .finally(() => setLoaded(true));
  }, []);

  const update = useCallback((change: (s: BlockSettings) => BlockSettings) => {
    const next = change(latest.current);
    latest.current = next;
    setSettings(next);
    saveBlockSettings(next).catch(e =>
      console.warn('Could not save blocking settings', e),
    );
  }, []);

  const config = useMemo(
    () => compileConfig(settings, trustedSites),
    [settings, trustedSites],
  );

  // Hand every change to the native blocker (it keeps its own copy).
  useEffect(() => {
    if (loaded) {
      NetScan.setBlockConfig(config).catch(e =>
        console.warn('Could not apply blocking settings', e),
      );
    }
  }, [config, loaded]);

  // Paused or resumed from the notification while the app is open.
  useEffect(() => {
    if (
      loaded &&
      status?.blockPausedBy === 'notification' &&
      status.blockPausedUntil !== latest.current.pausedUntil
    ) {
      update(s => ({ ...s, pausedUntil: status.blockPausedUntil }));
    }
  }, [loaded, status, update]);

  const setEnabled = useCallback(
    (enabled: boolean) => update(s => ({ ...s, enabled, pausedUntil: 0 })),
    [update],
  );
  const pause = useCallback(
    (ms: number) => update(s => ({ ...s, pausedUntil: Date.now() + ms })),
    [update],
  );
  const resume = useCallback(
    () => update(s => ({ ...s, pausedUntil: 0 })),
    [update],
  );

  const setCategory = useCallback(
    (id: CategoryId, on: boolean) =>
      update(s => ({
        ...s,
        categories: on
          ? [...new Set([...s.categories, id])]
          : s.categories.filter(c => c !== id),
      })),
    [update],
  );

  const applyPreset = useCallback(
    (id: PresetId) => {
      const preset = PRESETS.find(p => p.id === id);
      if (preset) {
        update(s => ({
          ...s,
          categories: [...preset.categories],
          uncloak: preset.uncloak,
        }));
      }
    },
    [update],
  );

  const addRule = useCallback(
    (rule: NewRule) => {
      const full: UserRule = {
        ...rule,
        id: newRuleId(),
        createdAt: Date.now(),
        enabled: rule.enabled ?? true,
      };
      update(s => ({
        ...s,
        // One rule per pattern, kind of match and app: the new one replaces.
        rules: [
          ...s.rules.filter(
            r =>
              !(
                r.pattern === full.pattern &&
                r.subdomains === full.subdomains &&
                r.uid === full.uid
              ),
          ),
          full,
        ],
      }));
      return full;
    },
    [update],
  );

  const updateRule = useCallback(
    (id: string, patch: Partial<UserRule>) =>
      update(s => ({
        ...s,
        rules: s.rules.map(r => (r.id === id ? { ...r, ...patch, id } : r)),
      })),
    [update],
  );

  const removeRule = useCallback(
    (id: string) =>
      update(s => ({ ...s, rules: s.rules.filter(r => r.id !== id) })),
    [update],
  );

  const setDomainRule = useCallback(
    (
      domain: string,
      action: 'block' | 'allow',
      app: { uid: number; label: string } | null,
    ) => {
      addRule({
        pattern: rulePatternFor(domain),
        subdomains: true,
        action,
        uid: app?.uid ?? null,
        appLabel: app?.label,
      });
    },
    [addRule],
  );

  const setAddressRule = useCallback(
    (
      ip: string,
      action: 'block' | 'allow',
      app: { uid: number; label: string } | null,
    ) => {
      addRule({
        pattern: parsePattern(ip)?.pattern ?? ip,
        subdomains: false,
        action,
        uid: app?.uid ?? null,
        appLabel: app?.label,
      });
    },
    [addRule],
  );

  const setAppQuarantined = useCallback(
    (uid: number, label: string, on: boolean) => {
      const existing = quarantineRule(latest.current.rules, uid);
      if (on && !existing) {
        addRule({
          pattern: '*',
          subdomains: true,
          action: 'block',
          uid,
          appLabel: label,
        });
      } else if (on && existing && !existing.enabled) {
        updateRule(existing.id, { enabled: true });
      } else if (!on && existing) {
        removeRule(existing.id);
      }
    },
    [addRule, updateRule, removeRule],
  );

  const isQuarantined = useCallback(
    (uid: number) => !!quarantineRule(settings.rules, uid)?.enabled,
    [settings.rules],
  );

  const explain = useCallback(
    // Shown even while paused or off: what the rules say.
    (domain: string, uid: number, packages: string[]) =>
      decide(
        { ...config, enabled: true, pausedUntil: 0 },
        domain,
        uid,
        packages,
      ),
    [config],
  );

  const explainConnection = useCallback(
    (
      ip: string,
      sureNames: string[],
      hintNames: string[],
      uid: number,
      packages: string[],
    ) =>
      decideConnection(
        { ...config, enabled: true, pausedUntil: 0 },
        ip,
        sureNames,
        hintNames,
        uid,
        packages,
      ),
    [config],
  );

  const refreshLists = useCallback(
    async (ids?: string[]) => {
      const targets = latest.current.lists.filter(l =>
        ids ? ids.includes(l.id) : l.enabled,
      );
      if (targets.length === 0) {
        return;
      }
      setDownloading(old => new Set([...old, ...targets.map(t => t.id)]));
      try {
        const results = await NetScan.downloadBlocklists(
          targets.map(({ id, url }) => ({ id, url })),
        );
        update(s => ({
          ...s,
          lists: s.lists.map(list => {
            const result = results.find(r => r.id === list.id);
            if (!result) {
              return list;
            }
            return result.error
              ? { ...list, error: result.error }
              : {
                  ...list,
                  count: result.count,
                  updatedAt: result.updatedAt,
                  error: null,
                };
          }),
        }));
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        update(s => ({
          ...s,
          lists: s.lists.map(l =>
            targets.some(t => t.id === l.id) ? { ...l, error: message } : l,
          ),
        }));
      } finally {
        setDownloading(old => {
          const next = new Set(old);
          targets.forEach(t => next.delete(t.id));
          return next;
        });
      }
    },
    [update],
  );

  const setListEnabled = useCallback(
    async (id: string, on: boolean) => {
      update(s => ({
        ...s,
        lists: s.lists.map(l => (l.id === id ? { ...l, enabled: on } : l)),
      }));
      const list = latest.current.lists.find(l => l.id === id);
      // First switched on: fetch it now.
      if (on && list && list.count === undefined) {
        await refreshLists([id]);
      }
    },
    [update, refreshLists],
  );

  const addList = useCallback(
    (name: string, url: string) => {
      const list: Blocklist = {
        id: `custom-${newRuleId()}`,
        name: name.trim() || url,
        url: url.trim(),
        enabled: true,
      };
      update(s => ({ ...s, lists: [...s.lists, list] }));
      refreshLists([list.id]).catch(() => {});
      return list;
    },
    [update, refreshLists],
  );

  const removeList = useCallback(
    (id: string) => {
      update(s => ({ ...s, lists: s.lists.filter(l => l.id !== id) }));
      NetScan.deleteBlocklistsExcept(latest.current.lists.map(l => l.id)).catch(
        e => console.warn('Could not delete blocklist', e),
      );
    },
    [update],
  );

  const importText = useCallback(
    (text: string) => {
      const next = importBlockSettings(text, latest.current);
      update(() => next);
      // Fetch newly imported lists that are switched on.
      const missing = next.lists.filter(
        l => l.enabled && l.count === undefined,
      );
      if (missing.length > 0) {
        refreshLists(missing.map(l => l.id)).catch(() => {});
      }
    },
    [update, refreshLists],
  );

  const value = useMemo(
    () => ({
      settings,
      config,
      loaded,
      downloading,
      update,
      setEnabled,
      pause,
      resume,
      setCategory,
      applyPreset,
      addRule,
      updateRule,
      removeRule,
      setDomainRule,
      setAddressRule,
      setAppQuarantined,
      isQuarantined,
      explain,
      explainConnection,
      addList,
      setListEnabled,
      removeList,
      refreshLists,
      importText,
    }),
    [
      settings,
      config,
      loaded,
      downloading,
      update,
      setEnabled,
      pause,
      resume,
      setCategory,
      applyPreset,
      addRule,
      updateRule,
      removeRule,
      setDomainRule,
      setAddressRule,
      setAppQuarantined,
      isQuarantined,
      explain,
      explainConnection,
      addList,
      setListEnabled,
      removeList,
      refreshLists,
      importText,
    ],
  );

  return (
    <BlockingContext.Provider value={value}>
      {children}
    </BlockingContext.Provider>
  );
}

export function useBlocking(): BlockingState {
  const state = useContext(BlockingContext);
  if (!state) {
    throw new Error('useBlocking must be used inside BlockingProvider');
  }
  return state;
}
