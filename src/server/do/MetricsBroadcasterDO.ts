import { DurableObject } from 'cloudflare:workers';
import type { MonitorMetricsSnapshot, MonitorNodeStatus } from '@shared/types';

export interface BroadcastNodeUpdate {
  userId: string;
  nodeId: string;
  status: MonitorNodeStatus;
  lastSeenAt: number;
  metrics: MonitorMetricsSnapshot | null;
  meta?: {
    region?: string;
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
}

interface SubscriberInfo {
  ws: WebSocket;
  userId: string;
}

export class MetricsBroadcasterDO extends DurableObject {
  private subscribers = new Map<WebSocket, SubscriberInfo>();
  private pendingByUser = new Map<string, Map<string, BroadcastNodeUpdate>>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Internal push from Worker routes / Cron
    if (request.method === 'POST' && url.pathname === '/internal/push') {
      const updates = await request.json<BroadcastNodeUpdate | BroadcastNodeUpdate[]>();
      const list = Array.isArray(updates) ? updates : [updates];
      this.enqueueUpdates(list);
      return Response.json({ ok: true, subscribers: this.subscribers.size });
    }

    // Check active subscriber count (allows Worker to skip DO calls when idle)
    if (request.method === 'GET' && url.pathname === '/internal/stats') {
      return Response.json({ subscribers: this.subscribers.size });
    }

    // Frontend WebSocket subscription
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const userId = url.searchParams.get('userId');
    if (!userId) {
      return new Response('Missing userId', { status: 400 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    server.accept();
    this.subscribers.set(server, { ws: server, userId });

    server.addEventListener('message', (event: MessageEvent) => {
      try {
        if (typeof event.data === 'string' && event.data === 'ping') {
          server.send('pong');
        }
      } catch {}
    });

    const cleanup = () => {
      this.subscribers.delete(server);
      try {
        server.close(1000, 'Closed');
      } catch {}
    };

    server.addEventListener('close', cleanup);
    server.addEventListener('error', cleanup);

    return new Response(null, { status: 101, webSocket: client });
  }

  private enqueueUpdates(updates: BroadcastNodeUpdate[]): void {
    // Skip batching if no frontend clients are connected
    if (this.subscribers.size === 0) return;

    for (const item of updates) {
      let userMap = this.pendingByUser.get(item.userId);
      if (!userMap) {
        userMap = new Map();
        this.pendingByUser.set(item.userId, userMap);
      }
      userMap.set(item.nodeId, item);
    }

    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        this.flush();
      }, 250);
    }
  }

  private flush(): void {
    if (this.pendingByUser.size === 0) return;

    for (const [ws, sub] of this.subscribers.entries()) {
      const userUpdates = this.pendingByUser.get(sub.userId);
      if (!userUpdates || userUpdates.size === 0) continue;

      const payload = JSON.stringify({
        type: 'metrics_batch',
        ts: Date.now(),
        items: Array.from(userUpdates.values()),
      });

      try {
        ws.send(payload);
      } catch {
        this.subscribers.delete(ws);
      }
    }

    this.pendingByUser.clear();
  }
}
