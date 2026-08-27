import { config } from 'dotenv';
import path from 'node:path';
import { existsSync } from 'node:fs';
import postgres from 'postgres';

// Securely load environment variables
const envPaths = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), 'apps/agent/.env'),
  path.resolve(process.cwd(), '../../.env'),
];
for (const p of envPaths) {
  if (existsSync(p)) config({ path: p, override: false });
}

function maskDatabaseUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.password = '***';
    return parsed.toString();
  } catch {
    return 'postgresql://***:***@host/database';
  }
}

async function testDatabaseConnection() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl || dbUrl.includes('example') || dbUrl.includes('placeholder')) {
    console.error('❌ DATABASE_URL is not configured in environment.');
    process.exit(1);
  }

  console.log(`Connecting to database: ${maskDatabaseUrl(dbUrl)}...`);
  const sql = postgres(dbUrl, { ssl: 'require', max: 1, connect_timeout: 8 });

  try {
    const res = await sql`SELECT 1 as connected, current_database(), version()`;
    console.log(`✅ [Database Connection] SUCCESS:`, res[0]);

    const sigs = await sql`SELECT id, title, severity, score FROM signals ORDER BY created_at DESC LIMIT 2`;
    const reps = await sql`SELECT id, title, summary FROM reports ORDER BY created_at DESC LIMIT 2`;
    const alts = await sql`SELECT id, title, channel, status FROM alerts ORDER BY created_at DESC LIMIT 2`;

    console.log(`📌 Retrieved ${sigs.length} recent signals, ${reps.length} reports, ${alts.length} alerts.`);
  } catch (err: any) {
    console.error(`❌ [Database Connection] ERROR:`, err.message);
    process.exit(1);
  } finally {
    await sql.end();
  }
}

testDatabaseConnection();

