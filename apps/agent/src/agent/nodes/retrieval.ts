import type { AgentState, AgentStateUpdate, RetrievedChunk, EvidenceItem, AgentEvent } from '../state.js';
import { searchDifyKnowledge } from '../../retrieval/dify-retrieval-service.js';

/**
 * Extracts a meaningful claim from chunk content without breaking on list numbers like "1.", "2."
 */
export function extractEvidenceClaim(content: string): string {
  if (!content) return '';

  // 1. Strip leading list numbering (e.g. "1. ", "2. ", "- ", "* ", "### ")
  let cleaned = content.replace(/^(\s*(\d+\.|[-*#]+)\s*)+/, '').trim();
  if (cleaned.length === 0) {
    cleaned = content.trim();
  }

  // 2. If short enough (< 250 chars), return clean paragraph
  if (cleaned.length <= 250) {
    return cleaned;
  }

  // 3. Split by sentence ending with at least 3 alphabetical characters before period or double newlines
  const sentences = cleaned.split(/(?<=[a-zA-Z]{3,})\.\s+|\n+/).filter((s) => s.trim().length > 15);
  const firstMeaningfulSentence = sentences[0]?.trim() || cleaned.substring(0, 200);

  if (firstMeaningfulSentence.length >= 25 && firstMeaningfulSentence.length <= 250) {
    return firstMeaningfulSentence;
  }

  return cleaned.length > 250 ? `${cleaned.substring(0, 247)}...` : cleaned;
}

/**
 * Retrieval + Research Node (Fail-Fast Policy):
 * 1. Executes real semantic search via Dify Knowledge Base API using rewritten query.
 * 2. Parses returned Dify segments into strongly-typed RetrievedChunk items.
 * 3. Extracts structured evidence items from high-relevance chunks using robust sentence parsing.
 * 4. Emits 'retrieval.completed' event with real retrieval metrics.
 * 5. Throws error immediately if Dify API fails (NO mock/fake fallback chunks allowed).
 */
export async function retrievalNode(state: AgentState): Promise<AgentStateUpdate> {
  const queryToSearch = (state.rewrittenQuery || state.query || 'AI Research').trim();

  // 1. Call real Dify Knowledge Base Retrieval API (throws on failure)
  const difyResult = await searchDifyKnowledge(undefined, queryToSearch, {
    topK: 5,
    searchMethod: 'semantic_search',
  });

  const latencyMs = difyResult.latencyMs;
  const datasetId = difyResult.datasetId;

  // 2. Parse real Dify segments into RetrievedChunk[]
  const chunks: RetrievedChunk[] = difyResult.segments.map((seg, idx) => ({
    id: seg.segmentId || `chunk-${idx}`,
    title: seg.documentName || 'Dify Ingested Document',
    source: 'Dify Knowledge Base',
    content: seg.content,
    score: seg.score,
    metadata: {
      documentId: seg.documentId,
      wordCount: seg.wordCount,
      tokens: seg.tokens,
      position: seg.position,
      datasetId: difyResult.datasetId,
    },
  }));

  // 3. Extract Evidence Items from high-confidence chunks (score >= 0.5)
  const evidence: EvidenceItem[] = chunks
    .filter((c) => c.score >= 0.5)
    .slice(0, 3)
    .map((c) => {
      const claim = extractEvidenceClaim(c.content);
      return {
        claim,
        sourceTitle: c.title,
        sourceUrl: `https://cloud.dify.ai/datasets/${difyResult.datasetId}/documents/${c.metadata?.documentId}`,
        confidence: c.score,
      };
    });

  const timestamp = new Date().toISOString();
  const event: AgentEvent = {
    type: 'retrieval.completed',
    timestamp,
    node: 'retrieval',
    data: {
      query: queryToSearch,
      datasetId,
      chunkCount: chunks.length,
      topScore: chunks[0]?.score || 0,
      evidenceCount: evidence.length,
      latencyMs,
    },
  };

  return {
    retrievedChunks: chunks,
    evidence,
    events: [event],
  };
}
