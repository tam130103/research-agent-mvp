import 'dotenv/config';
import postgres from 'postgres';

async function verifyDocuments() {
  console.log('====================================================');
  console.log('🔍 Database Ingestion Verification (psql equivalent)');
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
    // 1. Check data_sources table
    console.log('📋 1. Registered Data Sources (`SELECT * FROM data_sources`):');
    const sources = await sql`
      SELECT id, name, type, url, last_fetched_at, created_at 
      FROM data_sources
      ORDER BY created_at DESC;
    `;
    console.table(sources.map((s: any) => ({
      ID: s.id,
      Name: s.name,
      Type: s.type,
      URL: s.url,
      LastFetched: s.last_fetched_at ? new Date(s.last_fetched_at).toISOString() : 'never',
    })));

    // 2. Count documents (`SELECT COUNT(*) FROM documents`)
    console.log('\n----------------------------------------------------');
    console.log('📋 2. Documents Total Count (`SELECT COUNT(*) FROM documents`):');
    const countResult = await sql`SELECT COUNT(*)::int AS total FROM documents;`;
    const totalDocs = countResult[0]?.total || 0;
    console.log(`👉 Total Documents Ingested: ${totalDocs}`);

    // 3. List recent 5 documents (`SELECT title, dify_document_id, status FROM documents LIMIT 5`)
    console.log('\n----------------------------------------------------');
    console.log('📋 3. Sample Ingested Documents in Postgres & Dify Mapping:');
    const sampleDocs = await sql`
      SELECT id, title, content_hash, dify_document_id, dify_dataset_id, status, published_at, created_at
      FROM documents
      ORDER BY created_at DESC
      LIMIT 5;
    `;

    if (sampleDocs.length > 0) {
      console.table(sampleDocs.map((d: any) => ({
        Title: d.title.length > 35 ? d.title.substring(0, 32) + '...' : d.title,
        DifyDocID: d.dify_document_id || 'N/A',
        DifyDatasetID: d.dify_dataset_id || 'N/A',
        ContentHash: d.content_hash.substring(0, 12) + '...',
        Status: d.status,
      })));
    } else {
      console.log('ℹ️ No documents found in database yet.');
    }

    console.log('\n====================================================');
    console.log('🎉 INGESTION VERIFICATION COMPLETED');
    console.log('====================================================\n');
  } catch (err: any) {
    console.error('❌ Verification query error:', err.message || err);
    console.log('\n💡 Setup Note: Ensure database connection is active in `.env`.');
    process.exit(1);
  } finally {
    await sql.end().catch(() => {});
  }
}

verifyDocuments().catch((err) => {
  console.error('Fatal verification error:', err);
  process.exit(1);
});
