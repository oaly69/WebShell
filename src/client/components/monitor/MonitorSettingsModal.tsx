import React, { useEffect, useState } from 'react';
import { useMonitorStore } from '../../store/useMonitorStore';
import { X, Bell, Settings, Check, Loader2 } from 'lucide-react';

interface MonitorSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'settings' | 'alerts';
}

export const MonitorSettingsModal: React.FC<MonitorSettingsModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'settings',
}) => {
  const { settings, alerts, fetchSettings, saveSettings, fetchAlerts, ackAlert } = useMonitorStore();
  const [tab, setTab] = useState<'settings' | 'alerts'>(initialTab);
  const [saving, setSaving] = useState(false);
  const [savedTip, setSavedTip] = useState(false);

  const [form, setForm] = useState({
    report_interval: 10,
    ping_ct: '',
    ping_cu: '',
    ping_cm: '',
    ping_bd: '',
    ping_mode: 'tcp' as 'tcp' | 'icmp',
    offline_alert_enabled: 1,
    cpu_alert_threshold: 90,
    mem_alert_threshold: 90,
    disk_alert_threshold: 90,
    webhook_url: '',
    tg_bot_token: '',
    tg_chat_id: '',
  });

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      fetchSettings();
      fetchAlerts();
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (settings) {
      setForm({
        report_interval: settings.report_interval,
        ping_ct: settings.ping_ct,
        ping_cu: settings.ping_cu,
        ping_cm: settings.ping_cm,
        ping_bd: settings.ping_bd,
        ping_mode: settings.ping_mode,
        offline_alert_enabled: settings.offline_alert_enabled,
        cpu_alert_threshold: settings.cpu_alert_threshold,
        mem_alert_threshold: settings.mem_alert_threshold,
        disk_alert_threshold: settings.disk_alert_threshold,
        webhook_url: settings.webhook_url,
        tg_bot_token: settings.tg_bot_token,
        tg_chat_id: settings.tg_chat_id,
      });
    }
  }, [settings]);

  if (!isOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    await saveSettings(form);
    setSaving(false);
    setSavedTip(true);
    setTimeout(() => setSavedTip(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-2 sm:p-4 select-none">
      <div className="flex flex-col w-full max-w-2xl max-h-[90vh] rounded-2xl border border-fs-border bg-fs-surface shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-fs-border px-4 py-3 bg-fs-bg/60 shrink-0">
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={() => setTab('settings')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'settings' ? 'bg-fs-primary text-white' : 'text-fs-textMuted hover:bg-fs-hover'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span>探针与告警设置</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('alerts')}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'alerts' ? 'bg-fs-primary text-white' : 'text-fs-textMuted hover:bg-fs-hover'
              }`}
            >
              <Bell className="w-3.5 h-3.5" />
              <span>告警记录 ({alerts.filter((a) => a.resolved === 0).length})</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-fs-textMuted hover:bg-fs-hover hover:text-fs-text"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 text-xs">
          {tab === 'settings' ? (
            <form onSubmit={handleSave} className="space-y-4">
              {/* Ping Targets */}
              <div className="rounded-xl border border-fs-border bg-fs-bg/50 p-3.5 space-y-3">
                <div className="font-semibold text-fs-text">三网延迟追踪目标（部署 Agent 时自动注入）</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-fs-textMuted mb-1">电信节点 (host 或 host:port)</label>
                    <input
                      type="text"
                      value={form.ping_ct}
                      onChange={(e) => setForm({ ...form, ping_ct: e.target.value })}
                      placeholder="例如 gd-ct.example.com:80"
                      className="w-full rounded-lg border border-fs-border bg-fs-bg px-2.5 py-1.5 text-fs-text focus:border-fs-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-fs-textMuted mb-1">联通节点</label>
                    <input
                      type="text"
                      value={form.ping_cu}
                      onChange={(e) => setForm({ ...form, ping_cu: e.target.value })}
                      placeholder="例如 bj-cu.example.com:80"
                      className="w-full rounded-lg border border-fs-border bg-fs-bg px-2.5 py-1.5 text-fs-text focus:border-fs-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-fs-textMuted mb-1">移动节点</label>
                    <input
                      type="text"
                      value={form.ping_cm}
                      onChange={(e) => setForm({ ...form, ping_cm: e.target.value })}
                      placeholder="例如 sh-cm.example.com:80"
                      className="w-full rounded-lg border border-fs-border bg-fs-bg px-2.5 py-1.5 text-fs-text focus:border-fs-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-fs-textMuted mb-1">BGP 节点</label>
                    <input
                      type="text"
                      value={form.ping_bd}
                      onChange={(e) => setForm({ ...form, ping_bd: e.target.value })}
                      placeholder="例如 1.1.1.1:443"
                      className="w-full rounded-lg border border-fs-border bg-fs-bg px-2.5 py-1.5 text-fs-text focus:border-fs-primary focus:outline-none"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-fs-textMuted mb-1">上报间隔 (秒)</label>
                    <input
                      type="number"
                      min={5}
                      max={300}
                      value={form.report_interval}
                      onChange={(e) => setForm({ ...form, report_interval: Number(e.target.value) || 10 })}
                      className="w-full rounded-lg border border-fs-border bg-fs-bg px-2.5 py-1.5 text-fs-text focus:border-fs-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-fs-textMuted mb-1">Ping 模式</label>
                    <select
                      value={form.ping_mode}
                      onChange={(e) => setForm({ ...form, ping_mode: e.target.value as 'tcp' | 'icmp' })}
                      className="w-full rounded-lg border border-fs-border bg-fs-bg px-2.5 py-1.5 text-fs-text focus:border-fs-primary focus:outline-none"
                    >
                      <option value="tcp">TCP Ping</option>
                      <option value="icmp">ICMP Ping</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Alert Thresholds */}
              <div className="rounded-xl border border-fs-border bg-fs-bg/50 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-fs-text">告警阈值与通知通道</span>
                  <label className="flex items-center space-x-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.offline_alert_enabled === 1}
                      onChange={(e) => setForm({ ...form, offline_alert_enabled: e.target.checked ? 1 : 0 })}
                      className="rounded border-fs-border text-fs-primary"
                    />
                    <span className="text-[11px] text-fs-text">开启离线告警（&gt;3分钟）</span>
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-fs-textMuted mb-1">CPU 阈值 (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={form.cpu_alert_threshold}
                      onChange={(e) => setForm({ ...form, cpu_alert_threshold: Number(e.target.value) })}
                      className="w-full rounded-lg border border-fs-border bg-fs-bg px-2.5 py-1.5 text-fs-text"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-fs-textMuted mb-1">内存阈值 (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={form.mem_alert_threshold}
                      onChange={(e) => setForm({ ...form, mem_alert_threshold: Number(e.target.value) })}
                      className="w-full rounded-lg border border-fs-border bg-fs-bg px-2.5 py-1.5 text-fs-text"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-fs-textMuted mb-1">磁盘阈值 (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={form.disk_alert_threshold}
                      onChange={(e) => setForm({ ...form, disk_alert_threshold: Number(e.target.value) })}
                      className="w-full rounded-lg border border-fs-border bg-fs-bg px-2.5 py-1.5 text-fs-text"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-fs-textMuted mb-1">Webhook URL（POST JSON）</label>
                  <input
                    type="text"
                    value={form.webhook_url}
                    onChange={(e) => setForm({ ...form, webhook_url: e.target.value })}
                    placeholder="https://..."
                    className="w-full rounded-lg border border-fs-border bg-fs-bg px-2.5 py-1.5 text-fs-text"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-fs-textMuted mb-1">Telegram Bot Token</label>
                    <input
                      type="text"
                      value={form.tg_bot_token}
                      onChange={(e) => setForm({ ...form, tg_bot_token: e.target.value })}
                      placeholder="123456:ABC-..."
                      className="w-full rounded-lg border border-fs-border bg-fs-bg px-2.5 py-1.5 text-fs-text"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-fs-textMuted mb-1">Telegram Chat ID</label>
                    <input
                      type="text"
                      value={form.tg_chat_id}
                      onChange={(e) => setForm({ ...form, tg_chat_id: e.target.value })}
                      placeholder="-100..."
                      className="w-full rounded-lg border border-fs-border bg-fs-bg px-2.5 py-1.5 text-fs-text"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end space-x-2">
                {savedTip && <span className="text-fs-accent text-xs">已保存</span>}
                <button
                  type="submit"
                  disabled={saving}
                  className="flex items-center space-x-1.5 rounded-xl bg-fs-primary hover:bg-fs-primaryHover px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  <span>保存设置</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-2">
              {alerts.length === 0 ? (
                <div className="text-center py-10 text-fs-textMuted">暂无告警记录</div>
              ) : (
                alerts.map((a) => (
                  <div
                    key={a.id}
                    className={`flex items-start justify-between gap-3 rounded-xl border p-3 ${
                      a.resolved
                        ? 'border-fs-border bg-fs-bg/40 opacity-65'
                        : 'border-fs-danger/40 bg-fs-danger/5'
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center space-x-2">
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                            a.severity === 'critical'
                              ? 'bg-fs-danger/20 text-fs-danger'
                              : 'bg-fs-warning/20 text-fs-warning'
                          }`}
                        >
                          {a.alert_type.toUpperCase()}
                        </span>
                        <span className="font-semibold text-fs-text truncate">{a.node_name}</span>
                        <span className="text-[10px] text-fs-textMuted font-mono">
                          {new Date(a.created_at).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-fs-textMuted">{a.message}</p>
                    </div>
                    {!a.resolved && (
                      <button
                        type="button"
                        onClick={() => ackAlert(a.id)}
                        className="shrink-0 rounded-lg border border-fs-border bg-fs-surface hover:bg-fs-hover px-2.5 py-1 text-[11px] text-fs-text"
                      >
                        确认
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
