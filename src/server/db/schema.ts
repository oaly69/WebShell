import { sqliteTable, text, integer, primaryKey } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(), // UUID
  username: text('username').notNull().unique(),
  password_hash: text('password_hash').notNull(),
  password_salt: text('password_salt').notNull(),
  kdf_salt: text('kdf_salt').notNull(), // Salt for user's E2EE MasterKey
  kdf_iterations: integer('kdf_iterations').notNull().default(600000),
  verifier_cipher: text('verifier_cipher').notNull(), // Verifies user's E2EE MasterKey
  role: text('role').notNull().default('user'), // 'admin' | 'user'
  status: text('status').notNull().default('active'), // 'active' | 'disabled'
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const hosts = sqliteTable('hosts', {
  id: text('id').primaryKey(),
  user_id: text('user_id').notNull().default('default'), // Multi-user isolation
  name: text('name').notNull(),
  group_name: text('group_name').notNull().default('默认分组'),
  hostname: text('hostname').notNull(),
  port: integer('port').notNull().default(22),
  username: text('username').notNull(),
  auth_type: text('auth_type').notNull(), // 'password' | 'private_key'
  encrypted_cred: text('encrypted_cred').notNull(), // E2EE AES-256-GCM ciphertext
  jump_host_id: text('jump_host_id'),
  keepalive_interval: integer('keepalive_interval').default(30),
  host_key: text('host_key'), // pinned SSH host key fingerprint, "SHA256:..."
  sort_order: integer('sort_order').notNull().default(0),
  updated_at: integer('updated_at').notNull(),
});

export const snippets = sqliteTable('snippets', {
  id: text('id').primaryKey(),
  user_id: text('user_id').notNull().default('default'), // Multi-user isolation
  title: text('title').notNull(),
  category: text('category').notNull().default('通用'),
  command: text('command').notNull(),
  auto_enter: integer('auto_enter').notNull().default(1),
  sort_order: integer('sort_order').notNull().default(0),
});

export const userSettings = sqliteTable('user_settings', {
  user_id: text('user_id').notNull().default('default'),
  key: text('key').notNull(),
  value: text('value').notNull(),
}, (table) => [
  primaryKey({ columns: [table.user_id, table.key] }),
]);

// Kept for backward compatibility with existing databases
export const vaultMeta = sqliteTable('vault_meta', {
  id: text('id').primaryKey(),
  kdf_salt: text('kdf_salt').notNull(),
  kdf_iterations: integer('kdf_iterations').notNull().default(600000),
  verifier_cipher: text('verifier_cipher').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const monitorNodes = sqliteTable('monitor_nodes', {
  id: text('id').primaryKey(),
  user_id: text('user_id').notNull(),
  host_id: text('host_id'),
  name: text('name').notNull(),
  group_name: text('group_name').notNull().default('默认分组'),
  agent_token: text('agent_token').notNull(),
  region: text('region').notNull().default(''),
  ip_v4: text('ip_v4').notNull().default(''),
  ip_v6: text('ip_v6').notNull().default(''),
  os: text('os').notNull().default(''),
  arch: text('arch').notNull().default(''),
  kernel_version: text('kernel_version').notNull().default(''),
  cpu_info: text('cpu_info').notNull().default(''),
  cpu_cores: integer('cpu_cores').notNull().default(0),
  ram_total: integer('ram_total').notNull().default(0),
  swap_total: integer('swap_total').notNull().default(0),
  disk_total: integer('disk_total').notNull().default(0),
  agent_version: text('agent_version').notNull().default(''),
  collect_mode: text('collect_mode').notNull().default('agent'), // 'agent' | 'ssh'
  last_metrics_json: text('last_metrics_json'),
  status: text('status').notNull().default('pending'), // 'online' | 'offline' | 'pending'
  last_seen_at: integer('last_seen_at').notNull().default(0),
  expire_at: integer('expire_at'),
  traffic_limit: integer('traffic_limit').notNull().default(0),
  traffic_reset_day: integer('traffic_reset_day').notNull().default(1),
  rx_offset: integer('rx_offset').notNull().default(0),
  tx_offset: integer('tx_offset').notNull().default(0),
  sort_order: integer('sort_order').notNull().default(0),
  is_hidden: integer('is_hidden').notNull().default(0),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const monitorSettings = sqliteTable('monitor_settings', {
  user_id: text('user_id').primaryKey(),
  report_interval: integer('report_interval').notNull().default(10),
  ping_ct: text('ping_ct').notNull().default(''),
  ping_cu: text('ping_cu').notNull().default(''),
  ping_cm: text('ping_cm').notNull().default(''),
  ping_bd: text('ping_bd').notNull().default(''),
  ping_mode: text('ping_mode').notNull().default('tcp'),
  offline_alert_enabled: integer('offline_alert_enabled').notNull().default(1),
  cpu_alert_threshold: integer('cpu_alert_threshold').notNull().default(90),
  mem_alert_threshold: integer('mem_alert_threshold').notNull().default(90),
  disk_alert_threshold: integer('disk_alert_threshold').notNull().default(90),
  webhook_url: text('webhook_url').notNull().default(''),
  tg_bot_token: text('tg_bot_token').notNull().default(''),
  tg_chat_id: text('tg_chat_id').notNull().default(''),
  updated_at: integer('updated_at').notNull(),
});

export const monitorAlerts = sqliteTable('monitor_alerts', {
  id: text('id').primaryKey(),
  user_id: text('user_id').notNull(),
  node_id: text('node_id').notNull(),
  node_name: text('node_name').notNull(),
  alert_type: text('alert_type').notNull(),
  severity: text('severity').notNull().default('warning'),
  message: text('message').notNull(),
  resolved: integer('resolved').notNull().default(0),
  created_at: integer('created_at').notNull(),
  resolved_at: integer('resolved_at'),
});

