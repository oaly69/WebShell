import React, { useEffect, useMemo, useState } from 'react';
import { useMonitorStore } from '../../store/useMonitorStore';
import { useSyncStore } from '../../store/useSyncStore';
import { useSessionStore } from '../../store/useSessionStore';
import type { DecryptedHost, MonitorNode } from '@shared/types';
import { NodeDetailDrawer } from './NodeDetailDrawer';
import { ProvisionModal } from './ProvisionModal';
import { MonitorSettingsModal } from './MonitorSettingsModal';
import {
  formatBytes,
  formatExpireDays,
  formatSpeed,
  formatUptime,
  usageBarColor,
  usageTextColor,
} from './formatters';
import {
  Activity,
  Bell,
  Cpu,
  HardDrive,
  LayoutGrid,
  List,
  RefreshCw,
  Rocket,
  Search,
  Server,
  Settings,
  Terminal,
  Wifi,
  ArrowUpDown,
} from 'lucide-react';

type ViewMode = 'grid' | 'table';
type StatusFilter = 'all' | 'online' | 'offline';
type SortKey = 'name' | 'cpu' | 'mem' | 'disk' | 'net_in' | 'net_out';

export const MonitorDashboard: React.FC<{ isActive: boolean }> = ({ isActive }) => {
  const {
    nodes,
    alerts,
    wsConnected,
    probingNodeIds,
    fetchNodes,
    fetchAlerts,
    connectStream,
    disconnectStream,
    probeHostSsh,
  } = useMonitorStore();
  const { hosts, getHostGroups } = useSyncStore();
  const { openSession } = useSessionStore();

  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    return (localStorage.getItem('fs_monitor_view') as ViewMode) || 'grid';
  });
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedGroup, setSelectedGroup] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortAsc, setSortAsc] = useState(true);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [isProvisionOpen, setIsProvisionOpen] = useState(false);
  const [settingsModal, setSettingsModal] = useState<{ open: boolean; tab: 'settings' | 'alerts' }>({
    open: false,
    tab: 'settings',
  });

  useEffect(() => {
    if (isActive) {
      fetchNodes();
      fetchAlerts();
      connectStream();
    } else {
      disconnectStream();
    }
    return () => {
      disconnectStream();
    };
  }, [isActive]);

  const hostById = useMemo(() => {
    const m = new Map<string, DecryptedHost>();
    for (const h of hosts) m.set(h.id, h);
    return m;
  }, [hosts]);

  const groups = useMemo(() => {
    const set = new Set<string>(getHostGroups());
    for (const n of nodes) {
      if (n.group_name) set.add(n.group_name);
    }
    return Array.from(set);
  }, [nodes, hosts]);

  const stats = useMemo(() => {
    let online = 0;
    let offline = 0;
    let totalRx = 0;
    let totalTx = 0;
    let cpuSum = 0;
    let cpuCount = 0;
    let expiringSoon = 0;
    const now = Date.now();

    for (const n of nodes) {
      if (n.status === 'online') {
        online++;
        if (n.metrics) {
          totalRx += n.metrics.net_in_speed || 0;
          totalTx += n.metrics.net_out_speed || 0;
          cpuSum += n.metrics.cpu || 0;
          cpuCount++;
        }
      } else if (n.status === 'offline') {
        offline++;
      }
      if (n.expire_at && n.expire_at - now <= 7 * 24 * 3600 * 1000 && n.expire_at > now) {
        expiringSoon++;
      }
    }

    return {
      total: nodes.length,
      online,
      offline,
      totalRx,
      totalTx,
      avgCpu: cpuCount > 0 ? cpuSum / cpuCount : 0,
      expiringSoon,
      unresolvedAlerts: alerts.filter((a) => a.resolved === 0).length,
    };
  }, [nodes, alerts]);

  const filteredNodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = nodes.filter((n) => {
      if (n.is_hidden) return false;
      if (statusFilter === 'online' && n.status !== 'online') return false;
      if (statusFilter === 'offline' && n.status === 'online') return false;
      if (
        selectedGroup !== 'all' &&
        (n.group_name || '默认分组') !== selectedGroup &&
        !(n.group_name || '').startsWith(`${selectedGroup}/`)
      ) {
        return false;
      }
      if (q) {
        const hay = `${n.name} ${n.ip_v4} ${n.ip_v6} ${n.region} ${n.os}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      let va: number | string = a.name;
      let vb: number | string = b.name;
      const ma = a.metrics;
      const mb = b.metrics;

      switch (sortKey) {
        case 'cpu':
          va = ma?.cpu ?? -1;
          vb = mb?.cpu ?? -1;
          break;
        case 'mem':
          va = ma && ma.ram_total > 0 ? ma.ram_used / ma.ram_total : -1;
          vb = mb && mb.ram_total > 0 ? mb.ram_used / mb.ram_total : -1;
          break;
        case 'disk':
          va = ma && ma.disk_total > 0 ? ma.disk_used / ma.disk_total : -1;
          vb = mb && mb.disk_total > 0 ? mb.disk_used / mb.disk_total : -1;
          break;
        case 'net_in':
          va = ma?.net_in_speed ?? -1;
          vb = mb?.net_in_speed ?? -1;
          break;
        case 'net_out':
          va = ma?.net_out_speed ?? -1;
          vb = mb?.net_out_speed ?? -1;
          break;
        default:
          va = a.name.toLowerCase();
          vb = b.name.toLowerCase();
      }

      if (va < vb) return sortAsc ? -1 : 1;
      if (va > vb) return sortAsc ? 1 : -1;
      return 0;
    });

    return list;
  }, [nodes, statusFilter, selectedGroup, search, sortKey, sortAsc]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || null,
    [nodes, selectedNodeId]
  );

  const toggleView = (mode: ViewMode) => {
    setViewMode(mode);
    localStorage.setItem('fs_monitor_view', mode);
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else {
      setSortKey(key);
      setSortAsc(key === 'name');
    }
  };

  const handleBatchSshRefresh = async () => {
    const sshNodes = filteredNodes.filter((n) => n.collect_mode === 'ssh' && n.host_id);
    for (const n of sshNodes) {
      const h = hostById.get(n.host_id!);
      if (h) probeHostSsh(h, n.id);
    }
  };

  const renderStatusDot = (node: MonitorNode) => (
    <span
      className={`w-2 h-2 rounded-full shrink-0 ${
        node.status === 'online'
          ? 'bg-fs-accent shadow-[0_0_6px_rgba(34,197,94,0.6)]'
          : node.status === 'offline'
          ? 'bg-fs-danger'
          : 'bg-fs-warning animate-pulse'
      }`}
    />
  );

  return (
    <div className="flex-1 h-full overflow-y-auto bg-fs-bg p-3 sm:p-5 lg:p-6 select-none">
      <div className="max-w-7xl mx-auto space-y-3 sm:space-y-5">
        {/* 1. Desktop KPI Summary Bar */}
        <div className="hidden md:grid grid-cols-4 gap-3.5">
          <div className="rounded-xl border border-fs-border bg-fs-surface p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-fs-textMuted">
              <span>节点在线状态</span>
              <span className="flex items-center space-x-1 text-[10px]">
                <span className={`w-1.5 h-1.5 rounded-full ${wsConnected ? 'bg-fs-accent' : 'bg-fs-warning'}`} />
                <span>{wsConnected ? '实时推送' : '重连中'}</span>
              </span>
            </div>
            <div className="mt-1.5 flex items-baseline space-x-2">
              <span className="text-2xl font-bold font-mono text-fs-accent">{stats.online}</span>
              <span className="text-xs text-fs-textMuted font-mono">/ {stats.total} 台</span>
              {stats.offline > 0 && (
                <span className="text-[11px] px-1.5 py-0.5 rounded bg-fs-danger/15 text-fs-danger font-mono">
                  {stats.offline} 离线
                </span>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-fs-border bg-fs-surface p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-fs-textMuted">
              <span>集群实时带宽</span>
              <Wifi className="w-4 h-4 text-fs-info" />
            </div>
            <div className="mt-1.5 flex items-center space-x-3 font-mono text-sm font-bold">
              <span className="text-fs-info">↓ {formatSpeed(stats.totalRx)}</span>
              <span className="text-fs-warning">↑ {formatSpeed(stats.totalTx)}</span>
            </div>
          </div>

          <div className="rounded-xl border border-fs-border bg-fs-surface p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-fs-textMuted">
              <span>平均 CPU 负载</span>
              <Cpu className="w-4 h-4 text-fs-primary" />
            </div>
            <div className="mt-1.5 flex items-baseline space-x-2">
              <span className="text-2xl font-bold font-mono text-fs-text">{stats.avgCpu.toFixed(1)}%</span>
              <span className="text-[11px] text-fs-textMuted">在线节点均值</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSettingsModal({ open: true, tab: 'alerts' })}
            className="text-left rounded-xl border border-fs-border bg-fs-surface hover:border-fs-primary/60 p-3.5 flex flex-col justify-between transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-fs-textMuted">
              <span>告警与到期</span>
              <Bell className={`w-4 h-4 ${stats.unresolvedAlerts > 0 ? 'text-fs-danger animate-bounce' : 'text-fs-textMuted'}`} />
            </div>
            <div className="mt-1.5 flex items-baseline space-x-2">
              <span className={`text-2xl font-bold font-mono ${stats.unresolvedAlerts > 0 ? 'text-fs-danger' : 'text-fs-text'}`}>
                {stats.unresolvedAlerts}
              </span>
              <span className="text-[11px] text-fs-textMuted">
                条未处理 {stats.expiringSoon > 0 ? `· ${stats.expiringSoon}台将到期` : ''}
              </span>
            </div>
          </button>
        </div>

        {/* 2. Mobile Compact Header */}
        <div className="flex md:hidden items-center justify-between rounded-xl border border-fs-border bg-fs-surface px-3 py-2.5">
          <div className="flex items-center space-x-2 min-w-0">
            <Activity className="w-4 h-4 text-fs-info shrink-0" />
            <div className="text-xs font-mono truncate">
              <span className="font-bold text-fs-accent">{stats.online}</span>
              <span className="text-fs-textMuted">/{stats.total}</span>
              <span className="mx-1.5 text-fs-border">|</span>
              <span className="text-fs-info">↓{formatSpeed(stats.totalRx)}</span>
              <span className="ml-1.5 text-fs-warning">↑{formatSpeed(stats.totalTx)}</span>
            </div>
          </div>
          <div className="flex items-center space-x-1 shrink-0">
            <button
              type="button"
              onClick={() => setIsProvisionOpen(true)}
              className="flex items-center space-x-1 rounded-lg bg-fs-primary px-2 py-1 text-[11px] font-semibold text-white"
            >
              <Rocket className="w-3 h-3" />
              <span>纳管</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsModal({ open: true, tab: stats.unresolvedAlerts > 0 ? 'alerts' : 'settings' })}
              className="relative p-1.5 rounded-lg border border-fs-border bg-fs-bg text-fs-textMuted"
            >
              <Settings className="w-3.5 h-3.5" />
              {stats.unresolvedAlerts > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-fs-danger" />
              )}
            </button>
          </div>
        </div>

        {/* 3. Filter & Action Toolbar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          {/* Group Pills (horizontally scrollable on mobile) */}
          <div className="flex items-center space-x-1.5 overflow-x-auto scrollbar-none pb-0.5 md:pb-0">
            <button
              type="button"
              onClick={() => setSelectedGroup('all')}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                selectedGroup === 'all'
                  ? 'bg-fs-primary text-white'
                  : 'bg-fs-surface border border-fs-border text-fs-textMuted hover:text-fs-text'
              }`}
            >
              全部 ({nodes.length})
            </button>
            {groups.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setSelectedGroup(g)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  selectedGroup === g
                    ? 'bg-fs-primary text-white'
                    : 'bg-fs-surface border border-fs-border text-fs-textMuted hover:text-fs-text'
                }`}
              >
                {g}
              </button>
            ))}
          </div>

          {/* Search + View Toggle + Desktop Actions */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative flex-1 sm:flex-initial sm:w-48">
              <Search className="w-3.5 h-3.5 text-fs-textMuted absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索节点 / IP / 系统..."
                className="w-full rounded-lg border border-fs-border bg-fs-surface pl-8 pr-2.5 py-1.5 text-xs text-fs-text placeholder:text-fs-textMuted/70 focus:border-fs-primary focus:outline-none"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              className="rounded-lg border border-fs-border bg-fs-surface px-2 py-1.5 text-xs text-fs-text focus:outline-none"
            >
              <option value="all">全部状态</option>
              <option value="online">仅在线</option>
              <option value="offline">离线 / 等待</option>
            </select>

            <div className="hidden md:flex items-center rounded-lg border border-fs-border bg-fs-surface p-0.5">
              <button
                type="button"
                onClick={() => toggleView('grid')}
                className={`p-1 rounded-md ${viewMode === 'grid' ? 'bg-fs-primary text-white' : 'text-fs-textMuted hover:text-fs-text'}`}
                title="卡片视图"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => toggleView('table')}
                className={`p-1 rounded-md ${viewMode === 'table' ? 'bg-fs-primary text-white' : 'text-fs-textMuted hover:text-fs-text'}`}
                title="表格视图"
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>

            {filteredNodes.some((n) => n.collect_mode === 'ssh') && (
              <button
                type="button"
                onClick={handleBatchSshRefresh}
                className="hidden sm:flex items-center space-x-1 rounded-lg border border-fs-border bg-fs-surface hover:bg-fs-hover px-2.5 py-1.5 text-xs text-fs-text"
                title="刷新所有 SSH 无 Agent 节点"
              >
                <RefreshCw className="w-3.5 h-3.5 text-fs-info" />
                <span>刷新 SSH</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsProvisionOpen(true)}
              className="hidden md:flex items-center space-x-1.5 rounded-lg bg-fs-primary hover:bg-fs-primaryHover px-3 py-1.5 text-xs font-semibold text-white shadow-sm"
            >
              <Rocket className="w-3.5 h-3.5" />
              <span>一键纳管</span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsModal({ open: true, tab: 'settings' })}
              className="hidden md:flex items-center space-x-1 rounded-lg border border-fs-border bg-fs-surface hover:bg-fs-hover px-2.5 py-1.5 text-xs text-fs-text"
            >
              <Settings className="w-3.5 h-3.5 text-fs-textMuted" />
              <span>设置</span>
            </button>
          </div>
        </div>

        {/* 4. Empty State */}
        {filteredNodes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-fs-border bg-fs-surface/40 p-10 text-center space-y-3">
            <Server className="w-10 h-10 text-fs-textMuted/50 mx-auto" />
            <div className="text-sm font-semibold text-fs-text">
              {nodes.length === 0 ? '尚未纳管任何监控节点' : '没有符合筛选条件的节点'}
            </div>
            <p className="text-xs text-fs-textMuted max-w-md mx-auto">
              无需手动登录每台 VPS。点击下方“一键纳管”，即可直接复用已保存的 SSH 凭据自动部署 Agent 或开启 SSH 实时探测。
            </p>
            {nodes.length === 0 && (
              <button
                type="button"
                onClick={() => setIsProvisionOpen(true)}
                className="inline-flex items-center space-x-1.5 rounded-xl bg-fs-primary hover:bg-fs-primaryHover px-4 py-2 text-xs font-semibold text-white"
              >
                <Rocket className="w-4 h-4" />
                <span>立即一键纳管主机</span>
              </button>
            )}
          </div>
        ) : viewMode === 'table' ? (
          /* 5A. Desktop Compact Table View */
          <div className="hidden md:block rounded-xl border border-fs-border bg-fs-surface overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-fs-border bg-fs-bg/60 text-[11px] text-fs-textMuted">
                  <th className="py-2.5 px-3 cursor-pointer" onClick={() => handleSort('name')}>
                    <span className="inline-flex items-center space-x-1"><span>节点</span><ArrowUpDown className="w-3 h-3" /></span>
                  </th>
                  <th className="py-2.5 px-3">系统 / IP</th>
                  <th className="py-2.5 px-3 cursor-pointer" onClick={() => handleSort('cpu')}>
                    <span className="inline-flex items-center space-x-1"><span>CPU</span><ArrowUpDown className="w-3 h-3" /></span>
                  </th>
                  <th className="py-2.5 px-3 cursor-pointer" onClick={() => handleSort('mem')}>
                    <span className="inline-flex items-center space-x-1"><span>内存</span><ArrowUpDown className="w-3 h-3" /></span>
                  </th>
                  <th className="py-2.5 px-3 cursor-pointer" onClick={() => handleSort('disk')}>
                    <span className="inline-flex items-center space-x-1"><span>磁盘</span><ArrowUpDown className="w-3 h-3" /></span>
                  </th>
                  <th className="py-2.5 px-3 cursor-pointer" onClick={() => handleSort('net_in')}>
                    <span className="inline-flex items-center space-x-1"><span>下行 / 上行</span><ArrowUpDown className="w-3 h-3" /></span>
                  </th>
                  <th className="py-2.5 px-3">运行时间</th>
                  <th className="py-2.5 px-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-fs-border/60">
                {filteredNodes.map((node) => {
                  const m = node.metrics;
                  const cpu = m?.cpu ?? 0;
                  const memPct = m && m.ram_total > 0 ? (m.ram_used / m.ram_total) * 100 : 0;
                  const diskPct = m && m.disk_total > 0 ? (m.disk_used / m.disk_total) * 100 : 0;
                  const linkedHost = node.host_id ? hostById.get(node.host_id) || null : null;

                  return (
                    <tr
                      key={node.id}
                      onClick={() => setSelectedNodeId(node.id)}
                      className="hover:bg-fs-hover/50 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-3 font-medium text-fs-text">
                        <div className="flex items-center space-x-2">
                          {renderStatusDot(node)}
                          <span className="truncate max-w-[160px]">{node.name}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-fs-bg border border-fs-border text-fs-textMuted">
                            {node.collect_mode === 'agent' ? 'Agent' : 'SSH'}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-fs-textMuted">
                        <div className="truncate max-w-[170px]">{node.ip_v4 || node.ip_v6 || '--'}</div>
                      </td>
                      <td className={`py-2.5 px-3 font-mono font-semibold ${usageTextColor(cpu)}`}>
                        {m ? `${cpu.toFixed(1)}%` : '--'}
                      </td>
                      <td className={`py-2.5 px-3 font-mono ${usageTextColor(memPct)}`}>
                        {m ? `${memPct.toFixed(0)}%` : '--'}
                      </td>
                      <td className={`py-2.5 px-3 font-mono ${usageTextColor(diskPct)}`}>
                        {m ? `${diskPct.toFixed(0)}%` : '--'}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">
                        {m ? (
                          <span>
                            <span className="text-fs-info">↓{formatSpeed(m.net_in_speed)}</span>{' '}
                            <span className="text-fs-warning">↑{formatSpeed(m.net_out_speed)}</span>
                          </span>
                        ) : (
                          '--'
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-fs-textMuted">
                        {formatUptime(m?.boot_time, m?.uptime_sec)}
                      </td>
                      <td className="py-2.5 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                        {linkedHost && (
                          <button
                            type="button"
                            onClick={() => openSession(linkedHost)}
                            className="inline-flex items-center space-x-1 rounded-md bg-fs-primary/15 hover:bg-fs-primary/25 text-fs-info px-2 py-1 text-[11px] font-medium"
                          >
                            <Terminal className="w-3 h-3" />
                            <span>SSH</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        {/* 5B. Responsive Card Grid (Always used on mobile; used on desktop when viewMode === 'grid') */}
        {filteredNodes.length > 0 && (
          <div
            className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 ${
              viewMode === 'table' ? 'md:hidden' : ''
            }`}
          >
            {filteredNodes.map((node) => {
              const m = node.metrics;
              const cpu = m?.cpu ?? 0;
              const memPct = m && m.ram_total > 0 ? (m.ram_used / m.ram_total) * 100 : 0;
              const diskPct = m && m.disk_total > 0 ? (m.disk_used / m.disk_total) * 100 : 0;
              const linkedHost = node.host_id ? hostById.get(node.host_id) || null : null;
              const isProbing = !!probingNodeIds[node.id];
              const expireLabel = formatExpireDays(node.expire_at);
              const bestPing = m?.ping_ct || m?.ping_cu || m?.ping_cm || m?.ping_bd || 0;

              return (
                <div
                  key={node.id}
                  onClick={() => setSelectedNodeId(node.id)}
                  className="group rounded-xl border border-fs-border bg-fs-surface hover:border-fs-primary/60 p-3.5 flex flex-col justify-between space-y-3 cursor-pointer transition-all shadow-sm"
                >
                  {/* Card Row 1: Identity + Quick SSH */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center space-x-2">
                        {renderStatusDot(node)}
                        <h3 className="text-xs sm:text-sm font-bold text-fs-text truncate">{node.name}</h3>
                        {bestPing > 0 && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-fs-bg border border-fs-border text-fs-info shrink-0">
                            {Math.round(bestPing)}ms
                          </span>
                        )}
                      </div>
                      <div className="flex items-center space-x-1.5 mt-1 text-[10px] text-fs-textMuted font-mono truncate">
                        <span>{node.ip_v4 || node.ip_v6 || node.os || '等待上报'}</span>
                        <span>·</span>
                        <span>{node.collect_mode === 'agent' ? 'Agent' : 'SSH'}</span>
                        {expireLabel && (
                          <>
                            <span>·</span>
                            <span className="text-fs-warning">{expireLabel}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center space-x-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                      {linkedHost && node.collect_mode === 'ssh' && (
                        <button
                          type="button"
                          onClick={() => probeHostSsh(linkedHost, node.id)}
                          disabled={isProbing}
                          title="SSH 立即采样"
                          className="p-1.5 rounded-lg border border-fs-border bg-fs-bg hover:bg-fs-hover text-fs-info disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isProbing ? 'animate-spin' : ''}`} />
                        </button>
                      )}
                      {linkedHost && (
                        <button
                          type="button"
                          onClick={() => openSession(linkedHost)}
                          title="打开 SSH 终端"
                          className="flex items-center space-x-1 rounded-lg bg-fs-primary/15 hover:bg-fs-primary text-fs-info hover:text-white px-2 py-1 text-[11px] font-semibold transition-colors"
                        >
                          <Terminal className="w-3 h-3" />
                          <span>SSH</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Card Row 2: 3-Column Resource Gauges (Compact on both mobile & desktop) */}
                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    <div className="rounded-lg bg-fs-bg/60 p-2 border border-fs-border/60">
                      <div className="flex items-center justify-between text-fs-textMuted mb-1">
                        <span className="flex items-center space-x-0.5"><Cpu className="w-3 h-3" /><span>CPU</span></span>
                        <span className={`font-mono font-bold ${usageTextColor(cpu)}`}>
                          {m ? `${cpu.toFixed(0)}%` : '--'}
                        </span>
                      </div>
                      <div className="h-1 w-full rounded-full bg-fs-border overflow-hidden">
                        <div className={`h-full ${usageBarColor(cpu)} transition-all`} style={{ width: `${Math.min(100, cpu)}%` }} />
                      </div>
                    </div>

                    <div className="rounded-lg bg-fs-bg/60 p-2 border border-fs-border/60">
                      <div className="flex items-center justify-between text-fs-textMuted mb-1">
                        <span>内存</span>
                        <span className={`font-mono font-bold ${usageTextColor(memPct)}`}>
                          {m ? `${memPct.toFixed(0)}%` : '--'}
                        </span>
                      </div>
                      <div className="h-1 w-full rounded-full bg-fs-border overflow-hidden">
                        <div className={`h-full ${usageBarColor(memPct)} transition-all`} style={{ width: `${Math.min(100, memPct)}%` }} />
                      </div>
                    </div>

                    <div className="rounded-lg bg-fs-bg/60 p-2 border border-fs-border/60">
                      <div className="flex items-center justify-between text-fs-textMuted mb-1">
                        <span className="flex items-center space-x-0.5"><HardDrive className="w-3 h-3" /><span>磁盘</span></span>
                        <span className={`font-mono font-bold ${usageTextColor(diskPct)}`}>
                          {m ? `${diskPct.toFixed(0)}%` : '--'}
                        </span>
                      </div>
                      <div className="h-1 w-full rounded-full bg-fs-border overflow-hidden">
                        <div className={`h-full ${usageBarColor(diskPct)} transition-all`} style={{ width: `${Math.min(100, diskPct)}%` }} />
                      </div>
                    </div>
                  </div>

                  {/* Card Row 3: Network Speed & Uptime Footer */}
                  <div className="flex items-center justify-between text-[11px] font-mono pt-0.5 border-t border-fs-border/50">
                    <div className="flex items-center space-x-2">
                      <span className="text-fs-info">↓ {m ? formatSpeed(m.net_in_speed) : '--'}</span>
                      <span className="text-fs-warning">↑ {m ? formatSpeed(m.net_out_speed) : '--'}</span>
                    </div>
                    <span className="text-[10px] text-fs-textMuted truncate">
                      {formatUptime(m?.boot_time, m?.uptime_sec)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Drawers & Modals */}
      <NodeDetailDrawer
        node={selectedNode}
        linkedHost={selectedNode?.host_id ? hostById.get(selectedNode.host_id) || null : null}
        onClose={() => setSelectedNodeId(null)}
      />

      <ProvisionModal isOpen={isProvisionOpen} onClose={() => setIsProvisionOpen(false)} />

      <MonitorSettingsModal
        isOpen={settingsModal.open}
        initialTab={settingsModal.tab}
        onClose={() => setSettingsModal((s) => ({ ...s, open: false }))}
      />
    </div>
  );
};
