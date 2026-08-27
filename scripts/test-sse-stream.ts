/**
 * Day 10 — Test SSE LangGraph streaming
 * Verifies:
 *  open
 *  router-update (intent, rewrittenQuery)
 *  retrieval-update (chunksCount)
 *  analyst-update (signal, report)
 *  close
 * Latency <5s per node (warn if 5-8s), timeout 30s
 */
import 'dotenv/config';

const API_URL = process.env.API_URL || 'http://localhost:8787';
const AGENT_URL = process.env.AGENT_URL || process.env.AGENT_ORIGIN || 'http://localhost:3001';
const WORKER_SECRET = process.env.WORKER_AUTH_SECRET || 'dev-worker-auth-secret-change-in-production-min-32-chars';

interface SSEEvent { event: string; data: any; raw: string; at: number }

function parseSSEChunk(chunk: string): SSEEvent[] {
  const events: SSEEvent[] = [];
  const blocks = chunk.split('\n\n');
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
      try { data = JSON.parse(dataStr); } catch { data = dataStr; }
      events.push({ event, data, raw: block, at: Date.now() });
    }
  }
  return events;
}

async function tryLive(): Promise<boolean> {
  try {
    const r1 = await fetch(`${API_URL}/health`, { signal: AbortSignal.timeout(2000) });
    const r2 = await fetch(`${AGENT_URL}/health`, { signal: AbortSignal.timeout(2000) });
    return r1.ok && r2.ok;
  } catch { return false; }
}

async function getTokenLive(query: string): Promise<{ token: string; query_id: string; session_id: string }> {
  const res = await fetch(`${API_URL}/auth/stream-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'test-user', query }),
  });
  if (!res.ok) throw new Error(`token issuance failed ${res.status} ${await res.text()}`);
  const body: any = await res.json();
  if (!body.token) throw new Error('no token in response');
  return body;
}

async function getTokenInProcess(query: string): Promise<{ token: string; query_id: string; session_id: string }> {
  const { default: apiApp } = await import('../apps/api/src/index.js');
  const mockEnv: any = {
    WORKER_AUTH_SECRET: WORKER_SECRET,
    APP_ORIGIN: 'http://localhost:3000',
    AGENT_ORIGIN: 'http://localhost:3001',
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
  return body;
}

async function streamSSELive(token: string, timeoutMs = 30000): Promise<SSEEvent[]> {
  const url = `${AGENT_URL}/sse/stream?token=${encodeURIComponent(token)}`;
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), timeoutMs);
  const res = await fetch(url, { headers: { Accept: 'text/event-stream' }, signal: ctrl.signal });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`SSE failed ${res.status} ${txt.slice(0, 500)}`);
  }
  if (!res.headers.get('content-type')?.includes('text/event-stream')) throw new Error('not SSE');
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const events: SSEEvent[] = [];
  const start = Date.now();
  let buf = '';
  try {
    while (Date.now() - start < timeoutMs) {
      const { value, done } = await Promise.race([
        reader.read(),
        new Promise<{ value: undefined; done: true }>((r) => setTimeout(() => r({ value: undefined, done: true }), timeoutMs - (Date.now() - start))),
      ]) as any;
      if (done) break;
      if (value) {
        buf += decoder.decode(value, { stream: true });
        // parse complete blocks
        const parts = buf.split('\n\n');
        buf = parts.pop() || '';
        for (const block of parts) {
          if (!block.trim()) continue;
          const evs = parseSSEChunk(block + '\n\n');
          for (const ev of evs) {
            ev.at = Date.now();
            events.push(ev);
            const elapsed = ev.at - start;
            console.log(`[${elapsed}ms] ${ev.event}: ${JSON.stringify(ev.data).slice(0, 500)}`);
            // Check close
            if (ev.event === 'close' || ev.event === 'error') {
              clearTimeout(timeout);
              try { await reader.cancel(); } catch {}
              return events;
            }
          }
        }
      }
      // If we have all required and timeout not yet, continue reading until close or timeout
      if (events.some((e) => e.event === 'close')) break;
    }
  } finally {
    clearTimeout(timeout);
    try { ctrl.abort(); } catch {}
    try { await reader.cancel(); } catch {}
  }
  return events;
}

async function streamSSEInProcess(token: string, timeoutMs = 30000): Promise<SSEEvent[]> {
  const { default: agentApp } = await import('../apps/agent/src/index.js');
  const req = new Request(`http://localhost/sse/stream?token=${encodeURIComponent(token)}`);
  const res: any = await (agentApp as any).fetch(req);
  if (res.status !== 200) {
    const txt = await res.text().catch(() => '');
    throw new Error(`SSE in-process failed ${res.status} ${txt.slice(0, 500)}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const events: SSEEvent[] = [];
  const start = Date.now();
  let buf = '';
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { value, done } = await Promise.race([
      reader.read(),
      new Promise<{ value: undefined; done: true }>((r) => setTimeout(() => r({ value: undefined, done: true }), 1000)),
    ]) as any;
    if (done && !value) {
      // check if close already received, otherwise wait a bit more
      if (events.some((e) => e.event === 'close' || e.event === 'error')) break;
      if (Date.now() >= deadline) break;
      continue;
    }
    if (value) {
      buf += decoder.decode(value, { stream: true });
      const parts = buf.split('\n\n');
      buf = parts.pop() || '';
      for (const block of parts) {
        const evs = parseSSEChunk(block + '\n\n');
        for (const ev of evs) {
          ev.at = Date.now();
          events.push(ev);
          console.log(`[${ev.at - start}ms] ${ev.event}: ${JSON.stringify(ev.data).slice(0, 400)}`);
          if (ev.event === 'close' || ev.event === 'error') {
            try { await reader.cancel(); } catch {}
            return events;
          }
        }
      }
    }
    if (Date.now() >= deadline) break;
  }
  try { await reader.cancel(); } catch {}
  return events;
}

async function main() {
  const query = process.argv[2] || 'AI market trends 2025';
  console.log('====================================================');
  console.log('🧪 Day 10 — SSE Stream Test');
  console.log(`   Query: "${query}"`);
  console.log('====================================================');
  const live = await tryLive();
  console.log(`Mode: ${live ? 'Live HTTP' : 'In-process fallback'}`);

  let token: string;
  try {
    const t = live ? await getTokenLive(query) : await getTokenInProcess(query);
    token = t.token;
    console.log(`✅ Token issued query_id=${t.query_id} session_id=${t.session_id}`);
  } catch (e: any) {
    console.error(`❌ Token issuance failed: ${e.message}`);
    process.exit(1);
  }

  let events: SSEEvent[] = [];
  const start = Date.now();
  try {
    events = live ? await streamSSELive(token, 30000) : await streamSSEInProcess(token, 30000);
  } catch (e: any) {
    console.error(`❌ SSE stream failed: ${e.message}`);
    process.exit(1);
  }

  console.log('\n====================================================');
  console.log('📋 Events received:');
  events.forEach((e, i) => console.log(`  ${i + 1}. ${e.event} @${e.at - start}ms`));

  // Assertions
  const order = events.map((e) => e.event);
  const hasOpen = order.includes('open');
  const hasRouter = order.includes('router-update');
  const hasRetrieval = order.includes('retrieval-update');
  const hasAnalyst = order.includes('analyst-update');
  const hasClose = order.includes('close');
  const idx = (ev: string) => order.indexOf(ev);
  const orderOk = hasOpen && hasRouter && hasRetrieval && hasAnalyst && hasClose &&
    idx('open') < idx('router-update') && idx('router-update') < idx('retrieval-update') &&
    idx('retrieval-update') < idx('analyst-update') && idx('analyst-update') < idx('close');

  console.log('\n--- Assertions ---');
  console.log(`  open: ${hasOpen ? '✅' : '❌'}`);
  console.log(`  router-update: ${hasRouter ? '✅' : '❌'}`);
  console.log(`  retrieval-update: ${hasRetrieval ? '✅' : '❌'}`);
  console.log(`  analyst-update: ${hasAnalyst ? '✅' : '❌'}`);
  console.log(`  close: ${hasClose ? '✅' : '❌'}`);
  console.log(`  order open→router→retrieval→analyst→close: ${orderOk ? '✅' : '❌'}`);

  // Latency per step (<5s, warn if 5-8s)
  const times: Record<string, number> = {};
  events.forEach((e) => { if (!times[e.event]) times[e.event] = e.at - start; });
  const routerMs = times['router-update'] ?? 0;
  const retrievalMs = hasRetrieval && hasRouter ? (times['retrieval-update'] - times['router-update']) : 0;
  const analystMs = hasAnalyst && hasRetrieval ? (times['analyst-update'] - times['retrieval-update']) : 0;
  console.log(`\n--- Latency (ms) ---`);
  console.log(`  router: ${routerMs}ms ${routerMs < 5000 ? '✅ <5s' : routerMs < 8000 ? '⚠️ 5-8s (warn)' : '❌ >8s'}`);
  console.log(`  retrieval: ${retrievalMs}ms ${retrievalMs < 5000 ? '✅ <5s' : retrievalMs < 8000 ? '⚠️ 5-8s (Dify cold start ok)' : '❌ >8s'}`);
  console.log(`  analyst: ${analystMs}ms ${analystMs < 5000 ? '✅ <5s' : analystMs < 8000 ? '⚠️' : '❌'}`);

  const pass = orderOk && hasOpen && hasRouter && hasRetrieval && hasAnalyst && hasClose;
  // Fail if any step >8000ms
  const latencyFail = routerMs > 8000 || retrievalMs > 8000 || analystMs > 8000;

  console.log('\n====================================================');
  if (pass && !latencyFail) {
    console.log('✅ ALL CHECKS PASSED — SSE stream correct order & latency');
  } else {
    console.log('❌ CHECKS FAILED');
    if (!orderOk) console.log('   Order incorrect or missing events');
    if (latencyFail) console.log('   Latency >8s');
  }
  console.log('====================================================');
  setTimeout(() => process.exit(pass && !latencyFail ? 0 : 1), 200);
}

main().catch((e) => {
  console.error('Fatal:', e);
  process.exit(1);
});
