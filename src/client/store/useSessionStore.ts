import { create } from 'zustand';
import { useAuthStore } from './useAuthStore';
import type { DecryptedHost, SystemMetrics, SftpEntry } from '@shared/types';
import {
  FrameType,
  parseIncomingFrame,
  encodeControlMsg,
  encodePtyData,
  type ServerControlMsg,
} from '@shared/ws-protocol';

export interface TerminalSession {
  sessionId: string;
  host: DecryptedHost;
  status: 'connecting' | 'connected' | 'disconnected' | 'error';
  errorMessage?: string;
  metrics: SystemMetrics | null;
  isMonitorOpen: boolean;
  isSftpOpen: boolean;
  sftpPath: string;
  sftpEntries: SftpEntry[];
  sftpLoading: boolean;
  sftpError?: string;
  ws: WebSocket | null;
  onPtyDataCallbacks: Set<(data: Uint8Array) => void>;
  onControlMsgCallbacks: Set<(msg: any) => void>;
  ptyLogs: Uint8Array[];
  term?: any;
  fitAddon?: any;
  intentionalDisconnect?: boolean;
  lastPingAt?: number;
  lastPongAt?: number;
  reattachAttempts?: number;
}

interface SessionStoreState {
  sessions: TerminalSession[];
  activeSessionId: string | null;
  activeTab: string; // 'overview' | sessionId
  isBroadcastMode: boolean;

  setBroadcastMode: (enabled: boolean) => void;
  openSession: (host: DecryptedHost) => void;
  closeSession: (sessionId: string) => void;
  setActiveSession: (sessionId: string) => void;
  setActiveTab: (tab: string) => void;

  toggleMonitor: (sessionId: string) => void;
  toggleSftp: (sessionId: string) => void;

  disconnectSession: (sessionId: string) => void;
  reconnectSession: (sessionId: string) => void;
  reattachSession: (sessionId: string) => void;
  syncHostUpdates: (hosts: DecryptedHost[]) => void;
  sendInputToActive: (text: string, autoEnter?: boolean) => void;
  broadcastCommand: (text: string, autoEnter?: boolean) => void;

  sftpNavigate: (sessionId: string, path: string) => void;
  sftpRefresh: (sessionId: string) => void;
}

// confirmHostKey asks whether to trust the server's host key, as ssh does on
// a first connection; the password was not sent. Trusted, the fingerprint is
// pinned on the host and the session connects again.
async function confirmHostKey(
  sessionId: string,
  host: DecryptedHost,
  msg: Extract<ServerControlMsg, { type: 'host_key' }>,
  get: () => SessionStoreState,
  set: (fn: (state: SessionStoreState) => Partial<SessionStoreState>) => void
) {
  const target = `${host.name}（${host.username}@${host.hostname}:${host.port}）`;
  const check = '核对方法：在这台服务器上运行 ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub（或 _ecdsa_ / _rsa_），看输出的指纹是否一致。';
  if (msg.kind === 'bad_signature') {
    window.alert(`${target} 的主机签名校验失败，可能被冒充，已中止连接，密码没有发送。`);
    return;
  }
  const question =
    msg.kind === 'unknown'
      ? `首次连接 ${target}

主机指纹（${msg.algorithm}）：
${msg.fingerprint}

${check}

确认一致后点“确定”，以后指纹变化会被拦截。密码尚未发送。`
      : `⚠ 警告：${target} 的主机指纹变了！

保存的：${msg.expected}
现在的：${msg.fingerprint}

可能有人冒充这台服务器来骗取密码，连接已中止，密码没有发送。只有你刚重装过系统或换过服务器时才是正常的。

${check}

确实是你自己的服务器才点“确定”信任新指纹。`;
  if (!window.confirm(question)) {
    set((state) => ({
      sessions: state.sessions.map((s) =>
        s.sessionId === sessionId ? { ...s, status: 'error', errorMessage: '未信任主机指纹，已中止连接（密码未发送）' } : s
      ),
    }));
    return;
  }
  try {
    const { useSyncStore } = await import('./useSyncStore');
    await useSyncStore.getState().trustHostKey(host.id, msg.fingerprint);
  } catch (err: any) {
    window.alert(`保存主机指纹失败：${err?.message || err}`);
    return;
  }
  set((state) => ({
    sessions: state.sessions.map((s) =>
      s.sessionId === sessionId ? { ...s, host: { ...s.host, host_key: msg.fingerprint } } : s
    ),
  }));
  get().reconnectSession(sessionId);
}

async function sendConnectHandshake(
  sessionId: string,
  host: DecryptedHost,
  ws: WebSocket,
  get: () => SessionStoreState
) {
  const { sessions } = get();
  const current = sessions.find((s) => s.sessionId === sessionId);
  const latestHost = current?.host || host;

  let creds = latestHost.credentials;
  const { masterKey } = useAuthStore.getState();
  if ((!creds || (!creds.password && !creds.privateKey)) && masterKey && latestHost.encrypted_cred) {
    try {
      const { decryptCredentials } = await import('../crypto/vault');
      creds = await decryptCredentials(masterKey, latestHost.encrypted_cred);
    } catch (e) {
      console.error('Failed to decrypt host credentials on connect:', e);
    }
  }

  const cols = current?.term?.cols || 80;
  const rows = current?.term?.rows || 24;

  const handshake = encodeControlMsg({
    type: 'connect',
    hostId: latestHost.id,
    hostname: latestHost.hostname.trim(),
    port: latestHost.port,
    username: latestHost.username.trim(),
    authType: latestHost.auth_type,
    password: creds?.password,
    privateKey: creds?.privateKey,
    passphrase: creds?.passphrase,
    connectionMode: creds?.connectionMode,
    cfAccessClientId: creds?.cfAccessClientId,
    cfAccessClientSecret: creds?.cfAccessClientSecret,
    hostKey: latestHost.host_key || undefined,
    keepaliveInterval: latestHost.keepalive_interval ?? 30,
    cols,
    rows,
  });
  ws.send(handshake);

  if (current?.isMonitorOpen !== false) {
    ws.send(encodeControlMsg({ type: 'monitor_toggle', enabled: true }));
  }
}

const reattachTimers = new Map<string, ReturnType<typeof setTimeout>>();

function scheduleAutoReattach(
  sessionId: string,
  get: () => SessionStoreState
) {
  if (reattachTimers.has(sessionId)) return;
  const current = get().sessions.find((s) => s.sessionId === sessionId);
  if (!current || current.intentionalDisconnect) return;

  const attempt = current.reattachAttempts ?? 0;
  if (attempt >= 5) return;

  const delayMs = Math.min(10000, 1000 * Math.pow(2, attempt));
  const timer = setTimeout(() => {
    reattachTimers.delete(sessionId);
    const latest = get().sessions.find((s) => s.sessionId === sessionId);
    if (!latest || latest.intentionalDisconnect) return;
    if (latest.ws && latest.ws.readyState === WebSocket.OPEN && latest.status === 'connected') return;
    get().reattachSession(sessionId);
  }, delayMs);
  reattachTimers.set(sessionId, timer);
}

function attachWebSocketSession(
  sessionId: string,
  host: DecryptedHost,
  ws: WebSocket,
  get: () => SessionStoreState,
  set: (fn: (state: SessionStoreState) => Partial<SessionStoreState>) => void,
  mode: 'connect' | 'attach' = 'connect'
) {
  ws.onopen = async () => {
    const existingTimer = reattachTimers.get(sessionId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      reattachTimers.delete(sessionId);
    }

    const now = Date.now();
    set((state) => ({
      sessions: state.sessions.map((s) =>
        s.sessionId === sessionId
          ? { ...s, lastPingAt: now, lastPongAt: now, reattachAttempts: 0 }
          : s
      ),
    }));

    const current = get().sessions.find((s) => s.sessionId === sessionId);
    const cols = current?.term?.cols || 80;
    const rows = current?.term?.rows || 24;

    if (mode === 'attach') {
      ws.send(encodeControlMsg({ type: 'attach', cols, rows }));
    } else {
      await sendConnectHandshake(sessionId, host, ws, get);
    }
  };

  ws.onmessage = (event: MessageEvent) => {
    try {
      const { type, rawPayload } = parseIncomingFrame(event.data);
      const { sessions } = get();
      const current = sessions.find((s) => s.sessionId === sessionId);
      if (!current) return;

      if (type === FrameType.PTY_DATA) {
        current.ptyLogs.push(rawPayload);
        if (current.ptyLogs.length > 5000) {
          current.ptyLogs.splice(0, current.ptyLogs.length - 4000);
        }
        for (const cb of current.onPtyDataCallbacks) {
          cb(rawPayload);
        }
      } else if (type === FrameType.MONITOR_JSON) {
        const jsonStr = new TextDecoder().decode(rawPayload);
        const metrics = JSON.parse(jsonStr) as SystemMetrics;
        set((state) => ({
          sessions: state.sessions.map((s) =>
            s.sessionId === sessionId ? { ...s, metrics } : s
          ),
        }));
      } else if (type === FrameType.CONTROL_JSON) {
        const jsonStr = new TextDecoder().decode(rawPayload);
        const msg = JSON.parse(jsonStr) as ServerControlMsg;

        for (const cb of current.onControlMsgCallbacks) {
          try {
            cb(msg);
          } catch (cbErr) {
            console.error('Control message callback error', cbErr);
          }
        }

        if (msg.type === 'pong') {
          const now = Date.now();
          set((state) => ({
            sessions: state.sessions.map((s) =>
              s.sessionId === sessionId ? { ...s, lastPongAt: now } : s
            ),
          }));
        } else if (msg.type === 'attached') {
          if (msg.state === 'connected' || msg.state === 'connecting') {
            set((state) => ({
              sessions: state.sessions.map((s) =>
                s.sessionId === sessionId
                  ? { ...s, status: msg.state, errorMessage: undefined, reattachAttempts: 0 }
                  : s
              ),
            }));
            if (current.isMonitorOpen) {
              ws.send(encodeControlMsg({ type: 'monitor_toggle', enabled: true }));
            }
            if (current.term) {
              try {
                current.term.write('\r\n\x1b[32m[WebShell: 连接已恢复，会话无缝续接]\x1b[0m\r\n');
              } catch {}
            }
          } else {
            // DO session expired or closed; fall back to fresh connect
            void sendConnectHandshake(sessionId, current.host, ws, get);
          }
        } else if (msg.type === 'host_key') {
          void confirmHostKey(sessionId, host, msg, get, set);
        } else if (msg.type === 'status') {
          set((state) => ({
            sessions: state.sessions.map((s) =>
              s.sessionId === sessionId
                ? { ...s, status: msg.state, errorMessage: msg.message }
                : s
            ),
          }));

          if (msg.state === 'connected') {
            // Trigger initial SFTP home directory list via realpath('.')
            get().sftpNavigate(sessionId, '.');
          }
        } else if (msg.type === 'sftp_list_result') {
          set((state) => ({
            sessions: state.sessions.map((s) =>
              s.sessionId === sessionId
                ? {
                    ...s,
                    sftpLoading: false,
                    sftpPath: msg.success ? msg.path : s.sftpPath,
                    sftpEntries: msg.success ? msg.entries || [] : s.sftpEntries,
                    sftpError: msg.success ? undefined : msg.error || '读取目录失败',
                  }
                : s
            ),
          }));
        } else if (msg.type === 'sftp_op_result') {
          if (msg.success) {
            set((state) => ({
              sessions: state.sessions.map((s) =>
                s.sessionId === sessionId ? { ...s, sftpError: undefined } : s
              ),
            }));
            get().sftpRefresh(sessionId);
          } else {
            set((state) => ({
              sessions: state.sessions.map((s) =>
                s.sessionId === sessionId
                  ? { ...s, sftpError: msg.error || `SFTP ${msg.action} 操作失败` }
                  : s
              ),
            }));
          }
        }
      }
    } catch (err) {
      console.error('WebSocket frame error', err);
    }
  };

  ws.onerror = () => {
    const current = get().sessions.find((s) => s.sessionId === sessionId);
    if (!current || current.ws !== ws) return;
    set((state) => ({
      sessions: state.sessions.map((s) =>
        s.sessionId === sessionId
          ? { ...s, status: 'error', errorMessage: 'WebSocket 连接异常' }
          : s
      ),
    }));
  };

  ws.onclose = () => {
    const current = get().sessions.find((s) => s.sessionId === sessionId);
    if (!current || current.ws !== ws) return;
    set((state) => ({
      sessions: state.sessions.map((s) =>
        s.sessionId === sessionId
          ? {
              ...s,
              status: 'disconnected',
              errorMessage: s.errorMessage || '会话已断开连接',
            }
          : s
      ),
    }));
    if (!current.intentionalDisconnect) {
      scheduleAutoReattach(sessionId, get);
    }
  };
}

export const useSessionStore = create<SessionStoreState>((set, get) => ({
  sessions: [],
  activeSessionId: null,
  activeTab: 'overview',
  isBroadcastMode: false,

  setBroadcastMode: (enabled) => set({ isBroadcastMode: enabled }),

  setActiveSession: (sessionId) => set({ activeSessionId: sessionId, activeTab: sessionId }),
  setActiveTab: (tab) => set({ activeTab: tab }),

  openSession: (host: DecryptedHost) => {
    const sessionId = crypto.randomUUID();
    const callbacks = new Set<(data: Uint8Array) => void>();
    const controlCallbacks = new Set<(msg: any) => void>();

    const { token } = useAuthStore.getState();
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/ssh?sessionId=${sessionId}&token=${encodeURIComponent(token || '')}`;
    const ws = new WebSocket(wsUrl);
    ws.binaryType = 'arraybuffer';

    const newSession: TerminalSession = {
      sessionId,
      host,
      status: 'connecting',
      metrics: null,
      isMonitorOpen: true,
      isSftpOpen: true,
      sftpPath: '/',
      sftpEntries: [],
      sftpLoading: false,
      ws,
      onPtyDataCallbacks: callbacks,
      onControlMsgCallbacks: controlCallbacks,
      ptyLogs: [],
    };

    set((state) => ({
      sessions: [...state.sessions, newSession],
      activeSessionId: sessionId,
      activeTab: sessionId,
    }));

    import('./useSyncStore')
      .then(({ useSyncStore }) => useSyncStore.getState().recordRecentHost(host.id))
      .catch(() => {});

    attachWebSocketSession(sessionId, host, ws, get, set);
  },

  disconnectSession: (sessionId) => {
    const existingTimer = reattachTimers.get(sessionId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      reattachTimers.delete(sessionId);
    }
    const { sessions } = get();
    const current = sessions.find((s) => s.sessionId === sessionId);
    if (!current) return;

    if (current.ws) {
      try {
        if (current.ws.readyState === WebSocket.OPEN) {
          current.ws.send(encodeControlMsg({ type: 'disconnect' }));
        }
        current.ws.onclose = null;
        current.ws.onerror = null;
        current.ws.onmessage = null;
        current.ws.close(1000, 'User disconnect');
      } catch {}
    }

    set((state) => ({
      sessions: state.sessions.map((s) =>
        s.sessionId === sessionId
          ? {
              ...s,
              status: 'disconnected',
              errorMessage: '已主动断开与服务器的连接',
              ws: null,
              intentionalDisconnect: true,
            }
          : s
      ),
    }));

    if (current.term) {
      try {
        current.term.write('\r\n\x1b[33m[WebShell: 已主动断开服务器连接]\x1b[0m\r\n');
      } catch {}
    }
  },

  reconnectSession: (sessionId) => {
    const existingTimer = reattachTimers.get(sessionId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      reattachTimers.delete(sessionId);
    }
    const { sessions } = get();
    const current = sessions.find((s) => s.sessionId === sessionId);
    if (!current) return;

    if (current.ws) {
      try {
        current.ws.onclose = null;
        current.ws.onerror = null;
        current.ws.onmessage = null;
        current.ws.close();
      } catch {}
    }

    if (current.term) {
      try {
        current.term.write('\r\n\x1b[36m[WebShell: 正在重新连接服务器...]\x1b[0m\r\n');
      } catch {}
    }

    const { token } = useAuthStore.getState();
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/ssh?sessionId=${sessionId}&token=${encodeURIComponent(token || '')}`;
    const ws = new WebSocket(wsUrl);
    ws.binaryType = 'arraybuffer';

    set((state) => ({
      sessions: state.sessions.map((s) =>
        s.sessionId === sessionId
          ? {
              ...s,
              status: 'connecting',
              errorMessage: undefined,
              ws,
              intentionalDisconnect: false,
              reattachAttempts: 0,
            }
          : s
      ),
    }));

    attachWebSocketSession(sessionId, current.host, ws, get, set, 'connect');
  },

  reattachSession: (sessionId) => {
    const { sessions } = get();
    const current = sessions.find((s) => s.sessionId === sessionId);
    if (!current || current.intentionalDisconnect) return;

    if (current.ws) {
      try {
        current.ws.onclose = null;
        current.ws.onerror = null;
        current.ws.onmessage = null;
        current.ws.close();
      } catch {}
    }

    const { token } = useAuthStore.getState();
    if (!token) return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/ssh?sessionId=${sessionId}&token=${encodeURIComponent(token)}`;
    const ws = new WebSocket(wsUrl);
    ws.binaryType = 'arraybuffer';

    set((state) => ({
      sessions: state.sessions.map((s) =>
        s.sessionId === sessionId
          ? {
              ...s,
              status: 'connecting',
              errorMessage: '正在恢复连接...',
              ws,
              reattachAttempts: (s.reattachAttempts ?? 0) + 1,
            }
          : s
      ),
    }));

    attachWebSocketSession(sessionId, current.host, ws, get, set, 'attach');
  },

  syncHostUpdates: (hosts) => {
    const hostMap = new Map(hosts.map((h) => [h.id, h]));
    set((state) => ({
      sessions: state.sessions.map((s) => {
        const updated = hostMap.get(s.host.id);
        if (!updated) return s;

        const hasIncomingCreds =
          !!updated.credentials &&
          !!(
            updated.credentials.password ||
            updated.credentials.privateKey ||
            updated.credentials.passphrase ||
            updated.credentials.cfAccessClientId ||
            updated.credentials.cfAccessClientSecret
          );

        const nextHost: DecryptedHost = hasIncomingCreds
          ? updated
          : {
              ...updated,
              credentials:
                updated.encrypted_cred === s.host.encrypted_cred
                  ? s.host.credentials
                  : updated.credentials,
            };

        return { ...s, host: nextHost };
      }),
    }));
  },

  closeSession: (sessionId) => {
    const existingTimer = reattachTimers.get(sessionId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      reattachTimers.delete(sessionId);
    }
    const { sessions, activeSessionId } = get();
    const session = sessions.find((s) => s.sessionId === sessionId);
    if (session && session.ws) {
      try {
        if (session.ws.readyState === WebSocket.OPEN) {
          session.ws.send(encodeControlMsg({ type: 'disconnect' }));
        }
        session.ws.onclose = null;
        session.ws.onerror = null;
        session.ws.close(1000, 'Session closed');
      } catch {}
    }

    const remaining = sessions.filter((s) => s.sessionId !== sessionId);
    let nextActive = activeSessionId;
    if (activeSessionId === sessionId) {
      nextActive = remaining.length > 0 ? remaining[remaining.length - 1].sessionId : null;
    }

    set({
      sessions: remaining,
      activeSessionId: nextActive,
      activeTab: nextActive || 'overview',
    });
  },

  toggleMonitor: (sessionId) => {
    set((state) => ({
      sessions: state.sessions.map((s) =>
        s.sessionId === sessionId ? { ...s, isMonitorOpen: !s.isMonitorOpen } : s
      ),
    }));
  },

  toggleSftp: (sessionId) => {
    set((state) => ({
      sessions: state.sessions.map((s) =>
        s.sessionId === sessionId ? { ...s, isSftpOpen: !s.isSftpOpen } : s
      ),
    }));
  },

  sendInputToActive: (text, autoEnter = false) => {
    const { activeSessionId, sessions, broadcastCommand, isBroadcastMode } = get();
    if (isBroadcastMode) {
      broadcastCommand(text, autoEnter);
      return;
    }

    const current = sessions.find((s) => s.sessionId === activeSessionId);
    if (current && current.ws && current.ws.readyState === WebSocket.OPEN) {
      const payload = autoEnter ? `${text}\r` : text;
      current.ws.send(encodePtyData(payload));
    }
  },

  broadcastCommand: (text, autoEnter = false) => {
    const { sessions } = get();
    const payload = autoEnter ? `${text}\r` : text;
    const packet = encodePtyData(payload);

    for (const s of sessions) {
      if (s.ws && s.ws.readyState === WebSocket.OPEN) {
        s.ws.send(packet);
      }
    }
  },

  sftpNavigate: (sessionId, path) => {
    const { sessions } = get();
    const current = sessions.find((s) => s.sessionId === sessionId);
    if (!current || !current.ws || current.ws.readyState !== WebSocket.OPEN) return;

    set((state) => ({
      sessions: state.sessions.map((s) =>
        s.sessionId === sessionId ? { ...s, sftpLoading: true } : s
      ),
    }));

    const reqId = crypto.randomUUID();
    current.ws.send(
      encodeControlMsg({
        type: 'sftp_list',
        reqId,
        path,
      })
    );
  },

  sftpRefresh: (sessionId) => {
    const { sessions } = get();
    const current = sessions.find((s) => s.sessionId === sessionId);
    if (current) {
      get().sftpNavigate(sessionId, current.sftpPath || '/');
    }
  },
}));

// Background-resilient WebSocket heartbeat & visibility/network auto-reattach
if (typeof window !== 'undefined') {
  const HEARTBEAT_INTERVAL_MS = 15000;
  const PONG_TIMEOUT_MS = 40000;

  const sendPingOrReattach = (probeTimeoutMs?: number) => {
    const store = useSessionStore.getState();
    const now = Date.now();
    for (const s of store.sessions) {
      if (s.intentionalDisconnect) continue;

      if (s.ws && s.ws.readyState === WebSocket.OPEN) {
        const lastPong = s.lastPongAt ?? now;
        const lastPing = s.lastPingAt ?? now;
        if (lastPing > lastPong && now - lastPong > PONG_TIMEOUT_MS) {
          store.reattachSession(s.sessionId);
          continue;
        }
        try {
          s.ws.send(encodeControlMsg({ type: 'ping', ts: now }));
          useSessionStore.setState((state) => ({
            sessions: state.sessions.map((item) =>
              item.sessionId === s.sessionId ? { ...item, lastPingAt: now } : item
            ),
          }));

          if (probeTimeoutMs) {
            setTimeout(() => {
              const latest = useSessionStore.getState().sessions.find((item) => item.sessionId === s.sessionId);
              if (!latest || latest.intentionalDisconnect) return;
              if ((latest.lastPongAt ?? 0) < now) {
                useSessionStore.getState().reattachSession(s.sessionId);
              }
            }, probeTimeoutMs);
          }
        } catch {
          store.reattachSession(s.sessionId);
        }
      } else if (s.status !== 'connecting') {
        store.reattachSession(s.sessionId);
      }
    }
  };

  // Use a Web Worker timer so background tab throttling does not stall WebSocket heartbeats
  let heartbeatWorker: Worker | null = null;
  try {
    const workerCode = `setInterval(() => postMessage('tick'), ${HEARTBEAT_INTERVAL_MS});`;
    const blob = new Blob([workerCode], { type: 'application/javascript' });
    const workerUrl = URL.createObjectURL(blob);
    heartbeatWorker = new Worker(workerUrl);
    heartbeatWorker.onmessage = () => sendPingOrReattach();
  } catch {
    setInterval(() => sendPingOrReattach(), HEARTBEAT_INTERVAL_MS);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      sendPingOrReattach(3000);
    }
  });

  window.addEventListener('online', () => {
    sendPingOrReattach(3000);
  });
}
