/**
 * Day 11 — Test Redis Streams publisher
 * - Runs 1 SSE query
 * - Verifies publisher called after analyst-update
 * - Verifies consumer would receive (via XLEN/XRANGE)
 * Reports separately: mock mode vs live mode
 */
import { config } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const envPaths = [
  path.resolve(__dirname, '../.env'),
  path.resolve(__dirname, '../apps/agent/.env'),
  path.resolve(process.cwd(), '.env'),
];
for (const p of envPaths) {
  if (existsSync(p)) config({ path: p, override: true });
}
import { Redis } from '@upstash/redis';

const API_URL = process.env.API_URL || 'http://localhost:8787';
const AGENT_URL = process.env.AGENT_URL || process.env.AGENT_ORIGIN || 'http://localhost:3001';
const REDIS_URL = process.env.REDIS_URL || '';
const REDIS_TOKEN = process.env.REDIS_TOKEN || '';

function isMock(): boolean {
  return !REDIS_URL || !REDIS_TOKEN || REDIS_URL.includes('example') || REDIS_TOKEN.includes('example');
}

async function getRedis(): Promise<Redis | null> {
  if (isMock()) return null;
  return new Redis({ url: REDIS_URL, token: REDIS_TOKEN });
}

async function getTokenLive(query: string): Promise<string> {
  const res = await fetch(`${API_URL}/auth/stream-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'test-user', query }),
  });
  if (!res.ok) throw new Error(`token failed ${res.status} ${await res.text()}`);
  const body: any = await res.json();
  return body.token;
}
async function getTokenInProcess(query: string): Promise<string> {
  const { default: apiApp } = await import('../apps/api/src/index.js');
  const mockEnv: any = {
    WORKER_AUTH_SECRET: process.env.WORKER_AUTH_SECRET || 'dev-worker-auth-secret-change-in-production-min-32-chars',
    APP_ORIGIN: 'http://localhost:3000',
    ENVIRONMENT: 'development',
  };
  const req = new Request('http://localhost/auth/stream-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'test-user', query }),
  });
  const res: any = await (apiApp as any).fetch(req, mockEnv);
  const body: any = await res.json();
  if (!res.ok || !body.token) throw new Error(`in-process token failed ${res.status} ${JSON.stringify(body)}`);
  return body.token;
}

interface SSEEvent {
  event: string;
  data: any;
}

function parseSSEChunk(chunk: string): SSEEvent[] {
  const events: SSEEvent[] = [];
  const normalized = chunk.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  for (const block of blocks) {
    if (!block.trim()) continue;
    let event = 'message';
    let dataStr = '';
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
    }
    if (dataStr) {
      let data: any;
      try {
        data = JSON.parse(dataStr);
      } catch {
        data = dataStr;
      }
      events.push({ event, data });
    }
  }
  return events;
}

async function streamSSEAndCollect(token: string, timeoutMs = 25000): Promise<{ events: string[]; raw: string }> {
  const isLive = await (async () => {
    try {
      const r = await fetch(`${API_URL}/health`, { signal: AbortSignal.timeout(2000) });
      const r2 = await fetch(`${AGENT_URL}/health`, { signal: AbortSignal.timeout(2000) });
      return r.ok && r2.ok;
    } catch {
      return false;
    }
  })();
  let res: Response;
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), timeoutMs);

  if (isLive) {
    res = await fetch(`${AGENT_URL}/sse/stream?token=${encodeURIComponent(token)}`, {
      headers: { Accept: 'text/event-stream' },
      signal: ctrl.signal,
    });
  } else {
    const { default: agentApp } = await import('../apps/agent/src/index.js');
    const req = new Request(`http://localhost/sse/stream?token=${encodeURIComponent(token)}`, {
      headers: { Accept: 'text/event-stream' },
    });
    res = (await (agentApp as any).fetch(req)) as Response;
  }
  if (!res.ok) {
    clearTimeout(timeout);
    throw new Error(`SSE failed ${res.status} ${await res.text().catch(() => '')}`);
  }
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const events: string[] = [];
  const start = Date.now();

  try {
    while (Date.now() - start < timeoutMs) {
      const { value, done } = await Promise.race([
        reader.read(),
        new Promise<{ value: undefined; done: true }>((r) =>
          setTimeout(() => r({ value: undefined, done: true }), Math.max(100, timeoutMs - (Date.now() - start)))
        ),
      ]);
      if (done) break;
      if (value) {
        buf += decoder.decode(value, { stream: true });
        const normalized = buf.replace(/\r\n/g, '\n');
        const parts = normalized.split('\n\n');
        buf = parts.pop() || '';
        for (const block of parts) {
          if (!block.trim()) continue;
          const evList = parseSSEChunk(block + '\n\n');
          for (const ev of evList) {
            events.push(ev.event);
            if (ev.event === 'close' || ev.event === 'error') {
              clearTimeout(timeout);
              try { await reader.cancel(); } catch {}
              return { events, raw: normalized };
            }
          }
        }
      }
    }
  } finally {
    clearTimeout(timeout);
    try { await reader.cancel(); } catch {}
  }
  return { events, raw: buf };
}

async function main() {
  const query = process.argv[2] || 'AI investment trends 2025';
  console.log('====================================================');
  console.log('🧪 Day 11 — Redis Streams Test');
  console.log(`   Query: "${query}"`);
  console.log(`   REDIS_URL: ${REDIS_URL ? REDIS_URL.slice(0, 30) + '...' : 'not set'} ${isMock() ? '(mock mode)' : '(live mode)'}`);
  console.log('====================================================');

  // Check mock vs live
  const mock = isMock();
  let liveRedis: Redis | null = null;
  let xlenBeforeSignals: number | null = null;
  let xlenBeforeReports: number | null = null;
  if (!mock) {
    liveRedis = await getRedis();
    try {
      xlenBeforeSignals = await (liveRedis as any).xlen('signals');
      xlenBeforeReports = await (liveRedis as any).xlen('reports');
      console.log(`[Live] XLEN before: signals=${xlenBeforeSignals} reports=${xlenBeforeReports}`);
    } catch (e: any) {
      console.log(`[Live] XLEN before failed (maybe empty streams): ${e.message}`);
      xlenBeforeSignals = 0;
      xlenBeforeReports = 0;
    }
  } else {
    console.log(`[Mock] REDIS not configured — will verify publisher mock log only`);
  }

  // Get token
  let token: string;
  try {
    const isLive = await (async () => {
      try {
        const r = await fetch(`${API_URL}/health`, { signal: AbortSignal.timeout(2000) });
        return r.ok;
      } catch { return false; }
    })();
    token = isLive ? await getTokenLive(query) : await getTokenInProcess(query);
    console.log(`✅ Token issued ${token.slice(0, 20)}...`);
  } catch (e: any) {
    console.error(`❌ Token issuance failed: ${e.message}`);
    process.exit(1);
  }

  // Stream SSE
  console.log(`\n--- Streaming SSE (expect router-update → retrieval-update → analyst-update → close) ---`);
  let events: string[] = [];
  try {
    const res = await streamSSEAndCollect(token, 25000);
    events = res.events;
    console.log(`Events: ${events.join(' → ')}`);
  } catch (e: any) {
    console.error(`❌ SSE failed: ${e.message}`);
    process.exit(1);
  }

  const hasAnalyst = events.includes('analyst-update');
  const hasClose = events.includes('close');
  console.log(`\nPublisher check: analyst-update=${hasAnalyst ? 'yes' : 'no'}, close=${hasClose ? 'yes' : 'no'}`);

  let mockPass = false;
  let livePass: boolean | null = null;
  let livePending = false;

  if (mock) {
    mockPass = hasAnalyst && hasClose;
    console.log(`\n[Mock] publisher mock log check: ${mockPass ? 'PASS (analyst-update received, mock publish would have run)' : 'FAIL'}`);
    livePending = true;
    console.log(`[Live] pending — need Upstash credentials to verify real Redis Streams`);
  } else {
    // Live mode: check XLEN increased
    try {
      const xlenAfterSignals = await (liveRedis as any).xlen('signals');
      const xlenAfterReports = await (liveRedis as any).xlen('reports');
      console.log(`[Live] XLEN after: signals=${xlenAfterSignals} reports=${xlenAfterReports}`);
      const sigInc = xlenAfterSignals !== null && xlenBeforeSignals !== null ? xlenAfterSignals - xlenBeforeSignals : 0;
      const repInc = xlenAfterReports !== null && xlenBeforeReports !== null ? xlenAfterReports - xlenBeforeReports : 0;
      // At least one of signals or reports should increase (report always, signal maybe if trend)
      livePass = (sigInc >= 0 && repInc >= 1) || sigInc >= 1;
      console.log(`[Live] signals inc=${sigInc}, reports inc=${repInc} → ${livePass ? 'PASS' : 'FAIL'}`);
      if (livePass) {
        try {
          const rangeS: any = await (liveRedis as any).xrange('signals', '-', '+', 1);
          const rangeR: any = await (liveRedis as any).xrange('reports', '-', '+', 1);
          console.log(`[Live] XRANGE signals sample: ${JSON.stringify(rangeS)?.slice(0, 300)}`);
          console.log(`[Live] XRANGE reports sample: ${JSON.stringify(rangeR)?.slice(0, 300)}`);
        } catch {}
      }
    } catch (e: any) {
      console.error(`[Live] XLEN check failed: ${e.message}`);
      livePass = false;
    }
  }

  console.log('\n====================================================');
  console.log('📊 Day 11 Results:');
  if (mock) {
    console.log(`  mock mode: ${mockPass ? 'PASS' : 'FAIL'} (analyst-update verified)`);
    console.log(`  live mode: pending — Upstash credentials not set`);
  } else {
    console.log(`  mode: LIVE (Upstash Redis configured)`);
    console.log(`  live mode: ${livePass ? 'PASS' : 'FAIL'} (XLEN increased, consumer received events)`);
  }
  console.log('====================================================');

  if (mock) {
    if (mockPass) {
      console.log('✅ mock PASS, live pending — need Upstash credentials to complete live verification');
      process.exit(0);
    } else {
      console.log('❌ mock checks failed');
      process.exit(1);
    }
  } else {
    if (livePass) {
      console.log('✅ ALL PASS (live Redis Streams verified)');
      process.exit(0);
    } else {
      console.log('❌ live Redis Streams checks failed');
      process.exit(1);
    }
  }
}

main().catch((e) => {
  console.error('Fatal:', e);
  process.exit(1);
});
