import { config } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const envPaths = [
  path.resolve(__dirname, '../../.env'),
  path.resolve(__dirname, '../.env'),
  path.resolve(process.cwd(), '.env'),
];

for (const envPath of envPaths) {
  if (existsSync(envPath)) {
    config({ path: envPath, override: true });
  }
}

import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { logger } from 'hono/logger';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import { env } from './config/env.js';
import { verifyStreamToken } from './auth/verify.js';
import { createResearchAgentGraph } from './agent/graph.js';
import { publishSignalDetected, publishReportGenerated, checkRedisHealth } from './redis/redis-streams-publisher.js';
import { checkNodeDbHealth } from '@research-agent/db';

const app = new Hono();

// --- Security: fail-closed CORS (C-4) ---
// Never fallback to '*'. In production APP_ORIGIN must be explicit.
if (env.NODE_ENV === 'production' && (!env.APP_ORIGIN || env.APP_ORIGIN === '*')) {
  throw new Error('APP_ORIGIN must be set to a specific origin in production (CORS wildcard not allowed)');
}

// Middlewares
app.use('*', logger());
app.use(
  '*',
  cors({
    origin: env.APP_ORIGIN,
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  })
);

// --- Security: Bearer auth enforcement (C-3) ---
// HEALTH_PUBLIC: truly public, no auth at all (bypass Bearer)
// SSE_STREAM is *exempt* from global Bearer check but STILL requires JWT via ?token=
// Do NOT confuse the two lists — /sse/stream needs jwtVerify inside its handler.
const HEALTH_PUBLIC = new Set<string>(['/health', '/health/live', '/health/ready', '/']);
const BEARER_EXEMPT = new Set<string>(['/health', '/health/live', '/health/ready', '/', '/sse/stream']);
const PUBLIC_PATHS = HEALTH_PUBLIC; // keep alias for legacy / readability
app.use('*', async (c, next) => {
  if (BEARER_EXEMPT.has(c.req.path)) return next();
  if (c.req.method === 'OPTIONS') return next(); // preflight already handled by cors

  const auth = c.req.header('authorization');
  const expectedWorker = `Bearer ${env.WORKER_AUTH_SECRET}`;
  const expectedSse = `Bearer ${env.AGENT_SSE_SECRET}`;
  if (auth !== expectedWorker && auth !== expectedSse) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  await next();
});

// ----------------------------------------------------------------------------
// Day 9: SSE stream — GET /sse/stream?token=... (handshake-only JWT verify)
// Token valid at handshake only; stream lifetime independent after accept.
// ----------------------------------------------------------------------------
app.get('/sse/stream', async (c) => {
  const token = c.req.query('token');
  if (!token) {
    return c.json({ error: 'missing token', details: 'query param ?token required' }, 401);
  }
  // Fail-closed if server secret misconfigured
  if (!env.WORKER_AUTH_SECRET || env.WORKER_AUTH_SECRET.length < 32) {
    return c.json({ error: 'Server auth not configured' }, 500);
  }
  let claims: { userId: string; query_id: string; session_id: string; query?: string; exp: number };
  try {
    const v = await verifyStreamToken(token, env.WORKER_AUTH_SECRET);
    claims = v as any;
  } catch (err: any) {
    const code = String(err?.code || '');
    const msg = String(err?.message || 'invalid token').slice(0, 300);
    const isExpired = code === 'ERR_JWT_EXPIRED' || msg.toLowerCase().includes('expired');
    return c.json({ error: isExpired ? 'token expired' : 'invalid token', details: msg }, 401);
  }

  // Handshake success — open SSE. No re-verify thereafter (spec Day 10).
  return streamSSE(c, async (stream) => {
    let closed = false;
    const abortSignal = (c.req.raw as any)?.signal as AbortSignal | undefined;
    const onAbort = () => { closed = true; };
    abortSignal?.addEventListener('abort', onAbort, { once: true });

    const queryText = (claims as any).query || c.req.query('query') || 'AI market trends';
    const userId = claims.userId;
    // open event — Day 10 spec: { status: "started" }
    await stream.writeSSE({
      event: 'open',
      data: JSON.stringify({ status: 'started', userId, query_id: claims.query_id, session_id: claims.session_id, query: queryText }),
    });
    console.log(`[SSE] open query_id=${claims.query_id} user=${userId} query="${queryText}"`);

    const graph = createResearchAgentGraph();
    const input = { userId, query: queryText } as any;
    const tStart = Date.now();
    const stepStart: Record<string, number> = { router: Date.now() };
    let sawRouter = false;
    let sawRetrieval = false;
    let sawAnalyst = false;
    let sawPersist = false;
    let latestEvidence: any[] = [];
    let latestChunksCount = 0;
    try {
      // Day 10: streamMode "updates" — one SSE per node
      const streamIter: any = await (graph as any).stream(input, { streamMode: 'updates' });
      for await (const update of streamIter) {
        if (closed) break;
        const nodeName = Object.keys(update)[0] as string;
        const nodeData: any = update[nodeName];
        const elapsed = Date.now() - tStart;
        const stepElapsed = Date.now() - (stepStart[nodeName] ?? tStart);
        console.log(`[SSE] ${nodeName} done in ${stepElapsed}ms (total ${elapsed}ms)`, JSON.stringify(nodeData).slice(0, 400));
        if (nodeName === 'router') {
          sawRouter = true;
          stepStart['retrieval'] = Date.now();
          await stream.writeSSE({
            event: 'router-update',
            data: JSON.stringify({ step: 'router', intent: nodeData.intent ?? null, rewrittenQuery: nodeData.rewrittenQuery ?? null, elapsedMs: stepElapsed }),
          });
        } else if (nodeName === 'retrieval') {
          sawRetrieval = true;
          stepStart['analyst'] = Date.now();
          latestEvidence = nodeData.evidence ?? [];
          latestChunksCount = nodeData.retrievedChunks?.length ?? 0;
          await stream.writeSSE({
            event: 'retrieval-update',
            data: JSON.stringify({ step: 'retrieval', chunksCount: latestChunksCount, evidenceCount: latestEvidence.length ?? 0, elapsedMs: stepElapsed }),
          });
        } else if (nodeName === 'analyst') {
          sawAnalyst = true;
          stepStart['persist'] = Date.now();
          await stream.writeSSE({
            event: 'analyst-update',
            data: JSON.stringify({
              step: 'analyst',
              signal: nodeData.signal ?? null,
              report: nodeData.report
                ? {
                    id: nodeData.report.id,
                    title: nodeData.report.title,
                    summary: nodeData.report.summary,
                    topics: nodeData.report.topics,
                    generatedAt: nodeData.report.generatedAt,
                  }
                : null,
              elapsedMs: stepElapsed,
            }),
          });
          // Day 11: publish to Redis Streams after analyst-update (fire-and-forget with log, don't block SSE)
          try {
            if (nodeData.signal) {
              const sig = nodeData.signal;
              await publishSignalDetected({
                signalId: sig.id,
                signalType: sig.category || 'unknown',
                title: sig.title,
                summary: sig.summary,
                severity: sig.severity,
                confidence: sig.score ?? 0,
                evidence: JSON.stringify(latestEvidence.slice(0, 3)),
                detectedAt: sig.detectedAt || new Date().toISOString(),
              });
            }
            if (nodeData.report) {
              const rep = nodeData.report;
              const conf = (nodeData.signal?.score as number) ?? (latestEvidence[0]?.confidence as number) ?? 0.5;
              await publishReportGenerated({
                reportId: rep.id,
                title: rep.title,
                summary: rep.summary || '',
                confidence: conf,
                createdAt: rep.generatedAt || new Date().toISOString(),
              });
            }
            console.log(`[SSE] redis publish ok signal=${!!nodeData.signal} report=${!!nodeData.report}`);
          } catch (e: any) {
            console.warn(`[SSE] redis publish failed: ${String(e?.message || e).slice(0, 300)}`);
          }
        } else if (nodeName === 'persist') {
          sawPersist = true;
          const persistEvent = nodeData.events?.find((e: any) => e.node === 'persist');
          const persisted = persistEvent?.data?.persisted ?? false;
          const dbStatus = persistEvent?.data?.dbStatus ?? 'unconfigured';
          const failedArtifacts = persistEvent?.data?.failedArtifacts;
          await stream.writeSSE({
            event: 'persist-update',
            data: JSON.stringify({
              step: 'persist',
              persisted,
              dbStatus,
              failedArtifacts,
              elapsedMs: stepElapsed,
            }),
          });
          console.log(`[SSE] persist done persisted=${persisted} dbStatus=${dbStatus}`);
        }
      }
      if (!closed) {
        await stream.writeSSE({
          event: 'close',
          data: JSON.stringify({ status: 'completed', totalMs: Date.now() - tStart, sawRouter, sawRetrieval, sawAnalyst, sawPersist }),
        });
        console.log(`[SSE] close total=${Date.now() - tStart}ms`);
      }
    } catch (err: any) {
      console.error('[SSE] graph stream error', err);
      if (!closed) {
        await stream.writeSSE({
          event: 'error',
          data: JSON.stringify({ message: String(err?.message || err).slice(0, 500) }),
        });
      }
    } finally {
      abortSignal?.removeEventListener('abort', onAbort);
    }
  });
});

// Liveness probe (process is running)
app.get('/health/live', (c) => {
  return c.json({
    status: 'alive',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

// Readiness probe (critical dependencies are healthy)
app.get('/health/ready', async (c) => {
  const dbHealth = await checkNodeDbHealth(env.DATABASE_URL);
  const redisHealth = await checkRedisHealth();
  const isReady = dbHealth.status !== 'unreachable';
  return c.json(
    {
      ready: isReady,
      ok: isReady,
      timestamp: new Date().toISOString(),
      services: {
        database: dbHealth,
        redis: redisHealth,
      },
    },
    isReady ? 200 : 503
  );
});

// Health check endpoint (ok reflects actual readiness: 200 if ready, 503 if dependency down)
app.get('/health', async (c) => {
  const dbHealth = await checkNodeDbHealth(env.DATABASE_URL);
  const redisHealth = await checkRedisHealth();
  const isReady = dbHealth.status !== 'unreachable';
  return c.json(
    {
      ok: isReady,
      healthy: isReady,
      timestamp: new Date().toISOString(),
      services: {
        database: dbHealth,
        redis: redisHealth,
      },
    },
    isReady ? 200 : 503
  );
});

// Root welcome endpoint
app.get('/', (c) => {
  return c.json({
    service: 'research-intelligence-agent',
    status: 'online',
    runtime: 'node',
    port: env.PORT,
    environment: env.NODE_ENV,
  });
});

// Start the Node server
console.log(`🚀 Agent service starting on http://localhost:${env.PORT}`);

serve({
  fetch: app.fetch,
  port: env.PORT,
});

export default app;
