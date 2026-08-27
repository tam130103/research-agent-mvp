export interface Bindings {
  HYPERDRIVE?: Hyperdrive;
  DATABASE_URL?: string;
  WORKER_AUTH_SECRET?: string;
  AGENT_SSE_SECRET?: string;
  ENVIRONMENT?: string;
  APP_ORIGIN?: string;
  AGENT_ORIGIN?: string;
  // Dify Knowledge Base (injected via `wrangler secret put` in prod, or .dev.vars locally)
  DIFY_BASE_URL?: string;
  DIFY_API_KEY?: string;
  DIFY_DATASET_ID?: string;
  // Redis (for distributed rate limiting)
  REDIS_URL?: string;
  REDIS_TOKEN?: string;
}
