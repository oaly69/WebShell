import { eq, and } from 'drizzle-orm';
import { getDb } from '../db';
import { monitorNodes, monitorSettings, monitorAlerts } from '../db/schema';
import { cleanupOldHistoryTables, ensureHistoryTable, getHistoryTableName } from './history';
import { pushToBroadcaster } from '../routes/monitor';
import type { BroadcastNodeUpdate } from '../do/MetricsBroadcasterDO';

const OFFLINE_TIMEOUT_MS = 3 * 60 * 1000; // 3 minutes without heartbeat => offline

async function dispatchNotification(
  settings: typeof monitorSettings.$inferSelect | undefined,
  title: string,
  message: string
): Promise<void> {
  if (!settings) return;
  const tasks: Promise<unknown>[] = [];

  if (settings.webhook_url) {
    tasks.push(
      fetch(settings.webhook_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, message, timestamp: Date.now() }),
      }).catch((err) => console.error('Webhook notify failed:', err))
    );
  }

  if (settings.tg_bot_token && settings.tg_chat_id) {
    const tgUrl = `https://api.telegram.org/bot${settings.tg_bot_token}/sendMessage`;
    tasks.push(
      fetch(tgUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: settings.tg_chat_id,
          text: `*${title}*\n${message}`,
          parse_mode: 'Markdown',
        }),
      }).catch((err) => console.error('Telegram notify failed:', err))
    );
  }

  await Promise.allSettled(tasks);
}

export async function runMonitorCron(cron: string, env: Env): Promise<void> {
  const db = getDb(env.DB);
  const now = Date.now();

  // Hourly maintenance: ensure current/next month tables & clean old ones
  if (cron === '0 * * * *') {
    const nextMonth = new Date(Date.now() + 7 * 24 * 3600 * 1000).getTime();
    await ensureHistoryTable(env.DB, getHistoryTableName(now));
    await ensureHistoryTable(env.DB, getHistoryTableName(nextMonth));
    await cleanupOldHistoryTables(env.DB, 2);
  }

  // Every minute: offline detection & resource threshold checks
  const nodes = await db.select().from(monitorNodes);
  if (nodes.length === 0) return;

  const settingsRows = await db.select().from(monitorSettings);
  const settingsByUser = new Map(settingsRows.map((s) => [s.user_id, s]));
  const broadcasts: BroadcastNodeUpdate[] = [];

  for (const node of nodes) {
    const userSettings = settingsByUser.get(node.user_id);

    // Offline detection for agent-mode nodes
    if (
      node.collect_mode === 'agent' &&
      node.status === 'online' &&
      node.last_seen_at > 0 &&
      now - node.last_seen_at > OFFLINE_TIMEOUT_MS
    ) {
      await db
        .update(monitorNodes)
        .set({ status: 'offline', updated_at: now })
        .where(eq(monitorNodes.id, node.id));

      broadcasts.push({
        userId: node.user_id,
        nodeId: node.id,
        status: 'offline',
        lastSeenAt: node.last_seen_at,
        metrics: node.last_metrics_json ? JSON.parse(node.last_metrics_json) : null,
      });

      if (!userSettings || userSettings.offline_alert_enabled === 1) {
        const msg = `节点 ${node.name} (${node.ip_v4 || node.ip_v6 || '未知IP'}) 已离线超过 3 分钟`;
        await db.insert(monitorAlerts).values({
          id: crypto.randomUUID(),
          user_id: node.user_id,
          node_id: node.id,
          node_name: node.name,
          alert_type: 'offline',
          severity: 'critical',
          message: msg,
          resolved: 0,
          created_at: now,
        });
        await dispatchNotification(userSettings, '服务器离线告警', msg);
      }
      continue;
    }

    // Resource threshold checks for online nodes
    if (node.status === 'online' && node.last_metrics_json && userSettings) {
      try {
        const snap = JSON.parse(node.last_metrics_json);
        const memPct = snap.ram_total > 0 ? (snap.ram_used / snap.ram_total) * 100 : 0;
        const diskPct = snap.disk_total > 0 ? (snap.disk_used / snap.disk_total) * 100 : 0;

        const checks: Array<{
          type: 'cpu' | 'mem' | 'disk';
          val: number;
          threshold: number;
          label: string;
        }> = [
          { type: 'cpu', val: snap.cpu || 0, threshold: userSettings.cpu_alert_threshold, label: 'CPU' },
          { type: 'mem', val: memPct, threshold: userSettings.mem_alert_threshold, label: '内存' },
          { type: 'disk', val: diskPct, threshold: userSettings.disk_alert_threshold, label: '磁盘' },
        ];

        for (const chk of checks) {
          if (chk.threshold > 0 && chk.val >= chk.threshold) {
            const openAlerts = await db
              .select({ id: monitorAlerts.id })
              .from(monitorAlerts)
              .where(
                and(
                  eq(monitorAlerts.node_id, node.id),
                  eq(monitorAlerts.alert_type, chk.type),
                  eq(monitorAlerts.resolved, 0)
                )
              )
              .limit(1);

            if (openAlerts.length === 0) {
              const msg = `节点 ${node.name} ${chk.label} 使用率达到 ${chk.val.toFixed(1)}% (阈值 ${chk.threshold}%)`;
              await db.insert(monitorAlerts).values({
                id: crypto.randomUUID(),
                user_id: node.user_id,
                node_id: node.id,
                node_name: node.name,
                alert_type: chk.type,
                severity: 'warning',
                message: msg,
                resolved: 0,
                created_at: now,
              });
              await dispatchNotification(userSettings, '服务器资源告警', msg);
            }
          }
        }
      } catch {}
    }
  }

  if (broadcasts.length > 0) {
    await pushToBroadcaster(env, broadcasts);
  }
}
