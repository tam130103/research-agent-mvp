import { Redis } from '@upstash/redis';
import { env } from '../config/env.js';

export const STREAMS = {
  SIGNALS: 'signals',
  REPORTS: 'reports',
} as const;

let redisInstance: Redis | null = null;
let warnedMock = false;

export function isPlaceholderRedis(url?: string, token?: string): boolean {
  if (!url || !token) return true;
  const u = url.toLowerCase();
  const t = token.toLowerCase();
  return (
    u.includes('example') ||
    u.includes('placeholder') ||
    u.includes('your-database') ||
    u.includes('replace_with_') ||
    u.startsWith('<') ||
    t.includes('example') ||
    t.includes('placeholder') ||
    t.includes('replace_with_') ||
    t.includes('change-in-production') ||
    t.startsWith('<')
  );
}

function isMock(): boolean {
  const url = env.REDIS_URL || process.env.REDIS_URL || '';
  const token = env.REDIS_TOKEN || process.env.REDIS_TOKEN || '';
  return isPlaceholderRedis(url, token);
}

function getRedis(): Redis | null {
  if (isMock()) {
    if (!warnedMock) {
      console.warn('⚠️ [Redis Streams] REDIS not configured (placeholder) — running in mock mode (no real xadd)');
      warnedMock = true;
    }
    return null;
  }
  if (redisInstance) return redisInstance;
  // Upstash REST client is stateless, safe to create per process
  redisInstance = new Redis({
    url: env.REDIS_URL!,
    token: env.REDIS_TOKEN!,
  });
  return redisInstance;
}

export interface SignalDetectedPayload {
  signalId: string;
  signalType: string;
  title: string;
  summary: string;
  severity: string;
  confidence: number;
  evidence: string; // JSON stringified EvidenceItem[]
  detectedAt: string;
}

export interface ReportGeneratedPayload {
  reportId: string;
  title: string;
  summary: string;
  confidence: number;
  createdAt: string;
}

/**
 * Publish signal.detected to Redis Stream "signals" with MAXLEN ~1000
 * Uses xadd + xtrim fallback for Upstash compatibility
 */
export async function publishSignalDetected(payload: SignalDetectedPayload): Promise<string | null> {
  const redis = getRedis();
  if (!redis) {
    console.log(`[MOCK][SIGNAL] ${payload.title} severity=${payload.severity} confidence=${payload.confidence}`);
    return `mock-${Date.now()}`;
  }
  const fields: Record<string, string> = {
    signalId: payload.signalId,
    signalType: payload.signalType,
    title: payload.title,
    summary: payload.summary,
    severity: payload.severity,
    confidence: String(payload.confidence),
    evidence: payload.evidence,
    detectedAt: payload.detectedAt,
  };
  try {
    // Try MAXLEN ~1000 trim via xadd options (Upstash supports MAXLEN approx)
    // Upstash xadd signature: xadd(key, id, fields) — need to test maxlen support
    // We use pipeline: xadd then xtrim to guarantee maxlen
    const id = (await (redis as any).xadd(STREAMS.SIGNALS, '*', fields)) as string;
    // Best-effort trim (non-blocking)
    try {
      await (redis as any).xtrim(STREAMS.SIGNALS, 'MAXLEN', '~', 1000);
    } catch {}
    console.log(`✅ [Redis Streams] published signal.detected id=${id} signalId=${payload.signalId}`);
    return id;
  } catch (err: any) {
    console.warn(`⚠️ [Redis Streams] publishSignalDetected failed: ${String(err?.message || err).slice(0, 300)}`);
    return null;
  }
}

export async function publishReportGenerated(payload: ReportGeneratedPayload): Promise<string | null> {
  const redis = getRedis();
  if (!redis) {
    console.log(`[MOCK][REPORT] ${payload.title} confidence=${payload.confidence}`);
    return `mock-${Date.now()}`;
  }
  const fields: Record<string, string> = {
    reportId: payload.reportId,
    title: payload.title,
    summary: payload.summary,
    confidence: String(payload.confidence),
    createdAt: payload.createdAt,
  };
  try {
    const id = (await (redis as any).xadd(STREAMS.REPORTS, '*', fields)) as string;
    try {
      await (redis as any).xtrim(STREAMS.REPORTS, 'MAXLEN', '~', 1000);
    } catch {}
    console.log(`✅ [Redis Streams] published report.generated id=${id} reportId=${payload.reportId}`);
    return id;
  } catch (err: any) {
    console.warn(`⚠️ [Redis Streams] publishReportGenerated failed: ${String(err?.message || err).slice(0, 300)}`);
    return null;
  }
}

// Helpers for tests / verification
export async function getStreamLen(stream: string): Promise<number | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    return await (redis as any).xlen(stream);
  } catch { return null; }
}

export async function getStreamRange(stream: string, start = '-', end = '+', count = 5): Promise<any[] | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    return await (redis as any).xrange(stream, start, end, count);
  } catch { return null; }
}

export function isRedisMock(): boolean {
  return isMock();
}

export async function checkRedisHealth(): Promise<{ status: 'connected' | 'mock' | 'unreachable'; latencyMs?: number; error?: string }> {
  if (isMock()) {
    return { status: 'mock' };
  }
  const redis = getRedis();
  if (!redis) return { status: 'mock' };
  const start = Date.now();
  let timer: NodeJS.Timeout | undefined;
  try {
    const pingPromise = redis.ping();
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Redis PING timed out (2000ms)')), 2000);
    });
    await Promise.race([pingPromise, timeoutPromise]);
    return { status: 'connected', latencyMs: Date.now() - start };
  } catch (err: any) {
    return { status: 'unreachable', error: String(err?.message || err).slice(0, 200) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

