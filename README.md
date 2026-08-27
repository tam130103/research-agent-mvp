# Research Intelligence Agent MVP

A high-performance, multi-agent AI system designed for continuous technology and market intelligence research. Built with a modern TypeScript monorepo, Cloudflare Workers API, Node.js LangGraph Agent runtime, and **Dify Knowledge Base API** for automated document ingestion and semantic vector retrieval.

---

## 🏛️ Monorepo Architecture

```
research-intelligence-agent-mvp/
├── apps/
│   ├── api/          # Cloudflare Workers + Hono REST API (Edge compute, Hyperdrive DB binding)
│   └── agent/        # Node.js LangGraph Agent, RSS Ingestion Pipeline & Dify Client SDK
├── packages/
│   └── db/           # Drizzle ORM Schema (8 core tables, Postgres client for Node & Worker)
├── scripts/          # Operational CLI tools for ingestion, inspection, and verification
├── .env.example      # Environment variable template
└── pnpm-workspace.yaml
```

---

## 🚀 Key Modules & Daily Progress (Days 1 - 9)

- **Day 11 — Redis Streams Publisher & Live Consumer:**
  - Integrated Upstash Redis Streams for asynchronous event streaming on `signals` and `reports`.
  - Publishes `signal.detected` and `report.generated` events following `analyst-update` node with `MAXLEN ~1000`.
  - `scripts/redis-consumer.ts` listens via non-blocking `xread` with real-time logging of signals & reports.
  - `scripts/test-redis-streams.ts` validates live end-to-end stream publication with XLEN assertions.

- **Day 12 — Minimalist Realtime Web Dashboard (Current):**
  - Built `apps/web` using **Vite + React (TypeScript)** running at `http://localhost:3000` matching `APP_ORIGIN` CORS.
  - `QueryInput.tsx`: 1–2000 char input with sample prompts & validation, triggers token handshake.
  - `EventLog.tsx`: Real-time streaming log rendering `[OPEN] → [ROUTER] → [RETRIEVAL] → [ANALYST] → [CLOSE]` with sub-millisecond timestamps.
  - `ReportView.tsx`: Displays executive summary, topic tags, and severity-coded market signals.
  - Native `EventSource` lifecycle management with clean disconnect and error boundaries.

- **Day 1: Monorepo Foundation**: Scaffolded pnpm workspace with `apps/api` (Hono on Cloudflare Workers), `apps/agent` (Node + LangGraph), `packages/db` (Drizzle ORM), and verified `/health` endpoints (HTTP 200).
- **Day 2: Database Schema & Migrations**: Designed 8 core tables (`users`, `data_sources`, `documents`, `document_chunks`, `retrieval_queries`, `signals`, `reports`, `alerts`) and 5 PostgreSQL enums.
- **Day 3: Generic RSS Ingestion Pipeline**: Ingested live RSS feeds, built HTML text cleaner, and implemented deterministic SHA-256 `content_hash` deduplication.
- **Day 4: Dify Knowledge Base Integration**: Refactored away manual chunking and pgvector in favor of Dify Knowledge Base API (`POST /datasets/{id}/document/create-by-text` and `POST /datasets/{id}/retrieve`).
- **Day 5: Pipeline Review & Multi-Source Verification**:
  - Tested 3 diverse RSS sources: **TechCrunch AI**, **Hacker News**, and **VentureBeat AI**.
  - Enhanced parsing for sparse RSS formats (e.g. Hacker News titles/comments).
  - Verified Dify semantic retrieval with < 3s latency under multiple realistic research queries.
  - Ensured fail-fast runtime protection and 100% TypeScript type safety.

---

## 📊 Intent Classification & Signal Severity Mathematics

### 1. Weighted Intent Scoring (`src/agent/nodes/router.ts`)
Queries are classified into intents based on semantic weights rather than fragile if-else trees:
- **Trend Keywords** (+4 for financial figures `$`, `billion`, `valuation`; +3 for `investment`, `funding`, `market size`; +2 for `trend`, `growth`).
- **Research Keywords** (+4 for `appointed`, `joins`, `hired`, `lead analyst`; +3 for `latency`, `benchmark`, `architecture`; +2 for `how to`, `what is`).
- If $\text{TrendScore} > \text{ResearchScore} \implies \textbf{trend\_analysis}$, otherwise $\textbf{general\_research}$.

### 2. Signal Score & Severity Formula (`src/agent/rules/signal-rules.ts`)
$$\text{Final Signal Score} = \min\Big(0.99, \, 0.6 \cdot \text{TopScore} + 0.4 \cdot \text{AvgScore} + \text{RuleBonus}\Big)$$

| Score Range | Severity Level | Trigger Conditions |
| :--- | :---: | :--- |
| $\text{Score} \ge 0.85$ | **CRITICAL** | High-confidence multi-source convergence with clear financial/paradigm shift data |
| $0.75 \le \text{Score} < 0.85$ | **HIGH** | Validated market trend with concrete quantitative evidence |
| $0.65 \le \text{Score} < 0.75$ | **MEDIUM** | Moderate confidence trend or early market signal |
| $\text{Score} < 0.65$ | **LOW / NULL** | Near-miss or low relevance (< 0.70 top score): **Signal is suppressed** |

---

## 🔑 Environment Configuration (`.env`)

```env
# Database
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/research_agent"

# Redis (Upstash)
REDIS_URL="https://example-upstash-redis.upstash.io"
REDIS_TOKEN="example_upstash_redis_token_secret"

# Secrets & Origins
WORKER_AUTH_SECRET="dev-worker-auth-secret-change-in-production-min-32-chars"
AGENT_SSE_SECRET="dev-agent-sse-secret-change-in-production-min-32-chars"
APP_ORIGIN="http://localhost:3000"
AGENT_ORIGIN="http://localhost:3001"
PORT="3001"

# Dify Knowledge Base API (https://cloud.dify.ai)
DIFY_BASE_URL="https://api.dify.ai/v1"
DIFY_API_KEY="dataset-your-dify-knowledge-api-key"
DIFY_DATASET_ID="your-dify-dataset-uuid"
NODE_ENV="development"
```

---

## 🛠️ CLI Quick Reference

```bash
# Day 9 — Test token handshake (browser APP_ORIGIN -> Workers -> Node SSE)
npx tsx scripts/test-auth-handshake.ts
# or with live servers: API_URL=http://localhost:8787 AGENT_URL=http://localhost:3001 npx tsx scripts/test-auth-handshake.ts

# Ingest from default or custom RSS feed directly into Dify Knowledge Base
pnpm ingest:dify
# or specify custom feed URL
pnpm ingest:dify "https://venturebeat.com/category/ai/feed/"

# Test Semantic Search & Relevance Scores from Dify Knowledge Base
pnpm test:retrieve "multi-agent architectures and LangGraph"
pnpm test:retrieve "conversational voice agents latency"

# Inspect Database and Tracking Records
pnpm db:inspect
pnpm verify:documents

# Check Monorepo TypeScript Compilation
pnpm check-types
```
