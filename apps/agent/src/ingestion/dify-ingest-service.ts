import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { dataSources, documents, type NodeDatabase, type DataSource } from '@research-agent/db';
import { fetchRssFeed, validateFeedUrl, DEFAULT_RSS_SOURCES, type RssFeedData } from './rss-fetcher.js';
import { difyClient, DifyKnowledgeClient } from '../dify/dify-knowledge-client.js';
import { env } from '../config/env.js';

export { DEFAULT_RSS_SOURCES, fetchRssFeed };

export interface IngestionResult {
  sourceName: string;
  sourceUrl: string;
  datasetId: string;
  totalFetched: number;
  newInserted: number;
  duplicatesSkipped: number;
  insertedDocuments: {
    id: string;
    title: string;
    contentHash: string;
    difyDocumentId?: string;
  }[];
}

/**
 * Ensures an active Dify dataset exists. If DIFY_DATASET_ID is configured in .env, verifies/uses it.
 * Otherwise, creates a dedicated "Research Intelligence Knowledge Base" dataset.
 */
export async function getOrCreateDifyDataset(client: DifyKnowledgeClient = difyClient): Promise<string> {
  if (env.DIFY_DATASET_ID && env.DIFY_DATASET_ID.trim() !== '') {
    return env.DIFY_DATASET_ID.trim();
  }

  console.log('🔍 Checking existing Dify datasets...');
  // Fix M-11: paginate through all pages (not just page 1, limit 20)
  let page = 1;
  const limit = 20;
  while (true) {
    const { data: datasets, has_more } = await client.listDatasets(page, limit);
    const existing = datasets.find((d) => d.name === 'Research Intelligence Knowledge Base');
    if (existing) {
      console.log(`✅ Using existing Dify dataset: "${existing.name}" (ID: ${existing.id})`);
      return existing.id;
    }
    if (!has_more || datasets.length < limit) break;
    page++;
  }

  console.log('📦 Creating new Dify Knowledge Base dataset: "Research Intelligence Knowledge Base"...');
  const created = await client.createDataset({
    name: 'Research Intelligence Knowledge Base',
    description: 'Automated research intelligence ingested documents and knowledge segments.',
    indexing_technique: 'high_quality',
    permission: 'only_me',
  });

  console.log(`✅ Created Dify dataset successfully (ID: ${created.id})`);
  return created.id;
}

/**
 * Finds an existing data source by URL or creates a new one in PostgreSQL.
 */
export async function getOrCreateDataSource(
  db: NodeDatabase,
  sourceInfo: { name: string; url: string; type?: 'rss' | 'arxiv' | 'web' | 'api' | 'manual'; config?: any }
): Promise<DataSource> {
  const existing = await db
    .select()
    .from(dataSources)
    .where(eq(dataSources.url, sourceInfo.url))
    .limit(1);

  if (existing.length > 0) {
    const [updated] = await db
      .update(dataSources)
      .set({ lastFetchedAt: new Date(), updatedAt: new Date() })
      .where(eq(dataSources.id, existing[0].id))
      .returning();
    return updated || existing[0];
  }

  const [created] = await db
    .insert(dataSources)
    .values({
      name: sourceInfo.name,
      type: sourceInfo.type || 'rss',
      url: sourceInfo.url,
      config: sourceInfo.config || {},
      isActive: true,
      lastFetchedAt: new Date(),
    })
    .returning();

  return created;
}

/**
 * Ingestion pipeline using Dify Knowledge Base API for chunking + vectorization:
 * Fetch RSS -> Clean text -> Content Hash deduplication -> Upload to Dify Dataset -> (Optional) Save tracking record in Postgres.
 */
export async function runDifyIngestionPipeline(
  db?: NodeDatabase,
  feedUrl: string = DEFAULT_RSS_SOURCES[0].url,
  customDatasetId?: string,
  maxItemsToUpload: number = 10
): Promise<IngestionResult> {
  // M-4: SSRF guard at service boundary (also enforced in fetchRssFeed)
  validateFeedUrl(feedUrl);

  // 1. Fetch & clean RSS feed (with retry inside rss-fetcher)
  const feedData: RssFeedData = await fetchRssFeed(feedUrl);
  console.log(`📥 Received ${feedData.items.length} items from "${feedData.title}"`);

  if (feedData.items.length === 0) {
    return {
      sourceName: feedData.title || 'RSS Feed',
      sourceUrl: feedUrl,
      datasetId: customDatasetId || env.DIFY_DATASET_ID || 'none',
      totalFetched: 0,
      newInserted: 0,
      duplicatesSkipped: 0,
      insertedDocuments: [],
    };
  }

  // 2. Resolve Target Dify Dataset
  const datasetId = customDatasetId || env.DIFY_DATASET_ID || (await getOrCreateDifyDataset(difyClient));
  console.log(`🚀 Target Dify Dataset ID: ${datasetId}`);

  let dataSource: DataSource | null = null;
  let newItemsToInsert = feedData.items;
  let duplicatesSkipped = 0;

  // 3. If DB is available, perform database deduplication & source tracking
  if (db) {
    try {
      dataSource = await getOrCreateDataSource(db, {
        name: feedData.title || 'RSS Feed',
        url: feedUrl,
        type: 'rss',
        config: { description: feedData.description },
      });

      const incomingHashes = feedData.items.map((item) => item.contentHash);
      // m-T5: guard empty array -> invalid SQL "IN ()"
      if (incomingHashes.length > 0) {
        const existingDocs = await db
          .select({ contentHash: documents.contentHash })
          .from(documents)
          .where(inArray(documents.contentHash, incomingHashes));
        const existingHashSet = new Set(existingDocs.map((d) => d.contentHash));
        newItemsToInsert = feedData.items.filter((item) => !existingHashSet.has(item.contentHash));
        duplicatesSkipped = feedData.items.length - newItemsToInsert.length;
      }
    } catch (dbErr: any) {
      // M-10: fail-closed handling - don't silently re-upload full feed without cap/broadcast
      // Keep newItemsToInsert as full feed but warn; rate-limit cap below will limit duplicate blast radius
      const safeMsg = String(dbErr?.message || dbErr).slice(0, 200);
      console.warn(`⚠️ [PostgreSQL] DB dedup unavailable (${safeMsg}). Proceeding with Dify upload (duplicates may occur, capped to ${maxItemsToUpload}).`);
    }
  }

  // M-8: filter sparse content before upload (avoid Dify low word_count docs)
  const MIN_CONTENT_CHARS = 50;
  const beforeSparseFilter = newItemsToInsert.length;
  newItemsToInsert = newItemsToInsert.filter((i) => (i.cleanContent?.trim().length || 0) >= MIN_CONTENT_CHARS);
  if (newItemsToInsert.length < beforeSparseFilter) {
    console.log(`🧹 Filtered ${beforeSparseFilter - newItemsToInsert.length} items with sparse content (<${MIN_CONTENT_CHARS} chars)`);
    duplicatesSkipped += beforeSparseFilter - newItemsToInsert.length;
  }

  // Cap items to upload per batch for rate limit safety
  const itemsToUpload = newItemsToInsert.slice(0, maxItemsToUpload);
  if (itemsToUpload.length === 0) {
    console.log(`🔒 All ${feedData.items.length} items already processed or filtered. Skipping upload.`);
    return {
      sourceName: dataSource?.name || feedData.title,
      sourceUrl: feedUrl,
      datasetId,
      totalFetched: feedData.items.length,
      newInserted: 0,
      duplicatesSkipped,
      insertedDocuments: [],
    };
  }

  console.log(`📤 Uploading ${itemsToUpload.length} documents to Dify Knowledge Base (concurrency=3)...`);

  // M-9 + M-15: concurrent upload with limit 3, allSettled for partial failure safety (Fix Date.now -> randomUUID M-14)
  const CONCURRENCY = 3;
  const insertedDocuments: { id: string; title: string; contentHash: string; difyDocumentId?: string }[] = [];
  const errors: { title: string; error: string }[] = [];

  // Simple concurrency pool without extra deps
  async function runWithConcurrency<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
    const queue = [...items];
    const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
      while (queue.length > 0) {
        const item = queue.shift()!;
        // jitter between Dify calls to avoid thundering herd
        await fn(item);
        if (queue.length > 0) await new Promise((r) => setTimeout(r, 150 + Math.random() * 250));
      }
    });
    await Promise.all(workers);
  }

  await runWithConcurrency(itemsToUpload, CONCURRENCY, async (item) => {
    try {
      console.log(`   📤 Uploading to Dify: "${item.title}"`);
      const difyRes = await difyClient.createDocumentByText(datasetId, {
        name: item.title,
        text: item.cleanContent || item.rawContent,
        indexing_technique: 'high_quality',
        process_rule: { mode: 'automatic' },
      });
      const difyDocId = difyRes.document?.id;
      console.log(`   ✅ Dify document created: ${difyDocId} (Batch: ${difyRes.batch})`);
      let docId = difyDocId || `doc_${randomUUID()}`;
      if (db && dataSource) {
        try {
          const [savedDoc] = await db
            .insert(documents)
            .values({
              sourceId: dataSource.id,
              title: item.title,
              url: item.url,
              content: item.cleanContent,
              contentHash: item.contentHash,
              status: 'completed',
              difyDocumentId: difyDocId,
              difyDatasetId: datasetId,
              publishedAt: item.publishedAt,
              metadata: {
                difyBatch: difyRes.batch,
                author: item.author,
                guid: item.guid,
              },
            })
            .returning({
              id: documents.id,
              title: documents.title,
              contentHash: documents.contentHash,
              difyDocumentId: documents.difyDocumentId,
            });
          if (savedDoc) docId = savedDoc.id;
        } catch (err: any) {
          // M-5: sanitize - don't leak connection string fragments
          console.warn(`⚠️ Could not save tracking record for "${item.title}": DB error`);
        }
      }
      insertedDocuments.push({
        id: docId,
        title: item.title,
        contentHash: item.contentHash,
        difyDocumentId: difyDocId || undefined,
      });
    } catch (err: any) {
      const safeMsg = String(err?.message || err).slice(0, 300);
      console.warn(`⚠️ Failed to ingest "${item.title}": ${safeMsg}`);
      errors.push({ title: item.title, error: safeMsg });
    }
  });

  if (errors.length > 0) {
    console.warn(`⚠️ Ingestion completed with ${errors.length}/${itemsToUpload.length} failures (partial success)`);
  }

  return {
    sourceName: dataSource?.name || feedData.title,
    sourceUrl: feedUrl,
    datasetId,
    totalFetched: feedData.items.length,
    newInserted: insertedDocuments.length,
    duplicatesSkipped,
    insertedDocuments,
  };
}
