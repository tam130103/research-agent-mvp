import 'dotenv/config';
import postgres from 'postgres';
import { Redis } from '@upstash/redis';

async function testPostgresConnection() {
  console.log('\n--- 1. Testing PostgreSQL & pgvector Connection ---');
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl || databaseUrl.includes('example.com') || databaseUrl.includes('localhost:5432/research_agent')) {
    console.log(`ℹ️ DATABASE_URL in .env: ${databaseUrl || 'Not set'}`);
  }

  if (!databaseUrl) {
    console.error('❌ DATABASE_URL is not configured in .env');
    return false;
  }

  const sql = postgres(databaseUrl, {
    connect_timeout: 5,
    max: 1,
  });

  try {
    const pingResult = await sql`SELECT 1 AS connected;`;
    if (pingResult && pingResult[0]?.connected === 1) {
      console.log('✅ PostgreSQL connection successful!');
    }

    // Check pgvector extension
    try {
      const vectorCheck = await sql`
        SELECT extname, extversion 
        FROM pg_extension 
        WHERE extname = 'vector';
      `;

      if (vectorCheck.length > 0) {
        console.log(`✅ pgvector extension is ACTIVE (version: ${vectorCheck[0].extversion})`);
      } else {
        console.log('⚠️ pgvector extension is not enabled yet in this database.');
        console.log('   Attempting to enable pgvector ("CREATE EXTENSION IF NOT EXISTS vector;")...');
        try {
          await sql`CREATE EXTENSION IF NOT EXISTS vector;`;
          console.log('✅ Successfully enabled pgvector extension!');
        } catch (extErr: any) {
          console.log(`⚠️ Note: Could not auto-enable pgvector: ${extErr.message}`);
          console.log('   (If using Supabase/Neon, enable pgvector extension in database dashboard/SQL editor)');
        }
      }
    } catch (vErr: any) {
      console.log(`⚠️ Warning when checking pgvector: ${vErr.message}`);
    }

    await sql.end();
    return true;
  } catch (err: any) {
    console.error(`❌ PostgreSQL connection failed: ${err.message}`);
    await sql.end({ timeout: 1 }).catch(() => {});
    return false;
  }
}

async function testRedisConnection() {
  console.log('\n--- 2. Testing Upstash Redis Connection ---');
  const redisUrl = process.env.REDIS_URL;
  const redisToken = process.env.REDIS_TOKEN;

  if (!redisUrl || !redisToken || redisUrl.includes('example-upstash-redis')) {
    console.log(`ℹ️ REDIS_URL in .env: ${redisUrl || 'Not set'}`);
    console.log(`ℹ️ REDIS_TOKEN in .env: ${redisToken ? '******' : 'Not set'}`);
  }

  if (!redisUrl || !redisToken) {
    console.error('❌ REDIS_URL or REDIS_TOKEN is not configured in .env');
    return false;
  }

  try {
    const redis = new Redis({
      url: redisUrl,
      token: redisToken,
    });

    const pingResponse = await redis.ping();
    if (pingResponse === 'PONG') {
      console.log('✅ Upstash Redis connection successful! (Ping response: PONG)');
      
      // Test basic SET/GET key
      const testKey = '__test_health_ping__';
      await redis.set(testKey, 'ok', { ex: 60 });
      const testVal = await redis.get(testKey);
      if (testVal === 'ok') {
        console.log('✅ Upstash Redis Read/Write validation successful!');
        await redis.del(testKey);
      }
      return true;
    } else {
      console.error(`❌ Unexpected Redis response: ${pingResponse}`);
      return false;
    }
  } catch (err: any) {
    console.error(`❌ Upstash Redis connection failed: ${err.message}`);
    return false;
  }
}

async function main() {
  console.log('====================================================');
  console.log('🔍 Research Intelligence Agent - Infra Connection Test');
  console.log('====================================================');

  const pgOk = await testPostgresConnection();
  const redisOk = await testRedisConnection();

  console.log('\n====================================================');
  console.log(`Infrastructure Summary:`);
  console.log(`- PostgreSQL (pgvector): ${pgOk ? '✅ CONNECTED' : '❌ NOT REACHABLE / PLACEHOLDER'}`);
  console.log(`- Redis (Upstash)      : ${redisOk ? '✅ CONNECTED' : '❌ NOT REACHABLE / PLACEHOLDER'}`);
  console.log('====================================================\n');
}

main().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
