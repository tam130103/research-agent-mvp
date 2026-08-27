import 'dotenv/config';
import { difyClient } from '../apps/agent/src/dify/dify-knowledge-client.js';
import { env } from '../apps/agent/src/config/env.js';

async function main() {
  console.log('====================================================');
  console.log('🔍 Dify Knowledge Base - Live Document Inspection');
  console.log('====================================================\n');

  const datasetId = env.DIFY_DATASET_ID;
  if (!datasetId) {
    console.error('❌ DIFY_DATASET_ID is not configured in .env');
    process.exit(1);
  }

  console.log(`Dataset ID: ${datasetId}`);

  try {
    const page = 1;
    const res = await difyClient.listDocuments(datasetId, { page, limit: 50 });
    console.log(`\n📊 Total Documents in Dify Dataset: ${res.total}`);
    console.log(`📄 Page: ${page} / Has More: ${res.has_more}\n`);

    if (res.data.length === 0) {
      console.log('ℹ️ No documents found in this dataset.');
      return;
    }

    const docSummary = res.data.map((doc: any, idx: number) => ({
      '#': idx + 1,
      Name: doc.name.length > 40 ? doc.name.substring(0, 37) + '...' : doc.name,
      DocID: doc.id,
      IndexingStatus: doc.indexing_status, // completed, error, indexing, etc.
      Enabled: doc.enabled,
      Words: doc.word_count,
      Error: doc.error || 'none',
      Created: doc.created_at ? new Date(doc.created_at * 1000).toISOString().replace('T', ' ').slice(0, 19) : 'N/A',
    }));

    console.table(docSummary);

    console.log('\n====================================================');
    console.log('📋 Detailed Breakdown:');
    res.data.forEach((doc: any, idx: number) => {
      console.log(`\n--- Document #${idx + 1}: "${doc.name}" ---`);
      console.log(`- ID             : ${doc.id}`);
      console.log(`- Indexing Status: ${doc.indexing_status}`);
      console.log(`- Word Count     : ${doc.word_count}`);
      console.log(`- Enabled        : ${doc.enabled}`);
      console.log(`- Data Source    : ${doc.data_source_type || 'upload'}`);
      if (doc.error) {
        console.log(`- Error Detail   : ❌ ${doc.error}`);
      }
    });

  } catch (err: any) {
    console.error('❌ Failed to list Dify documents:', err.message);
  }
}

main().catch((err) => {
  console.error('Fatal CLI Error:', err);
  process.exit(1);
});
