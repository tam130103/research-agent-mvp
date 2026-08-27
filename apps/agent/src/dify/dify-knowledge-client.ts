import { env } from '../config/env.js';

export interface CreateDatasetRequest {
  name: string;
  description?: string;
  indexing_technique?: 'high_quality' | 'economy';
  permission?: 'only_me' | 'all_team_members';
  provider?: 'vendor' | 'external';
}

export interface DatasetItem {
  id: string;
  name: string;
  description: string;
  indexing_technique: string;
  document_count: number;
  word_count: number;
  created_at: number;
  updated_at: number;
}

export interface CreateDocumentByTextRequest {
  name: string;
  text: string;
  indexing_technique?: 'high_quality' | 'economy';
  process_rule?: {
    mode: 'automatic' | 'custom';
    rules?: Record<string, any>;
  };
}

export interface CreateDocumentResponse {
  document: {
    id: string;
    position: number;
    data_source_type: string;
    name: string;
    created_at: number;
  };
  batch: string;
}

export interface DifyDocumentItem {
  id: string;
  position: number;
  data_source_type: string;
  name: string;
  indexing_status: 'completed' | 'indexing' | 'waiting' | 'error' | 'paused';
  created_at: number;
  tokens: number;
  word_count: number;
}

export interface RetrievedSegment {
  segmentId: string;
  documentId: string;
  documentName: string;
  content: string;
  score: number;
  wordCount?: number;
  tokens?: number;
  position?: number;
}

export interface RetrieveOptions {
  topK?: number;
  scoreThreshold?: number;
  searchMethod?: 'semantic_search' | 'hybrid_search' | 'full_text_search';
  rerankingEnable?: boolean;
}

/**
 * High-performance, fail-fast Client for Dify Knowledge Base (Dataset) API.
 * Official Docs: https://docs.dify.ai/api-reference
 */
export class DifyKnowledgeClient {
  private baseUrl: string;
  private apiKey?: string;

  constructor(apiKey?: string, baseUrl?: string) {
    this.apiKey = apiKey || env.DIFY_API_KEY;
    this.baseUrl = (baseUrl || env.DIFY_BASE_URL || 'https://api.dify.ai/v1').replace(/\/+$/, '');
  }

  /**
   * Enforces strict fail-fast validation. Throws error immediately if key is missing or invalid.
   */
  private checkAuth(): string {
    const key = this.apiKey?.trim() ?? '';
    const placeholderPatterns = ['app-your-dify', 'your-dify', 'example_key', 'REPLACE_WITH', 'example'];
    const isPlaceholder = !key || placeholderPatterns.some((p) => key.toLowerCase().includes(p.toLowerCase()));
    if (isPlaceholder) {
      throw new Error(
        '❌ [DifyKnowledgeClient Fail-Fast] DIFY_API_KEY is not configured or is a placeholder. ' +
        'Set a valid Dify Knowledge Base API key: locally in `.env` (apps/agent) or via `wrangler secret put DIFY_API_KEY` for Workers. '
      );
    }
    return key;
  }

  /**
   * Resilient HTTP request runner with exponential backoff retries.
   */
  private async request<T>(
    path: string,
    options: {
      method?: 'GET' | 'POST' | 'DELETE' | 'PATCH';
      body?: any;
      queryParams?: Record<string, string | number | undefined>;
    } = {}
  ): Promise<T> {
    const apiKey = this.checkAuth();
    const method = options.method || 'GET';

    // Normalize path to prevent duplicate /v1
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    let url = `${this.baseUrl}${cleanPath}`;

    if (options.queryParams) {
      const searchParams = new URLSearchParams();
      for (const [k, v] of Object.entries(options.queryParams)) {
        if (v !== undefined) searchParams.append(k, String(v));
      }
      const qs = searchParams.toString();
      if (qs) url += `?${qs}`;
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    let attempt = 0;
    const maxRetries = 3;
    let delayMs = 1000;

    while (attempt <= maxRetries) {
      try {
        const response = await fetch(url, {
          method,
          headers,
          body: options.body ? JSON.stringify(options.body) : undefined,
          // M-7 + m-R3: abort hung connections (Workers 30s limit, Node 15s RSS timeout ref)
          signal: AbortSignal.timeout(15000),
        });

        if (response.ok) {
          return (await response.json()) as T;
        }

        const status = response.status;
        const errorText = await response.text();

        // 429, Rate limit 403, or 5xx Server Error -> Retry with backoff + jitter (M-7)
        const isRateLimited = status === 429 || (status === 403 && errorText.toLowerCase().includes('rate limit'));
        if ((isRateLimited || status >= 500) && attempt < maxRetries) {
          attempt++;
          const jitter = Math.floor(Math.random() * 400);
          const wait = delayMs + jitter;
          console.warn(`⚠️ [Dify API] Rate limited / Server error (HTTP ${status}) on ${method} ${path}. Retrying in ${wait}ms (Attempt ${attempt}/${maxRetries})...`);
          await new Promise((res) => setTimeout(res, wait));
          delayMs *= 2;
          continue;
        }

        // M-5: sanitize error leakage - log full text server-side, throw truncated
        console.error(`❌ [Dify API] HTTP ${status} on ${method} ${path}: ${errorText.slice(0, 500)}`);
        throw new Error(`Dify API error [HTTP ${status}] on ${method} ${path}: ${errorText.slice(0, 200)}`);
      } catch (err: any) {
        // Fail-fast errors should never be retried
        if (String(err?.message || '').includes('Fail-Fast')) throw err;
        const msg = String(err?.message || '').toLowerCase();
        const causeCode = String((err as any)?.cause?.code || '').toLowerCase();
        const isTransient =
          err?.name === 'AbortError' ||
          err?.name === 'TimeoutError' ||
          causeCode.includes('econn') ||
          causeCode.includes('etimedout') ||
          causeCode.includes('enotfound') ||
          causeCode.includes('eai_again') ||
          msg.includes('fetch failed') ||
          msg.includes('rate limit') ||
          msg.includes('timeout') ||
          msg.includes('aborted');
        if (attempt < maxRetries && isTransient) {
          attempt++;
          const jitter = Math.floor(Math.random() * 400);
          const wait = delayMs + jitter;
          console.warn(`⚠️ [Dify API] Transient network error on ${method} ${path}: ${err.message}. Retrying in ${wait}ms (Attempt ${attempt}/${maxRetries})...`);
          await new Promise((res) => setTimeout(res, wait));
          delayMs *= 2;
          continue;
        }
        throw err;
      }
    }

    throw new Error(`Failed to complete request to Dify API after ${maxRetries} attempts`);
  }

  // ============================================================================
  // DATASET (KNOWLEDGE BASE) OPERATIONS
  // ============================================================================

  /**
   * Creates a new Knowledge Base (Dataset).
   * POST /datasets
   */
  async createDataset(payload: CreateDatasetRequest): Promise<DatasetItem> {
    return this.request<DatasetItem>('/datasets', {
      method: 'POST',
      body: {
        name: payload.name,
        description: payload.description || '',
        indexing_technique: payload.indexing_technique || 'high_quality',
        permission: payload.permission || 'only_me',
        provider: payload.provider || 'vendor',
      },
    });
  }

  /**
   * Lists existing datasets.
   * GET /datasets?page=1&limit=20
   */
  async listDatasets(page: number = 1, limit: number = 20): Promise<{ data: DatasetItem[]; has_more: boolean; total: number }> {
    return this.request<{ data: DatasetItem[]; has_more: boolean; total: number }>('/datasets', {
      method: 'GET',
      queryParams: { page, limit },
    });
  }

  // ============================================================================
  // DOCUMENT OPERATIONS (CREATE BY TEXT, LIST, DELETE, STATUS)
  // ============================================================================

  /**
   * Creates a new document by uploading raw text content. Dify automatically chunks & embeds.
   * POST /datasets/{dataset_id}/document/create-by-text
   */
  async createDocumentByText(
    datasetId: string,
    payload: {
      name: string;
      text: string;
      indexing_technique?: 'high_quality' | 'economy';
      process_rule?: { mode: 'automatic' | 'custom'; rules?: Record<string, any> };
    }
  ): Promise<CreateDocumentResponse> {
    if (!datasetId) throw new Error('datasetId is required to create document');
    if (!payload.text) throw new Error('Document text cannot be empty');

    return this.request<CreateDocumentResponse>(`/datasets/${datasetId}/document/create-by-text`, {
      method: 'POST',
      body: {
        name: payload.name,
        text: payload.text,
        indexing_technique: payload.indexing_technique || 'high_quality',
        process_rule: payload.process_rule || { mode: 'automatic' },
      },
    });
  }

  /**
   * Lists documents in a dataset.
   * GET /datasets/{dataset_id}/documents
   */
  async listDocuments(
    datasetId: string,
    params: { page?: number; limit?: number; keyword?: string } = {}
  ): Promise<{ data: DifyDocumentItem[]; has_more: boolean; total: number }> {
    if (!datasetId) throw new Error('datasetId is required to list documents');

    return this.request<{ data: DifyDocumentItem[]; has_more: boolean; total: number }>(
      `/datasets/${datasetId}/documents`,
      {
        method: 'GET',
        queryParams: {
          page: params.page || 1,
          limit: params.limit || 20,
          keyword: params.keyword,
        },
      }
    );
  }

  /**
   * Deletes a document from a dataset.
   * DELETE /datasets/{dataset_id}/documents/{document_id}
   */
  async deleteDocument(datasetId: string, documentId: string): Promise<{ result: string }> {
    if (!datasetId || !documentId) throw new Error('datasetId and documentId are required');

    return this.request<{ result: string }>(`/datasets/${datasetId}/documents/${documentId}`, {
      method: 'DELETE',
    });
  }

  /**
   * Checks indexing status for a batch of documents.
   * GET /datasets/{dataset_id}/documents/{batch}/indexing-status
   */
  async getIndexingStatus(
    datasetId: string,
    batchId: string
  ): Promise<{ data: { id: string; indexing_status: string; completed_at?: number }[] }> {
    if (!datasetId || !batchId) throw new Error('datasetId and batchId are required');

    return this.request<{ data: { id: string; indexing_status: string; completed_at?: number }[] }>(
      `/datasets/${datasetId}/documents/${batchId}/indexing-status`,
      { method: 'GET' }
    );
  }

  // ============================================================================
  // RETRIEVAL & HIT-TESTING
  // ============================================================================

  /**
   * Retrieves semantically relevant text segments from a Dify Knowledge Base.
   * POST /datasets/{dataset_id}/retrieve
   */
  async retrieveSegments(
    datasetId: string,
    query: string,
    options: RetrieveOptions = {}
  ): Promise<RetrievedSegment[]> {
    if (!datasetId) throw new Error('datasetId is required for retrieval');
    if (!query || query.trim() === '') throw new Error('Search query cannot be empty');

    const topK = options.topK || 5;
    const searchMethod = options.searchMethod || 'semantic_search';

    const response = await this.request<{
      records: Array<{
        segment: {
          id: string;
          position: number;
          document_id: string;
          content: string;
          word_count?: number;
          tokens?: number;
          document?: {
            id: string;
            name: string;
          };
        };
        score: number;
      }>;
    }>(`/datasets/${datasetId}/retrieve`, {
      method: 'POST',
      body: {
        query: query.trim(),
        retrieval_model: {
          search_method: searchMethod,
          reranking_enable: options.rerankingEnable ?? false,
          top_k: topK,
          score_threshold_enabled: options.scoreThreshold !== undefined,
          score_threshold: options.scoreThreshold,
        },
      },
    });

    if (!response || !Array.isArray(response.records)) {
      return [];
    }

    return response.records.map((rec) => ({
      segmentId: rec.segment.id,
      documentId: rec.segment.document_id || rec.segment.document?.id || '',
      documentName: rec.segment.document?.name || 'Untitled Document',
      content: rec.segment.content,
      score: Number(rec.score.toFixed(4)),
      wordCount: rec.segment.word_count,
      tokens: rec.segment.tokens,
      position: rec.segment.position,
    }));
  }
}

export const difyClient = new DifyKnowledgeClient();
