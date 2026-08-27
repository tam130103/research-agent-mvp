import 'dotenv/config';
import { createNodeDbClient } from '@research-agent/db';
import { searchDifyKnowledge } from '../apps/agent/src/retrieval/dify-retrieval-service.js';

async function main() {
  console.log('====================================================');
  console.log('🔍 Research Intelligence Agent - Dify Knowledge Retrieval');
  console.log('====================================================\n');

  const queryText = process.argv[2] || 'artificial intelligence voice AI startup funding';
  console.log(`🔎 Search Query: "${queryText}"`);

  let db;
  if (process.env.DATABASE_URL) {
    try {
      db = createNodeDbClient(process.env.DATABASE_URL);
    } catch {
      // optional db logging
    }
  }

  try {
    const result = await searchDifyKnowledge(db, queryText, { topK: 5 });

    console.log('\n----------------------------------------------------');
    console.log(`📊 Dify Retrieval Summary (${result.latencyMs}ms):`);
    console.log(`- Dataset ID    : ${result.datasetId}`);
    console.log(`- Total Segments: ${result.resultsCount}`);
    console.log('----------------------------------------------------\n');

    if (result.segments.length === 0) {
      console.log('ℹ️ No matching segments returned from Dify Knowledge Base.');
      console.log('👉 Make sure you have uploaded documents via `pnpm ingest:dify`.');
    } else {
      result.segments.forEach((seg, idx) => {
        console.log(`================ MATCH #${idx + 1} (Dify Relevance Score: ${seg.score}) ================`);
        console.log(`📄 Document Name : ${seg.documentName}`);
        console.log(`🆔 Dify Doc ID   : ${seg.documentId}`);
        console.log(`🧩 Segment ID    : ${seg.segmentId}`);
        console.log(`📝 Content Chunk :\n"${seg.content}"\n`);
      });
    }

    console.log('====================================================');
    console.log('🎉 DIFY KNOWLEDGE RETRIEVAL COMPLETED');
    console.log('====================================================\n');
  } catch (err: any) {
    console.error('\n❌ Retrieval failed:', err.message || err);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal CLI Error:', err);
  process.exit(1);
});
