import { fetchRssFeed, DEFAULT_RSS_SOURCES } from '../apps/agent/src/ingestion/rss-fetcher.js';

async function testFetcher() {
  console.log('====================================================');
  console.log('🧪 Testing RSS Fetcher & Text Cleaner (Standalone)');
  console.log('====================================================\n');

  for (const source of DEFAULT_RSS_SOURCES) {
    try {
      console.log(`📡 Fetching feed: ${source.name} (${source.url})...`);
      const feedData = await fetchRssFeed(source.url);
      console.log(`✅ Success! Title: "${feedData.title}", Description: "${feedData.description}"`);
      console.log(`   Items parsed: ${feedData.items.length}`);

      if (feedData.items.length > 0) {
        const sample = feedData.items[0];
        console.log('\n📄 Sample Parsed Item:');
        console.log(`   - Title       : ${sample.title}`);
        console.log(`   - URL         : ${sample.url}`);
        console.log(`   - ContentHash : ${sample.contentHash}`);
        console.log(`   - PublishedAt : ${sample.publishedAt}`);
        console.log(`   - Clean Content Preview (first 150 chars):\n     "${sample.cleanContent.substring(0, 150)}..."`);
      }
      console.log('----------------------------------------------------\n');
    } catch (err: any) {
      console.error(`❌ Error fetching ${source.name}: ${err.message}`);
    }
  }

  console.log('🎉 RSS Fetcher & Cleaner Verification Complete!\n');
}

testFetcher().catch(console.error);
