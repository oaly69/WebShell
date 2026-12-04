export interface UserProfile {
  id: string;
  username: string;
  role: 'admin' | 'user';
  status: 'active' | 'disabled';
  created_at: number;
}

export interface AuthSession {
  token: string;
  user: UserProfile;
  kdf_salt: string; // Base64
  kdf_iterations: number;
  verifier_cipher: string; // AES-GCM ciphertext
}

export interface VaultMeta {
  id: string; // 'default'
  kdf_salt: string; // Base64
  kdf_iterations: number; // e.g. 600,000
  verifier_cipher: string; // AES-GCM ciphertext verifying master password
  updated_at: number;
}

export interface HostCredentials {
  password?: string;
  privateKey?: string;
  passphrase?: string;
  connectionMode?: 'tcp' | 'cf_tunnel';
  cfAccessClientId?: string;
  cfAccessClientSecret?: string;
}

export interface HostRecord {
  id: string;
  user_id: string;
  name: string;
  group_name: string;
  hostname: string;
  port: number;
  username: string;
  auth_type: 'password' | 'private_key';
  encrypted_cred: string; // AES-256-GCM ciphertext of JSON-stringified HostCredentials
  jump_host_id?: string | null;
  keepalive_interval?: number;
  host_key?: string | null; // pinned SSH host key fingerprint
  sort_order: number;
  updated_at: number;
}

// Decrypted host for in-memory use in UI
export interface DecryptedHost extends Omit<HostRecord, 'encrypted_cred'> {
  credentials: HostCredentials;
  encrypted_cred?: string;
}

export interface SnippetRecord {
  id: string;
  user_id: string;
  title: string;
  category: string;
  command: string;
  auto_enter: number; // 1 or 0
  sort_order: number;
}

export interface UserSettingRecord {
  user_id: string;
  key: string;
  value: string;
}

export interface SystemMetrics {
  timestamp: number;
  cpu: {
    percent: number;
    cores: number;
    loadAvg: [number, number, number];
  };
  mem: {
    total: number;
    used: number;
    free: number;
    available: number;
    percent: number;
  };
  swap: {
    total: number;
    used: number;
    percent: number;
  };
  net: {
    rxSpeed: number; // Bytes/sec
    txSpeed: number; // Bytes/sec
  };
  disks: Array<{
    fs: string;
    type: string;
    size: number;
    used: number;
    avail: number;
    percent: number;
    mount: string;
  }>;
  procs: Array<{
    pid: number;
    user: string;
    cpu: number;
    mem: number;
    command: string;
  }>;
  sys?: {
    os?: string;
    kernel?: string;
    arch?: string;
    hostname?: string;
    uptime?: string;
    cpuModel?: string;
    cpuCores?: number;
  };
}

export interface SftpEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  isSymlink: boolean;
  size: number;
  permissions: string;
  mode: number;
  uid: number;
  gid: number;
  mtime: number; // Unix timestamp in seconds
}

export interface MonitorMetricsSnapshot {
  timestamp: number;
  cpu: number; // percentage 0-100
  load_avg: string; // "0.12, 0.15, 0.10"
  ram_total: number; // bytes
  ram_used: number; // bytes
  swap_total: number; // bytes
  swap_used: number; // bytes
  disk_total: number; // bytes
  disk_used: number; // bytes
  disk_read_bps?: number;
  disk_write_bps?: number;
  disk_read_iops?: number;
  disk_write_iops?: number;
  disk_await_ms?: number;
  disk_util?: number;
  net_in_speed: number; // bytes/sec
  net_out_speed: number; // bytes/sec
  net_rx: number; // total rx bytes
  net_tx: number; // total tx bytes
  net_rx_monthly: number; // monthly rx bytes
  net_tx_monthly: number; // monthly tx bytes
  processes: number;
  tcp_conn: number;
  udp_conn: number;
  ping_ct?: number; // ms
  ping_cu?: number; // ms
  ping_cm?: number; // ms
  ping_bd?: number; // ms
  loss_ct?: number | null; // %
  loss_cu?: number | null; // %
  loss_cm?: number | null; // %
  loss_bd?: number | null; // %
  boot_time?: number | string; // unix sec or string
  uptime_sec?: number;
  agent_version?: string;
}

export type MonitorNodeStatus = 'online' | 'offline' | 'pending';
export type MonitorCollectMode = 'agent' | 'ssh';

export interface MonitorNode {
  id: string;
  user_id: string;
  host_id: string | null;
  name: string;
  group_name: string;
  region: string;
  ip_v4: string;
  ip_v6: string;
  os: string;
  arch: string;
  kernel_version: string;
  cpu_info: string;
  cpu_cores: number;
  ram_total: number;
  swap_total: number;
  disk_total: number;
  agent_version: string;
  collect_mode: MonitorCollectMode;
  status: MonitorNodeStatus;
  last_seen_at: number;
  expire_at: number | null;
  traffic_limit: number; // bytes, 0 = unlimited
  traffic_reset_day: number; // 1-31, 0 = disabled
  rx_offset: number;
  tx_offset: number;
  sort_order: number;
  is_hidden: number;
  metrics: MonitorMetricsSnapshot | null;
  created_at: number;
  updated_at: number;
}

export interface MonitorHistoryPoint {
  ts: number; // unix ms
  cpu: number;
  ram_used: number;
  ram_total: number;
  swap_used: number;
  net_in_speed: number;
  net_out_speed: number;
  disk_read_bps: number;
  disk_write_bps: number;
  ping_ct: number;
  ping_cu: number;
  ping_cm: number;
  ping_bd: number;
  loss_ct: number | null;
  loss_cu: number | null;
  loss_cm: number | null;
  loss_bd: number | null;
  tcp_conn: number;
  udp_conn: number;
}

export interface MonitorSettingsRecord {
  user_id: string;
  report_interval: number;
  ping_ct: string;
  ping_cu: string;
  ping_cm: string;
  ping_bd: string;
  ping_mode: 'tcp' | 'icmp';
  offline_alert_enabled: number;
  cpu_alert_threshold: number;
  mem_alert_threshold: number;
  disk_alert_threshold: number;
  webhook_url: string;
  tg_bot_token: string;
  tg_chat_id: string;
  updated_at: number;
}

export interface MonitorAlertRecord {
  id: string;
  user_id: string;
  node_id: string;
  node_name: string;
  alert_type: 'offline' | 'recovery' | 'cpu' | 'mem' | 'disk' | 'traffic' | 'expire';
  severity: 'info' | 'warning' | 'critical';
  message: string;
  resolved: number;
  created_at: number;
  resolved_at: number | null;
}

