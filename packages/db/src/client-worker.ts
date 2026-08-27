import { drizzle } from 'drizzle-orm/neon-serverless';
import { Pool } from '@neondatabase/serverless';
import * as schema from './schema/index.js';

export type WorkerDatabase = ReturnType<typeof createWorkerDbClient>;

/**
 * Creates a Drizzle client instance for Cloudflare Workers runtime.
 * Works seamlessly with both Cloudflare Hyperdrive connection strings and direct Neon database URLs.
 */
export function createWorkerDbClient(connectionString: string) {
  const pool = new Pool({ connectionString });
  return drizzle(pool, { schema });
}
