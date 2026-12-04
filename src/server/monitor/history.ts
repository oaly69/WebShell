import type { MonitorHistoryPoint, MonitorMetricsSnapshot } from '@shared/types';

function getMonthKey(tsMs: number): string {
  const d = new Date(tsMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}${m}`;
}

export function getHistoryTableName(tsMs: number): string {
  return `monitor_metrics_${getMonthKey(tsMs)}`;
}

const ensuredTables = new Set<string>();

export async function ensureHistoryTable(db: D1Database, tableName: string): Promise<void> {
  if (ensuredTables.has(tableName)) return;
  if (!/^monitor_metrics_\d{6}$/.test(tableName)) {
    throw new Error(`Invalid history table name: ${tableName}`);
  }

  await db.batch([
    db.prepare(`
      CREATE TABLE IF NOT EXISTS ${tableName} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        node_id TEXT NOT NULL,
        ts INTEGER NOT NULL,
        cpu REAL DEFAULT 0,
        ram_used REAL DEFAULT 0,
        ram_total REAL DEFAULT 0,
        swap_used REAL DEFAULT 0,
        net_in_speed REAL DEFAULT 0,
        net_out_speed REAL DEFAULT 0,
        disk_read_bps REAL DEFAULT 0,
        disk_write_bps REAL DEFAULT 0,
        ping_ct REAL DEFAULT 0,
        ping_cu REAL DEFAULT 0,
        ping_cm REAL DEFAULT 0,
        ping_bd REAL DEFAULT 0,
        loss_ct REAL,
        loss_cu REAL,
        loss_cm REAL,
        loss_bd REAL,
        tcp_conn INTEGER DEFAULT 0,
        udp_conn INTEGER DEFAULT 0
      )
    `),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_${tableName}_node_ts ON ${tableName} (node_id, ts)`),
  ]);

  ensuredTables.add(tableName);
}

export async function insertHistorySample(
  db: D1Database,
  nodeId: string,
  snap: MonitorMetricsSnapshot
): Promise<void> {
  const ts = snap.timestamp || Date.now();
  const table = getHistoryTableName(ts);
  await ensureHistoryTable(db, table);

  await db
    .prepare(
      `INSERT INTO ${table} (
        node_id, ts, cpu, ram_used, ram_total, swap_used,
        net_in_speed, net_out_speed, disk_read_bps, disk_write_bps,
        ping_ct, ping_cu, ping_cm, ping_bd,
        loss_ct, loss_cu, loss_cm, loss_bd,
        tcp_conn, udp_conn
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      nodeId,
      ts,
      snap.cpu ?? 0,
      snap.ram_used ?? 0,
      snap.ram_total ?? 0,
      snap.swap_used ?? 0,
      snap.net_in_speed ?? 0,
      snap.net_out_speed ?? 0,
      snap.disk_read_bps ?? 0,
      snap.disk_write_bps ?? 0,
      snap.ping_ct ?? 0,
      snap.ping_cu ?? 0,
      snap.ping_cm ?? 0,
      snap.ping_bd ?? 0,
      snap.loss_ct ?? null,
      snap.loss_cu ?? null,
      snap.loss_cm ?? null,
      snap.loss_bd ?? null,
      snap.tcp_conn ?? 0,
      snap.udp_conn ?? 0
    )
    .run();
}

export type HistoryRange = '1h' | '6h' | '24h' | '7d';

const RANGE_MS: Record<HistoryRange, number> = {
  '1h': 3600 * 1000,
  '6h': 6 * 3600 * 1000,
  '24h': 24 * 3600 * 1000,
  '7d': 7 * 24 * 3600 * 1000,
};

const TARGET_BUCKETS = 200;

export async function queryHistorySamples(
  db: D1Database,
  nodeId: string,
  range: HistoryRange
): Promise<MonitorHistoryPoint[]> {
  const now = Date.now();
  const duration = RANGE_MS[range] || RANGE_MS['24h'];
  const startTs = now - duration;
  const bucketMs = Math.max(10_000, Math.floor(duration / TARGET_BUCKETS));

  const startTable = getHistoryTableName(startTs);
  const endTable = getHistoryTableName(now);
  const tables = startTable === endTable ? [endTable] : [startTable, endTable];

  const allRows: MonitorHistoryPoint[] = [];

  for (const table of tables) {
    try {
      const res = await db
        .prepare(
          `SELECT
            CAST(ts / ? AS INTEGER) * ? AS ts,
            AVG(cpu) AS cpu,
            AVG(ram_used) AS ram_used,
            MAX(ram_total) AS ram_total,
            AVG(swap_used) AS swap_used,
            MAX(net_in_speed) AS net_in_speed,
            MAX(net_out_speed) AS net_out_speed,
            MAX(disk_read_bps) AS disk_read_bps,
            MAX(disk_write_bps) AS disk_write_bps,
            AVG(NULLIF(ping_ct, 0)) AS ping_ct,
            AVG(NULLIF(ping_cu, 0)) AS ping_cu,
            AVG(NULLIF(ping_cm, 0)) AS ping_cm,
            AVG(NULLIF(ping_bd, 0)) AS ping_bd,
            AVG(loss_ct) AS loss_ct,
            AVG(loss_cu) AS loss_cu,
            AVG(loss_cm) AS loss_cm,
            AVG(loss_bd) AS loss_bd,
            MAX(tcp_conn) AS tcp_conn,
            MAX(udp_conn) AS udp_conn
          FROM ${table}
          WHERE node_id = ? AND ts >= ?
          GROUP BY CAST(ts / ? AS INTEGER)
          ORDER BY ts ASC`
        )
        .bind(bucketMs, bucketMs, nodeId, startTs, bucketMs)
        .all<MonitorHistoryPoint>();

      if (res.results) {
        for (const r of res.results) {
          allRows.push({
            ts: Number(r.ts) || 0,
            cpu: Number(r.cpu) || 0,
            ram_used: Number(r.ram_used) || 0,
            ram_total: Number(r.ram_total) || 0,
            swap_used: Number(r.swap_used) || 0,
            net_in_speed: Number(r.net_in_speed) || 0,
            net_out_speed: Number(r.net_out_speed) || 0,
            disk_read_bps: Number(r.disk_read_bps) || 0,
            disk_write_bps: Number(r.disk_write_bps) || 0,
            ping_ct: Number(r.ping_ct) || 0,
            ping_cu: Number(r.ping_cu) || 0,
            ping_cm: Number(r.ping_cm) || 0,
            ping_bd: Number(r.ping_bd) || 0,
            loss_ct: r.loss_ct === null || r.loss_ct === undefined ? null : Number(r.loss_ct),
            loss_cu: r.loss_cu === null || r.loss_cu === undefined ? null : Number(r.loss_cu),
            loss_cm: r.loss_cm === null || r.loss_cm === undefined ? null : Number(r.loss_cm),
            loss_bd: r.loss_bd === null || r.loss_bd === undefined ? null : Number(r.loss_bd),
            tcp_conn: Number(r.tcp_conn) || 0,
            udp_conn: Number(r.udp_conn) || 0,
          });
        }
      }
    } catch {
      // Table might not exist yet if querying previous month
    }
  }

  allRows.sort((a, b) => a.ts - b.ts);
  return allRows;
}

export async function cleanupOldHistoryTables(db: D1Database, keepMonths = 2): Promise<void> {
  const now = new Date();
  const validKeys = new Set<string>();
  for (let i = 0; i < keepMonths; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    validKeys.add(getHistoryTableName(d.getTime()));
  }

  const tablesRes = await db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'monitor_metrics_%'")
    .all<{ name: string }>();

  for (const row of tablesRes.results || []) {
    if (/^monitor_metrics_\d{6}$/.test(row.name) && !validKeys.has(row.name)) {
      await db.prepare(`DROP TABLE IF EXISTS ${row.name}`).run();
      ensuredTables.delete(row.name);
    }
  }
}
