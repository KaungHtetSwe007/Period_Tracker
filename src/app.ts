import compress from '@fastify/compress';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import type { AppConfig } from './config/env.js';
import { NotesCipher } from './crypto/encryption.js';
import { RepositoryError } from './db/repository.js';
import { createAdminSupabaseClient } from './db/supabase.js';
import {
  createAuthPreHandler,
  createSupabaseAuthResolver,
  type AuthResolver,
} from './middleware/auth.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerV1Routes } from './routes/v1.js';

export interface BuildAppOptions {
  config: AppConfig;
  authResolver?: AuthResolver;
  hardDeleteAccount?: (userId: string, accessToken: string) => Promise<void>;
  disableRateLimit?: boolean;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { config } = options;

  const app = Fastify({
    logger:
      config.NODE_ENV === 'test'
        ? false
        : {
            level: config.LOG_LEVEL,
            // Strict PII & health-data redaction in structured server logs
            redact: {
              paths: [
                'req.headers.authorization',
                'req.headers.cookie',
                '*.notes',
                '*.notes_encrypted',
                '*.token',
                '*.symptoms',
                '*.bbt_c',
                '*.mood',
                '*.flow_level',
              ],
              censor: '[REDACTED]',
            },
          },
    // P0 Fix #2: Only trust configured proxy hops/CIDRs (false by default when no reverse proxy)
    trustProxy: config.trustProxyConfig,
    bodyLimit: 256 * 1024, // 256 KiB cap
    requestIdHeader: 'x-request-id',
  });

  // Security headers
  await app.register(helmet, {
    contentSecurityPolicy: false,
  });

  // CORS
  await app.register(cors, {
    origin: config.corsOriginList.includes('*') ? true : config.corsOriginList,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-Id'],
    credentials: true,
  });

  // Response compression (gzip/br/deflate for JSON/CSV exports and insights)
  await app.register(compress, {
    threshold: 1024,
  });

  // P1 Fix #3: Tier 1 global IP-based rate limit (runs onRequest before authentication)
  if (!options.disableRateLimit) {
    await app.register(rateLimit, {
      hook: 'onRequest',
      max: config.RATE_LIMIT_IP_MAX,
      timeWindow: config.RATE_LIMIT_WINDOW_MS,
      keyGenerator: (req) => `ip:${req.ip}`,
    });
  }

  // Centralized error handling (never leak internal DB details or PII)
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: 'ValidationError',
        message: 'Invalid request payload or query parameters.',
        details: error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }

    if (error instanceof RepositoryError) {
      if (error.statusCode >= 500) {
        request.log.error({ code: error.code }, 'Database repository error');
      }
      return reply.code(error.statusCode).send({
        error: error.statusCode >= 500 ? 'DatabaseError' : 'RequestError',
        message:
          error.statusCode >= 500
            ? 'An internal database error occurred.'
            : error.message,
      });
    }

    const statusCode =
      typeof (error as { statusCode?: unknown }).statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : 500;

    if (statusCode >= 500) {
      request.log.error({ err: error }, 'Unhandled internal error');
      return reply.code(500).send({
        error: 'InternalServerError',
        message: 'An unexpected error occurred.',
      });
    }

    const errObj = error instanceof Error ? error : new Error('Unknown error');
    return reply.code(statusCode).send({
      error: errObj.name || 'Error',
      message: errObj.message,
    });
  });

  // Unauthenticated lightweight root, health & readiness endpoints
  app.get('/', async () => ({
    status: 'ok',
    service: 'win-period-tracker-api',
  }));

  app.get('/health', async () => ({
    status: 'ok',
    service: 'period-tracker-api',
    timestamp: new Date().toISOString(),
  }));

  app.get('/ready', async () => ({
    status: 'ready',
  }));

  // Public latest app release metadata for in-app update prompts
  app.get('/v1/app-version', async (request, reply) => {
    const query = request.query as { platform?: string };
    const platform = query.platform === 'ios' ? 'ios' : 'android';
    if (!config.SUPABASE_SERVICE_ROLE_KEY) {
      return reply.code(200).send({ release: null });
    }
    const adminClient = createAdminSupabaseClient(config);
    const { data, error } = await adminClient
      .from('app_releases')
      .select('platform, latest_version, latest_version_code, download_url, release_notes, force_update, updated_at')
      .eq('platform', platform)
      .maybeSingle();

    if (error) {
      return reply.code(500).send({ error: 'DatabaseError', message: error.message });
    }
    return reply.code(200).send({ release: data ?? null });
  });

  // Friendly bilingual landing page for Supabase Auth email confirmation redirects
  app.get('/auth/confirmed', async (_request, reply) => {
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Win | Email Confirmed</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #FFFBF9; color: #1F1A1D; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { background: #fff; border: 1px solid #F3E5E7; border-radius: 20px; padding: 28px 24px; max-width: 380px; text-align: center; box-shadow: 0 8px 24px rgba(46,16,25,0.08); }
    .icon { width: 56px; height: 56px; border-radius: 28px; background: #D1FAE5; color: #059669; display: inline-flex; align-items: center; justify-content: center; font-size: 28px; margin-bottom: 14px; }
    h1 { font-size: 22px; margin: 0 0 8px; }
    p { font-size: 14px; color: #6B5E65; line-height: 1.6; margin: 6px 0; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">✓</div>
    <h1>Email Confirmed</h1>
    <p>အီးမေးလ် အတည်ပြုပြီးပါပြီ။</p>
    <p>You can now return to the <strong>Win</strong> app and sign in.</p>
    <p><strong>Win</strong> App ထဲပြန်ဝင်ပြီး Sign In လုပ်နိုင်ပါပြီ။</p>
  </div>
</body>
</html>`;
    return reply.code(200).header('Content-Type', 'text/html; charset=utf-8').send(html);
  });

  const cipher = new NotesCipher({
    activeKeyVersion: config.NOTES_ENCRYPTION_KEY_VERSION,
    activeKeyBase64: config.NOTES_ENCRYPTION_KEY,
    previousKeysBase64: config.previousEncryptionKeys,
  });

  const authResolver = options.authResolver ?? createSupabaseAuthResolver(config);
  const authPreHandler = createAuthPreHandler(authResolver, cipher);

  const hardDeleteAccount =
    options.hardDeleteAccount ??
    (async (userId: string, accessToken: string) => {
      const adminClient = createAdminSupabaseClient(config);
      // Revoke active sessions first before permanently deleting auth.users
      await adminClient.auth.admin.signOut(accessToken, 'global').catch(() => undefined);
      const { error } = await adminClient.auth.admin.deleteUser(userId);
      if (error) {
        throw new RepositoryError(`Account deletion failed: ${error.message}`, 500);
      }
    });

  await registerAdminRoutes(app, config);

  await registerV1Routes(app, {
    config,
    authPreHandler,
    hardDeleteAccount,
    userRateLimit: options.disableRateLimit
      ? undefined
      : {
          max: config.RATE_LIMIT_MAX,
          timeWindow: config.RATE_LIMIT_WINDOW_MS,
        },
  });

  return app;
}
