import React, { useState } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { useSyncStore } from '../../store/useSyncStore';
import { useSessionStore } from '../../store/useSessionStore';
import type { DecryptedHost } from '@shared/types';
import { FinalShellImportModal } from '../hosts/FinalShellImportModal';
import {
  Server,
  Terminal,
  Activity,
  Code2,
  ShieldCheck,
  Plus,
  Play,
  Search,
  Folder,
  Download,
  Users,
  Upload,
  Clock,
  Edit,
  Trash2,
  Lock,
  KeyRound,
  X,
  ChevronRight,
} from 'lucide-react';

interface OverviewDashboardProps {
  onOpenHostManager: () => void;
  onEditHost: (host: DecryptedHost) => void;
  onOpenUserManagement: () => void;
  onOpenSnippets: () => void;
  onInstallPwa?: () => void;
  canInstallPwa?: boolean;
}

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay}天前`;
  return new Date(ts).toLocaleDateString();
}

export const OverviewDashboard: React.FC<OverviewDashboardProps> = ({
  onOpenHostManager,
  onEditHost,
  onOpenUserManagement,
  onOpenSnippets,
  onInstallPwa,
  canInstallPwa,
}) => {
  const { user, masterKey } = useAuthStore();
  const { hosts, snippets, recentHosts, clearRecentHosts, getHostGroups } = useSyncStore();
  const { sessions, activeSessionId, openSession, setActiveSession } = useSessionStore();

  const [search, setSearch] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<string>('all');
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);

  // Compute all groups including custom created ones
  const groups = getHostGroups();

  // Resolve recent hosts against current host list
  const hostMap = new Map(hosts.map((h) => [h.id, h]));
  const resolvedRecentHosts = recentHosts
    .map((entry) => {
      const host = hostMap.get(entry.hostId);
      return host ? { host, connectedAt: entry.connectedAt } : null;
    })
    .filter((item): item is { host: DecryptedHost; connectedAt: number } => item !== null)
    .slice(0, 8);

  // Filter hosts
  const filteredHosts = hosts.filter((h) => {
    const matchesSearch =
      h.name.toLowerCase().includes(search.toLowerCase()) ||
      h.hostname.includes(search) ||
      h.username.includes(search);
    const matchesGroup =
      selectedGroup === 'all' ||
      (h.group_name || '默认分组') === selectedGroup ||
      (h.group_name || '').startsWith(`${selectedGroup}/`);
    return matchesSearch && matchesGroup;
  });

  const handleConnect = (host: DecryptedHost) => {
    openSession(host);
  };

  const handleQuickRecentClick = (host: DecryptedHost) => {
    const active = sessions.find(
      (s) => s.host.id === host.id && (s.status === 'connected' || s.status === 'connecting')
    );
    if (active) {
      setActiveSession(active.sessionId);
    } else {
      openSession(host);
    }
  };

  const handleActiveSessionsClick = () => {
    if (sessions.length > 0) {
      const target =
        sessions.find((s) => s.sessionId === activeSessionId) ||
        sessions.find((s) => s.status === 'connected') ||
        sessions[0];
      setActiveSession(target.sessionId);
    } else {
      onOpenHostManager();
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-fs-bg p-3 sm:p-6 lg:p-8 select-none">
      <div className="max-w-6xl mx-auto space-y-4 sm:space-y-8">
        {/* 1. Header Banner */}
        <div className="relative overflow-hidden rounded-2xl border border-fs-border bg-gradient-to-r from-fs-surface via-fs-surface/80 to-fs-primary/10 p-3.5 sm:p-7 shadow-xl">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4">
            <div className="flex items-center space-x-3 sm:space-x-3.5 min-w-0 w-full sm:w-auto">
              <div className="p-2.5 sm:p-3.5 rounded-xl bg-fs-primary/20 text-fs-info border border-fs-primary/30 shrink-0">
                <Terminal className="w-6 h-6 sm:w-8 sm:h-8" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center space-x-1.5 sm:space-x-2 flex-nowrap">
                  <h1 className="text-base sm:text-xl font-bold text-fs-text tracking-wide truncate">
                    FinalShell 边缘控制台
                  </h1>
                  {user && (
                    <span
                      className={`text-[10px] sm:text-xs font-mono px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 ${
                        user.role === 'admin'
                          ? 'bg-fs-warning/15 text-fs-warning border border-fs-warning/30'
                          : 'bg-fs-primary/15 text-fs-info border border-fs-primary/30'
                      }`}
                    >
                      {user.role === 'admin' ? '超级管理员' : '普通成员'}
                    </span>
                  )}
                </div>
                <p className="text-[11px] sm:text-xs text-fs-textMuted mt-0.5 sm:mt-1 truncate">
                  Cloudflare Workers 原生运行 · 纯 TS 协议栈 · 客户端 E2EE 隐私隔离
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto sm:overflow-visible flex-nowrap sm:flex-wrap w-full sm:w-auto scrollbar-none pb-0.5 sm:pb-0">
              <button
                type="button"
                onClick={onOpenHostManager}
                className="flex items-center space-x-1 sm:space-x-1.5 rounded-xl bg-fs-primary hover:bg-fs-primaryHover px-2.5 py-1.5 sm:px-3.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-white shadow-md shadow-fs-primary/20 transition-all whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>新建服务器</span>
              </button>

              <button
                type="button"
                onClick={() => setIsImportModalOpen(true)}
                className="flex items-center space-x-1 sm:space-x-1.5 rounded-xl bg-fs-surface hover:bg-fs-hover border border-fs-border px-2.5 py-1.5 sm:px-3.5 sm:py-2 text-[11px] sm:text-xs font-medium text-fs-accent transition-colors whitespace-nowrap shrink-0"
                title="导入从 FinalShell 导出的服务器配置 (JSON)"
              >
                <Upload className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>导入 FinalShell</span>
              </button>

              {user?.role === 'admin' && (
                <button
                  type="button"
                  onClick={onOpenUserManagement}
                  className="flex items-center space-x-1 sm:space-x-1.5 rounded-xl bg-fs-surface hover:bg-fs-hover border border-fs-border px-2.5 py-1.5 sm:px-3.5 sm:py-2 text-[11px] sm:text-xs font-medium text-fs-text transition-colors whitespace-nowrap shrink-0"
                >
                  <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-fs-warning" />
                  <span>用户管理</span>
                </button>
              )}

              {canInstallPwa && onInstallPwa && (
                <button
                  type="button"
                  onClick={onInstallPwa}
                  className="flex items-center space-x-1 sm:space-x-1.5 rounded-xl bg-fs-surface hover:bg-fs-hover border border-fs-border px-2.5 py-1.5 sm:px-3.5 sm:py-2 text-[11px] sm:text-xs font-medium text-fs-accent transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  <span>安装 PWA</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 2. Metric Cards (All clickable to open corresponding pages) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4">
          <button
            type="button"
            onClick={onOpenHostManager}
            className="group text-left rounded-xl border border-fs-border bg-fs-surface hover:border-fs-primary/60 hover:bg-fs-hover/40 active:scale-[0.98] p-3 sm:p-4 flex flex-col justify-between shadow-sm transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-fs-textMuted mb-1.5 sm:mb-2 w-full">
              <span className="text-[11px] sm:text-xs font-medium whitespace-nowrap">配置服务器</span>
              <Server className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-fs-accent shrink-0" />
            </div>
            <div className="text-xl sm:text-3xl font-bold font-mono text-fs-text">{hosts.length}</div>
            <div className="flex items-center justify-between w-full mt-1">
              <span className="text-[10px] text-fs-textMuted truncate">{groups.length} 个自定义分组</span>
              <ChevronRight className="w-3 h-3 text-fs-textMuted/60 group-hover:text-fs-info shrink-0" />
            </div>
          </button>

          <button
            type="button"
            onClick={handleActiveSessionsClick}
            className="group text-left rounded-xl border border-fs-border bg-fs-surface hover:border-fs-primary/60 hover:bg-fs-hover/40 active:scale-[0.98] p-3 sm:p-4 flex flex-col justify-between shadow-sm transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-fs-textMuted mb-1.5 sm:mb-2 w-full">
              <span className="text-[11px] sm:text-xs font-medium whitespace-nowrap">活跃连接</span>
              <Activity className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-fs-info shrink-0" />
            </div>
            <div className="text-xl sm:text-3xl font-bold font-mono text-fs-info">
              {sessions.filter((s) => s.status === 'connected').length}
            </div>
            <div className="flex items-center justify-between w-full mt-1">
              <span className="text-[10px] text-fs-textMuted truncate">
                {sessions.length > 0 ? `点击切回 ${sessions.length} 个会话` : '点击新建连接'}
              </span>
              <ChevronRight className="w-3 h-3 text-fs-textMuted/60 group-hover:text-fs-info shrink-0" />
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenSnippets}
            className="group text-left rounded-xl border border-fs-border bg-fs-surface hover:border-fs-primary/60 hover:bg-fs-hover/40 active:scale-[0.98] p-3 sm:p-4 flex flex-col justify-between shadow-sm transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-fs-textMuted mb-1.5 sm:mb-2 w-full">
              <span className="text-[11px] sm:text-xs font-medium whitespace-nowrap">快捷命令库</span>
              <Code2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-fs-warning shrink-0" />
            </div>
            <div className="text-xl sm:text-3xl font-bold font-mono text-fs-text">{snippets.length}</div>
            <div className="flex items-center justify-between w-full mt-1">
              <span className="text-[10px] text-fs-textMuted truncate">支持多机一键广播</span>
              <ChevronRight className="w-3 h-3 text-fs-textMuted/60 group-hover:text-fs-info shrink-0" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => setIsSecurityModalOpen(true)}
            className="group text-left rounded-xl border border-fs-border bg-fs-surface hover:border-fs-primary/60 hover:bg-fs-hover/40 active:scale-[0.98] p-3 sm:p-4 flex flex-col justify-between shadow-sm transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-fs-textMuted mb-1.5 sm:mb-2 w-full">
              <span className="text-[11px] sm:text-xs font-medium whitespace-nowrap">安全状态</span>
              <ShieldCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-fs-accent shrink-0" />
            </div>
            <div className="text-sm sm:text-base font-bold text-fs-accent truncate">端到端零知识</div>
            <div className="flex items-center justify-between w-full mt-1">
              <span className="text-[10px] text-fs-textMuted truncate">AES-256 本地密钥加解密</span>
              <ChevronRight className="w-3 h-3 text-fs-textMuted/60 group-hover:text-fs-info shrink-0" />
            </div>
          </button>
        </div>

        {/* 2.5 Recent Connections Bar */}
        {resolvedRecentHosts.length > 0 && (
          <div className="rounded-2xl border border-fs-border bg-fs-surface/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Clock className="w-4 h-4 text-fs-info" />
                <h2 className="text-xs sm:text-sm font-bold text-fs-text">最近连接</h2>
                <span className="text-[10px] text-fs-textMuted font-mono">
                  ({resolvedRecentHosts.length})
                </span>
              </div>
              <button
                type="button"
                onClick={clearRecentHosts}
                className="flex items-center space-x-1 text-[11px] text-fs-textMuted hover:text-fs-danger transition-colors"
                title="清空最近连接记录"
              >
                <Trash2 className="w-3 h-3" />
                <span>清空</span>
              </button>
            </div>

            <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1 scrollbar-none">
              {resolvedRecentHosts.map(({ host, connectedAt }) => {
                const isOnline = sessions.some(
                  (s) => s.host.id === host.id && s.status === 'connected'
                );
                return (
                  <div
                    key={host.id}
                    onClick={() => handleQuickRecentClick(host)}
                    className="group shrink-0 w-48 sm:w-52 rounded-xl border border-fs-border bg-fs-bg/70 hover:bg-fs-hover hover:border-fs-primary/60 p-2.5 cursor-pointer transition-all flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center space-x-1.5 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            isOnline ? 'bg-fs-accent shadow-sm shadow-fs-accent/50' : 'bg-fs-textMuted/40'
                          }`}
                        />
                        <span className="text-xs font-semibold text-fs-text truncate">
                          {host.name}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditHost(host);
                        }}
                        title="编辑服务器"
                        className="p-1 rounded text-fs-textMuted hover:text-fs-info hover:bg-fs-surface opacity-70 group-hover:opacity-100 transition-all shrink-0"
                      >
                        <Edit className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="text-[11px] font-mono text-fs-textMuted truncate mt-1">
                      {host.username}@{host.hostname}
                    </div>
                    <div className="flex items-center justify-between mt-1.5 text-[10px] text-fs-textMuted/80">
                      <span>{formatRelativeTime(connectedAt)}</span>
                      <span className={isOnline ? 'text-fs-accent font-medium' : 'group-hover:text-fs-info'}>
                        {isOnline ? '切回会话' : '快速连接'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 3. Server List Section */}
        <div className="space-y-3 sm:space-y-4">
          <div className="flex items-center justify-between gap-2 sm:gap-3">
            <div className="shrink-0">
              <h2 className="text-xs sm:text-sm font-bold text-fs-text flex items-center space-x-1.5 sm:space-x-2 whitespace-nowrap">
                <Server className="w-4 h-4 text-fs-info shrink-0" />
                <span>我的服务器工作台</span>
              </h2>
              <p className="hidden sm:block text-[11px] text-fs-textMuted mt-0.5">点击直接发起 SSH 连接并载入监控与 SFTP</p>
            </div>

            <div className="flex items-center flex-1 justify-end min-w-0">
              <div className="relative w-full max-w-[180px] sm:max-w-[256px]">
                <input
                  type="text"
                  placeholder="搜索服务器/IP..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-xl bg-fs-surface border border-fs-border px-2.5 py-1.5 pl-7 sm:pl-8 text-[11px] sm:text-xs text-fs-text placeholder-fs-textMuted focus:outline-none focus:border-fs-primary"
                />
                <Search className="absolute left-2.5 top-2 w-3.5 h-3.5 text-fs-textMuted" />
              </div>
            </div>
          </div>

          {/* Group Filter Pills */}
          {groups.length > 0 && (
            <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 scrollbar-none">
              <button
                type="button"
                onClick={() => setSelectedGroup('all')}
                className={`px-2.5 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-medium transition-colors shrink-0 whitespace-nowrap ${
                  selectedGroup === 'all'
                    ? 'bg-fs-primary text-white'
                    : 'bg-fs-surface text-fs-textMuted hover:bg-fs-hover hover:text-fs-text'
                }`}
              >
                全部 ({hosts.length})
              </button>
              {groups.map((grp) => {
                const groupCount = hosts.filter((h) => {
                  const g = h.group_name || '默认分组';
                  return g === grp || g.startsWith(`${grp}/`);
                }).length;

                return (
                  <button
                    type="button"
                    key={grp}
                    onClick={() => setSelectedGroup(grp)}
                    className={`px-2.5 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-medium transition-colors shrink-0 flex items-center space-x-1 whitespace-nowrap ${
                      selectedGroup === grp
                        ? 'bg-fs-primary text-white'
                        : 'bg-fs-surface text-fs-textMuted hover:bg-fs-hover hover:text-fs-text'
                    }`}
                  >
                    <Folder className="w-3 h-3 text-fs-warning shrink-0" />
                    <span>{grp.replace(/\//g, ' / ')}</span>
                    <span className="text-[10px]">({groupCount})</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Host Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3.5">
            {filteredHosts.length === 0 ? (
              <div className="col-span-full rounded-2xl border border-dashed border-fs-border p-8 sm:p-10 text-center bg-fs-surface/30">
                <Server className="w-10 h-10 mx-auto text-fs-border mb-3" />
                <p className="text-xs text-fs-text font-medium">暂无匹配的服务器</p>
                <p className="text-[11px] text-fs-textMuted mt-1">点击“新建服务器”快速添加你的第一台主机</p>
                <button
                  type="button"
                  onClick={onOpenHostManager}
                  className="mt-4 rounded-xl bg-fs-primary hover:bg-fs-primaryHover px-4 py-2 text-xs font-medium text-white transition-colors"
                >
                  添加连接
                </button>
              </div>
            ) : (
              filteredHosts.map((host) => {
                const isOnline = sessions.some(
                  (s) => s.host.id === host.id && s.status === 'connected'
                );

                return (
                  <article
                    key={host.id}
                    onClick={() => handleConnect(host)}
                    className="group rounded-2xl border border-fs-border bg-fs-surface p-3 sm:p-4 hover:border-fs-primary/60 active:scale-[0.99] transition-all flex flex-col justify-between shadow-sm hover:shadow-lg cursor-pointer"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
                        <div className="flex items-center space-x-2 min-w-0">
                          <div
                            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                              isOnline ? 'bg-fs-accent shadow-sm shadow-fs-accent/50' : 'bg-fs-textMuted/40'
                            }`}
                          />
                          <h3 className="font-semibold text-fs-text text-sm truncate">
                            {host.name}
                          </h3>
                        </div>
                        <span className="text-[10px] rounded-md bg-fs-bg px-2 py-0.5 text-fs-textMuted border border-fs-border/60 shrink-0 whitespace-nowrap">
                          {host.group_name || '默认'}
                        </span>
                      </div>

                      <div className="space-y-1 my-2 sm:my-3 text-xs font-mono text-fs-textMuted">
                        <div className="truncate text-fs-text">
                          {host.username}@{host.hostname}:{host.port}
                        </div>
                        <div className="text-[11px] text-fs-textMuted/80 flex items-center space-x-2 whitespace-nowrap overflow-hidden">
                          <span>认证: {host.auth_type === 'password' ? '密码' : '私钥'}</span>
                          <span>•</span>
                          <span>保活: {host.keepalive_interval || 30}s</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-fs-border/50 pt-2.5 sm:pt-3">
                      <span className="text-[10px] text-fs-textMuted/70 whitespace-nowrap">
                        {isOnline ? '🟢 已建立连接' : '点击打开终端'}
                      </span>
                      <div className="flex items-center space-x-1.5 shrink-0 relative z-10">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditHost(host);
                          }}
                          title="编辑服务器"
                          className="flex items-center space-x-1 rounded-xl border border-fs-border bg-fs-bg/60 hover:bg-fs-hover hover:border-fs-info/50 text-fs-textMuted hover:text-fs-info px-2.5 py-1.5 text-xs font-medium transition-colors"
                        >
                          <Edit className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">编辑</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleConnect(host);
                          }}
                          className="flex items-center space-x-1.5 rounded-xl bg-fs-primary/15 hover:bg-fs-primary text-fs-info hover:text-white px-3 py-1.5 text-xs font-medium transition-colors"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>连接</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })
            )}

            {/* Quick Add Card */}
            <button
              type="button"
              onClick={onOpenHostManager}
              className="rounded-2xl border border-dashed border-fs-border/80 bg-fs-surface/20 hover:bg-fs-surface/60 hover:border-fs-primary/50 p-4 sm:p-6 flex flex-col items-center justify-center cursor-pointer transition-all min-h-[110px] sm:min-h-[140px]"
            >
              <Plus className="w-6 h-6 text-fs-textMuted mb-1.5 sm:mb-2" />
              <span className="text-xs font-medium text-fs-text">新建服务器连接</span>
              <span className="text-[10px] text-fs-textMuted mt-0.5">支持 SSH 密码、证书、跳板机</span>
            </button>
          </div>
        </div>

        {/* 4. Quick Commands / Snippets Preview */}
        {snippets.length > 0 && (
          <div className="rounded-2xl border border-fs-border bg-fs-surface p-3.5 sm:p-5">
            <div className="flex items-center justify-between mb-2.5 sm:mb-3">
              <div className="flex items-center space-x-2">
                <Code2 className="w-4 h-4 text-fs-warning" />
                <h3 className="text-xs font-bold text-fs-text">快捷命令库速览</h3>
              </div>
              <button
                type="button"
                onClick={onOpenSnippets}
                className="text-xs text-fs-info hover:underline whitespace-nowrap"
              >
                查看全部 ({snippets.length})
              </button>
            </div>

            <div className="flex flex-nowrap sm:flex-wrap gap-2 overflow-x-auto sm:overflow-visible scrollbar-none pb-0.5 sm:pb-0">
              {snippets.slice(0, 8).map((s) => (
                <button
                  type="button"
                  key={s.id}
                  onClick={onOpenSnippets}
                  className="rounded-xl border border-fs-border bg-fs-bg/60 hover:bg-fs-hover px-2.5 sm:px-3 py-1.5 text-xs text-fs-text flex items-center space-x-2 cursor-pointer transition-colors shrink-0 whitespace-nowrap"
                >
                  <span className="font-medium text-fs-text">{s.title}</span>
                  <span className="text-[10px] text-fs-textMuted font-mono truncate max-w-[110px] sm:max-w-[140px]">
                    {s.command}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <FinalShellImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
      />

      {/* Security & E2EE Status Modal */}
      {isSecurityModalOpen && (
        <div
          onClick={() => setIsSecurityModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4 select-none"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-fs-border bg-fs-surface shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-fs-border px-4 py-3 bg-fs-bg/60">
              <div className="flex items-center space-x-2">
                <ShieldCheck className="w-4 h-4 text-fs-accent" />
                <h3 className="text-sm font-bold text-fs-text">安全与零知识加密状态</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsSecurityModalOpen(false)}
                className="p-1 rounded-lg hover:bg-fs-hover text-fs-textMuted hover:text-fs-text"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <div className="rounded-xl border border-fs-border bg-fs-bg/60 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-fs-textMuted">当前账号</span>
                  <span className="font-semibold text-fs-text">
                    {user?.username || '-'} ({user?.role === 'admin' ? '超级管理员' : '普通成员'})
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-fs-textMuted flex items-center space-x-1">
                    <KeyRound className="w-3.5 h-3.5 text-fs-info" />
                    <span>本地主密钥</span>
                  </span>
                  <span className={masterKey ? 'text-fs-accent font-medium' : 'text-fs-warning font-medium'}>
                    {masterKey ? '已解锁 (仅驻留浏览器内存)' : '未解锁'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-fs-textMuted flex items-center space-x-1">
                    <Lock className="w-3.5 h-3.5 text-fs-accent" />
                    <span>加密规范</span>
                  </span>
                  <span className="font-mono text-fs-text">PBKDF2 + AES-256-GCM</span>
                </div>
              </div>

              <p className="text-[11px] text-fs-textMuted leading-relaxed">
                所有服务器密码、私钥与隧道密钥均在浏览器本地完成端到端加密后才同步至云端 D1 数据库，服务端及管理员均无法解密您的 SSH 凭据。
              </p>

              <div className="flex items-center justify-end space-x-2 pt-1">
                {user?.role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsSecurityModalOpen(false);
                      onOpenUserManagement();
                    }}
                    className="flex items-center space-x-1.5 rounded-xl border border-fs-border bg-fs-bg hover:bg-fs-hover px-3 py-1.5 text-xs font-medium text-fs-text transition-colors"
                  >
                    <Users className="w-3.5 h-3.5 text-fs-warning" />
                    <span>打开用户管理</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsSecurityModalOpen(false)}
                  className="rounded-xl bg-fs-primary hover:bg-fs-primaryHover px-4 py-1.5 text-xs font-medium text-white transition-colors"
                >
                  知道了
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
