import { create } from 'zustand';
import { useAuthStore } from './useAuthStore';
import type {
  DecryptedHost,
  MonitorAlertRecord,
  MonitorHistoryPoint,
  MonitorMetricsSnapshot,
  MonitorNode,
  MonitorSettingsRecord,
} from '@shared/types';
import type { HistoryRange } from '../../server/monitor/history';

export interface ProvisionResult {
  hostId: string;
  hostName: string;
  status: 'pending' | 'running' | 'success' | 'error';
  message?: string;
  output?: string;
}

interface MonitorStoreState {
  nodes: MonitorNode[];
  loading: boolean;
  wsConnected: boolean;
  settings: MonitorSettingsRecord | null;
  alerts: MonitorAlertRecord[];
  probingNodeIds: Record<string, boolean>;

  fetchNodes: () => Promise<void>;
  createNode: (payload: {
    name: string;
    host_id?: string | null;
    group_name?: string;
    region?: string;
    collect_mode?: 'agent' | 'ssh';
  }) => Promise<MonitorNode | null>;
  updateNode: (id: string, patch: Partial<MonitorNode>) => Promise<void>;
  deleteNode: (id: string) => Promise<void>;
  fetchHistory: (nodeId: string, range: HistoryRange) => Promise<MonitorHistoryPoint[]>;

  fetchSettings: () => Promise<void>;
  saveSettings: (patch: Partial<MonitorSettingsRecord>) => Promise<void>;

  fetchAlerts: () => Promise<void>;
  ackAlert: (id: string) => Promise<void>;

  provisionHost: (
    host: DecryptedHost,
    action: 'install' | 'uninstall',
    ghProxy?: string
  ) => Promise<{ ok: boolean; output?: string; error?: string }>;
  probeHostSsh: (host: DecryptedHost, existingNodeId?: string) => Promise<boolean>;

  connectStream: () => void;
  disconnectStream: () => void;
}

let wsInstance: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let pingTimer: ReturnType<typeof setInterval> | null = null;
let shouldStayConnected = false;

function authHeaders(): Record<string, string> {
  const token = useAuthStore.getState().token;
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function buildSshTarget(host: DecryptedHost) {
  return {
    hostname: host.hostname,
    port: host.port,
    username: host.username,
    auth_type: host.auth_type,
    password: host.credentials.password,
    privateKey: host.credentials.privateKey,
    passphrase: host.credentials.passphrase,
    connectionMode: host.credentials.connectionMode,
    cfAccessClientId: host.credentials.cfAccessClientId,
    cfAccessClientSecret: host.credentials.cfAccessClientSecret,
    host_key: host.host_key,
  };
}

export const useMonitorStore = create<MonitorStoreState>((set, get) => ({
  nodes: [],
  loading: false,
  wsConnected: false,
  settings: null,
  alerts: [],
  probingNodeIds: {},

  fetchNodes: async () => {
    const token = useAuthStore.getState().token;
    if (!token) return;
    set({ loading: true });
    try {
      const res = await fetch('/api/monitor/nodes', { headers: authHeaders() });
      if (res.ok) {
        const data = (await res.json()) as MonitorNode[];
        set({ nodes: data });
      }
    } catch (err) {
      console.error('fetchNodes error:', err);
    } finally {
      set({ loading: false });
    }
  },

  createNode: async (payload) => {
    const res = await fetch('/api/monitor/nodes', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const node = (await res.json()) as MonitorNode;
    set((s) => {
      const exists = s.nodes.some((n) => n.id === node.id);
      return {
        nodes: exists ? s.nodes.map((n) => (n.id === node.id ? node : n)) : [...s.nodes, node],
      };
    });
    return node;
  },

  updateNode: async (id, patch) => {
    const res = await fetch(`/api/monitor/nodes/${id}`, {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      set((s) => ({
        nodes: s.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
      }));
    }
  },

  deleteNode: async (id) => {
    const res = await fetch(`/api/monitor/nodes/${id}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (res.ok) {
      set((s) => ({ nodes: s.nodes.filter((n) => n.id !== id) }));
    }
  },

  fetchHistory: async (nodeId, range) => {
    const res = await fetch(`/api/monitor/nodes/${nodeId}/history?range=${range}`, {
      headers: authHeaders(),
    });
    if (!res.ok) return [];
    return (await res.json()) as MonitorHistoryPoint[];
  },

  fetchSettings: async () => {
    const token = useAuthStore.getState().token;
    if (!token) return;
    const res = await fetch('/api/monitor/settings', { headers: authHeaders() });
    if (res.ok) {
      set({ settings: (await res.json()) as MonitorSettingsRecord });
    }
  },

  saveSettings: async (patch) => {
    const res = await fetch('/api/monitor/settings', {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      set((s) => ({
        settings: s.settings ? { ...s.settings, ...patch, updated_at: Date.now() } : null,
      }));
    }
  },

  fetchAlerts: async () => {
    const token = useAuthStore.getState().token;
    if (!token) return;
    const res = await fetch('/api/monitor/alerts', { headers: authHeaders() });
    if (res.ok) {
      set({ alerts: (await res.json()) as MonitorAlertRecord[] });
    }
  },

  ackAlert: async (id) => {
    const res = await fetch(`/api/monitor/alerts/${id}/ack`, {
      method: 'POST',
      headers: authHeaders(),
    });
    if (res.ok) {
      set((s) => ({
        alerts: s.alerts.map((a) =>
          a.id === id ? { ...a, resolved: 1, resolved_at: Date.now() } : a
        ),
      }));
    }
  },

  provisionHost: async (host, action, ghProxy) => {
    let node = get().nodes.find((n) => n.host_id === host.id);
    if (!node) {
      const created = await get().createNode({
        name: host.name,
        host_id: host.id,
        group_name: host.group_name || '默认分组',
        collect_mode: action === 'install' ? 'agent' : 'ssh',
      });
      if (!created) return { ok: false, error: '创建探针节点失败' };
      node = created;
    }

    const res = await fetch(`/api/monitor/nodes/${node.id}/provision`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        action,
        target: buildSshTarget(host),
        ghProxy,
      }),
    });

    const data = await res.json<{ ok?: boolean; output?: string; error?: string }>();
    if (res.ok && data.ok) {
      set((s) => ({
        nodes: s.nodes.map((n) =>
          n.id === node!.id
            ? { ...n, collect_mode: action === 'uninstall' ? 'ssh' : 'agent' }
            : n
        ),
      }));
      return { ok: true, output: data.output };
    }
    return { ok: false, error: data.error || '部署失败', output: data.output };
  },

  probeHostSsh: async (host, existingNodeId) => {
    let nodeId = existingNodeId || get().nodes.find((n) => n.host_id === host.id)?.id;
    if (!nodeId) {
      const created = await get().createNode({
        name: host.name,
        host_id: host.id,
        group_name: host.group_name || '默认分组',
        collect_mode: 'ssh',
      });
      if (!created) return false;
      nodeId = created.id;
    }

    set((s) => ({ probingNodeIds: { ...s.probingNodeIds, [nodeId!]: true } }));
    try {
      const res = await fetch(`/api/monitor/nodes/${nodeId}/ssh-probe`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ target: buildSshTarget(host) }),
      });
      if (!res.ok) return false;
      const data = await res.json<{ ok: boolean; snap?: MonitorMetricsSnapshot; meta?: Record<string, any> }>();
      if (data.ok && data.snap) {
        set((s) => ({
          nodes: s.nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  status: 'online',
                  last_seen_at: Date.now(),
                  metrics: data.snap!,
                  os: data.meta?.os ?? n.os,
                  kernel_version: data.meta?.kernel_version ?? n.kernel_version,
                  cpu_info: data.meta?.cpu_info ?? n.cpu_info,
                  cpu_cores: data.meta?.cpu_cores ?? n.cpu_cores,
                  ram_total: data.meta?.ram_total ?? n.ram_total,
                  disk_total: data.meta?.disk_total ?? n.disk_total,
                }
              : n
          ),
        }));
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      set((s) => {
        const next = { ...s.probingNodeIds };
        delete next[nodeId!];
        return { probingNodeIds: next };
      });
    }
  },

  connectStream: () => {
    const token = useAuthStore.getState().token;
    if (!token) return;
    shouldStayConnected = true;

    if (wsInstance && (wsInstance.readyState === WebSocket.OPEN || wsInstance.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws/monitor/stream?token=${encodeURIComponent(token)}`;
    const ws = new WebSocket(url);
    wsInstance = ws;

    ws.onopen = () => {
      set({ wsConnected: true });
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send('ping');
        }
      }, 25_000);
    };

    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string' || ev.data === 'pong') return;
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'metrics_batch' && Array.isArray(msg.items)) {
          set((s) => {
            const byId = new Map<string, any>(msg.items.map((it: any) => [it.nodeId, it]));
            return {
              nodes: s.nodes.map((node) => {
                const upd = byId.get(node.id);
                if (!upd) return node;
                return {
                  ...node,
                  status: upd.status || node.status,
                  last_seen_at: upd.lastSeenAt || node.last_seen_at,
                  metrics: upd.metrics ?? node.metrics,
                  ...(upd.meta || {}),
                };
              }),
            };
          });
        }
      } catch {}
    };

    ws.onclose = () => {
      if (wsInstance === ws) wsInstance = null;
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      set({ wsConnected: false });
      if (shouldStayConnected) {
        if (reconnectTimer) clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(() => get().connectStream(), 3000);
      }
    };
  },

  disconnectStream: () => {
    shouldStayConnected = false;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    if (wsInstance) {
      try {
        wsInstance.close(1000, 'Left monitor tab');
      } catch {}
      wsInstance = null;
    }
    set({ wsConnected: false });
  },
}));
