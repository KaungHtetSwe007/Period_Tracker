import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://localhost:5173'),

  SUPABASE_URL: z.string().url('SUPABASE_URL must be a valid URL'),
  SUPABASE_ANON_KEY: z.string().min(10, 'SUPABASE_ANON_KEY is required'),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(10).optional(),

  NOTES_ENCRYPTION_KEY: z
    .string()
    .min(32, 'NOTES_ENCRYPTION_KEY must be a base64-encoded 32-byte key'),
  NOTES_ENCRYPTION_KEY_VERSION: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,16}$/)
    .default('v1'),
  NOTES_ENCRYPTION_PREVIOUS_KEYS: z.string().optional().default(''),

  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(120),
  RATE_LIMIT_IP_MAX: z.coerce.number().int().min(1).default(240),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60_000),
  // Fastify trustProxy: 'false' (default when no reverse proxy), hop count ('1'),
  // 'loopback', or comma-separated trusted proxy IPs/CIDRs (e.g. '127.0.0.1,10.0.0.0/8')
  TRUST_PROXY: z.string().default('false'),

  NOTIFICATION_PROVIDER: z.enum(['console', 'fcm', 'webhook']).default('console'),
  NOTIFICATION_POLL_INTERVAL_MS: z.coerce.number().int().min(10_000).default(300_000),
  FCM_PROJECT_ID: z.string().optional(),
  FCM_ACCESS_TOKEN: z.string().optional(),
  NOTIFICATION_WEBHOOK_URL: z.string().url().optional().or(z.literal('')),
  NOTIFICATION_WEBHOOK_SECRET: z.string().optional(),
  ADMIN_SECRET: z.string().optional().default(''),
});

export type TrustProxyFunction = (address: string, hop: number) => boolean;
export type TrustProxySetting = boolean | string | string[] | TrustProxyFunction;

export type AppConfig = z.infer<typeof envSchema> & {
  corsOriginList: string[];
  previousEncryptionKeys: Record<string, string>;
  trustProxyConfig: TrustProxySetting;
};

export function parseTrustProxy(raw: string): TrustProxySetting {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'false') return false;
  if (trimmed.toLowerCase() === 'true') return true;
  if (/^\d+$/.test(trimmed)) {
    const maxHops = Number(trimmed);
    return (_address: string, hop: number) => hop <= maxHops;
  }
  if (trimmed.includes(',')) {
    return trimmed
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return trimmed;
}

export function parsePreviousKeys(raw: string): Record<string, string> {
  const map: Record<string, string> = {};
  if (!raw.trim()) return map;

  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) {
      throw new Error(
        `Invalid NOTES_ENCRYPTION_PREVIOUS_KEYS entry "${trimmed}". Expected "version:base64key".`,
      );
    }
    const version = trimmed.slice(0, colonIdx).trim();
    const keyB64 = trimmed.slice(colonIdx + 1).trim();
    map[version] = keyB64;
  }
  return map;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.parse(env);
  const corsOriginList = parsed.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  return {
    ...parsed,
    corsOriginList,
    previousEncryptionKeys: parsePreviousKeys(parsed.NOTES_ENCRYPTION_PREVIOUS_KEYS),
    trustProxyConfig: parseTrustProxy(parsed.TRUST_PROXY),
  };
}
