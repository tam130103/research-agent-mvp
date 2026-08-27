# @research-agent/agent

Node.js Agent runtime, LangGraph.js Multi-Agent Graph, RSS Ingestion Pipeline, and Dify Knowledge Base Integration for **Research Intelligence Agent MVP**.

---

## 🧠 LangGraph.js Multi-Agent Architecture (Day 6 & 7)

The agent workflow is structured as a typed cyclic/acyclic state graph with **Router**, **Retrieval+Research**, and **Analyst** nodes:

```
                   [START]
                      │
                      ▼
                  [Router]
                      │ (addConditionalEdges)
          ┌───────────┴───────────┐
          │ (trend / general)     │ (unknown)
          ▼                       ▼
    [Retrieval]               [Analyst]
          │ (Dify API)            │
          ▼                       ▼
      [Analyst]                 [END]
          │
          ▼
        [END]
```

### 1. Agent Nodes
- **Router Node (`src/agent/nodes/router.ts`)**:
  - Classifies user intent into `trend_analysis`, `general_research`, or `unknown`.
  - Performs query rewriting and expansion for higher retrieval recall.
  - Emits `router.completed` event.
- **Retrieval+Research Node (`src/agent/nodes/retrieval.ts`)**:
  - Executes live semantic search against Dify Knowledge Base (`POST /datasets/{dataset_id}/retrieve`).
  - Parses segments into structured `RetrievedChunk[]` and extracts `EvidenceItem[]`.
  - Emits `retrieval.completed` event.
- **Analyst Node (`src/agent/nodes/analyst.ts`)**:
  - Detects market/technology `signal` and triggers `alert` when intent is `trend_analysis`.
  - Synthesizes comprehensive research `report` with key findings and strategic recommendations.
  - Emits `signal.detected` and `report.generated` events.

---

## Day 9 — Token Handshake (POST /auth/stream-token → GET /sse/stream?token=...)

Node verify token **chỉ lúc handshake** (handshake-only), sau đó giữ connection dù token hết hạn.

### Request (browser tại APP_ORIGIN)
```http
GET /sse/stream?token=eyJhbGciOiJIUzI1NiIs...
Accept: text/event-stream
```
- `token`: HS256 JWT từ `POST /auth/stream-token` (Workers ký bằng `WORKER_AUTH_SECRET`, payload `{userId, query_id, session_id, query, iat, exp}` — Day 10 thêm `query`).
- Route **exempt** khỏi global `Bearer` check (`BEARER_EXEMPT` includes `/sse/stream`) nhưng **vẫn bắt buộc** `jwtVerify` bên trong handler — đừng nhầm với `HEALTH_PUBLIC` (`/health`, `/`) là thực sự public.

### Verify logic (`src/auth/verify.ts` + `src/index.ts:60-95`)
```ts
const { payload } = await jwtVerify(token, new TextEncoder().encode(env.WORKER_AUTH_SECRET), { algorithms:['HS256'] });
// check payload.userId, query_id, session_id, exp (jose tự check exp)
// thiếu claim → 401
```
- `401` nếu missing/invalid signature, `401 token expired` nếu `exp` hết hạn (jose `ERR_JWT_EXPIRED`).
- Chỉ verify **một lần** trước `streamSSE`; stream lifetime độc lập với token lifetime.

### Token lifetime
- 5 phút (`exp = now + 5*60`). Sau handshake, connection giữ nguyên dù token hết hạn. Day 9 test bonus: token 2-3s → open vẫn 200.

### Test Day 9
```bash
npx tsx scripts/test-auth-handshake.ts  # 5 cases: valid/invalid/expired + handshake-only
```

---

## Day 10 — LangGraph SSE Streaming (router → retrieval → analyst)

`GET /sse/stream?token=` sau khi verify sẽ **stream realtime** từng bước LangGraph qua SSE với `streamMode: "updates"`.

### Flow
```
open (started) → router-update → retrieval-update → analyst-update → close (completed)
```
- `graph = createResearchAgentGraph()` (`apps/agent/src/agent/graph.ts:40`), `input = { userId, query: claims.query }` (query lấy từ JWT `payload.query`, fallback `c.req.query('query')`).
- `for await (const update of graph.stream(input, {streamMode:"updates"}))` — mỗi `update` là `{ router: {...} }` hoặc `{ retrieval: {...} }` etc., map thành SSE event, `console.log` latency mỗi bước.
- `persist` node sau `analyst` là silent (chỉ log, không emit SSE).
- Abort: `abortSignal` từ `c.req.raw.signal`, `break` ngay khi `closed`, không gửi thêm event. Không re-verify token giữa chừng.

### Events & format
```
event: open
data: {"status":"started","userId":"...","query_id":"...","session_id":"...","query":"..."}

event: router-update
data: {"step":"router","intent":"trend_analysis","rewrittenQuery":"...","elapsedMs":35}

event: retrieval-update
data: {"step":"retrieval","chunksCount":5,"evidenceCount":3,"elapsedMs":808}

event: analyst-update
data: {"step":"analyst","signal":{...},"report":{"title":"...","topics":[...]},"elapsedMs":4}

event: close
data: {"status":"completed","totalMs":894,"sawRouter":true,"sawRetrieval":true,"sawAnalyst":true}

event: error
data: {"message":"..."}
```
Headers: `Content-Type: text/event-stream` (via `hono/streaming` `streamSSE`).

### CORS & streamMode
- `origin: env.APP_ORIGIN` (fail-closed).
- `streamMode: "updates"` — per-node, không dùng `values` (quá verbose). Log `console.log(`[SSE] ${node} done in ${ms}`)` để debug latency.

### Test Day 10
```bash
npx tsx scripts/test-sse-stream.ts          # default query "AI market trends 2025"
npx tsx scripts/test-sse-stream.ts "quantum AI"  # custom query
curl -N "http://localhost:3001/sse/stream?token=$TOKEN"  # xem realtime
```
- Lấy token trước: `POST /auth/stream-token` (live) hoặc `apiApp.fetch` fallback.
- Assert thứ tự `open→router→retrieval→analyst→close`, timeout 30s, latency <5s (warn nếu 5-8s do Dify cold start).

---

## Day 11 — Redis Streams (signals / reports)

Sau `analyst-update`, publish `signal.detected` và `report.generated` vào Redis Streams để alert worker tiêu thụ.

### Publisher — `src/redis/redis-streams-publisher.ts`
- Dùng `@upstash/redis` (REST, serverless-friendly). Nếu `REDIS_URL`/`REDIS_TOKEN` là placeholder (`example-*`) → **mock mode**: log `[MOCK][SIGNAL]`/`[MOCK][REPORT]` và return `mock-<ts>` (không throw, SSE vẫn gửi).
- Live: `xadd signals/reports * {fields}` + `xtrim MAXLEN ~1000` (best-effort) để tránh stream quá dài.
- Gọi sau `analyst-update` trong `apps/agent/src/index.ts:121-145` (fire-and-forget với `try/catch` log `[SSE] redis publish ok`):
```ts
if (signal) await publishSignalDetected({ signalId: signal.id, signalType: signal.category, title, summary, severity, confidence: signal.score, evidence: JSON.stringify(evidence.slice(0,3)), detectedAt });
if (report) await publishReportGenerated({ reportId: report.id, title, summary, confidence, createdAt });
```

### Streams schema
- **Stream `signals`**: `xadd signals * signalId, signalType, title, summary, severity, confidence, evidence, detectedAt` (evidence là JSON stringified `EvidenceItem[]` 0-3 items).
- **Stream `reports`**: `xadd reports * reportId, title, summary, confidence, createdAt`.
- `MAXLEN ~1000` (approx trim).

### Consumer — `scripts/redis-consumer.ts`
```bash
npx tsx scripts/redis-consumer.ts
```
- `xread BLOCK 5000` trên `signals` + `reports` (Upstash REST, loop với `count 10`). Nếu placeholder → mock mode: log và thoát sau 2s.
- Log khi có event:
```
[2026-08-27T06:59:00.450Z] [SIGNAL] id=... title="Tín hiệu..." severity=high confidence=0.746
[REPORT] id=... title="Báo cáo..." confidence=0.746
```
- Graceful shutdown: `SIGINT`/`SIGTERM` → `shuttingDown=true` và exit 500ms.

### Test Day 11
```bash
npx tsx scripts/test-redis-streams.ts           # mock + live (tách riêng)
npx tsx scripts/test-redis-streams.ts "AI investment trends 2025"
```
- Lấy token `POST /auth/stream-token`, stream SSE, đợi `analyst-update`.
- **Mock mode** (placeholder): assert `analyst-update` nhận được → publisher mock đã chạy.
- **Live mode** (Upstash real): `XLEN signals/reports` trước/sau, `XRANGE` sample, consumer log `[SIGNAL]`/`[REPORT]`.
- Kết quả tách riêng (không gộp):
```
mock mode: PASS (analyst-update received, mock publish would have run)
live mode: pending — need Upstash credentials (set REDIS_URL/REDIS_TOKEN)
```
- Verify live bắt buộc: `npx tsx scripts/redis-consumer.ts` (terminal 1) + `npx tsx scripts/test-sse-stream.ts` (terminal 2) → consumer in `[SIGNAL]`/`[REPORT]`; `redis-cli` hoặc `xlen/xrange` trong script.

### Env
```env
REDIS_URL="https://...upstash.io"
REDIS_TOKEN="..."
```
Placeholder `https://example-upstash-redis.upstash.io` → mock mode, không fail build.

---

## 🔑 Environment Configuration

Add the following variables to `.env`:
```env
# Dify Knowledge Base API Configuration
DIFY_BASE_URL="https://api.dify.ai/v1"
DIFY_API_KEY="dataset-your-dify-knowledge-api-key"
DIFY_DATASET_ID="your-dify-dataset-uuid"
```

---

## 🛠️ CLI Commands

### 1. Run LangGraph Multi-Agent Execution
Run the full 3-node LangGraph workflow with real Dify Knowledge Base retrieval across 3 scenarios:
```bash
pnpm test:graph
```

Or run with a custom research query:
```bash
pnpm test:graph "Phân tích xu hướng đầu tư AI Agents và Voice AI trong năm 2025-2026"
```

### 2. Ingest RSS Feeds to Dify Knowledge Base
```bash
pnpm ingest:dify
```

### 3. Test Standalone Dify Retrieval
```bash
pnpm test:retrieve "multi-agent architectures and LangGraph"
```

### 4. Check TypeScript Types (Monorepo)
```bash
pnpm check-types
```
