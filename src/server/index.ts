import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { authRouter } from './routes/auth';
import { adminRouter } from './routes/admin';
import { hostsRouter } from './routes/hosts';
import { snippetsRouter } from './routes/snippets';
import { settingsRouter } from './routes/settings';
import { monitorRouter, handleAgentReport } from './routes/monitor';
import { runMonitorCron } from './monitor/cron';
import { verifyAuthToken } from './auth';

// Export Durable Object classes for Cloudflare Workers runtime
export { SshSessionDO } from './do/SshSessionDO';
export { MetricsBroadcasterDO } from './do/MetricsBroadcasterDO';

const app = new Hono<{ Bindings: Env }>();

// Middlewares
app.use('*', cors());

// Health Check
app.get('/api/health', (c) => c.json({ status: 'ok', timestamp: Date.now() }));

// API Routes
app.route('/api/auth', authRouter);
app.route('/api/admin', adminRouter);
app.route('/api/hosts', hostsRouter);
app.route('/api/snippets', snippetsRouter);
app.route('/api/settings', settingsRouter);
app.route('/api/monitor', monitorRouter);

// Compatibility alias for cfsm-agent default /update endpoint
app.post('/update', handleAgentReport);

// WebSocket Upgrade to Durable Object (requires valid auth token)
app.get('/ws/ssh', async (c) => {
  const token = c.req.query('token') || c.req.header('Sec-WebSocket-Protocol');
  if (!token) {
    return new Response('Unauthorized: Missing auth token', { status: 401 });
  }

  const payload = await verifyAuthToken(token, c.env);
  if (!payload) {
    return new Response('Unauthorized: Invalid or expired token', { status: 401 });
  }

  const sessionId = c.req.query('sessionId') || crypto.randomUUID();
  const id = c.env.SSH_SESSION.idFromName(`${payload.sub}_${sessionId}`);
  const stub = c.env.SSH_SESSION.get(id);

  return stub.fetch(c.req.raw);
});

// WebSocket Upgrade to MetricsBroadcasterDO for real-time probe dashboard
app.get('/ws/monitor/stream', async (c) => {
  const token = c.req.query('token') || c.req.header('Sec-WebSocket-Protocol');
  if (!token) {
    return new Response('Unauthorized: Missing auth token', { status: 401 });
  }

  const payload = await verifyAuthToken(token, c.env);
  if (!payload) {
    return new Response('Unauthorized: Invalid or expired token', { status: 401 });
  }

  const id = c.env.METRICS_BROADCASTER.idFromName('global');
  const stub = c.env.METRICS_BROADCASTER.get(id);
  const url = new URL(c.req.url);
  url.searchParams.set('userId', payload.sub);

  return stub.fetch(new Request(url.toString(), c.req.raw));
});

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runMonitorCron(controller.cron, env));
  },
};
