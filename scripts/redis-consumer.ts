/**
 * Day 11 — Redis Streams consumer (signal/report)
 * Subscribes to "signals" and "reports" via xread BLOCK 5000
 * Logs: [SIGNAL] title, severity, confidence
 *       [REPORT] title, confidence
 * Graceful shutdown on Ctrl+C
 */
import { config } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const envPaths = [
  path.resolve(__dirname, '../.env'),
  path.resolve(__dirname, '../apps/agent/.env'),
  path.resolve(process.cwd(), '.env'),
];
for (const p of envPaths) {
  if (existsSync(p)) config({ path: p, override: true });
}
import { Redis } from '@upstash/redis';

const REDIS_URL = process.env.REDIS_URL || '';
const REDIS_TOKEN = process.env.REDIS_TOKEN || '';

function isMock(): boolean {
  return !REDIS_URL || !REDIS_TOKEN || REDIS_URL.includes('example') || REDIS_TOKEN.includes('example');
}

if (isMock()) {
  console.log('⚠️ [Redis Consumer] REDIS not configured (placeholder) — running in mock mode');
  console.log('   Set REDIS_URL and REDIS_TOKEN in .env to enable live consumer');
  console.log('   Mock mode: will not receive real events, but exits gracefully');
  // Keep process alive for a bit to show mock mode, then exit
  console.log('Mock mode: no streams to read, exiting in 2s...');
  setTimeout(() => {
    console.log('Mock consumer exiting (no live Redis)');
    process.exit(0);
  }, 2000);
} else {
  const redis = new Redis({ url: REDIS_URL, token: REDIS_TOKEN });
  let shuttingDown = false;
  let lastIds: Record<string, string> = { signals: '$', reports: '$' };

  // On first run, show existing length
  (async () => {
    try {
      const lenS = await (redis as any).xlen('signals');
      const lenR = await (redis as any).xlen('reports');
      console.log(`[Consumer] Connected to Upstash Redis`);
      console.log(`[Consumer] Current XLEN signals=${lenS} reports=${lenR}`);
      // Start from $ (new messages only) to avoid replaying old
      console.log(`[Consumer] Listening on streams "signals" and "reports" (BLOCK 5000)...`);
      console.log(`Press Ctrl+C to stop`);
    } catch (e: any) {
      console.error(`[Consumer] Failed to get XLEN: ${e.message}`);
    }
  })();

  process.on('SIGINT', () => {
    console.log('\n[Consumer] Shutting down gracefully (SIGINT)...');
    shuttingDown = true;
    setTimeout(() => {
      console.log('[Consumer] Exited');
      process.exit(0);
    }, 500);
  });
  process.on('SIGTERM', () => {
    console.log('\n[Consumer] SIGTERM received, shutting down...');
    shuttingDown = true;
    setTimeout(() => process.exit(0), 500);
  });

  function parseFields(rawFields: any): Record<string, any> {
    if (!rawFields) return {};
    if (typeof rawFields === 'object' && !Array.isArray(rawFields)) {
      return rawFields;
    }
    if (Array.isArray(rawFields)) {
      const res: Record<string, any> = {};
      for (let i = 0; i < rawFields.length; i += 2) {
        res[rawFields[i]] = rawFields[i + 1];
      }
      return res;
    }
    return {};
  }

  async function poll() {
    while (!shuttingDown) {
      try {
        let res: any = null;
        try {
          res = await redis.xread(['signals', 'reports'], [lastIds.signals, lastIds.reports], {
            blockMS: 5000,
            count: 10,
          });
        } catch (e: any) {
          await new Promise((r) => setTimeout(r, 1000));
          continue;
        }

        if (!res || !Array.isArray(res)) continue;
        for (const streamEntry of res) {
          const streamName: string = (streamEntry as any)[0] || (streamEntry as any).stream || '';
          const messages: any[] = (streamEntry as any)[1] || (streamEntry as any).messages || [];
          for (const msg of messages) {
            const id: string = Array.isArray(msg) ? msg[0] : msg.id;
            const rawFields = Array.isArray(msg) ? msg[1] : (msg.fields || msg.fieldValues || msg);
            const fields = parseFields(rawFields);

            if (streamName === 'signals' || String(streamName).includes('signals')) lastIds.signals = id;
            if (streamName === 'reports' || String(streamName).includes('reports')) lastIds.reports = id;

            const ts = new Date().toISOString();
            if (String(streamName).includes('signals')) {
              const title = fields.title || 'unknown';
              const severity = fields.severity || 'unknown';
              const confidence = fields.confidence || '0';
              const signalId = fields.signalId || id;
              console.log(`[${ts}] [SIGNAL] id=${signalId} title="${title}" severity=${severity} confidence=${confidence}`);
              if (fields.summary) console.log(`         summary: ${String(fields.summary).slice(0, 200)}`);
              if (fields.evidence) {
                try {
                  const ev = typeof fields.evidence === 'string' ? JSON.parse(fields.evidence) : fields.evidence;
                  console.log(`         evidence: ${Array.isArray(ev) ? ev.length + ' items' : String(ev).slice(0, 150)}`);
                } catch {}
              }
            } else if (String(streamName).includes('reports')) {
              const title = fields.title || 'unknown';
              const confidence = fields.confidence || '0';
              const reportId = fields.reportId || id;
              console.log(`[${ts}] [REPORT] id=${reportId} title="${title}" confidence=${confidence}`);
              if (fields.summary) console.log(`         summary: ${String(fields.summary).slice(0, 200)}`);
            }
          }
        }
      } catch (err: any) {
        if (shuttingDown) break;
        console.error(`[Consumer] poll error: ${String(err?.message || err).slice(0, 300)}`);
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }

  poll();
}
