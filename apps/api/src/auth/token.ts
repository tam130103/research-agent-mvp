import { SignJWT } from 'jose';

export interface StreamTokenPayload {
  userId: string;
  query_id: string;
  session_id: string;
  query?: string; // Day 10: query text for graph input (backward compat if missing)
}

export interface CreateTokenOptions {
  payload: StreamTokenPayload;
  secret: string;
  expiresInSec?: number; // default 5*60
}

/**
 * Creates a short-lived HS256 JWT for SSE handshake.
 * Lifetime 1-5 min, spec default 5 min.
 * Payload: { userId, query_id, session_id, exp, iat }
 */
export async function createStreamToken(opts: CreateTokenOptions): Promise<{ token: string; expiresAt: string; exp: number }> {
  const expiresInSec = opts.expiresInSec ?? 5 * 60;
  if (!opts.secret || opts.secret.length < 32) {
    throw new Error('WORKER_AUTH_SECRET must be at least 32 chars for HS256');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec + expiresInSec;
  const key = new TextEncoder().encode(opts.secret);
  const token = await new SignJWT({
    userId: opts.payload.userId,
    query_id: opts.payload.query_id,
    session_id: opts.payload.session_id,
    ...(opts.payload.query ? { query: opts.payload.query } : {}),
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt(nowSec)
    .setExpirationTime(exp)
    .sign(key);
  return { token, exp, expiresAt: new Date(exp * 1000).toISOString() };
}
