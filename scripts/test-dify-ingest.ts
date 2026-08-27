import 'dotenv/config';
import { createNodeDbClient, type NodeDatabase } from '@research-agent/db';
import { runDifyIngestionPipeline, DEFAULT_RSS_SOURCES } from '../apps/agent/src/ingestion/dify-ingest-service.js';

async function main() {
  console.log('====================================================');
  console.log('📰 Research Intelligence Agent - Dify RSS Ingestion');
  console.log('====================================================\n');

  // Select feed from CLI arguments or default to Hacker News (Source #2) or TechCrunch AI
  const feedUrl = process.argv[2] || DEFAULT_RSS_SOURCES[1].url; // Default to Hacker News for 2nd source testing
  console.log(`📡 Target RSS Source: ${feedUrl}`);

  let db: NodeDatabase | undefined;
  if (process.env.DATABASE_URL) {
    try {
      db = createNodeDbClient(process.env.DATABASE_URL);
    } catch {
      // Standalone mode without DB
    }
  }

  try {
    const startTime = Date.now();
    const result = await runDifyIngestionPipeline(db, feedUrl, undefined, 3); // Upload 3 items for test
    const duration = ((Date.now() - startTime) / 1000).toFixed(2);

    console.log('\n----------------------------------------------------');
    console.log(`📊 Ingestion Summary (${duration}s):`);
    console.log(`- Source Name        : ${result.sourceName}`);
    console.log(`- Dify Dataset ID    : ${result.datasetId}`);
    console.log(`- Total Items Fetched: ${result.totalFetched}`);
    console.log(`- Uploaded to Dify   : ${result.newInserted}`);
    console.log(`- Duplicates Skipped : ${result.duplicatesSkipped}`);
    console.log('----------------------------------------------------');

    if (result.newInserted > 0) {
      console.log('\n✨ Ingested Documents on Dify Knowledge Base:');
      result.insertedDocuments.forEach((doc, idx) => {
        console.log(`   ${idx + 1}. [Dify ID: ${doc.difyDocumentId || 'pending'}] ${doc.title}`);
      });
    } else {
      console.log('\n🔒 Deduplication Status: 0 new documents (All items already present in database).');
    }

    console.log('\n====================================================');
    console.log('🎉 DIFY INGESTION RUN COMPLETED');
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
