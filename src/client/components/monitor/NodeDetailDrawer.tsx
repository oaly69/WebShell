import React, { useEffect, useMemo, useState } from 'react';
import type { DecryptedHost, MonitorHistoryPoint, MonitorNode } from '@shared/types';
import type { HistoryRange } from '../../../server/monitor/history';
import { useMonitorStore } from '../../store/useMonitorStore';
import { useSessionStore } from '../../store/useSessionStore';
import { UplotChart } from './UplotChart';
import { formatBytes, formatExpireDays, formatSpeed, formatUptime } from './formatters';
import {
  X,
  Terminal,
  RefreshCw,
  Trash2,
  Cpu,
  HardDrive,
  Wifi,
  Activity,
  Server,
  Rocket,
  Loader2,
  Copy,
  Check,
} from 'lucide-react';

interface NodeDetailDrawerProps {
  node: MonitorNode | null;
  linkedHost: DecryptedHost | null;
  onClose: () => void;
}

const RANGES: Array<{ key: HistoryRange; label: string }> = [
  { key: '1h', label: '1H' },
  { key: '6h', label: '6H' },
  { key: '24h', label: '24H' },
  { key: '7d', label: '7D' },
];

export const NodeDetailDrawer: React.FC<NodeDetailDrawerProps> = ({ node, linkedHost, onClose }) => {
  const { fetchHistory, probeHostSsh, provisionHost, deleteNode, probingNodeIds } = useMonitorStore();
  const { openSession } = useSessionStore();

  const [range, setRange] = useState<HistoryRange>('24h');
  const [history, setHistory] = useState<MonitorHistoryPoint[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionMsg, setActionMsg] = useState('');
  const [copiedCmd, setCopiedCmd] = useState(false);

  useEffect(() => {
    if (!node) return;
    let cancelled = false;
    setLoadingHistory(true);
    fetchHistory(node.id, range).then((pts) => {
      if (!cancelled) {
        setHistory(pts);
        setLoadingHistory(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [node?.id, range]);

  const chartData = useMemo(() => {
    const timestamps = history.map((p) => Math.floor(p.ts / 1000));
    const cpu = history.map((p) => p.cpu);
    const memPct = history.map((p) => (p.ram_total > 0 ? (p.ram_used / p.ram_total) * 100 : 0));
    const netIn = history.map((p) => p.net_in_speed);
    const netOut = history.map((p) => p.net_out_speed);
    const diskR = history.map((p) => p.disk_read_bps);
    const diskW = history.map((p) => p.disk_write_bps);
    const pingCt = history.map((p) => (p.ping_ct > 0 ? p.ping_ct : null));
    const pingCu = history.map((p) => (p.ping_cu > 0 ? p.ping_cu : null));
    const pingCm = history.map((p) => (p.ping_cm > 0 ? p.ping_cm : null));
    const pingBd = history.map((p) => (p.ping_bd > 0 ? p.ping_bd : null));
    return { timestamps, cpu, memPct, netIn, netOut, diskR, diskW, pingCt, pingCu, pingCm, pingBd };
  }, [history]);

  if (!node) return null;

  const m = node.metrics;
  const memPct = m && m.ram_total > 0 ? (m.ram_used / m.ram_total) * 100 : 0;
  const diskPct = m && m.disk_total > 0 ? (m.disk_used / m.disk_total) * 100 : 0;
  const isProbing = !!probingNodeIds[node.id];
  const expireLabel = formatExpireDays(node.expire_at);

  const handleOpenSsh = () => {
    if (!linkedHost) return;
    openSession(linkedHost);
    onClose();
  };

  const handleReinstallAgent = async () => {
    if (!linkedHost || actionBusy) return;
    setActionBusy(true);
    setActionMsg('正在通过 SSH 重新部署 Agent...');
    const res = await provisionHost(linkedHost, 'install');
    setActionMsg(res.ok ? 'Agent 部署完成，等待心跳刷新' : res.error || '部署失败');
    setActionBusy(false);
  };

  const handleCopyManualCmd = async () => {
    try {
      const token = localStorage.getItem('fs_token') || '';
      const res = await fetch(`/api/monitor/nodes/${node.id}/install-info`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json<{ linuxCmd: string }>();
        await navigator.clipboard.writeText(data.linuxCmd);
        setCopiedCmd(true);
        setTimeout(() => setCopiedCmd(false), 2000);
      }
    } catch {}
  };

  const handleDelete = async () => {
    if (!window.confirm(`确定移除探针节点 "${node.name}" 吗？`)) return;
    await deleteNode(node.id);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm select-none">
      <div className="flex flex-col w-full md:max-w-3xl h-full bg-fs-surface border-l border-fs-border shadow-2xl overflow-hidden">
        {/* Top Bar */}
        <div className="flex items-center justify-between border-b border-fs-border px-4 py-3 bg-fs-bg/70 shrink-0">
          <div className="flex items-center space-x-2.5 min-w-0">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                node.status === 'online'
                  ? 'bg-fs-accent'
                  : node.status === 'offline'
                  ? 'bg-fs-danger'
                  : 'bg-fs-warning animate-pulse'
              }`}
            />
            <h2 className="text-sm sm:text-base font-bold text-fs-text truncate">{node.name}</h2>
            <span className="text-[10px] px-2 py-0.5 rounded-full border border-fs-border bg-fs-surface text-fs-textMuted shrink-0">
              {node.collect_mode === 'agent' ? 'Agent 24h' : 'SSH 实时'}
            </span>
          </div>

          <div className="flex items-center space-x-1.5 shrink-0">
            {linkedHost && (
              <button
                type="button"
                onClick={handleOpenSsh}
                className="flex items-center space-x-1 rounded-lg bg-fs-primary hover:bg-fs-primaryHover px-2.5 py-1.5 text-xs font-semibold text-white transition-colors"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>SSH 终端</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-fs-textMuted hover:bg-fs-hover hover:text-fs-text"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4 text-xs">
          {/* Hardware & System Specs */}
          <div className="rounded-xl border border-fs-border bg-fs-bg/50 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <div className="text-[10px] text-fs-textMuted">系统 / 架构</div>
              <div className="font-mono text-fs-text truncate mt-0.5" title={node.os}>
                {node.os || '--'} {node.arch ? `(${node.arch})` : ''}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-fs-textMuted">CPU</div>
              <div className="font-mono text-fs-text truncate mt-0.5" title={node.cpu_info}>
                {node.cpu_cores ? `${node.cpu_cores} 核` : '--'} · {m ? `${m.cpu.toFixed(1)}%` : '--'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-fs-textMuted">内存 / 磁盘</div>
              <div className="font-mono text-fs-text truncate mt-0.5">
                {formatBytes(node.ram_total)} · {formatBytes(node.disk_total)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-fs-textMuted">IP / 运行时间</div>
              <div className="font-mono text-fs-text truncate mt-0.5" title={node.ip_v4 || node.ip_v6}>
                {node.ip_v4 || node.ip_v6 || '--'} · {formatUptime(m?.boot_time, m?.uptime_sec)}
              </div>
            </div>
            {m && (
              <>
                <div>
                  <div className="text-[10px] text-fs-textMuted">负载 (Load)</div>
                  <div className="font-mono text-fs-text mt-0.5">{m.load_avg || '--'}</div>
                </div>
                <div>
                  <div className="text-[10px] text-fs-textMuted">TCP / UDP / 进程</div>
                  <div className="font-mono text-fs-text mt-0.5">
                    {m.tcp_conn} / {m.udp_conn} / {m.processes}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-fs-textMuted">本月流量 (↑ / ↓)</div>
                  <div className="font-mono text-fs-text mt-0.5">
                    {formatBytes(m.net_tx_monthly)} / {formatBytes(m.net_rx_monthly)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-fs-textMuted">版本 / 到期</div>
                  <div className="font-mono text-fs-text mt-0.5">
                    {node.agent_version || '--'} {expireLabel ? `· ${expireLabel}` : ''}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Live Gauges Summary */}
          {m && (
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-fs-border bg-fs-bg/50 p-3">
                <div className="flex items-center justify-between text-fs-textMuted mb-1">
                  <span className="flex items-center space-x-1"><Cpu className="w-3.5 h-3.5 text-fs-info" /><span>CPU</span></span>
                  <span className="font-mono font-bold text-fs-text">{m.cpu.toFixed(1)}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-fs-border overflow-hidden">
                  <div className="h-full bg-fs-info transition-all" style={{ width: `${Math.min(100, m.cpu)}%` }} />
                </div>
              </div>
              <div className="rounded-xl border border-fs-border bg-fs-bg/50 p-3">
                <div className="flex items-center justify-between text-fs-textMuted mb-1">
                  <span className="flex items-center space-x-1"><Activity className="w-3.5 h-3.5 text-fs-accent" /><span>内存</span></span>
                  <span className="font-mono font-bold text-fs-text">{memPct.toFixed(1)}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-fs-border overflow-hidden">
                  <div className="h-full bg-fs-accent transition-all" style={{ width: `${Math.min(100, memPct)}%` }} />
                </div>
              </div>
              <div className="rounded-xl border border-fs-border bg-fs-bg/50 p-3">
                <div className="flex items-center justify-between text-fs-textMuted mb-1">
                  <span className="flex items-center space-x-1"><HardDrive className="w-3.5 h-3.5 text-fs-warning" /><span>磁盘</span></span>
                  <span className="font-mono font-bold text-fs-text">{diskPct.toFixed(1)}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-fs-border overflow-hidden">
                  <div className="h-full bg-fs-warning transition-all" style={{ width: `${Math.min(100, diskPct)}%` }} />
                </div>
              </div>
            </div>
          )}

          {/* History Charts Header */}
          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center space-x-2">
              <span className="font-bold text-fs-text">历史监控趋势</span>
              {loadingHistory && <Loader2 className="w-3.5 h-3.5 animate-spin text-fs-info" />}
            </div>
            <div className="flex items-center rounded-lg border border-fs-border bg-fs-bg p-0.5">
              {RANGES.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => setRange(r.key)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold transition-colors ${
                    range === r.key ? 'bg-fs-primary text-white' : 'text-fs-textMuted hover:text-fs-text'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          {history.length === 0 && !loadingHistory ? (
            <div className="rounded-xl border border-dashed border-fs-border p-8 text-center text-fs-textMuted">
              当前时间段暂无历史采样数据。若刚部署 Agent，请等待约 10~60 秒首条数据上报。
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {/* CPU & Memory Chart */}
              <div className="rounded-xl border border-fs-border bg-fs-bg/50 p-3">
                <div className="text-[11px] font-semibold text-fs-text mb-1.5">CPU & 内存使用率 (%)</div>
                <UplotChart
                  timestamps={chartData.timestamps}
                  seriesData={[chartData.cpu, chartData.memPct]}
                  seriesConfigs={[
                    { label: 'CPU %', stroke: '#38bdf8', fill: 'rgba(56,189,248,0.12)', valueFormatter: (v) => `${v.toFixed(1)}%` },
                    { label: '内存 %', stroke: '#34d399', fill: 'rgba(52,211,153,0.10)', valueFormatter: (v) => `${v.toFixed(1)}%` },
                  ]}
                  yRange={[0, 100]}
                  yAxisFormatter={(v) => `${v}%`}
                />
              </div>

              {/* Network Speed Chart */}
              <div className="rounded-xl border border-fs-border bg-fs-bg/50 p-3">
                <div className="flex items-center space-x-1.5 text-[11px] font-semibold text-fs-text mb-1.5">
                  <Wifi className="w-3.5 h-3.5 text-fs-info" />
                  <span>网络实时速率 (RX / TX)</span>
                </div>
                <UplotChart
                  timestamps={chartData.timestamps}
                  seriesData={[chartData.netIn, chartData.netOut]}
                  seriesConfigs={[
                    { label: '下行 RX', stroke: '#38bdf8', valueFormatter: (v) => formatSpeed(v) },
                    { label: '上行 TX', stroke: '#fbbf24', valueFormatter: (v) => formatSpeed(v) },
                  ]}
                  yAxisFormatter={(v) => formatSpeed(v)}
                />
              </div>

              {/* Ping Latency Chart */}
              <div className="rounded-xl border border-fs-border bg-fs-bg/50 p-3">
                <div className="text-[11px] font-semibold text-fs-text mb-1.5">三网延迟追踪 (ms)</div>
                <UplotChart
                  timestamps={chartData.timestamps}
                  seriesData={[chartData.pingCt, chartData.pingCu, chartData.pingCm, chartData.pingBd]}
                  seriesConfigs={[
                    { label: '电信', stroke: '#38bdf8', valueFormatter: (v) => `${v.toFixed(0)}ms` },
                    { label: '联通', stroke: '#f97316', valueFormatter: (v) => `${v.toFixed(0)}ms` },
                    { label: '移动', stroke: '#a855f7', valueFormatter: (v) => `${v.toFixed(0)}ms` },
                    { label: 'BGP', stroke: '#22c55e', valueFormatter: (v) => `${v.toFixed(0)}ms` },
                  ]}
                  yAxisFormatter={(v) => `${Math.round(v)}ms`}
                />
              </div>

              {/* Disk IO Chart */}
              <div className="rounded-xl border border-fs-border bg-fs-bg/50 p-3">
                <div className="text-[11px] font-semibold text-fs-text mb-1.5">磁盘 I/O 吞吐</div>
                <UplotChart
                  timestamps={chartData.timestamps}
                  seriesData={[chartData.diskR, chartData.diskW]}
                  seriesConfigs={[
                    { label: '读取', stroke: '#60a5fa', valueFormatter: (v) => formatSpeed(v) },
                    { label: '写入', stroke: '#f43f5e', valueFormatter: (v) => formatSpeed(v) },
                  ]}
                  yAxisFormatter={(v) => formatSpeed(v)}
                />
              </div>
            </div>
          )}

          {/* Node Lifecycle Actions */}
          <div className="rounded-xl border border-fs-border bg-fs-bg/50 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-fs-text flex items-center space-x-1.5">
                <Server className="w-3.5 h-3.5 text-fs-accent" />
                <span>探针运维操作</span>
              </span>
              {actionMsg && <span className="text-[11px] text-fs-info">{actionMsg}</span>}
            </div>

            <div className="flex flex-wrap gap-2">
              {linkedHost && (
                <>
                  <button
                    type="button"
                    onClick={() => probeHostSsh(linkedHost, node.id)}
                    disabled={isProbing}
                    className="flex items-center space-x-1.5 rounded-lg border border-fs-border bg-fs-surface hover:bg-fs-hover px-3 py-1.5 text-xs text-fs-text disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-fs-info ${isProbing ? 'animate-spin' : ''}`} />
                    <span>{isProbing ? 'SSH 探测中...' : '立即 SSH 采样'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleReinstallAgent}
                    disabled={actionBusy}
                    className="flex items-center space-x-1.5 rounded-lg border border-fs-border bg-fs-surface hover:bg-fs-hover px-3 py-1.5 text-xs text-fs-text disabled:opacity-50"
                  >
                    <Rocket className="w-3.5 h-3.5 text-fs-primary" />
                    <span>SSH 重装/升级 Agent</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleCopyManualCmd}
                className="flex items-center space-x-1.5 rounded-lg border border-fs-border bg-fs-surface hover:bg-fs-hover px-3 py-1.5 text-xs text-fs-text"
              >
                {copiedCmd ? <Check className="w-3.5 h-3.5 text-fs-accent" /> : <Copy className="w-3.5 h-3.5 text-fs-textMuted" />}
                <span>{copiedCmd ? '已复制安装命令' : '复制手动安装命令'}</span>
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="flex items-center space-x-1.5 rounded-lg border border-fs-danger/40 bg-fs-danger/10 hover:bg-fs-danger/20 px-3 py-1.5 text-xs text-fs-danger ml-auto"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>移除节点</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
