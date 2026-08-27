import { jwtVerify } from 'jose';

export interface VerifiedStreamToken {
  userId: string;
  query_id: string;
  session_id: string;
  query?: string;
  exp: number;
  iat: number;
}

/**
 * Verifies HS256 stream token at handshake only.
 * Throws on invalid signature or expiry. Caller should map to 401.
 */
export async function verifyStreamToken(token: string, secret: string): Promise<VerifiedStreamToken> {
  if (!secret || secret.length < 32) throw new Error('Server auth not configured');
  const key = new TextEncoder().encode(secret);
  const { payload } = await jwtVerify(token, key, { algorithms: ['HS256'] });
  const { userId, query_id, session_id, query, exp, iat } = payload as any;
  if (!userId || !query_id || !session_id || !exp) {
    throw new Error('missing required claims: userId/query_id/session_id/exp');
  }
  return { userId, query_id, session_id, query: query as string | undefined, exp, iat };
}
