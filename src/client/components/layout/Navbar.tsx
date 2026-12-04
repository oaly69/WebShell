import React, { useState } from 'react';
import { useSessionStore } from '../../store/useSessionStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useThemeStore } from '../../store/useThemeStore';
import {
  Server,
  Plus,
  X,
  Radio,
  Terminal,
  FolderOpen,
  Activity,
  LogOut,
  Code2,
  Users,
  LayoutDashboard,
  Menu,
  Download,
  Sun,
  Moon,
} from 'lucide-react';

interface NavbarProps {
  onOpenHostManager: () => void;
  onOpenUserManagement: () => void;
  onToggleSnippets: () => void;
  onOpenOverview: () => void;
  isOverviewActive: boolean;
  onOpenMonitor: () => void;
  isMonitorActive: boolean;
  onInstallPwa?: () => void;
  canInstallPwa?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  onOpenHostManager,
  onOpenUserManagement,
  onToggleSnippets,
  onOpenOverview,
  isOverviewActive,
  onOpenMonitor,
  isMonitorActive,
  onInstallPwa,
  canInstallPwa,
}) => {
  const {
    sessions,
    activeSessionId,
    setActiveSession,
    closeSession,
    isBroadcastMode,
    setBroadcastMode,
    toggleMonitor,
    toggleSftp,
  } = useSessionStore();

  const { user, logout } = useAuthStore();
  const { theme, toggleTheme } = useThemeStore();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeSession = sessions.find((s) => s.sessionId === activeSessionId);

  return (
    <header className="relative flex h-11 w-full items-center justify-between border-b border-fs-border bg-fs-surface px-2 sm:px-3 select-none shrink-0 z-30 transition-colors">
      {/* Left: Brand + Overview + Multi-Tab Bar (FinalShell Style) */}
      <div className="flex flex-1 min-w-0 items-center space-x-1 sm:space-x-1.5 overflow-x-auto scrollbar-none pr-1.5 sm:pr-2">
        <div
          onClick={onOpenOverview}
          className="flex items-center space-x-1.5 px-1.5 sm:px-2 py-1 text-xs font-bold text-fs-text tracking-wide shrink-0 cursor-pointer"
        >
          <Terminal className="w-4 h-4 text-fs-info" />
          <span className="hidden sm:inline font-bold">FinalShell</span>
        </div>

        {/* 1. Permanent Overview Tab */}
        <button
          onClick={onOpenOverview}
          className={`flex items-center space-x-1 sm:space-x-1.5 rounded-lg px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-medium transition-colors shrink-0 whitespace-nowrap ${
            isOverviewActive
              ? 'bg-fs-bg text-fs-text font-semibold border-t-2 border-fs-primary shadow-inner'
              : 'text-fs-textMuted hover:bg-fs-hover hover:text-fs-text'
          }`}
        >
          <LayoutDashboard className="w-3.5 h-3.5 text-fs-info shrink-0" />
          <span>概览</span>
        </button>

        {/* 1.5 Permanent Server Monitor (Probe) Tab */}
        <button
          onClick={onOpenMonitor}
          className={`flex items-center space-x-1 sm:space-x-1.5 rounded-lg px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-medium transition-colors shrink-0 whitespace-nowrap ${
            isMonitorActive
              ? 'bg-fs-bg text-fs-text font-semibold border-t-2 border-fs-primary shadow-inner'
              : 'text-fs-textMuted hover:bg-fs-hover hover:text-fs-text'
          }`}
        >
          <Activity className="w-3.5 h-3.5 text-fs-accent shrink-0" />
          <span>探针</span>
        </button>

        <button
          onClick={onOpenHostManager}
          title="管理主机连接"
          className="hidden md:flex items-center space-x-1 rounded-lg bg-fs-hover hover:bg-fs-active px-2.5 py-1 text-xs text-fs-text transition-colors shrink-0 whitespace-nowrap"
        >
          <Server className="w-3.5 h-3.5 text-fs-accent" />
          <span>服务器</span>
        </button>

        <div className="h-4 w-px bg-fs-border shrink-0 mx-0.5 sm:mx-1" />

        {/* Dynamic Terminal Tabs */}
        {sessions.map((session) => {
          const isActive = !isOverviewActive && !isMonitorActive && session.sessionId === activeSessionId;
          const isConnected = session.status === 'connected';

          return (
            <div
              key={session.sessionId}
              onClick={() => setActiveSession(session.sessionId)}
              className={`group flex items-center space-x-1.5 sm:space-x-2 rounded-lg px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs cursor-pointer transition-colors shrink-0 max-w-[110px] sm:max-w-[180px] whitespace-nowrap ${
                isActive
                  ? 'bg-fs-bg text-fs-text font-semibold border-t-2 border-fs-primary shadow-inner'
                  : 'text-fs-textMuted hover:bg-fs-hover hover:text-fs-text'
              }`}
            >
              <div
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isConnected
                    ? 'bg-fs-accent'
                    : session.status === 'connecting'
                    ? 'bg-fs-warning animate-pulse'
                    : 'bg-fs-danger'
                }`}
              />
              <span className="truncate">{session.host.name}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  closeSession(session.sessionId);
                }}
                aria-label="关闭标签"
                className="opacity-70 group-hover:opacity-100 hover:text-fs-danger p-0.5 rounded transition-opacity shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}

        {/* FinalShell Style '+' Tab Button to quickly add/open connection */}
        <button
          onClick={onOpenHostManager}
          title="新建/打开服务器连接 (+)"
          aria-label="新建服务器连接"
          className="flex items-center justify-center w-6 h-6 rounded-lg hover:bg-fs-hover text-fs-textMuted hover:text-fs-text transition-colors shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Right Desktop Actions */}
      <div className="hidden sm:flex items-center space-x-1 shrink-0 pl-2">
        {activeSession && !isOverviewActive && (
          <>
            <button
              onClick={() => toggleMonitor(activeSession.sessionId)}
              title="切换实时监控面板"
              className={`p-1.5 rounded-lg transition-colors ${
                activeSession.isMonitorOpen
                  ? 'bg-fs-primary/20 text-fs-info'
                  : 'text-fs-textMuted hover:bg-fs-hover hover:text-fs-text'
              }`}
            >
              <Activity className="w-4 h-4" />
            </button>

            <button
              onClick={() => toggleSftp(activeSession.sessionId)}
              title="切换 SFTP 文件与快捷命令面板"
              className={`p-1.5 rounded-lg transition-colors ${
                activeSession.isSftpOpen
                  ? 'bg-fs-primary/20 text-fs-accent'
                  : 'text-fs-textMuted hover:bg-fs-hover hover:text-fs-text'
              }`}
            >
              <FolderOpen className="w-4 h-4" />
            </button>
          </>
        )}

        <button
          onClick={() => setBroadcastMode(!isBroadcastMode)}
          title={isBroadcastMode ? '多标签广播已开启（输入命令将发送给所有服务器）' : '开启多标签同步广播'}
          className={`flex items-center space-x-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
            isBroadcastMode
              ? 'bg-fs-danger text-white animate-pulse'
              : 'text-fs-textMuted hover:bg-fs-hover hover:text-fs-text'
          }`}
        >
          <Radio className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">广播模式</span>
        </button>

        <button
          onClick={onToggleSnippets}
          title="快捷命令库"
          className="p-1.5 rounded-lg text-fs-textMuted hover:bg-fs-hover hover:text-fs-text transition-colors"
        >
          <Code2 className="w-4 h-4" />
        </button>

        {/* Theme Toggle Button (Dark / Light mode) */}
        <button
          onClick={toggleTheme}
          title={theme === 'dark' ? '切换为白天模式 (Light)' : '切换为黑夜模式 (Dark)'}
          className="p-1.5 rounded-lg text-fs-textMuted hover:bg-fs-hover hover:text-fs-text transition-colors"
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-fs-warning" />
          ) : (
            <Moon className="w-4 h-4 text-fs-primary" />
          )}
        </button>

        {user?.role === 'admin' && (
          <button
            onClick={onOpenUserManagement}
            title="管理多用户成员"
            className="p-1.5 rounded-lg text-fs-textMuted hover:bg-fs-hover hover:text-fs-warning transition-colors"
          >
            <Users className="w-4 h-4" />
          </button>
        )}

        {canInstallPwa && onInstallPwa && (
          <button
            onClick={onInstallPwa}
            title="安装 PWA 桌面/移动应用"
            className="p-1.5 rounded-lg text-fs-accent hover:bg-fs-hover transition-colors"
          >
            <Download className="w-4 h-4" />
          </button>
        )}

        <button
          onClick={logout}
          title={`退出当前账号 (${user?.username})`}
          className="p-1.5 rounded-lg text-fs-textMuted hover:bg-fs-hover hover:text-fs-danger transition-colors ml-1"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>

      {/* Mobile Hamburger Button */}
      <div className="flex sm:hidden items-center space-x-1 shrink-0">
        <button
          onClick={toggleTheme}
          title="切换主题"
          className="p-1.5 rounded-lg text-fs-textMuted hover:bg-fs-hover"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4 text-fs-warning" /> : <Moon className="w-4 h-4 text-fs-primary" />}
        </button>

        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="p-1.5 rounded-lg text-fs-text hover:bg-fs-hover"
        >
          <Menu className="w-5 h-5" />
        </button>
      </div>

      {/* Mobile Dropdown Menu Drawer */}
      {mobileMenuOpen && (
        <>
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="sm:hidden fixed inset-0 z-40"
          />
          <div className="sm:hidden absolute top-11 right-2 w-52 max-h-[calc(100dvh-3.5rem)] overflow-y-auto rounded-2xl border border-fs-border bg-fs-surface p-2 shadow-2xl flex flex-col space-y-1 z-50">
            <div className="px-3 py-1.5 text-xs font-semibold text-fs-text border-b border-fs-border/60 truncate">
              {user?.username} ({user?.role === 'admin' ? '管理员' : '成员'})
            </div>

            <button
              onClick={() => {
                setBroadcastMode(!isBroadcastMode);
                setMobileMenuOpen(false);
              }}
              className={`flex items-center space-x-2 px-3 py-2 rounded-xl text-xs text-left ${
                isBroadcastMode ? 'bg-fs-danger/15 text-fs-danger font-medium' : 'text-fs-text hover:bg-fs-hover'
              }`}
            >
              <Radio className="w-4 h-4" />
              <span>{isBroadcastMode ? '关闭多机广播' : '开启多机广播'}</span>
            </button>

            <button
              onClick={() => {
                toggleTheme();
                setMobileMenuOpen(false);
              }}
              className="flex items-center space-x-2 px-3 py-2 rounded-xl text-xs text-fs-text hover:bg-fs-hover text-left"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-4 h-4 text-fs-warning" />
                  <span>切换为白天模式</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-fs-primary" />
                  <span>切换为黑夜模式</span>
                </>
              )}
            </button>

            <button
              onClick={() => {
                onOpenHostManager();
                setMobileMenuOpen(false);
              }}
              className="flex items-center space-x-2 px-3 py-2 rounded-xl text-xs text-fs-text hover:bg-fs-hover text-left"
            >
              <Server className="w-4 h-4 text-fs-accent" />
              <span>服务器列表</span>
            </button>

          <button
            onClick={() => {
              onToggleSnippets();
              setMobileMenuOpen(false);
            }}
            className="flex items-center space-x-2 px-3 py-2 rounded-xl text-xs text-fs-text hover:bg-fs-hover text-left"
          >
            <Code2 className="w-4 h-4 text-fs-info" />
            <span>快捷命令库</span>
          </button>

          {user?.role === 'admin' && (
            <button
              onClick={() => {
                onOpenUserManagement();
                setMobileMenuOpen(false);
              }}
              className="flex items-center space-x-2 px-3 py-2 rounded-xl text-xs text-fs-text hover:bg-fs-hover text-left"
            >
              <Users className="w-4 h-4 text-fs-warning" />
              <span>用户成员管理</span>
            </button>
          )}

          {canInstallPwa && onInstallPwa && (
            <button
              onClick={() => {
                onInstallPwa();
                setMobileMenuOpen(false);
              }}
              className="flex items-center space-x-2 px-3 py-2 rounded-xl text-xs text-fs-accent hover:bg-fs-hover text-left"
            >
              <Download className="w-4 h-4" />
              <span>安装为 PWA 应用</span>
            </button>
          )}

          <div className="h-px bg-fs-border/60 my-1" />

          <button
            onClick={() => {
              logout();
              setMobileMenuOpen(false);
            }}
            className="flex items-center space-x-2 px-3 py-2 rounded-xl text-xs text-fs-danger hover:bg-fs-hover text-left"
          >
            <LogOut className="w-4 h-4" />
            <span>退出登录</span>
          </button>
        </div>
        </>
      )}
    </header>
  );
};
