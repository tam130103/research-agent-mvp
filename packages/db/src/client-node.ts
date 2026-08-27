import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema/index.js';

export type NodeDatabase = ReturnType<typeof createNodeDbClient>;

/**
 * Creates a Drizzle client instance for Node.js runtime (e.g. apps/agent or migration scripts).
 */
export function createNodeDbClient(connectionString: string) {
  const queryClient = postgres(connectionString, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10,
  });

  return drizzle(queryClient, { schema });
}

/**
 * Health check helper with short timeout (2s) to avoid hanging if Postgres is offline
 */
export async function checkNodeDbHealth(connectionString?: string): Promise<{ status: 'connected' | 'unreachable' | 'disabled'; latencyMs?: number; error?: string }> {
  if (!connectionString || connectionString.includes('example')) {
    return { status: 'disabled' };
  }
  const client = postgres(connectionString, {
    max: 1,
    connect_timeout: 2,
    idle_timeout: 1,
  });
  const start = Date.now();
  try {
    await client`SELECT 1`;
    await client.end({ timeout: 1 });
    return { status: 'connected', latencyMs: Date.now() - start };
  } catch (err: any) {
    try { await client.end({ timeout: 1 }); } catch {}
    return { status: 'unreachable', error: String(err?.message || err).slice(0, 200) };
  }
}

