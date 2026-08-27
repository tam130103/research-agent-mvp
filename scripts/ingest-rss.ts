import 'dotenv/config';
import { createNodeDbClient } from '@research-agent/db';
import { runDifyIngestionPipeline, DEFAULT_RSS_SOURCES } from '../apps/agent/src/ingestion/dify-ingest-service.js';

async function main() {
  console.log('====================================================');
  console.log('📰 Research Intelligence Agent - Dify RSS Ingestion');
  console.log('====================================================\n');

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('❌ DATABASE_URL is not defined in .env');
    process.exit(1);
  }

  // Allow custom URL from CLI argument or default to TechCrunch AI
  const feedUrl = process.argv[2] || DEFAULT_RSS_SOURCES[0].url;
  console.log(`Target RSS Source: ${feedUrl}`);

  const db = createNodeDbClient(databaseUrl);

  try {
    const startTime = Date.now();
    const result = await runDifyIngestionPipeline(db, feedUrl);
    const duration = ((Date.now() - startTime) / 1000).toFixed(2);

    console.log('\n----------------------------------------------------');
    console.log(`📊 Ingestion Summary (${duration}s):`);
    console.log(`- Source Name        : ${result.sourceName}`);
    console.log(`- Source URL         : ${result.sourceUrl}`);
    console.log(`- Dify Dataset ID    : ${result.datasetId}`);
    console.log(`- Total Items Fetched: ${result.totalFetched}`);
    console.log(`- Ingested on Dify   : ${result.newInserted}`);
    console.log(`- Duplicates Skipped : ${result.duplicatesSkipped}`);
    console.log('----------------------------------------------------');

    if (result.newInserted > 0) {
      console.log('\n✨ Newly Ingested Documents on Dify:');
      result.insertedDocuments.forEach((doc, idx) => {
        console.log(`   ${idx + 1}. [Dify Doc ID: ${doc.difyDocumentId || 'N/A'}] ${doc.title}`);
      });
    } else {
      console.log('\n🔒 Deduplication Status: 0 new documents (All items already present in database).');
    }

    console.log('\n====================================================');
    console.log('🎉 RSS INGESTION & DIFY UPLOAD COMPLETED');
    console.log('====================================================\n');
  } catch (err: any) {
    console.error('\n❌ Ingestion failed:', err.message || err);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal CLI Error:', err);
  process.exit(1);
});
