# @research-agent/api

Cloudflare Workers + Hono REST API (Edge, Hyperdrive) cho Research Intelligence Agent MVP.

## Day 9 — Token Handshake (POST /auth/stream-token)

Browser tại `APP_ORIGIN` gọi trực tiếp (CORS `APP_ORIGIN`, public w.r.t Bearer — không cần `Authorization` header, secret không lộ).

### Request
```http
POST /auth/stream-token
Content-Type: application/json

{
  "userId": "user-123",
  "query": "AI market trends 2025"
}
```
Validate: `userId` 1-100 chars, `query` 1-2000 chars (zod).

### Response 200
```json
{
  "token": "eyJhbGciOiJIUzI1NiIs...",
  "query_id": "f29c0862-466f-47e3-97ce-b8366f0361dc",
  "session_id": "510c6b58-4ac8-4ab6-8834-6e805b717086",
  "expiresAt": "2025-08-27T10:35:00.000Z",
  "exp": 1724753700
}
```
- `token`: HS256 JWT, signed với `WORKER_AUTH_SECRET` (≥32 chars, via `jose` + Web Crypto). Payload `{ userId, query_id, session_id, query, iat, exp }` (Day 10 thêm `query` để Node tạo graph input, backward compat token cũ không `query` vẫn verify được).
- `query_id`/`session_id`: `crypto.randomUUID()` — scope duy nhất cho 1 query/session.
- `exp` = `now + 5*60` sec, `expiresAt` ISO. Lifetime 5 phút (spec 1-5 phút).
- Ký bằng `WORKER_AUTH_SECRET` (đọc từ `c.env.WORKER_AUTH_SECRET`, fail 500 nếu missing/placeholder trong production).

### CORS
- `Access-Control-Allow-Origin: <APP_ORIGIN>` (fail-closed nếu `APP_ORIGIN` missing trong production). Không dùng `*`. `AGENT_ORIGIN` không dùng cho route này (browser không chạy trên AGENT_ORIGIN).

### Test
```bash
curl -X POST http://localhost:8787/auth/stream-token \
  -H "Content-Type: application/json" \
  -d '{"userId":"test-user","query":"hello"}'
npx tsx scripts/test-auth-handshake.ts   # 5 cases, in-process fallback nếu không có live server
```

### Security note
- Route public (không cần Bearer) để tránh lộ `WORKER_AUTH_SECRET` ra client. Secret chỉ dùng server-side để ký.
- Nếu cần guard, thêm BFF tại `APP_ORIGIN` (server-to-server `Bearer WORKER_AUTH_SECRET` → Workers), không guard trực tiếp trên Workers cho browser.

## Other endpoints
- `GET /health` → `{ok:true}` (public)
- `GET /` → service info (public)
- Các route còn lại yêu cầu `Authorization: Bearer <WORKER_AUTH_SECRET>` (fail-closed trong production, bypass placeholder trong dev).

## Env
```
WORKER_AUTH_SECRET="dev-worker-auth-secret-change-in-production-min-32-chars" # HS256 key, ≥32
APP_ORIGIN="http://localhost:3000"
ENVIRONMENT="development"
```
Prod: `wrangler secret put WORKER_AUTH_SECRET`
