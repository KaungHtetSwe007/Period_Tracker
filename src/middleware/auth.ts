import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config/env.js';
import type { NotesCipher } from '../crypto/encryption.js';
import { SupabaseTrackerRepository, type TrackerRepository } from '../db/repository.js';
import { createUserSupabaseClient } from '../db/supabase.js';
import { TrackerService } from '../services/tracker-service.js';

export interface AuthContext {
  userId: string;
  accessToken: string;
}

export type AuthResolver = (request: FastifyRequest) => Promise<{
  auth: AuthContext;
  repo: TrackerRepository;
}>;

declare module 'fastify' {
  interface FastifyRequest {
    authContext?: AuthContext;
    trackerService?: TrackerService;
  }
}

export function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader) return null;
  const parts = authorizationHeader.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0]?.toLowerCase() !== 'bearer' || !parts[1]) {
    return null;
  }
  return parts[1];
}

/**
 * Default production auth resolver:
 * Verifies the Supabase JWT via per-request user-scoped Supabase client and creates
 * an RLS-enforced SupabaseTrackerRepository bound to that exact JWT.
 */
export function createSupabaseAuthResolver(config: AppConfig): AuthResolver {
  return async (request: FastifyRequest) => {
    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      const err = new Error('Missing or invalid Authorization Bearer token');
      (err as Error & { statusCode?: number }).statusCode = 401;
      throw err;
    }

    const userClient = createUserSupabaseClient(config, token);
    const { data, error } = await userClient.auth.getUser(token);

    if (error || !data.user) {
      const err = new Error('Invalid or expired authentication token');
      (err as Error & { statusCode?: number }).statusCode = 401;
      throw err;
    }

    const userId = data.user.id;
    return {
      auth: { userId, accessToken: token },
      repo: new SupabaseTrackerRepository(userClient, userId),
    };
  };
}

export function createAuthPreHandler(resolver: AuthResolver, cipher: NotesCipher) {
  return async function authPreHandler(request: FastifyRequest, reply: FastifyReply) {
    try {
      const { auth, repo } = await resolver(request);
      request.authContext = auth;
      request.trackerService = new TrackerService(repo, cipher, auth.userId);
    } catch (err) {
      const statusCode =
        typeof err === 'object' &&
        err !== null &&
        'statusCode' in err &&
        typeof (err as { statusCode: unknown }).statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 401;
      return reply.code(statusCode).send({
        error: 'Unauthorized',
        message: err instanceof Error ? err.message : 'Authentication failed',
      });
    }
  };
}
