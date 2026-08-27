import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { z } from 'zod';
import { createWorkerDbClient } from '@research-agent/db';
import { createStreamToken } from './auth/token.js';
import type { Bindings } from './types.js';

const app = new Hono<{ Bindings: Bindings }>();

// Middleware
app.use('*', logger());
// --- Security: fail-closed CORS (C-4) ---
app.use('*', async (c, next) => {
  const allowedOrigin = c.env.APP_ORIGIN;
  // In production, missing APP_ORIGIN is a misconfiguration -> fail fast (500) instead of wildcard
  if (!allowedOrigin || allowedOrigin === '*') {
    if (c.env.ENVIRONMENT === 'production') {
      return c.json({ error: 'CORS misconfigured: APP_ORIGIN must be set in production' }, 500);
    }
    // dev fallback: restrict to localhost explicitly, never '*'
    const devOrigin = 'http://localhost:3000';
    const corsMiddleware = cors({
      origin: devOrigin,
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
      credentials: true,
    });
    return corsMiddleware(c, next);
  }
  const corsMiddleware = cors({
    origin: allowedOrigin,
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  });
  return corsMiddleware(c, next);
});

// --- Security: Bearer auth enforcement (C-3) ---
// HEALTH_PUBLIC: truly public (no auth at all)
// NOTE: /auth/stream-token is public w.r.t Bearer (browser at APP_ORIGIN calls directly),
//       but still requires JWT verification at Node handshake — see apps/agent/src/index.ts
//       Do NOT confuse this with /health (no auth at all). Keep lists separate.
const HEALTH_PUBLIC = new Set<string>(['/health', '/health/live', '/health/ready', '/']);
const BEARER_PUBLIC = new Set<string>(['/health', '/health/live', '/health/ready', '/', '/auth/stream-token']);
const PUBLIC_PATHS_API = BEARER_PUBLIC; // alias for legacy checks

app.use('*', async (c, next) => {
  const url = new URL(c.req.url);
  if (PUBLIC_PATHS_API.has(url.pathname)) return next();
  if (c.req.method === 'OPTIONS') return next();

  const secret = c.env.WORKER_AUTH_SECRET;
  // If secret not configured or is placeholder, skip enforcement in dev but warn
  const isPlaceholder = !secret || secret.includes('example') || secret.includes('change-in-production') || secret.includes('dev-worker');
  if (isPlaceholder && c.env.ENVIRONMENT !== 'production') {
    return next();
  }
  if (!secret || isPlaceholder) {
    return c.json({ error: 'Server auth not configured' }, 500);
  }
  const auth = c.req.header('authorization');
  if (auth !== `Bearer ${secret}`) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  await next();
});

/**
 * Helper to obtain the database client.
 * In production: Uses Hyperdrive connection pool (c.env.HYPERDRIVE.connectionString).
 * In local dev: Falls back directly to DATABASE_URL.
 */
export function getDb(env: Bindings) {
  const connectionString = env.HYPERDRIVE?.connectionString || env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('No database connection string found (neither HYPERDRIVE nor DATABASE_URL configured)');
  }
  return createWorkerDbClient(connectionString);
}

// ----------------------------------------------------------------------------
// Day 9: Token handshake — POST /auth/stream-token (public w.r.t Bearer, CORS APP_ORIGIN)
// Browser at APP_ORIGIN calls directly (no Bearer secret leak). Workers signs HS256
// with WORKER_AUTH_SECRET. Token lifetime 5m, scope = single query_id/session_id.
// ----------------------------------------------------------------------------
const streamTokenSchema = z.object({
  userId: z.string().min(1, 'userId required').max(100),
  query: z.string().min(1, 'query required').max(2000),
});

// Rate limiter storage: in-memory fallback map (per isolate) + Redis-backed distributed check
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 30;

function getTrustedClientIp(c: any): string {
  const cfIp = c.req.header('cf-connecting-ip');
  if (cfIp && cfIp.trim().length > 0) {
    return cfIp.trim();
  }
  // Do NOT trust client-manipulated X-Forwarded-For headers to prevent rate-limit bypasses
  return 'local-client';
}

function isPlaceholderRedis(url?: string, token?: string): boolean {
  if (!url || !token) return true;
  const u = url.toLowerCase();
  const t = token.toLowerCase();
  return (
    u.includes('example') ||
    u.includes('placeholder') ||
    u.includes('your-database') ||
    u.includes('replace_with_') ||
    u.startsWith('<') ||
    t.includes('example') ||
    t.includes('placeholder') ||
    t.includes('replace_with_') ||
    t.includes('change-in-production') ||
    t.startsWith('<')
  );
}

interface RedisHealthResult {
  status: 'connected' | 'unreachable' | 'unconfigured';
  latencyMs?: number;
  error?: string;
}

async function checkApiRedisHealth(env: Bindings): Promise<RedisHealthResult> {
  const url = env.REDIS_URL;
  const token = env.REDIS_TOKEN;
  if (isPlaceholderRedis(url, token)) {
    return { status: 'unconfigured' };
  }
  const start = Date.now();
  try {
    const pingUrl = `${url!.replace(/\/$/, '')}/ping`;
    const res = await fetch(pingUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(2000),
    });
    if (res.ok) {
      const data = (await res.json()) as any;
      if (data?.result === 'PONG') {
        return { status: 'connected', latencyMs: Date.now() - start };
      }
      return { status: 'unreachable', error: `Unexpected Redis response: ${JSON.stringify(data)}` };
    }
    return { status: 'unreachable', error: `Redis HTTP status ${res.status}` };
  } catch (err: any) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    const msg = isTimeout ? 'Redis PING connection timed out (2000ms)' : String(err?.message || err).slice(0, 200);
    return { status: 'unreachable', error: msg };
  }
}

interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  status: 'redis' | 'memory' | 'error';
  error?: string;
}

async function checkRateLimit(clientIp: string, env: Bindings): Promise<RateLimitResult> {
  const hasRedis = !isPlaceholderRedis(env.REDIS_URL, env.REDIS_TOKEN);

  // 1. Enforce distributed rate limit via Upstash Redis
  if (hasRedis) {
    try {
      const key = `ratelimit:stream-token:${clientIp}`;
      const url = `${env.REDIS_URL!.replace(/\/$/, '')}/pipeline`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.REDIS_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          ['INCR', key],
          ['EXPIRE', key, 60, 'NX'],
        ]),
        signal: AbortSignal.timeout(2000),
      });
      if (res.ok) {
        const [incrRes] = (await res.json()) as any[];
        const count = typeof incrRes?.result === 'number' ? incrRes.result : 1;
        return {
          allowed: count <= MAX_REQUESTS_PER_WINDOW,
          remaining: Math.max(0, MAX_REQUESTS_PER_WINDOW - count),
          status: 'redis',
        };
      } else {
        throw new Error(`Upstash pipeline returned HTTP ${res.status}`);
      }
    } catch (err: any) {
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      const errMsg = isTimeout ? 'Redis rate-limiter timed out (2000ms)' : String(err?.message || err).slice(0, 200);
      console.warn(`⚠️ [RateLimit] Distributed Redis limiter error: ${errMsg}`);
      // Fail closed in production to prevent bypass across Worker isolates
      if (env.ENVIRONMENT === 'production') {
        return {
          allowed: false,
          remaining: 0,
          status: 'error',
          error: `Rate limit service unavailable: ${errMsg}`,
        };
      }
      // In development fallback with warning to isolate-local map
    }
  } else if (env.ENVIRONMENT === 'production') {
    // Production strictly requires distributed rate limiter
    return {
      allowed: false,
      remaining: 0,
      status: 'error',
      error: 'Distributed rate limit service not configured in production',
    };
  }

  // 2. Local in-memory fallback (development mode only)
  const now = Date.now();
  if (rateLimitMap.size > 1000) {
    for (const [k, v] of rateLimitMap.entries()) {
      if (now > v.resetAt) rateLimitMap.delete(k);
    }
  }
  const entry = rateLimitMap.get(clientIp);
  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(clientIp, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, remaining: MAX_REQUESTS_PER_WINDOW - 1, status: 'memory' };
  }
  if (entry.count >= MAX_REQUESTS_PER_WINDOW) {
    return { allowed: false, remaining: 0, status: 'memory' };
  }
  entry.count++;
  return { allowed: true, remaining: MAX_REQUESTS_PER_WINDOW - entry.count, status: 'memory' };
}

app.post('/auth/stream-token', async (c) => {
  const clientIp = getTrustedClientIp(c);
  const rateCheck = await checkRateLimit(clientIp, c.env);
  if (rateCheck.status === 'error') {
    return c.json(
      { error: 'Service Unavailable', details: rateCheck.error || 'Rate limit service unavailable' },
      503
    );
  }
  if (!rateCheck.allowed) {
    return c.json(
      { error: 'Too Many Requests', details: 'Rate limit exceeded: max 30 token requests per minute' },
      429,
      { 'Retry-After': '60' }
    );
  }

  const secret = c.env.WORKER_AUTH_SECRET;
  const isPlaceholderForSigning = !secret || secret.length < 32 || secret.includes('example');
  const isDevPlaceholder = secret?.includes('change-in-production') || secret?.includes('dev-worker');
  if (isPlaceholderForSigning || (isDevPlaceholder && c.env.ENVIRONMENT === 'production')) {
    return c.json({ error: 'Server auth not configured' }, 500);
  }
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }
  const parsed = streamTokenSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid request', details: parsed.error.flatten().fieldErrors }, 400);
  }
  const { userId, query } = parsed.data;
  const query_id = crypto.randomUUID();
  const session_id = crypto.randomUUID();
  try {
    const { token, expiresAt, exp } = await createStreamToken({
      payload: { userId, query_id, session_id, query },
      secret,
      expiresInSec: 5 * 60,
    });
    return c.json({
      token,
      query_id,
      session_id,
      expires_in: 300,
      expiresAt,
      exp,
    });
  } catch (err: any) {
    return c.json({ error: 'Failed to create token', details: String(err?.message || err).slice(0, 200) }, 500);
  }
});

// Liveness probe (process responsive)
app.get('/health/live', (c) => {
  return c.json({ status: 'alive', timestamp: new Date().toISOString() });
});

// Readiness probe (checks critical dependencies including Redis for rate limiting)
app.get('/health/ready', async (c) => {
  const redisHealth = await checkApiRedisHealth(c.env);
  const isProd = c.env.ENVIRONMENT === 'production';
  const isReady = isProd ? redisHealth.status === 'connected' : redisHealth.status !== 'unreachable';
  return c.json(
    {
      ready: isReady,
      ok: isReady,
      environment: c.env.ENVIRONMENT || 'development',
      timestamp: new Date().toISOString(),
      services: {
        redis: redisHealth,
      },
    },
    isReady ? 200 : 503
  );
});

// Health check endpoint (ok reflects readiness)
app.get('/health', async (c) => {
  const redisHealth = await checkApiRedisHealth(c.env);
  const isProd = c.env.ENVIRONMENT === 'production';
  const isReady = isProd ? redisHealth.status === 'connected' : redisHealth.status !== 'unreachable';
  return c.json(
    {
      ok: isReady,
      healthy: isReady,
      timestamp: new Date().toISOString(),
      services: {
        redis: redisHealth,
      },
    },
    isReady ? 200 : 503
  );
});

// Root welcome endpoint
app.get('/', (c) => {
  return c.json({
    service: 'research-intelligence-api',
    status: 'online',
    environment: c.env.ENVIRONMENT || 'development',
  });
});

export default app;
