import 'dotenv/config';
import postgres from 'postgres';

const EXPECTED_TABLES = [
  'users',
  'data_sources',
  'documents',
  'document_chunks',
  'retrieval_queries',
  'signals',
  'reports',
  'alerts',
];

async function inspectDatabase() {
  console.log('====================================================');
  console.log('🔍 Database Inspection Report (psql \\dt & \\d equivalent)');
  console.log('====================================================\n');

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error('❌ DATABASE_URL is not set in .env');
    process.exit(1);
  }

  const sql = postgres(connectionString, {
    max: 1,
    connect_timeout: 10,
  });

  try {
    // 1. Emulate `psql \dt` (List all public tables)
    console.log('📋 1. Public Tables List (psql \\dt equivalent):');
    console.log('----------------------------------------------------');
    const tables = await sql`
      SELECT tablename, tableowner 
      FROM pg_catalog.pg_tables 
      WHERE schemaname = 'public'
      ORDER BY tablename ASC;
    `;

    const tableNames = tables.map((t: any) => t.tablename);
    console.table(tables.map((t: any) => ({
      Schema: 'public',
      Table: t.tablename,
      Owner: t.tableowner,
    })));

    console.log(`Total public tables found: ${tableNames.length}`);
    const missingTables = EXPECTED_TABLES.filter((name) => !tableNames.includes(name));
    if (missingTables.length === 0) {
      console.log('✅ ALL 8 EXPECTED TABLES ARE PRESENT:');
      EXPECTED_TABLES.forEach((t, i) => console.log(`   ${i + 1}. ${t}`));
    } else {
      console.error(`❌ Missing tables: ${missingTables.join(', ')}`);
    }

    // 2. Emulate `psql \d documents` (Columns and Indexes)
    console.log('\n----------------------------------------------------');
    console.log('📋 2. Details of table "documents" (psql \\d equivalent):');
    console.log('----------------------------------------------------');

    const columns = await sql`
      SELECT 
        column_name, 
        data_type, 
        udt_name,
        is_nullable, 
        column_default
      FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name = 'documents'
      ORDER BY ordinal_position ASC;
    `;

    console.log('\nColumns:');
    console.table(columns.map((c: any) => ({
      Column: c.column_name,
      Type: c.data_type === 'USER-DEFINED' ? c.udt_name : c.data_type,
      Nullable: c.is_nullable,
      Default: c.column_default || 'none',
    })));

    // 3. Inspect indexes on documents
    console.log('\nIndexes on "documents":');
    const indexes = await sql`
      SELECT 
        indexname, 
        indexdef 
      FROM pg_indexes 
      WHERE tablename = 'documents'
      ORDER BY indexname ASC;
    `;

    console.table(indexes.map((idx: any) => ({
      IndexName: idx.indexname,
      Definition: idx.indexdef,
    })));

    console.log('\n====================================================');
    console.log('🎉 DATABASE VERIFICATION COMPLETED');
    console.log('====================================================\n');
  } catch (err: any) {
    console.error('❌ Could not connect to PostgreSQL:', err.message || err);
    console.log('\n💡 Setup Note:');
    console.log('   Please configure your active PostgreSQL connection string in `.env`:');
    console.log('   DATABASE_URL="postgresql://user:password@host:5432/dbname?sslmode=require"\n');
    process.exit(1);
  } finally {
    await sql.end().catch(() => {});
  }
}

inspectDatabase().catch((err) => {
  console.error('Fatal inspection error:', err);
  process.exit(1);
});
