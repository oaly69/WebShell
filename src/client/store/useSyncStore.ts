import { create } from 'zustand';
import type { DecryptedHost, HostRecord, SnippetRecord } from '@shared/types';
import {
  encryptCredentials,
  decryptCredentials,
} from '../crypto/vault';
import { useAuthStore } from './useAuthStore';
import { useSessionStore } from './useSessionStore';

const STORAGE_KEY_HOST_GROUPS = 'fs_host_groups';
const STORAGE_KEY_SNIPPET_CATS = 'fs_snippet_cats';
const STORAGE_KEY_RECENT_HOSTS_PREFIX = 'fs_recent_hosts_';
const MAX_RECENT_HOSTS = 10;

export interface RecentHostEntry {
  hostId: string;
  connectedAt: number;
}

function getRecentHostsStorageKey(): string {
  const userId = useAuthStore.getState().user?.id || 'default';
  return `${STORAGE_KEY_RECENT_HOSTS_PREFIX}${userId}`;
}

function loadRecentHostsLocal(): RecentHostEntry[] {
  try {
    const raw = localStorage.getItem(getRecentHostsStorageKey());
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x.hostId === 'string' && typeof x.connectedAt === 'number')
      .slice(0, MAX_RECENT_HOSTS);
  } catch {
    return [];
  }
}

function saveRecentHostsLocal(list: RecentHostEntry[]): void {
  try {
    localStorage.setItem(getRecentHostsStorageKey(), JSON.stringify(list));
  } catch {}
}

function mergeRecentHosts(a: RecentHostEntry[], b: RecentHostEntry[]): RecentHostEntry[] {
  const map = new Map<string, number>();
  for (const item of [...a, ...b]) {
    if (!item || typeof item.hostId !== 'string' || typeof item.connectedAt !== 'number') continue;
    const prev = map.get(item.hostId) ?? 0;
    if (item.connectedAt > prev) {
      map.set(item.hostId, item.connectedAt);
    }
  }
  return Array.from(map.entries())
    .map(([hostId, connectedAt]) => ({ hostId, connectedAt }))
    .sort((x, y) => y.connectedAt - x.connectedAt)
    .slice(0, MAX_RECENT_HOSTS);
}

function loadStoredList(key: string, defaultItem: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [defaultItem];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    return [defaultItem];
  } catch {
    return [defaultItem];
  }
}

interface SyncStoreState {
  hosts: DecryptedHost[];
  snippets: SnippetRecord[];
  settings: Record<string, string>;
  recentHosts: RecentHostEntry[];
  isLoading: boolean;
  customHostGroups: string[];
  customSnippetCategories: string[];

  fetchHosts: () => Promise<void>;
  fetchSettings: () => Promise<void>;
  recordRecentHost: (hostId: string) => void;
  clearRecentHosts: () => void;
  saveHost: (
    host: Omit<DecryptedHost, 'updated_at' | 'id' | 'user_id'> & {
      id?: string;
      user_id?: string;
    }
  ) => Promise<void>;
  deleteHost: (id: string) => Promise<void>;
  trustHostKey: (id: string, fingerprint: string) => Promise<void>;
  addHostGroup: (name: string) => void;
  renameHostGroup: (oldName: string, newName: string) => Promise<void>;
  deleteHostGroup: (name: string, targetGroup?: string) => Promise<void>;
  getHostGroups: () => string[];

  fetchSnippets: () => Promise<void>;
  saveSnippet: (snippet: SnippetRecord) => Promise<void>;
  deleteSnippet: (id: string) => Promise<void>;
  addSnippetCategory: (name: string) => void;
  renameSnippetCategory: (oldName: string, newName: string) => Promise<void>;
  deleteSnippetCategory: (name: string, targetCategory?: string) => Promise<void>;
  getSnippetCategories: () => string[];
}

export const useSyncStore = create<SyncStoreState>((set, get) => ({
  hosts: [],
  snippets: [],
  settings: {},
  recentHosts: loadRecentHostsLocal(),
  isLoading: false,
  customHostGroups: loadStoredList(STORAGE_KEY_HOST_GROUPS, '默认分组'),
  customSnippetCategories: loadStoredList(STORAGE_KEY_SNIPPET_CATS, '通用'),

  fetchHosts: async () => {
    const { token, masterKey } = useAuthStore.getState();
    if (!token) return;

    set({ isLoading: true });
    try {
      const res = await fetch('/api/hosts', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Fetch hosts failed');
      const list = (await res.json()) as HostRecord[];
      const decrypted: DecryptedHost[] = [];

      for (const item of list) {
        if (masterKey) {
          try {
            const creds = await decryptCredentials(masterKey, item.encrypted_cred);
            decrypted.push({
              ...item,
              credentials: creds,
            });
          } catch {
            decrypted.push({
              ...item,
              credentials: {},
            });
          }
        } else {
          // If vault key is not ready or locked, preserve host metadata with empty creds
          decrypted.push({
            ...item,
            credentials: {},
          });
        }
      }

      set({ hosts: decrypted, isLoading: false });
      useSessionStore.getState().syncHostUpdates(decrypted);
    } catch (err) {
      console.error('Fetch hosts failed', err);
      set({ isLoading: false });
    }
  },

  fetchSettings: async () => {
    const { token } = useAuthStore.getState();
    const localRecent = loadRecentHostsLocal();
    if (!token) {
      set({ recentHosts: localRecent });
      return;
    }

    try {
      const res = await fetch('/api/settings', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const settings = (await res.json()) as Record<string, string>;
      let remoteRecent: RecentHostEntry[] = [];
      if (settings.recent_hosts) {
        try {
          const parsed = JSON.parse(settings.recent_hosts);
          if (Array.isArray(parsed)) remoteRecent = parsed;
        } catch {}
      }
      const merged = mergeRecentHosts(localRecent, remoteRecent);
      saveRecentHostsLocal(merged);
      set({ settings, recentHosts: merged });
    } catch (err) {
      console.error('Fetch settings failed', err);
    }
  },

  recordRecentHost: (hostId: string) => {
    if (!hostId) return;
    const now = Date.now();
    const next = mergeRecentHosts([{ hostId, connectedAt: now }], get().recentHosts);
    saveRecentHostsLocal(next);
    set({ recentHosts: next });

    const { token } = useAuthStore.getState();
    if (token) {
      fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ key: 'recent_hosts', value: JSON.stringify(next) }),
      }).catch(() => {});
    }
  },

  clearRecentHosts: () => {
    saveRecentHostsLocal([]);
    set({ recentHosts: [] });
    const { token } = useAuthStore.getState();
    if (token) {
      fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ key: 'recent_hosts', value: '[]' }),
      }).catch(() => {});
    }
  },

  trustHostKey: async (id, fingerprint) => {
    const { token } = useAuthStore.getState();
    if (!token) throw new Error('请先登录账号');
    const res = await fetch(`/api/hosts/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ host_key: fingerprint }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    set((state) => ({ hosts: state.hosts.map((h) => (h.id === id ? { ...h, host_key: fingerprint } : h)) }));
    useSessionStore.getState().syncHostUpdates(get().hosts);
  },

  saveHost: async (hostData) => {
    const { token, masterKey, isVaultLocked } = useAuthStore.getState();
    if (!token) throw new Error('请先登录账号');
    if (!masterKey || isVaultLocked) throw new Error('安全密码箱处于锁定状态，请先输入主密码解锁');

    let cleanHostname = hostData.hostname.trim();
    let cleanPort = hostData.port || 22;
    const credsToSave = { ...hostData.credentials };

    const tunnelPrefixMatch = cleanHostname.match(/^(wss?|https?|cf|tunnel):\/\/(.+)$/i);
    if (tunnelPrefixMatch) {
      cleanHostname = tunnelPrefixMatch[2].replace(/\/.*$/, '').trim();
      credsToSave.connectionMode = 'cf_tunnel';
    }

    const encrypted_cred = await encryptCredentials(masterKey, credsToSave);

    const bracketPortMatch = cleanHostname.match(/^\[([a-fA-F0-9:]+)\]:(\d+)$/);
    if (bracketPortMatch) {
      cleanHostname = bracketPortMatch[1];
      cleanPort = parseInt(bracketPortMatch[2], 10) || cleanPort;
    } else {
      const bracketMatch = cleanHostname.match(/^\[([a-fA-F0-9:]+)\]$/);
      if (bracketMatch) {
        cleanHostname = bracketMatch[1];
      } else {
        const colonCount = (cleanHostname.match(/:/g) || []).length;
        if (colonCount === 1) {
          const portMatch = cleanHostname.match(/^([a-zA-Z0-9.-]+):(\d+)$/);
          if (portMatch) {
            cleanHostname = portMatch[1];
            cleanPort = parseInt(portMatch[2], 10) || cleanPort;
          }
        }
      }
    }
    cleanHostname = cleanHostname.replace(/^\[|\]$/g, '').trim();

    const isUpdate = !!hostData.id;
    const payload = {
      ...(isUpdate ? { id: hostData.id } : {}),
      name: hostData.name.trim(),
      group_name: (hostData.group_name || '默认分组').trim(),
      hostname: cleanHostname,
      port: cleanPort,
      username: hostData.username.trim(),
      auth_type: hostData.auth_type,
      encrypted_cred,
      jump_host_id: hostData.jump_host_id || null,
      keepalive_interval: hostData.keepalive_interval ?? 30,
      sort_order: hostData.sort_order ?? 0,
    };

    const url = isUpdate ? `/api/hosts/${hostData.id}` : '/api/hosts';
    const method = isUpdate ? 'PUT' : 'POST';

    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as any;
      throw new Error(errJson.error || `保存主机连接失败 (HTTP ${res.status})`);
    }
    await get().fetchHosts();
  },

  deleteHost: async (id: string) => {
    const { token } = useAuthStore.getState();
    if (!token) return;

    await fetch(`/api/hosts/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    await get().fetchHosts();
  },

  fetchSnippets: async () => {
    const { token } = useAuthStore.getState();
    if (!token) return;

    try {
      const res = await fetch('/api/snippets', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const list = (await res.json()) as SnippetRecord[];
        set({ snippets: list });
      }
    } catch (err) {
      console.error('Fetch snippets failed', err);
    }
  },

  saveSnippet: async (snippet) => {
    const { token } = useAuthStore.getState();
    if (!token) throw new Error('请先登录账号');

    const isUpdate = !!snippet.id;
    const url = isUpdate ? `/api/snippets/${snippet.id}` : '/api/snippets';
    const method = isUpdate ? 'PUT' : 'POST';

    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(snippet),
    });

    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as any;
      throw new Error(errJson.error || `保存快捷命令失败 (HTTP ${res.status})`);
    }
    await get().fetchSnippets();
  },

  deleteSnippet: async (id: string) => {
    const { token } = useAuthStore.getState();
    if (!token) return;

    await fetch(`/api/snippets/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    await get().fetchSnippets();
  },

  addHostGroup: (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const { customHostGroups } = get();
    if (!customHostGroups.includes(trimmed)) {
      const updated = [...customHostGroups, trimmed];
      localStorage.setItem(STORAGE_KEY_HOST_GROUPS, JSON.stringify(updated));
      set({ customHostGroups: updated });
    }
  },

  renameHostGroup: async (oldName: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) return;
    const { customHostGroups, hosts, saveHost } = get();

    // 1. Update custom groups
    let updated = customHostGroups.map((g) => (g === oldName ? trimmed : g));
    if (!updated.includes(trimmed)) updated.push(trimmed);
    localStorage.setItem(STORAGE_KEY_HOST_GROUPS, JSON.stringify(updated));
    set({ customHostGroups: updated });

    // 2. Batch update any hosts that have this group
    const affected = hosts.filter((h) => (h.group_name || '默认分组') === oldName);
    for (const h of affected) {
      await saveHost({ ...h, group_name: trimmed });
    }
  },

  deleteHostGroup: async (name: string, targetGroup = '默认分组') => {
    if (name === targetGroup) return;
    const { customHostGroups, hosts, saveHost } = get();

    // 1. Remove from custom groups
    const updated = customHostGroups.filter((g) => g !== name);
    localStorage.setItem(STORAGE_KEY_HOST_GROUPS, JSON.stringify(updated));
    set({ customHostGroups: updated });

    // 2. Move any hosts in this group to targetGroup
    const affected = hosts.filter((h) => (h.group_name || '默认分组') === name);
    for (const h of affected) {
      await saveHost({ ...h, group_name: targetGroup });
    }
  },

  getHostGroups: () => {
    const { hosts, customHostGroups } = get();
    const setOfGroups = new Set<string>(['默认分组', ...customHostGroups]);
    for (const h of hosts) {
      if (h.group_name) {
        setOfGroups.add(h.group_name);
        const parts = h.group_name.split('/').map((s) => s.trim()).filter(Boolean);
        let acc = '';
        for (const p of parts) {
          acc = acc ? `${acc}/${p}` : p;
          setOfGroups.add(acc);
        }
      }
    }
    return Array.from(setOfGroups);
  },

  addSnippetCategory: (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const { customSnippetCategories } = get();
    if (!customSnippetCategories.includes(trimmed)) {
      const updated = [...customSnippetCategories, trimmed];
      localStorage.setItem(STORAGE_KEY_SNIPPET_CATS, JSON.stringify(updated));
      set({ customSnippetCategories: updated });
    }
  },

  renameSnippetCategory: async (oldName: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) return;
    const { customSnippetCategories, snippets, saveSnippet } = get();

    // 1. Update custom categories
    let updated = customSnippetCategories.map((c) => (c === oldName ? trimmed : c));
    if (!updated.includes(trimmed)) updated.push(trimmed);
    localStorage.setItem(STORAGE_KEY_SNIPPET_CATS, JSON.stringify(updated));
    set({ customSnippetCategories: updated });

    // 2. Batch update snippets
    const affected = snippets.filter((s) => (s.category || '通用') === oldName);
    for (const s of affected) {
      await saveSnippet({ ...s, category: trimmed });
    }
  },

  deleteSnippetCategory: async (name: string, targetCategory = '通用') => {
    if (name === targetCategory) return;
    const { customSnippetCategories, snippets, saveSnippet } = get();

    // 1. Remove from custom categories
    const updated = customSnippetCategories.filter((c) => c !== name);
    localStorage.setItem(STORAGE_KEY_SNIPPET_CATS, JSON.stringify(updated));
    set({ customSnippetCategories: updated });

    // 2. Move any snippets to targetCategory
    const affected = snippets.filter((s) => (s.category || '通用') === name);
    for (const s of affected) {
      await saveSnippet({ ...s, category: targetCategory });
    }
  },

  getSnippetCategories: () => {
    const { snippets, customSnippetCategories } = get();
    const setOfCats = new Set<string>(['通用', ...customSnippetCategories]);
    for (const s of snippets) {
      if (s.category) setOfCats.add(s.category);
    }
    return Array.from(setOfCats);
  },
}));
