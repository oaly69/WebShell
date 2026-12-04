import React, { useMemo, useState } from 'react';
import { useSyncStore } from '../../store/useSyncStore';
import { useMonitorStore, type ProvisionResult } from '../../store/useMonitorStore';
import { useAuthStore } from '../../store/useAuthStore';
import {
  X,
  Server,
  Rocket,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Terminal,
  Eye,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

interface ProvisionModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ProvisionModal: React.FC<ProvisionModalProps> = ({ isOpen, onClose }) => {
  const { hosts } = useSyncStore();
  const { masterKey } = useAuthStore();
  const { nodes, provisionHost, createNode, probeHostSsh } = useMonitorStore();

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [ghProxy, setGhProxy] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [results, setResults] = useState<Record<string, ProvisionResult>>({});
  const [expandedLogs, setExpandedLogs] = useState<Record<string, boolean>>({});

  const nodeByHostId = useMemo(() => {
    const map = new Map<string, (typeof nodes)[number]>();
    for (const n of nodes) {
      if (n.host_id) map.set(n.host_id, n);
    }
    return map;
  }, [nodes]);

  if (!isOpen) return null;

  const toggleSelect = (id: string) => {
    if (isRunning) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectUnmonitored = () => {
    if (isRunning) return;
    const next = new Set<string>();
    for (const h of hosts) {
      const n = nodeByHostId.get(h.id);
      if (!n || n.collect_mode !== 'agent' || n.status === 'pending') {
        next.add(h.id);
      }
    }
    setSelectedIds(next);
  };

  const handleBatchInstall = async () => {
    if (selectedIds.size === 0 || isRunning) return;
    setIsRunning(true);
    const targets = hosts.filter((h) => selectedIds.has(h.id));

    const initialResults: Record<string, ProvisionResult> = {};
    for (const h of targets) {
      initialResults[h.id] = { hostId: h.id, hostName: h.name, status: 'pending' };
    }
    setResults(initialResults);

    for (const host of targets) {
      setResults((prev) => ({
        ...prev,
        [host.id]: { hostId: host.id, hostName: host.name, status: 'running', message: '正在通过 SSH 部署 cf-probe...' },
      }));

      const res = await provisionHost(host, 'install', ghProxy);
      setResults((prev) => ({
        ...prev,
        [host.id]: {
          hostId: host.id,
          hostName: host.name,
          status: res.ok ? 'success' : 'error',
          message: res.ok ? 'Agent 部署成功，等待首条心跳上报' : res.error || '部署失败',
          output: res.output,
        },
      }));
    }

    setIsRunning(false);
  };

  const handleAddAgentless = async () => {
    if (selectedIds.size === 0 || isRunning) return;
    setIsRunning(true);
    const targets = hosts.filter((h) => selectedIds.has(h.id));

    for (const host of targets) {
      setResults((prev) => ({
        ...prev,
        [host.id]: { hostId: host.id, hostName: host.name, status: 'running', message: '正在执行无 Agent SSH 首次探测...' },
      }));
      let node = nodeByHostId.get(host.id);
      if (!node) {
        node =
          (await createNode({
            name: host.name,
            host_id: host.id,
            group_name: host.group_name || '默认分组',
            collect_mode: 'ssh',
          })) ?? undefined;
      }
      const ok = node ? await probeHostSsh(host, node.id) : false;
      setResults((prev) => ({
        ...prev,
        [host.id]: {
          hostId: host.id,
          hostName: host.name,
          status: ok ? 'success' : 'error',
          message: ok ? '已添加为 SSH 实时探测节点' : 'SSH 探测失败，请检查连通性',
        },
      }));
    }

    setIsRunning(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-2 sm:p-4 select-none">
      <div className="flex flex-col w-full max-w-2xl max-h-[90vh] rounded-2xl border border-fs-border bg-fs-surface shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-fs-border px-4 py-3 bg-fs-bg/60 shrink-0">
          <div className="flex items-center space-x-2">
            <Rocket className="w-4 h-4 text-fs-primary" />
            <h2 className="text-sm font-bold text-fs-text">一键纳管主机 / 自动部署探针</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isRunning}
            className="p-1 rounded-lg text-fs-textMuted hover:bg-fs-hover hover:text-fs-text disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {!masterKey && (
            <div className="flex items-center space-x-2 rounded-xl border border-fs-warning/40 bg-fs-warning/10 px-3 py-2 text-fs-warning">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>请先解锁主密码库（E2EE Vault），才能读取主机 SSH 凭据进行自动部署。</span>
            </div>
          )}

          <div className="rounded-xl border border-fs-border bg-fs-bg/50 p-3 space-y-2">
            <p className="text-fs-textMuted leading-relaxed">
              无需手动 SSH 登录每台 VPS 复制命令。勾选下方主机后，系统将直接复用已保存的 SSH 凭据静默安装{' '}
              <code className="text-fs-info font-mono">cfsm-agent</code>（单向上报、支持 24h 历史与离线告警），或添加为无 Agent 的 SSH 实时探测节点。
            </p>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
              <label className="text-[11px] text-fs-textMuted shrink-0">GitHub 加速代理（可选，国内机推荐）：</label>
              <input
                type="text"
                value={ghProxy}
                onChange={(e) => setGhProxy(e.target.value)}
                placeholder="例如 https://ghfast.top"
                disabled={isRunning}
                className="flex-1 rounded-lg border border-fs-border bg-fs-bg px-2.5 py-1.5 text-xs text-fs-text placeholder:text-fs-textMuted/60 focus:border-fs-primary focus:outline-none"
              />
            </div>
          </div>

          {/* Selection Bar */}
          <div className="flex items-center justify-between">
            <span className="text-fs-textMuted">
              共 {hosts.length} 台主机 · 已选 <strong className="text-fs-text">{selectedIds.size}</strong> 台
            </span>
            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={selectUnmonitored}
                disabled={isRunning}
                className="rounded-lg border border-fs-border bg-fs-bg hover:bg-fs-hover px-2.5 py-1 text-[11px] text-fs-info transition-colors"
              >
                全选未纳管
              </button>
              <button
                type="button"
                onClick={() => !isRunning && setSelectedIds(new Set())}
                disabled={isRunning}
                className="rounded-lg border border-fs-border bg-fs-bg hover:bg-fs-hover px-2.5 py-1 text-[11px] text-fs-textMuted transition-colors"
              >
                清空选择
              </button>
            </div>
          </div>

          {/* Host List */}
          <div className="space-y-2">
            {hosts.length === 0 ? (
              <div className="text-center py-8 text-fs-textMuted">暂无已配置主机，请先在“服务器”中添加主机。</div>
            ) : (
              hosts.map((host) => {
                const node = nodeByHostId.get(host.id);
                const checked = selectedIds.has(host.id);
                const res = results[host.id];
                const isExpanded = !!expandedLogs[host.id];

                return (
                  <div
                    key={host.id}
                    className={`rounded-xl border transition-colors ${
                      checked ? 'border-fs-primary/70 bg-fs-primary/5' : 'border-fs-border bg-fs-bg/60'
                    }`}
                  >
                    <div
                      onClick={() => toggleSelect(host.id)}
                      className="flex items-center justify-between p-3 cursor-pointer gap-2"
                    >
                      <div className="flex items-center space-x-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {}}
                          disabled={isRunning}
                          className="h-4 w-4 rounded border-fs-border text-fs-primary focus:ring-0"
                        />
                        <Server className="w-4 h-4 text-fs-accent shrink-0" />
                        <div className="min-w-0">
                          <div className="flex items-center space-x-2">
                            <span className="font-semibold text-fs-text truncate">{host.name}</span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-fs-surface border border-fs-border text-fs-textMuted">
                              {host.group_name || '默认分组'}
                            </span>
                          </div>
                          <div className="text-[11px] text-fs-textMuted font-mono truncate">
                            {host.username}@{host.hostname}:{host.port}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 flex items-center space-x-2">
                        {res ? (
                          <span
                            className={`flex items-center space-x-1 text-[11px] font-medium ${
                              res.status === 'success'
                                ? 'text-fs-accent'
                                : res.status === 'error'
                                ? 'text-fs-danger'
                                : res.status === 'running'
                                ? 'text-fs-info'
                                : 'text-fs-textMuted'
                            }`}
                          >
                            {res.status === 'running' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            {res.status === 'success' && <CheckCircle2 className="w-3.5 h-3.5" />}
                            {res.status === 'error' && <AlertCircle className="w-3.5 h-3.5" />}
                            <span>{res.status === 'pending' ? '排队中' : res.message}</span>
                          </span>
                        ) : node ? (
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full border ${
                              node.status === 'online'
                                ? 'bg-fs-accent/15 text-fs-accent border-fs-accent/30'
                                : 'bg-fs-surface text-fs-textMuted border-fs-border'
                            }`}
                          >
                            {node.collect_mode === 'agent' ? '已装 Agent' : 'SSH 模式'}
                          </span>
                        ) : (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-fs-surface border border-fs-border text-fs-textMuted">
                            未纳管
                          </span>
                        )}

                        {res?.output && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedLogs((p) => ({ ...p, [host.id]: !p[host.id] }));
                            }}
                            className="p-1 rounded hover:bg-fs-hover text-fs-textMuted"
                            title="查看部署输出日志"
                          >
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        )}
                      </div>
                    </div>

                    {res?.output && isExpanded && (
                      <pre className="mx-3 mb-3 p-2.5 rounded-lg bg-black/70 text-[10px] font-mono text-gray-200 max-h-40 overflow-y-auto whitespace-pre-wrap break-all select-text">
                        {res.output}
                      </pre>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 border-t border-fs-border px-4 py-3 bg-fs-bg/60 shrink-0">
          <button
            type="button"
            onClick={handleAddAgentless}
            disabled={isRunning || selectedIds.size === 0 || !masterKey}
            className="flex items-center justify-center space-x-1.5 rounded-xl border border-fs-border bg-fs-surface hover:bg-fs-hover px-3 py-2 text-xs font-medium text-fs-text disabled:opacity-40 transition-colors"
          >
            <Eye className="w-3.5 h-3.5 text-fs-info" />
            <span>仅添加为无 Agent (SSH 探测)</span>
          </button>

          <button
            type="button"
            onClick={handleBatchInstall}
            disabled={isRunning || selectedIds.size === 0 || !masterKey}
            className="flex items-center justify-center space-x-1.5 rounded-xl bg-fs-primary hover:bg-fs-primaryHover px-4 py-2 text-xs font-semibold text-white shadow-md shadow-fs-primary/20 disabled:opacity-40 transition-all"
          >
            {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Terminal className="w-4 h-4" />}
            <span>{isRunning ? '正在部署...' : `一键部署 Agent (${selectedIds.size})`}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
