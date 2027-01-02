import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import { createUserSupabaseClient } from '../db/supabase.js';
import { isValidIsoDate } from '../engine/date-math.js';

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD calendar date')
  .refine(isValidIsoDate, 'Invalid calendar date');

const flowLevelSchema = z.enum(['none', 'spotting', 'light', 'medium', 'heavy']);
const lhResultSchema = z.enum(['negative', 'positive', 'peak']);
const lifeStageModeSchema = z.enum([
  'tracking',
  'trying_to_conceive',
  'pregnant',
  'postpartum',
  'perimenopause',
]);
const pushPlatformSchema = z.enum(['ios', 'android', 'web']);

const upsertLogBodySchema = z.object({
  date: isoDateSchema,
  flow_level: flowLevelSchema.optional().default('none'),
  symptoms: z.array(z.string().trim().min(1).max(64)).max(50).optional().default([]),
  mood: z.string().trim().max(64).nullable().optional(),
  bbt_c: z.number().min(34.0).max(42.0).nullable().optional(),
  lh_result: lhResultSchema.nullable().optional(),
  notes: z.string().max(10_000).nullable().optional(),
  reference_date: isoDateSchema.optional(),
});

const putLogBodySchema = z.object({
  flow_level: flowLevelSchema.optional().default('none'),
  symptoms: z.array(z.string().trim().min(1).max(64)).max(50).optional().default([]),
  mood: z.string().trim().max(64).nullable().optional().default(null),
  bbt_c: z.number().min(34.0).max(42.0).nullable().optional().default(null),
  lh_result: lhResultSchema.nullable().optional().default(null),
  notes: z.string().max(10_000).nullable().optional().default(null),
  reference_date: isoDateSchema.optional(),
});

const patchLogBodySchema = z
  .object({
    flow_level: flowLevelSchema.optional(),
    symptoms: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
    mood: z.string().trim().max(64).nullable().optional(),
    bbt_c: z.number().min(34.0).max(42.0).nullable().optional(),
    lh_result: lhResultSchema.nullable().optional(),
    notes: z.string().max(10_000).nullable().optional(),
    reference_date: isoDateSchema.optional(),
  })
  .refine(
    (obj) =>
      obj.flow_level !== undefined ||
      obj.symptoms !== undefined ||
      obj.mood !== undefined ||
      obj.bbt_c !== undefined ||
      obj.lh_result !== undefined ||
      obj.notes !== undefined,
    { message: 'At least one daily log field must be provided for PATCH' },
  );

const dateParamSchema = z.object({
  date: isoDateSchema,
});

const listLogsQuerySchema = z
  .object({
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: '`from` date must be on or before `to` date',
  });

const deleteLogParamsSchema = z.object({
  date: isoDateSchema,
});

const deleteLogQuerySchema = z.object({
  reference_date: isoDateSchema.optional(),
});

const dashboardQuerySchema = z.object({
  date: isoDateSchema.optional(),
});

const patchCycleParamsSchema = z.object({
  id: z.string().uuid('Cycle ID must be a valid UUID'),
});

const patchCycleBodySchema = z.object({
  is_excluded: z.boolean(),
});

const insightsQuerySchema = z.object({
  lookback_cycles: z.coerce.number().int().min(1).max(36).optional().default(12),
});

const avatarColorSchema = z.enum(['rose', 'sage', 'iris', 'ochre', 'slate']);

const patchProfileBodySchema = z
  .object({
    display_name: z.string().trim().max(60).nullable().optional(),
    birth_year: z.number().int().min(1940).max(2020).nullable().optional(),
    avatar_color: avatarColorSchema.optional(),
    avatar_url: z.string().url().max(2000).nullable().optional(),
    timezone: z
      .string()
      .min(1)
      .max(64)
      .refine(
        (tz) => {
          try {
            Intl.DateTimeFormat('en-US', { timeZone: tz });
            return true;
          } catch {
            return false;
          }
        },
        { message: 'Invalid IANA timezone identifier' },
      )
      .optional(),
    mode: lifeStageModeSchema.optional(),
    baseline_cycle_len: z.number().int().min(15).max(90).optional(),
    baseline_period_len: z.number().int().min(1).max(15).optional(),
    luteal_len: z.number().int().min(8).max(20).optional(),
    notification_hour: z.number().int().min(0).max(23).optional(),
    discreet_notifications: z.boolean().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'At least one profile field must be provided',
  });

const upsertPushTokenBodySchema = z.object({
  token: z.string().min(10).max(4096),
  platform: pushPlatformSchema,
  reminder_days_before: z.number().int().min(0).max(14).optional().default(2),
  custom_message: z.string().trim().max(160).nullable().optional().default(null),
  enabled: z.boolean().optional().default(true),
});

const deletePushTokenParamsSchema = z.object({
  id: z.string().uuid('Push token ID must be a valid UUID'),
});

const exportQuerySchema = z.object({
  format: z.enum(['json', 'csv']).optional().default('json'),
});

const deleteAccountBodySchema = z.object({
  confirm: z.literal('DELETE_MY_ACCOUNT'),
});

export interface V1RoutesOptions {
  config: AppConfig;
  authPreHandler: (request: any, reply: any) => Promise<void>;
  hardDeleteAccount: (userId: string, accessToken: string) => Promise<void>;
  userRateLimit?: {
    max: number;
    timeWindow: number;
  };
}

export async function registerV1Routes(
  app: FastifyInstance,
  options: V1RoutesOptions,
): Promise<void> {
  app.register(
    async function v1Scope(v1) {
      // Authenticate FIRST so per-user rate limiting has a verified `authContext.userId`
      v1.addHook('preHandler', options.authPreHandler);

      // P1 Fix #3: Per-authenticated-user rate limiting isolated from global IP rate limiting
      if (options.userRateLimit) {
        await v1.register(rateLimit, {
          hook: 'preHandler',
          max: options.userRateLimit.max,
          timeWindow: options.userRateLimit.timeWindow,
          keyGenerator: (req) => `user:${req.authContext?.userId ?? req.ip}`,
        });
      }

      // POST /v1/logs — Full upsert daily log, synchronously run cycle engine, return updated dashboard
      v1.post('/logs', async (request, reply) => {
        const body = upsertLogBodySchema.parse(request.body);
        const result = await request.trackerService!.upsertLog(body);
        return reply.code(200).send(result);
      });

      // PUT /v1/logs/:date — Explicit full replacement of a daily log (resets omitted optional fields)
      v1.put('/logs/:date', async (request, reply) => {
        const params = dateParamSchema.parse(request.params);
        const body = putLogBodySchema.parse(request.body);
        const result = await request.trackerService!.upsertLog({
          date: params.date,
          ...body,
        });
        return reply.code(200).send(result);
      });

      // PATCH /v1/logs/:date — True partial update (omitted fields preserve existing DB values)
      v1.patch('/logs/:date', async (request, reply) => {
        const params = dateParamSchema.parse(request.params);
        const body = patchLogBodySchema.parse(request.body);
        const result = await request.trackerService!.patchLog(params.date, body);
        return reply.code(200).send(result);
      });

      // GET /v1/logs?from=YYYY-MM-DD&to=YYYY-MM-DD
      v1.get('/logs', async (request, reply) => {
        const query = listLogsQuerySchema.parse(request.query);
        const logs = await request.trackerService!.listLogs(query.from, query.to);
        return reply.code(200).send({ logs });
      });

      // DELETE /v1/logs/:date — Remove daily log, synchronously re-run cycle engine
      v1.delete('/logs/:date', async (request, reply) => {
        const params = deleteLogParamsSchema.parse(request.params);
        const query = deleteLogQuerySchema.parse(request.query);
        const result = await request.trackerService!.deleteLog(params.date, query.reference_date);
        return reply.code(200).send(result);
      });

      // GET /v1/dashboard?date=YYYY-MM-DD
      v1.get('/dashboard', async (request, reply) => {
        const query = dashboardQuerySchema.parse(request.query);
        const dashboard = await request.trackerService!.getDashboard(query.date);
        return reply.code(200).send(dashboard);
      });

      // GET /v1/cycles
      v1.get('/cycles', async (request, reply) => {
        const cycles = await request.trackerService!.listCycles();
        return reply.code(200).send({ cycles });
      });

      // PATCH /v1/cycles/:id — Exclude/re-include an anomalous cycle and recompute predictions
      v1.patch('/cycles/:id', async (request, reply) => {
        const params = patchCycleParamsSchema.parse(request.params);
        const body = patchCycleBodySchema.parse(request.body);
        const result = await request.trackerService!.setCycleExcluded(params.id, body.is_excluded);
        if (!result) {
          return reply.code(404).send({
            error: 'NotFound',
            message: `Cycle ${params.id} was not found`,
          });
        }
        return reply.code(200).send(result);
      });

      // GET /v1/insights?lookback_cycles=12
      v1.get('/insights', async (request, reply) => {
        const query = insightsQuerySchema.parse(request.query);
        const insights = await request.trackerService!.getInsights(query.lookback_cycles);
        return reply.code(200).send(insights);
      });

      // GET /v1/profile
      v1.get('/profile', async (request, reply) => {
        const profile = await request.trackerService!.getProfile();
        return reply.code(200).send({ profile });
      });

      // PATCH /v1/profile
      v1.patch('/profile', async (request, reply) => {
        const body = patchProfileBodySchema.parse(request.body);
        const result = await request.trackerService!.updateProfile(body);
        return reply.code(200).send(result);
      });

      // GET /v1/messages/unread — Fetch unread gift pop-up messages for Win (RLS-enforced)
      v1.get('/messages/unread', async (request, reply) => {
        const userClient = createUserSupabaseClient(
          options.config,
          request.authContext!.accessToken,
        );
        const { data, error } = await userClient
          .from('gift_messages')
          .select('id, title, body, is_read, created_at')
          .eq('is_read', false)
          .order('created_at', { ascending: false })
          .limit(10);

        if (error) {
          return reply.code(500).send({ error: 'DatabaseError', message: error.message });
        }
        return reply.code(200).send({ messages: data ?? [] });
      });

      // POST /v1/messages/:id/read — Mark a gift pop-up message as read
      v1.post('/messages/:id/read', async (request, reply) => {
        const params = z.object({ id: z.string().uuid() }).parse(request.params);
        const userClient = createUserSupabaseClient(
          options.config,
          request.authContext!.accessToken,
        );
        const { error } = await userClient
          .from('gift_messages')
          .update({ is_read: true, read_at: new Date().toISOString() })
          .eq('id', params.id);

        if (error) {
          return reply.code(500).send({ error: 'DatabaseError', message: error.message });
        }
        return reply.code(200).send({ read: true });
      });

      // POST /v1/comfort — Win taps a Comfort Button or redeems a Coupon -> visible in /admin
      v1.post('/comfort', async (request, reply) => {
        const body = z
          .object({
            request_type: z.string().trim().min(1).max(64),
            label: z.string().trim().min(1).max(120),
          })
          .parse(request.body);

        const userClient = createUserSupabaseClient(
          options.config,
          request.authContext!.accessToken,
        );
        const { data, error } = await userClient
          .from('comfort_requests')
          .insert({
            user_id: request.authContext!.userId,
            request_type: body.request_type,
            label: body.label,
          })
          .select('id, request_type, label, is_done, created_at')
          .single();

        if (error) {
          return reply.code(500).send({ error: 'DatabaseError', message: error.message });
        }
        return reply.code(201).send({ comfort: data });
      });

      // GET /v1/push-tokens
      v1.get('/push-tokens', async (request, reply) => {
        const push_tokens = await request.trackerService!.listPushTokens();
        return reply.code(200).send({ push_tokens });
      });

      // POST /v1/push-tokens
      v1.post('/push-tokens', async (request, reply) => {
        const body = upsertPushTokenBodySchema.parse(request.body);
        const push_token = await request.trackerService!.registerPushToken(body);
        return reply.code(201).send({ push_token });
      });

      // DELETE /v1/push-tokens/:id
      v1.delete('/push-tokens/:id', async (request, reply) => {
        const params = deletePushTokenParamsSchema.parse(request.params);
        const deleted = await request.trackerService!.deletePushToken(params.id);
        if (!deleted) {
          return reply.code(404).send({
            error: 'NotFound',
            message: `Push token ${params.id} was not found`,
          });
        }
        return reply.code(200).send({ deleted: true });
      });

      // GET /v1/export?format=json|csv — One-click data portability export (strict no-cache headers)
      v1.get('/export', async (request, reply) => {
        const query = exportQuerySchema.parse(request.query);
        const dateStamp = new Date().toISOString().slice(0, 10);

        reply
          .header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
          .header('Pragma', 'no-cache')
          .header('Expires', '0')
          .header('X-Content-Type-Options', 'nosniff');

        if (query.format === 'csv') {
          const csv = await request.trackerService!.exportCsv();
          return reply
            .code(200)
            .header('Content-Type', 'text/csv; charset=utf-8')
            .header(
              'Content-Disposition',
              `attachment; filename="period-tracker-logs-${dateStamp}.csv"`,
            )
            .send(csv);
        }

        const payload = await request.trackerService!.exportJson();
        return reply
          .code(200)
          .header('Content-Type', 'application/json; charset=utf-8')
          .header(
            'Content-Disposition',
            `attachment; filename="period-tracker-export-${dateStamp}.json"`,
          )
          .send(payload);
      });

      // DELETE /v1/account — Permanent cascading hard-delete across all tables & auth.users
      v1.delete('/account', async (request, reply) => {
        deleteAccountBodySchema.parse(request.body);
        const { userId, accessToken } = request.authContext!;
        await options.hardDeleteAccount(userId, accessToken);
        return reply.code(200).send({
          deleted: true,
          message: 'Account and all associated health records have been permanently deleted.',
        });
      });
    },
    { prefix: '/v1' },
  );
}
