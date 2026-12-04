import { Hono, type Context } from 'hono';
import { eq, and, asc, desc } from 'drizzle-orm';
import { getDb } from '../db';
import { monitorNodes, monitorSettings, monitorAlerts } from '../db/schema';
import { verifyAuthToken, type AppVariables } from '../auth';
import { insertHistorySample, queryHistorySamples, type HistoryRange } from '../monitor/history';
import {
  runOneShotSshExec,
  buildInstallAgentCommand,
  buildUninstallAgentCommand,
  probeHostViaSsh,
  type SshExecTarget,
} from '../monitor/provisioner';
import type { BroadcastNodeUpdate } from '../do/MetricsBroadcasterDO';
import type {
  MonitorMetricsSnapshot,
  MonitorNode,
  MonitorNodeStatus,
  MonitorSettingsRecord,
} from '@shared/types';

function normalizeNum(val: unknown, fallback = 0): number {
  if (val === null || val === undefined || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeTimestamp(val: unknown, fallback = Date.now()): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return n < 10_000_000_000 ? n * 1000 : n;
}

function isBlankIp(val: unknown): boolean {
  const s = String(val ?? '').trim().toLowerCase();
  return !s || s === '0' || s === 'false' || s === 'null' || s === 'undefined';
}

function parseSnapshotFromPayload(raw: Record<string, any>, fallbackIp: string): {
  snap: MonitorMetricsSnapshot;
  meta: {
    ip_v4?: string;
    ip_v6?: string;
    os?: string;
    arch?: string;
    kernel_version?: string;
    cpu_info?: string;
    cpu_cores?: number;
    ram_total?: number;
    swap_total?: number;
    disk_total?: number;
    agent_version?: string;
  };
} {
  let m: Record<string, any> = {};
  if (Array.isArray(raw.samples) && raw.samples.length > 0) {
    const last = raw.samples[raw.samples.length - 1];
    m = last?.metrics || last?.data || last || {};
  } else if (raw.metrics && typeof raw.metrics === 'object') {
    m = raw.metrics;
  } else {
    m = raw;
  }

  const now = Date.now();
  const ts = normalizeTimestamp(m.timestamp ?? m.ts ?? raw.timestamp, now);
  const diskObj = m.disk && typeof m.disk === 'object' ? m.disk : {};

  const snap: MonitorMetricsSnapshot = {
    timestamp: ts,
    cpu: normalizeNum(m.cpu),
    load_avg: String(m.load_avg ?? m.load ?? '0'),
    ram_total: normalizeNum(m.ram_total),
    ram_used: normalizeNum(m.ram_used),
    swap_total: normalizeNum(m.swap_total),
    swap_used: normalizeNum(m.swap_used),
    disk_total: normalizeNum(m.disk_total),
    disk_used: normalizeNum(m.disk_used),
    disk_read_bps: normalizeNum(m.disk_read_bps ?? diskObj.read_bps),
    disk_write_bps: normalizeNum(m.disk_write_bps ?? diskObj.write_bps),
    disk_read_iops: normalizeNum(m.disk_read_iops ?? diskObj.read_iops),
    disk_write_iops: normalizeNum(m.disk_write_iops ?? diskObj.write_iops),
    disk_await_ms: normalizeNum(m.disk_await_ms ?? diskObj.await_ms),
    disk_util: normalizeNum(m.disk_util ?? diskObj.util),
    net_in_speed: normalizeNum(m.net_in_speed),
    net_out_speed: normalizeNum(m.net_out_speed),
    net_rx: normalizeNum(m.net_rx),
    net_tx: normalizeNum(m.net_tx),
    net_rx_monthly: normalizeNum(m.net_rx_monthly),
    net_tx_monthly: normalizeNum(m.net_tx_monthly),
    processes: Math.round(normalizeNum(m.processes)),
    tcp_conn: Math.round(normalizeNum(m.tcp_conn)),
    udp_conn: Math.round(normalizeNum(m.udp_conn)),
    ping_ct: normalizeNum(m.ping_ct),
    ping_cu: normalizeNum(m.ping_cu),
    ping_cm: normalizeNum(m.ping_cm),
    ping_bd: normalizeNum(m.ping_bd),
    loss_ct: m.loss_ct === null || m.loss_ct === undefined ? null : normalizeNum(m.loss_ct),
    loss_cu: m.loss_cu === null || m.loss_cu === undefined ? null : normalizeNum(m.loss_cu),
    loss_cm: m.loss_cm === null || m.loss_cm === undefined ? null : normalizeNum(m.loss_cm),
    loss_bd: m.loss_bd === null || m.loss_bd === undefined ? null : normalizeNum(m.loss_bd),
    boot_time: m.boot_time ?? undefined,
    uptime_sec: m.uptime_sec ? normalizeNum(m.uptime_sec) : undefined,
    agent_version: m.agent_version ? String(m.agent_version).slice(0, 64) : undefined,
  };

  let ipV4 = isBlankIp(m.ip_v4) ? '' : String(m.ip_v4).trim();
  let ipV6 = isBlankIp(m.ip_v6) ? '' : String(m.ip_v6).trim();
  if (!ipV4 && !ipV6 && fallbackIp) {
    if (fallbackIp.includes(':')) ipV6 = fallbackIp;
    else ipV4 = fallbackIp;
  }

  return {
    snap,
    meta: {
      ip_v4: ipV4 || undefined,
      ip_v6: ipV6 || undefined,
      os: m.os ? String(m.os).slice(0, 128) : undefined,
      arch: m.arch ? String(m.arch).slice(0, 32) : undefined,
      kernel_version: m.kernel_version ? String(m.kernel_version).slice(0, 128) : undefined,
      cpu_info: m.cpu_info ? String(m.cpu_info).slice(0, 160) : undefined,
      cpu_cores: m.cpu_cores ? Math.round(normalizeNum(m.cpu_cores)) : undefined,
      ram_total: snap.ram_total || undefined,
      swap_total: snap.swap_total || undefined,
      disk_total: snap.disk_total || undefined,
      agent_version: snap.agent_version,
    },
  };
}

export async function pushToBroadcaster(
  env: Env,
  update: BroadcastNodeUpdate | BroadcastNodeUpdate[]
): Promise<void> {
  try {
    const id = env.METRICS_BROADCASTER.idFromName('global');
    const stub = env.METRICS_BROADCASTER.get(id);
    await stub.fetch('https://broadcaster/internal/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(update),
    });
  } catch (err) {
    console.error('pushToBroadcaster error:', err);
  }
}

export async function handleAgentReport(c: Context<{ Bindings: Env }>): Promise<Response> {
  const contentLength = Number(c.req.header('Content-Length') || 0);
  if (contentLength > 512 * 1024) {
    return c.json({ error: 'Payload too large' }, 413);
  }

  let body: Record<string, any>;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON payload' }, 400);
  }

  const nodeId = String(body.id || c.req.query('id') || '').trim();
  const authHeader = c.req.header('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const secret = String(c.req.header('X-Secret') || bearer || body.secret || '').trim();

  if (!nodeId || !secret) {
    return c.json({ error: 'Missing id or secret' }, 401);
  }

  const db = getDb(c.env.DB);
  const rows = await db
    .select()
    .from(monitorNodes)
    .where(eq(monitorNodes.id, nodeId))
    .limit(1);

  if (rows.length === 0) {
    return new Response(JSON.stringify({ error: 'Server not found', code: 404 }), {
      status: 404,
      headers: {
        'Content-Type': 'application/json',
        'X-CFSM-Agent-Status': 'server_not_found',
      },
    });
  }

  const node = rows[0];
  if (node.agent_token !== secret) {
    return c.json({ error: 'Invalid secret' }, 401);
  }

  const reqIp = c.req.header('CF-Connecting-IP') || c.req.header('X-Real-IP') || '';
  const { snap, meta } = parseSnapshotFromPayload(body, reqIp);
  const now = Date.now();

  await db
    .update(monitorNodes)
    .set({
      status: 'online',
      collect_mode: 'agent',
      last_seen_at: now,
      last_metrics_json: JSON.stringify(snap),
      ip_v4: meta.ip_v4 ?? node.ip_v4,
      ip_v6: meta.ip_v6 ?? node.ip_v6,
      os: meta.os ?? node.os,
      arch: meta.arch ?? node.arch,
      kernel_version: meta.kernel_version ?? node.kernel_version,
      cpu_info: meta.cpu_info ?? node.cpu_info,
      cpu_cores: meta.cpu_cores ?? node.cpu_cores,
      ram_total: meta.ram_total ?? node.ram_total,
      swap_total: meta.swap_total ?? node.swap_total,
      disk_total: meta.disk_total ?? node.disk_total,
      agent_version: meta.agent_version ?? node.agent_version,
      updated_at: now,
    })
    .where(eq(monitorNodes.id, nodeId));

  // If node was offline, resolve open offline alert and record recovery
  if (node.status === 'offline') {
    await db
      .update(monitorAlerts)
      .set({ resolved: 1, resolved_at: now })
      .where(
        and(
          eq(monitorAlerts.node_id, nodeId),
          eq(monitorAlerts.alert_type, 'offline'),
          eq(monitorAlerts.resolved, 0)
        )
      );
  }

  c.executionCtx.waitUntil(
    Promise.all([
      insertHistorySample(c.env.DB, nodeId, snap),
      pushToBroadcaster(c.env, {
        userId: node.user_id,
        nodeId,
        status: 'online',
        lastSeenAt: now,
        metrics: snap,
        meta,
      }),
    ])
  );

  return c.json({ ok: true, server_time: now });
}

function rowToMonitorNode(row: typeof monitorNodes.$inferSelect, includeToken = false): MonitorNode & { agent_token?: string } {
  let metrics: MonitorMetricsSnapshot | null = null;
  if (row.last_metrics_json) {
    try {
      metrics = JSON.parse(row.last_metrics_json) as MonitorMetricsSnapshot;
    } catch {}
  }
  const base: MonitorNode & { agent_token?: string } = {
    id: row.id,
    user_id: row.user_id,
    host_id: row.host_id,
    name: row.name,
    group_name: row.group_name,
    region: row.region,
    ip_v4: row.ip_v4,
    ip_v6: row.ip_v6,
    os: row.os,
    arch: row.arch,
    kernel_version: row.kernel_version,
    cpu_info: row.cpu_info,
    cpu_cores: row.cpu_cores,
    ram_total: row.ram_total,
    swap_total: row.swap_total,
    disk_total: row.disk_total,
    agent_version: row.agent_version,
    collect_mode: (row.collect_mode as 'agent' | 'ssh') || 'agent',
    status: (row.status as MonitorNodeStatus) || 'pending',
    last_seen_at: row.last_seen_at,
    expire_at: row.expire_at,
    traffic_limit: row.traffic_limit,
    traffic_reset_day: row.traffic_reset_day,
    rx_offset: row.rx_offset,
    tx_offset: row.tx_offset,
    sort_order: row.sort_order,
    is_hidden: row.is_hidden,
    metrics,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  if (includeToken) {
    base.agent_token = row.agent_token;
  }
  return base;
}

export const monitorRouter = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// Public agent report endpoint (authenticated via X-Secret / node agent_token)
monitorRouter.post('/report', handleAgentReport);

// Authenticated dashboard & management endpoints
monitorRouter.use('*', async (c, next) => {
  if (c.req.path.endsWith('/report') && c.req.method === 'POST') {
    await next();
    return;
  }
  const authHeader = c.req.header('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  const payload = await verifyAuthToken(authHeader.substring(7), c.env);
  if (!payload) {
    return c.json({ error: 'Invalid or expired token' }, 401);
  }
  c.set('user', payload);
  await next();
});

monitorRouter.get('/nodes', async (c) => {
  const user = c.get('user');
  const db = getDb(c.env.DB);
  const rows = await db
    .select()
    .from(monitorNodes)
    .where(eq(monitorNodes.user_id, user.sub))
    .orderBy(asc(monitorNodes.sort_order), asc(monitorNodes.name));

  return c.json(rows.map((r) => rowToMonitorNode(r, false)));
});

monitorRouter.post('/nodes', async (c) => {
  const user = c.get('user');
  const db = getDb(c.env.DB);
  const body = await c.req.json<{
    name: string;
    host_id?: string | null;
    group_name?: string;
    region?: string;
    collect_mode?: 'agent' | 'ssh';
    expire_at?: number | null;
    traffic_limit?: number;
    traffic_reset_day?: number;
  }>();

  if (!body.name?.trim()) {
    return c.json({ error: '缺少节点名称' }, 400);
  }

  // If host_id already has a monitor node for this user, return it
  if (body.host_id) {
    const existing = await db
      .select()
      .from(monitorNodes)
      .where(and(eq(monitorNodes.user_id, user.sub), eq(monitorNodes.host_id, body.host_id)))
      .limit(1);
    if (existing.length > 0) {
      return c.json(rowToMonitorNode(existing[0], true));
    }
  }

  const id = crypto.randomUUID();
  const tokenBytes = new Uint8Array(24);
  crypto.getRandomValues(tokenBytes);
  const agentToken = Array.from(tokenBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const now = Date.now();

  await db.insert(monitorNodes).values({
    id,
    user_id: user.sub,
    host_id: body.host_id || null,
    name: body.name.trim(),
    group_name: body.group_name || '默认分组',
    agent_token: agentToken,
    region: body.region || '',
    collect_mode: body.collect_mode || 'agent',
    status: 'pending',
    last_seen_at: 0,
    expire_at: body.expire_at ?? null,
    traffic_limit: body.traffic_limit ?? 0,
    traffic_reset_day: body.traffic_reset_day ?? 1,
    created_at: now,
    updated_at: now,
  });

  const created = await db.select().from(monitorNodes).where(eq(monitorNodes.id, id)).limit(1);
  return c.json(rowToMonitorNode(created[0], true));
});

monitorRouter.get('/nodes/:id/install-info', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const db = getDb(c.env.DB);
  const rows = await db
    .select()
    .from(monitorNodes)
    .where(and(eq(monitorNodes.id, id), eq(monitorNodes.user_id, user.sub)))
    .limit(1);

  if (rows.length === 0) return c.json({ error: '节点不存在' }, 404);
  const node = rows[0];
  const origin = new URL(c.req.url).origin;
  const reportUrl = `${origin}/api/monitor/report`;

  return c.json({
    id: node.id,
    secret: node.agent_token,
    reportUrl,
    linuxCmd: `curl -fsSL https://raw.githubusercontent.com/huilang-me/cfsm-agent/main/install.sh | sh -s -- install -id=${node.id} -secret=${node.agent_token} -url=${reportUrl}`,
  });
});

monitorRouter.put('/nodes/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const db = getDb(c.env.DB);
  const body = await c.req.json<Partial<MonitorNode>>();
  const now = Date.now();

  const allowed = [
    'name',
    'group_name',
    'region',
    'host_id',
    'collect_mode',
    'expire_at',
    'traffic_limit',
    'traffic_reset_day',
    'rx_offset',
    'tx_offset',
    'sort_order',
    'is_hidden',
  ] as const;

  const updates: Record<string, unknown> = { updated_at: now };
  for (const key of allowed) {
    if (body[key] !== undefined) updates[key] = body[key];
  }

  await db
    .update(monitorNodes)
    .set(updates)
    .where(and(eq(monitorNodes.id, id), eq(monitorNodes.user_id, user.sub)));

  return c.json({ success: true });
});

monitorRouter.delete('/nodes/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const db = getDb(c.env.DB);

  await db
    .delete(monitorNodes)
    .where(and(eq(monitorNodes.id, id), eq(monitorNodes.user_id, user.sub)));

  return c.json({ success: true });
});

// Push an SSH-collected sample (Mode B fallback)
monitorRouter.post('/nodes/:id/ssh-sample', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const db = getDb(c.env.DB);
  const rows = await db
    .select()
    .from(monitorNodes)
    .where(and(eq(monitorNodes.id, id), eq(monitorNodes.user_id, user.sub)))
    .limit(1);

  if (rows.length === 0) return c.json({ error: '节点不存在' }, 404);
  const node = rows[0];
  const body = await c.req.json<{ snap: MonitorMetricsSnapshot; meta?: Record<string, any> }>();
  const now = Date.now();
  const snap = { ...body.snap, timestamp: body.snap?.timestamp || now };

  await db
    .update(monitorNodes)
    .set({
      status: 'online',
      last_seen_at: now,
      last_metrics_json: JSON.stringify(snap),
      os: body.meta?.os ?? node.os,
      arch: body.meta?.arch ?? node.arch,
      kernel_version: body.meta?.kernel ?? node.kernel_version,
      cpu_info: body.meta?.cpuModel ?? node.cpu_info,
      cpu_cores: body.meta?.cpuCores ?? node.cpu_cores,
      ram_total: snap.ram_total || node.ram_total,
      swap_total: snap.swap_total || node.swap_total,
      disk_total: snap.disk_total || node.disk_total,
      updated_at: now,
    })
    .where(eq(monitorNodes.id, id));

  c.executionCtx.waitUntil(
    Promise.all([
      insertHistorySample(c.env.DB, id, snap),
      pushToBroadcaster(c.env, {
        userId: user.sub,
        nodeId: id,
        status: 'online',
        lastSeenAt: now,
        metrics: snap,
      }),
    ])
  );

  return c.json({ success: true });
});

monitorRouter.get('/nodes/:id/history', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const range = (c.req.query('range') || '24h') as HistoryRange;
  const db = getDb(c.env.DB);

  const rows = await db
    .select({ id: monitorNodes.id })
    .from(monitorNodes)
    .where(and(eq(monitorNodes.id, id), eq(monitorNodes.user_id, user.sub)))
    .limit(1);

  if (rows.length === 0) return c.json({ error: '节点不存在' }, 404);

  const points = await queryHistorySamples(c.env.DB, id, range);
  return c.json(points);
});

monitorRouter.get('/settings', async (c) => {
  const user = c.get('user');
  const db = getDb(c.env.DB);
  const rows = await db
    .select()
    .from(monitorSettings)
    .where(eq(monitorSettings.user_id, user.sub))
    .limit(1);

  if (rows.length === 0) {
    const defaults: MonitorSettingsRecord = {
      user_id: user.sub,
      report_interval: 10,
      ping_ct: '',
      ping_cu: '',
      ping_cm: '',
      ping_bd: '',
      ping_mode: 'tcp',
      offline_alert_enabled: 1,
      cpu_alert_threshold: 90,
      mem_alert_threshold: 90,
      disk_alert_threshold: 90,
      webhook_url: '',
      tg_bot_token: '',
      tg_chat_id: '',
      updated_at: Date.now(),
    };
    return c.json(defaults);
  }

  return c.json(rows[0] as MonitorSettingsRecord);
});

monitorRouter.put('/settings', async (c) => {
  const user = c.get('user');
  const db = getDb(c.env.DB);
  const body = await c.req.json<Partial<MonitorSettingsRecord>>();
  const now = Date.now();

  const existing = await db
    .select()
    .from(monitorSettings)
    .where(eq(monitorSettings.user_id, user.sub))
    .limit(1);

  if (existing.length === 0) {
    await db.insert(monitorSettings).values({
      user_id: user.sub,
      report_interval: body.report_interval ?? 10,
      ping_ct: body.ping_ct ?? '',
      ping_cu: body.ping_cu ?? '',
      ping_cm: body.ping_cm ?? '',
      ping_bd: body.ping_bd ?? '',
      ping_mode: body.ping_mode ?? 'tcp',
      offline_alert_enabled: body.offline_alert_enabled ?? 1,
      cpu_alert_threshold: body.cpu_alert_threshold ?? 90,
      mem_alert_threshold: body.mem_alert_threshold ?? 90,
      disk_alert_threshold: body.disk_alert_threshold ?? 90,
      webhook_url: body.webhook_url ?? '',
      tg_bot_token: body.tg_bot_token ?? '',
      tg_chat_id: body.tg_chat_id ?? '',
      updated_at: now,
    });
  } else {
    await db
      .update(monitorSettings)
      .set({
        report_interval: body.report_interval ?? existing[0].report_interval,
        ping_ct: body.ping_ct ?? existing[0].ping_ct,
        ping_cu: body.ping_cu ?? existing[0].ping_cu,
        ping_cm: body.ping_cm ?? existing[0].ping_cm,
        ping_bd: body.ping_bd ?? existing[0].ping_bd,
        ping_mode: body.ping_mode ?? existing[0].ping_mode,
        offline_alert_enabled: body.offline_alert_enabled ?? existing[0].offline_alert_enabled,
        cpu_alert_threshold: body.cpu_alert_threshold ?? existing[0].cpu_alert_threshold,
        mem_alert_threshold: body.mem_alert_threshold ?? existing[0].mem_alert_threshold,
        disk_alert_threshold: body.disk_alert_threshold ?? existing[0].disk_alert_threshold,
        webhook_url: body.webhook_url ?? existing[0].webhook_url,
        tg_bot_token: body.tg_bot_token ?? existing[0].tg_bot_token,
        tg_chat_id: body.tg_chat_id ?? existing[0].tg_chat_id,
        updated_at: now,
      })
      .where(eq(monitorSettings.user_id, user.sub));
  }

  return c.json({ success: true });
});

monitorRouter.get('/alerts', async (c) => {
  const user = c.get('user');
  const db = getDb(c.env.DB);
  const rows = await db
    .select()
    .from(monitorAlerts)
    .where(eq(monitorAlerts.user_id, user.sub))
    .orderBy(desc(monitorAlerts.created_at))
    .limit(100);

  return c.json(rows);
});

monitorRouter.post('/alerts/:id/ack', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const db = getDb(c.env.DB);
  await db
    .update(monitorAlerts)
    .set({ resolved: 1, resolved_at: Date.now() })
    .where(and(eq(monitorAlerts.id, id), eq(monitorAlerts.user_id, user.sub)));
  return c.json({ success: true });
});

// One-click SSH agent install / uninstall (Zero-touch provisioning)
monitorRouter.post('/nodes/:id/provision', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const db = getDb(c.env.DB);

  const rows = await db
    .select()
    .from(monitorNodes)
    .where(and(eq(monitorNodes.id, id), eq(monitorNodes.user_id, user.sub)))
    .limit(1);

  if (rows.length === 0) return c.json({ error: '节点不存在' }, 404);
  const node = rows[0];

  const body = await c.req.json<{
    action: 'install' | 'uninstall';
    target: SshExecTarget;
    ghProxy?: string;
  }>();

  if (!body.target?.hostname || !body.target?.username) {
    return c.json({ error: '缺少目标主机 SSH 连接信息' }, 400);
  }

  const settingsRows = await db
    .select()
    .from(monitorSettings)
    .where(eq(monitorSettings.user_id, user.sub))
    .limit(1);
  const settings = settingsRows[0];

  const origin = new URL(c.req.url).origin;
  const reportUrl = `${origin}/api/monitor/report`;

  const cmd =
    body.action === 'uninstall'
      ? buildUninstallAgentCommand()
      : buildInstallAgentCommand({
          nodeId: node.id,
          secret: node.agent_token,
          reportUrl,
          ghProxy: body.ghProxy,
          interval: settings?.report_interval ?? 10,
          pingCt: settings?.ping_ct,
          pingCu: settings?.ping_cu,
          pingCm: settings?.ping_cm,
          pingBd: settings?.ping_bd,
          pingMode: (settings?.ping_mode as 'tcp' | 'icmp') || 'tcp',
        });

  try {
    const { output } = await runOneShotSshExec(body.target, cmd, 40_000);
    const now = Date.now();
    await db
      .update(monitorNodes)
      .set({
        collect_mode: body.action === 'uninstall' ? 'ssh' : 'agent',
        updated_at: now,
      })
      .where(eq(monitorNodes.id, id));

    return c.json({ ok: true, output });
  } catch (err: any) {
    return c.json({ ok: false, error: err?.message || 'SSH 部署执行失败' }, 500);
  }
});

// Mode B fallback: agentless one-shot SSH metric probe
monitorRouter.post('/nodes/:id/ssh-probe', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const db = getDb(c.env.DB);

  const rows = await db
    .select()
    .from(monitorNodes)
    .where(and(eq(monitorNodes.id, id), eq(monitorNodes.user_id, user.sub)))
    .limit(1);

  if (rows.length === 0) return c.json({ error: '节点不存在' }, 404);
  const node = rows[0];

  const body = await c.req.json<{ target: SshExecTarget }>();
  if (!body.target?.hostname || !body.target?.username) {
    return c.json({ error: '缺少目标主机 SSH 连接信息' }, 400);
  }

  try {
    const { snap, meta } = await probeHostViaSsh(body.target);
    const now = Date.now();

    await db
      .update(monitorNodes)
      .set({
        status: 'online',
        last_seen_at: now,
        last_metrics_json: JSON.stringify(snap),
        os: meta.os ?? node.os,
        arch: meta.arch ?? node.arch,
        kernel_version: meta.kernel_version ?? node.kernel_version,
        cpu_info: meta.cpu_info ?? node.cpu_info,
        cpu_cores: meta.cpu_cores ?? node.cpu_cores,
        ram_total: meta.ram_total ?? node.ram_total,
        swap_total: meta.swap_total ?? node.swap_total,
        disk_total: meta.disk_total ?? node.disk_total,
        updated_at: now,
      })
      .where(eq(monitorNodes.id, id));

    c.executionCtx.waitUntil(
      Promise.all([
        insertHistorySample(c.env.DB, id, snap),
        pushToBroadcaster(c.env, {
          userId: user.sub,
          nodeId: id,
          status: 'online',
          lastSeenAt: now,
          metrics: snap,
          meta,
        }),
      ])
    );

    return c.json({ ok: true, snap, meta });
  } catch (err: any) {
    return c.json({ ok: false, error: err?.message || 'SSH 探测失败' }, 500);
  }
});
