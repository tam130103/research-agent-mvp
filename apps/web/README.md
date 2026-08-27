# @research-agent/web — Realtime Research Intelligence Dashboard (Day 12)

A fast, lightweight, and modern React dashboard built with **Vite + TypeScript** for streaming real-time research intelligence from the multi-agent graph.

---

## 🌟 Key Features

1. **Query Input (`QueryInput.tsx`)**:
   - Accepts research queries & market hypothesis statements (1–2000 chars).
   - Pre-loaded sample queries for rapid exploration.
   - Character counter and validation.
   - Stream control (Run / Stop).

2. **Token Handshake & Native SSE Connection**:
   - Requests short-lived JWT token via `POST http://localhost:8787/auth/stream-token` (CORS `APP_ORIGIN`).
   - Connects to Agent Node runtime via native `EventSource` (`GET http://localhost:3001/sse/stream?token=...`).

3. **Live SSE Terminal Log (`EventLog.tsx`)**:
   - Renders event progression in real time:
     - `[OPEN]`: Query session established.
     - `[ROUTER]`: Intent classification & rewritten query.
     - `[RETRIEVAL]`: Semantic chunks & evidence retrieved from Dify.
     - `[ANALYST]`: Market signal evaluation & intelligence report generation.
     - `[CLOSE]`: Graph execution completion summary & total elapsed ms.
     - `[ERROR]`: Fail-safe error handling.

4. **Intelligence Report & Signals (`ReportView.tsx`)**:
   - Executive Summary and topics chips.
   - Severity-coded signal card (Critical, High, Medium, Low) with confidence score percentage.

---

## 🚀 Running Locally

```bash
# 1. Start Cloudflare Workers API Gateway (Port 8787)
pnpm dev:api

# 2. Start Agent Service with LangGraph & Redis Publisher (Port 3001)
pnpm dev:agent

# 3. Start Web Dashboard (Port 3000)
pnpm dev:web
```

Access the dashboard at **`http://localhost:3000`**.

---

## 🔧 Environment Configuration (`.env`)

```env
VITE_API_URL=http://localhost:8787
VITE_AGENT_URL=http://localhost:3001
```
