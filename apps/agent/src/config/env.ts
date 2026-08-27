import { config } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const envPaths = [
  path.resolve(__dirname, '../../../.env'),
  path.resolve(__dirname, '../../.env'),
  path.resolve(process.cwd(), '.env'),
];

for (const envPath of envPaths) {
  if (existsSync(envPath)) {
    config({ path: envPath, override: true });
  }
}

const PLACEHOLDER_PATTERNS = ['example', 'your-dify', 'REPLACE_WITH', 'change-in-production'];
const isPlaceholder = (v?: string) => !v || PLACEHOLDER_PATTERNS.some((p) => v.toLowerCase().includes(p.toLowerCase()));

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().default(3001),
    DATABASE_URL: z.string().optional().default('postgresql://postgres:postgres@localhost:5432/research_agent'),
    REDIS_URL: z.string().optional().default('https://example-upstash-redis.upstash.io'),
    REDIS_TOKEN: z.string().optional().default('example_token'),
    WORKER_AUTH_SECRET: z.string().optional().default('dev-worker-auth-secret-change-in-production-min-32-chars'),
    AGENT_SSE_SECRET: z.string().optional().default('dev-agent-sse-secret-change-in-production-min-32-chars'),
    APP_ORIGIN: z.string().optional().default('http://localhost:3000'),
    AGENT_ORIGIN: z.string().optional().default('http://localhost:3001'),
    DIFY_BASE_URL: z.string().optional().default('https://api.dify.ai/v1'),
    DIFY_API_KEY: z.string().optional(),
    DIFY_DATASET_ID: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      const checks: Array<[string, string | undefined, number]> = [
        ['WORKER_AUTH_SECRET', data.WORKER_AUTH_SECRET, 32],
        ['AGENT_SSE_SECRET', data.AGENT_SSE_SECRET, 32],
        ['DIFY_API_KEY', data.DIFY_API_KEY, 20],
      ];
      for (const [key, val, minLen] of checks) {
        if (!val || val.trim().length < minLen || isPlaceholder(val)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} must be set to a real value (min ${minLen} chars, not a placeholder) in production`,
          });
        }
      }
      if (data.DIFY_BASE_URL && isPlaceholder(data.DIFY_BASE_URL)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['DIFY_BASE_URL'], message: 'DIFY_BASE_URL is a placeholder in production' });
      }
      if (data.REDIS_URL && isPlaceholder(data.REDIS_URL)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['REDIS_URL'], message: 'REDIS_URL must be configured in production (not example_upstash...)' });
      }
    }
  });

const parseEnv = () => {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    console.error('❌ Invalid environment variables:', result.error.flatten().fieldErrors);
    throw new Error('Invalid environment variables configuration');
  }
  return result.data;
};

export const env = parseEnv();
export type Env = z.infer<typeof envSchema>;
