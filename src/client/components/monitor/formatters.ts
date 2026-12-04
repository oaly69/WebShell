export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!bytesPerSec || bytesPerSec <= 0) return '0 B/s';
  return `${formatBytes(bytesPerSec)}/s`;
}

export function formatUptime(bootTime?: number | string, uptimeSec?: number): string {
  let sec = uptimeSec ?? 0;
  if (!sec && bootTime) {
    const num = Number(bootTime);
    if (Number.isFinite(num) && num > 1_000_000_000) {
      const bootMs = num < 10_000_000_000 ? num * 1000 : num;
      sec = Math.max(0, Math.floor((Date.now() - bootMs) / 1000));
    } else if (typeof bootTime === 'string' && bootTime.trim()) {
      return bootTime;
    }
  }
  if (!sec || sec <= 0) return '--';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}天 ${h}小时`;
  if (h > 0) return `${h}小时 ${m}分`;
  return `${m}分钟`;
}

export function formatExpireDays(expireAt: number | null): string | null {
  if (!expireAt) return null;
  const diffDays = Math.ceil((expireAt - Date.now()) / (24 * 3600 * 1000));
  if (diffDays < 0) return '已过期';
  if (diffDays === 0) return '今日到期';
  return `${diffDays}天后到期`;
}

export function usageBarColor(percent: number): string {
  if (percent >= 90) return 'bg-fs-danger';
  if (percent >= 70) return 'bg-fs-warning';
  return 'bg-fs-accent';
}

export function usageTextColor(percent: number): string {
  if (percent >= 90) return 'text-fs-danger';
  if (percent >= 70) return 'text-fs-warning';
  return 'text-fs-text';
}
