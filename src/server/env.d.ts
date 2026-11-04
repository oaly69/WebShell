export interface Env {
  DB: D1Database;
  SSH_SESSION: DurableObjectNamespace;
  ASSETS?: Fetcher;
  TOKEN_SECRET?: string;
}

declare global {
  type Env = {
    DB: D1Database;
    SSH_SESSION: DurableObjectNamespace;
    ASSETS?: Fetcher;
  TOKEN_SECRET?: string;
  };
}
