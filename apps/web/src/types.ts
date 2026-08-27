export type StreamStatus = 'idle' | 'authorizing' | 'streaming' | 'completed' | 'error';

export interface SSEEventItem {
  id: string;
  event: string;
  data: any;
  at: number;
  elapsedMs: number;
}

export interface SignalData {
  id?: string;
  category?: string;
  title: string;
  summary: string;
  severity: 'low' | 'medium' | 'high' | 'critical' | string;
  score?: number;
  detectedAt?: string;
}

export interface ReportData {
  id?: string;
  title: string;
  summary: string;
  topics?: string[];
  generatedAt?: string;
}

export interface TokenResponse {
  token: string;
  query_id: string;
  session_id: string;
  expires_in: number;
  expiresAt: string;
  exp: number;
}
