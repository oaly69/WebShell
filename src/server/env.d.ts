export interface Env {
  DB: D1Database;
  SSH_SESSION: DurableObjectNamespace;
  METRICS_BROADCASTER: DurableObjectNamespace;
  ASSETS?: Fetcher;
  TOKEN_SECRET?: string;
}

declare global {
  type Env = {
    DB: D1Database;
    SSH_SESSION: DurableObjectNamespace;
    METRICS_BROADCASTER: DurableObjectNamespace;
    ASSETS?: Fetcher;
    TOKEN_SECRET?: string;
  };
}
