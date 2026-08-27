import { Annotation } from '@langchain/langgraph';

export type AgentIntent = 'trend_analysis' | 'general_research' | 'unknown';

export interface AgentEvent {
  type:
    | 'workflow.started'
    | 'router.completed'
    | 'retrieval.completed'
    | 'signal.detected'
    | 'report.generated'
    | 'workflow.completed';
  timestamp: string;
  node: string;
  data?: Record<string, any>;
}

export interface RetrievedChunk {
  id: string;
  title: string;
  source: string;
  content: string;
  score: number;
  publishedAt?: string;
  metadata?: Record<string, any>;
}

export interface EvidenceItem {
  claim: string;
  sourceTitle: string;
  sourceUrl: string;
  confidence: number;
}

export interface SignalData {
  id: string;
  title: string;
  summary: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  score: number;
  category: string;
  detectedAt: string;
}

export interface ReportData {
  id: string;
  title: string;
  summary: string;
  content: string;
  status: 'draft' | 'generating' | 'published';
  topics: string[];
  keyFindings: string[];
  recommendations: string[];
  generatedAt: string;
}

export interface AlertData {
  id: string;
  title: string;
  message: string;
  status: 'active' | 'triggered' | 'resolved';
  channel: 'in_app' | 'email' | 'slack' | 'webhook';
  severity: 'low' | 'medium' | 'high' | 'critical';
  createdAt: string;
}

/**
 * LangGraph Agent State Annotation schema.
 * Defines state fields and their accumulation / update behaviors.
 */
export const AgentStateAnnotation = Annotation.Root({
  // User identification
  userId: Annotation<string | null>({
    reducer: (_, update) => update ?? null,
    default: () => null,
  }),

  // User input query
  query: Annotation<string>({
    reducer: (_, update) => update,
    default: () => '',
  }),

  // Classified query intent
  intent: Annotation<AgentIntent | null>({
    reducer: (_, update) => update ?? null,
    default: () => null,
  }),

  // Query expanded / optimized for search
  rewrittenQuery: Annotation<string | null>({
    reducer: (_, update) => update ?? null,
    default: () => null,
  }),

  // Retrieved knowledge chunks
  retrievedChunks: Annotation<RetrievedChunk[]>({
    reducer: (current, update) => (update ? [...update] : current),
    default: () => [],
  }),

  // Synthesized evidence items
  evidence: Annotation<EvidenceItem[]>({
    reducer: (current, update) => (update ? [...update] : current),
    default: () => [],
  }),

  // Market / Tech Signal (if detected during trend analysis)
  signal: Annotation<SignalData | null>({
    reducer: (_, update) => update ?? null,
    default: () => null,
  }),

  // Final intelligence report
  report: Annotation<ReportData | null>({
    reducer: (_, update) => update ?? null,
    default: () => null,
  }),

  // Dispatched alert notification
  alert: Annotation<AlertData | null>({
    reducer: (_, update) => update ?? null,
    default: () => null,
  }),

  // Timeline of all emitted agent events (Accumulative reducer)
  events: Annotation<AgentEvent[]>({
    reducer: (current, update) => current.concat(update || []),
    default: () => [],
  }),
});

export type AgentState = typeof AgentStateAnnotation.State;
export type AgentStateUpdate = typeof AgentStateAnnotation.Update;
