import { retrievalQueries, type NodeDatabase } from '@research-agent/db';
import { difyClient, type RetrievedSegment, type RetrieveOptions } from '../dify/dify-knowledge-client.js';
import { getOrCreateDifyDataset } from '../ingestion/dify-ingest-service.js';
import { env } from '../config/env.js';

export interface RetrievalResult {
  query: string;
  datasetId: string;
  latencyMs: number;
  resultsCount: number;
  segments: RetrievedSegment[];
}

/**
 * Retrieves semantically matching knowledge chunks from Dify Knowledge Base
 * and records query metrics into PostgreSQL retrieval_queries table.
 */
export async function searchDifyKnowledge(
  db?: NodeDatabase,
  query: string = '',
  options: RetrieveOptions & { datasetId?: string; userId?: string } = {}
): Promise<RetrievalResult> {
  const startTime = Date.now();
  const datasetId = options.datasetId || env.DIFY_DATASET_ID || (await getOrCreateDifyDataset(difyClient));

  console.log(`🔍 [Dify Retrieval] Searching dataset "${datasetId}" for query: "${query}"`);

  const segments = await difyClient.retrieveSegments(datasetId, query, {
    topK: options.topK || 5,
    scoreThreshold: options.scoreThreshold,
    searchMethod: options.searchMethod || 'semantic_search',
    rerankingEnable: options.rerankingEnable,
  });

  const latencyMs = Date.now() - startTime;
  console.log(`✅ [Dify Retrieval] Retrieved ${segments.length} segments in ${latencyMs}ms.`);

  // Optional: Record query analytics in PostgreSQL
  if (db) {
    try {
      await db.insert(retrievalQueries).values({
        userId: options.userId ? (options.userId as any) : null,
        queryText: query,
        filters: { datasetId, topK: options.topK || 5 },
        resultsCount: segments.length,
        latencyMs,
        metadata: {
          topScore: segments[0]?.score || 0,
          datasetId,
        },
      });
    } catch (err: any) {
      console.warn(`⚠️ [Dify Retrieval] Could not log retrieval query to DB: ${err.message}`);
    }
  }

  return {
    query,
    datasetId,
    latencyMs,
    resultsCount: segments.length,
    segments,
  };
}
