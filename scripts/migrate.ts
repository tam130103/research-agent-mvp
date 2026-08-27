import 'dotenv/config';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runMigrations() {
  console.log('====================================================');
  console.log('🚀 Running Database Migrations (Drizzle ORM + Dify)');
  console.log('====================================================');

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error('❌ DATABASE_URL is not configured in .env');
    process.exit(1);
  }

  console.log(`Connecting to: ${connectionString.replace(/:[^:@]+@/, ':****@')}`);

  const migrationClient = postgres(connectionString, {
    max: 1,
    connect_timeout: 10,
  });

  try {
    console.log('\n📦 Applying schema migrations from packages/db/drizzle...');
    const db = drizzle(migrationClient);
    const migrationsFolder = path.resolve(__dirname, '../packages/db/drizzle');
    
    await migrate(db, { migrationsFolder });
    console.log('✅ Drizzle migrations applied successfully.');

    console.log('\n====================================================');
    console.log('🎉 ALL MIGRATIONS COMPLETED SUCCESSFULLY');
    console.log('====================================================\n');
  } catch (err: any) {
    console.error('\n❌ Migration could not connect or failed:', err.message || err);
    console.log('\n💡 Setup Note:');
    console.log('   Please configure your active PostgreSQL connection string in `.env`:');
    console.log('   DATABASE_URL="postgresql://user:password@host:5432/dbname?sslmode=require"\n');
    process.exit(1);
  } finally {
    await migrationClient.end().catch(() => {});
  }
}

runMigrations().catch((err) => {
  console.error('Fatal migration error:', err);
  process.exit(1);
});
