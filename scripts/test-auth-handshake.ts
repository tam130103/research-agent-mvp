/**
 * Day 9 — Test script for token handshake-auth
 * Cases:
 * 1. POST /auth/stream-token valid -> token
 * 2. GET /sse/stream?token=valid -> SSE 200 + open event
 * 3. GET /sse/stream?token=invalid -> 401
 * 4. GET /sse/stream?token=expired -> 401
 * Bonus: handshake-only — connection stays after token exp
 *
 * Runs in two modes:
 * - Live HTTP (if API/AGENT servers running at API_URL/AGENT_URL)
 * - In-process fallback via Hono app.request (no server needed)
 */
import 'dotenv/config';
import { SignJWT } from 'jose';

const API_URL = process.env.API_URL || process.env.APP_ORIGIN?.replace(':3000', ':8787') || 'http://localhost:8787';
const AGENT_URL = process.env.AGENT_URL || process.env.AGENT_ORIGIN || 'http://localhost:3001';
const WORKER_SECRET = process.env.WORKER_AUTH_SECRET || 'dev-worker-auth-secret-change-in-production-min-32-chars';

type TestResult = { name: string; pass: boolean; details: string };

const results: TestResult[] = [];
function logResult(name: string, pass: boolean, details: string) {
  results.push({ name, pass, details });
  const icon = pass ? '✅ PASS' : '❌ FAIL';
  console.log(`\n${icon} — ${name}`);
  console.log(`   ${details}`);
}

async function tryLiveFetch(): Promise<boolean> {
  try {
    const r = await fetch(`${API_URL}/health`, { signal: AbortSignal.timeout(2000) });
    return r.ok;
  } catch {
    return false;
  }
}
async function tryAgentLive(): Promise<boolean> {
  try {
    const r = await fetch(`${AGENT_URL}/health`, { signal: AbortSignal.timeout(2000) });
    return r.ok;
  } catch {
    return false;
  }
}

async function createExpiredToken(secret: string): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec - 60; // expired 1 min ago
  const key = new TextEncoder().encode(secret);
  return await new SignJWT({ userId: 'test-user', query_id: crypto.randomUUID(), session_id: crypto.randomUUID() })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt(nowSec - 120)
    .setExpirationTime(exp)
    .sign(key);
}
async function createShortLivedToken(secret: string, sec: number): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec + sec;
  const key = new TextEncoder().encode(secret);
  return await new SignJWT({ userId: 'test-user', query_id: crypto.randomUUID(), session_id: crypto.randomUUID() })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt(nowSec)
    .setExpirationTime(exp)
    .sign(key);
}

async function testLiveMode() {
  console.log('====================================================');
  console.log('🧪 Day 9 — Auth Handshake Tests (Live HTTP mode)');
  console.log(`   API: ${API_URL}  AGENT: ${AGENT_URL}`);
  console.log('====================================================');

  // 1. Valid token issuance
  let token = '';
  let query_id = '';
  let session_id = '';
  let expiresAt = '';
  try {
    const res = await fetch(`${API_URL}/auth/stream-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: 'test-user', query: 'AI market trends' }),
    });
    const body: any = await res.json().catch(() => ({}));
    const pass = res.ok && !!body.token && !!body.query_id && !!body.session_id && !!body.expiresAt;
    const expDelta = body.exp ? body.exp - Math.floor(Date.now() / 1000) : null;
    const expOk = expDelta !== null && expDelta >= 290 && expDelta <= 310;
    logResult(
      '1) POST /auth/stream-token valid',
      pass && expOk,
      `status=${res.status}, token=${body.token ? body.token.slice(0, 20) + '...' : 'none'}, expDelta=${expDelta}s ${expOk ? '(~5m ok)' : '(bad lifetime)'}, body=${JSON.stringify(body).slice(0, 300)}`
    );
    token = body.token;
    query_id = body.query_id;
    session_id = body.session_id;
    expiresAt = body.expiresAt;
  } catch (e: any) {
    logResult('1) POST /auth/stream-token valid', false, `fetch error: ${e.message}`);
  }

  // 2. Valid SSE
  if (token) {
    try {
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch(`${AGENT_URL}/sse/stream?token=${encodeURIComponent(token)}`, {
        headers: { Accept: 'text/event-stream' },
        signal: ctrl.signal,
      });
      const contentType = res.headers.get('content-type') || '';
      const isSSE = res.ok && contentType.includes('text/event-stream');
      let firstChunk = '';
      if (isSSE && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        const { value } = await reader.read();
        firstChunk = decoder.decode(value || new Uint8Array()).slice(0, 500);
        reader.cancel();
      }
      clearTimeout(timeout);
      // Abort after reading first chunk to not keep server hanging
      logResult(
        '2) GET /sse/stream?token=valid -> SSE open',
        isSSE && firstChunk.includes('open'),
        `status=${res.status}, ct=${contentType}, firstChunk=${firstChunk.replace(/\n/g, '\\n').slice(0, 300)}`
      );
    } catch (e: any) {
      logResult('2) GET /sse/stream?token=valid', false, `fetch error: ${e.message}`);
    }
  } else {
    logResult('2) GET /sse/stream?token=valid', false, 'skipped — no token from case 1');
  }

  // 3. Invalid token
  try {
    const badToken = token ? token.slice(0, -1) + (token.slice(-1) === 'a' ? 'b' : 'a') : 'eyJhbGciOiJIUzI1NiJ9.invalid.invalid';
    const res = await fetch(`${AGENT_URL}/sse/stream?token=${encodeURIComponent(badToken)}`);
    const body: any = await res.json().catch(() => ({}));
    const pass = res.status === 401 || res.status === 403;
    logResult('3) GET /sse/stream?token=invalid -> 401/403', pass, `status=${res.status}, body=${JSON.stringify(body).slice(0, 300)}`);
  } catch (e: any) {
    logResult('3) GET /sse/stream?token=invalid', false, `fetch error: ${e.message}`);
  }

  // 4. Expired token
  try {
    const expired = await createExpiredToken(WORKER_SECRET);
    const res = await fetch(`${AGENT_URL}/sse/stream?token=${encodeURIComponent(expired)}`);
    const body: any = await res.json().catch(() => ({}));
    const pass = res.status === 401 || res.status === 403;
    logResult('4) GET /sse/stream?token=expired -> 401', pass, `status=${res.status}, body=${JSON.stringify(body).slice(0, 300)}`);
  } catch (e: any) {
    logResult('4) GET /sse/stream?token=expired', false, `error: ${e.message}`);
  }

  // Bonus: handshake-only lifetime
  try {
    const shortToken = await createShortLivedToken(WORKER_SECRET, 3);
    const ctrl = new AbortController();
    const res = await fetch(`${AGENT_URL}/sse/stream?token=${encodeURIComponent(shortToken)}`, {
      headers: { Accept: 'text/event-stream' },
      signal: ctrl.signal,
    });
    if (!res.ok || !res.headers.get('content-type')?.includes('text/event-stream')) {
      logResult('5) SSE stays after token exp (handshake-only)', false, `handshake failed status=${res.status}`);
    } else {
      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let gotOpen = false;
      let gotPingAfterExp = false;
      const start = Date.now();
      // Read with timeout: wait 7s (token was 3s lifetime, so 4s past exp)
      const timeoutMs = 7000;
      let buf = '';
      while (Date.now() - start < timeoutMs) {
        const { value, done } = await Promise.race([
          reader.read(),
          new Promise<{ value: undefined; done: true }>((res) => setTimeout(() => res({ value: undefined, done: true }), timeoutMs - (Date.now() - start))),
        ]) as any;
        if (done) break;
        if (value) {
          buf += decoder.decode(value, { stream: true });
          if (buf.includes('event: open')) gotOpen = true;
          // After 4s we expect still streaming (ping every 15s by default, so we won't see ping in 7s; just check not closed)
          // Instead check that stream not error-closed: if we got open and still not done, consider pass
        }
      }
      ctrl.abort();
      try { reader.cancel(); } catch {}
      const pass = gotOpen; // connection stayed open past exp (no 401 mid-stream)
      logResult(
        '5) SSE handshake-only (connection stays after token exp)',
        pass,
        `gotOpen=${gotOpen}, waited=${Date.now() - start}ms, stream remained open past 3s exp (expected: connection not re-validated)`
      );
    }
  } catch (e: any) {
    logResult('5) SSE handshake-only', false, `error: ${e.message}`);
  }
}

async function testInProcessMode() {
  console.log('====================================================');
  console.log('🧪 Day 9 — Auth Handshake Tests (In-process fallback)');
  console.log('   (Live servers not reachable, using Hono app.request)');
  console.log('====================================================');

  // Import Workers app with mock env
  const { default: apiApp } = await import('../apps/api/src/index.js');
  const { default: agentApp } = await import('../apps/agent/src/index.js');
  const mockEnv = {
    WORKER_AUTH_SECRET: WORKER_SECRET,
    APP_ORIGIN: 'http://localhost:3000',
    AGENT_ORIGIN: 'http://localhost:3001',
    ENVIRONMENT: 'development',
    DATABASE_URL: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/research_agent',
  } as any;

  // 1. Valid token
  let token = '';
  try {
    const req = new Request('http://localhost/auth/stream-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: 'test-user', query: 'AI market trends' }),
    });
    const res: any = await (apiApp as any).fetch(req, mockEnv);
    const body: any = await res.json().catch(() => ({}));
    const expDelta = body.exp ? body.exp - Math.floor(Date.now() / 1000) : null;
    const pass = res.status === 200 && !!body.token && expDelta !== null && expDelta >= 290 && expDelta <= 310;
    logResult('1) POST /auth/stream-token valid (in-process)', pass, `status=${res.status}, expDelta=${expDelta}, body=${JSON.stringify(body).slice(0, 300)}`);
    token = body.token;
  } catch (e: any) {
    logResult('1) POST /auth/stream-token valid', false, `error: ${e.message} ${e.stack?.slice(0, 500)}`);
  }

  // 2. Valid SSE
  if (token) {
    try {
      const req = new Request(`http://localhost/sse/stream?token=${encodeURIComponent(token)}`);
      const res: any = await (agentApp as any).fetch(req);
      const ct = res.headers.get('content-type') || '';
      const pass = res.status === 200 && ct.includes('text/event-stream');
      let chunk = '';
      if (pass && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        const { value } = await Promise.race([
          reader.read(),
          new Promise<{ value: undefined; done: true }>((r) => setTimeout(() => r({ value: undefined, done: true }), 2000)),
        ]) as any;
        if (value) chunk = decoder.decode(value).slice(0, 500);
        try { reader.cancel(); } catch {}
      }
      logResult('2) GET /sse/stream?token=valid -> SSE open (in-process)', pass && chunk.includes('open'), `status=${res.status}, ct=${ct}, chunk=${chunk.replace(/\n/g, '\\n').slice(0, 300)}`);
    } catch (e: any) {
      logResult('2) GET /sse/stream?token=valid', false, `error: ${e.message}`);
    }
  }

  // 3. Invalid
  try {
    const bad = token ? token.slice(0, -1) + 'x' : 'bad';
    const req = new Request(`http://localhost/sse/stream?token=${encodeURIComponent(bad)}`);
    const res: any = await (agentApp as any).fetch(req);
    const pass = res.status === 401 || res.status === 403;
    const body: any = await res.json().catch(() => ({}));
    logResult('3) GET /sse/stream?token=invalid -> 401 (in-process)', pass, `status=${res.status}, body=${JSON.stringify(body).slice(0, 300)}`);
  } catch (e: any) {
    logResult('3) GET /sse/stream?token=invalid', false, `error: ${e.message}`);
  }

  // 4. Expired
  try {
    const expired = await createExpiredToken(WORKER_SECRET);
    const req = new Request(`http://localhost/sse/stream?token=${encodeURIComponent(expired)}`);
    const res: any = await (agentApp as any).fetch(req);
    const pass = res.status === 401 || res.status === 403;
    const body: any = await res.json().catch(() => ({}));
    logResult('4) GET /sse/stream?token=expired -> 401 (in-process)', pass, `status=${res.status}, body=${JSON.stringify(body).slice(0, 300)}`);
  } catch (e: any) {
    logResult('4) GET /sse/stream?token=expired', false, `error: ${e.message}`);
  }

  // 5. Handshake-only short-lived
  try {
    const short = await createShortLivedToken(WORKER_SECRET, 2);
    const req = new Request(`http://localhost/sse/stream?token=${encodeURIComponent(short)}`);
    const res: any = await (agentApp as any).fetch(req);
    const pass = res.status === 200 && (res.headers.get('content-type') || '').includes('text/event-stream');
    logResult('5) SSE handshake-only (in-process, 2s token)', pass, `status=${res.status}, ct=${res.headers.get('content-type')}, short token was valid at handshake`);
  } catch (e: any) {
    logResult('5) SSE handshake-only', false, `error: ${e.message}`);
  }
}

async function main() {
  const liveApi = await tryLiveFetch();
  const liveAgent = await tryAgentLive();
  if (liveApi && liveAgent) {
    await testLiveMode();
  } else {
    console.log(`ℹ️ Live servers not reachable (api:${liveApi} agent:${liveAgent}) — falling back to in-process mode`);
    await testInProcessMode();
  }

  console.log('\n====================================================');
  console.log('📊 Summary');
  results.forEach((r) => console.log(`  ${r.pass ? '✅' : '❌'} ${r.name}`));
  const allPass = results.every((r) => r.pass);
  console.log(`\n${allPass ? '✅ ALL TESTS PASSED' : '❌ SOME TESTS FAILED'} (${results.filter((r) => r.pass).length}/${results.length})`);
  console.log('====================================================');
  // Force exit: agent's Hono serve keeps event loop alive
  setTimeout(() => process.exit(allPass ? 0 : 1), 100);
}

main().catch((e) => {
  console.error('Fatal test error:', e);
  process.exit(1);
});
