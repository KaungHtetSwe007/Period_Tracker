import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AppConfig } from '../config/env.js';

/**
 * Initializes a per-request Supabase client scoped strictly to the caller's JWT.
 * Row-Level Security (RLS) remains enforced by PostgreSQL on every table query and
 * SECURITY INVOKER RPC call.
 */
export function createUserSupabaseClient(
  config: Pick<AppConfig, 'SUPABASE_URL' | 'SUPABASE_ANON_KEY'>,
  accessToken: string,
): SupabaseClient {
  return createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

/**
 * Initializes a privileged service_role Supabase client.
 * STRICTLY reserved for:
 *  1. Scheduled background notification worker
 *  2. Hard-delete account endpoint (`auth.admin.deleteUser`)
 * NEVER pass this client into regular user request handlers.
 */
export function createAdminSupabaseClient(
  config: Pick<AppConfig, 'SUPABASE_URL' | 'SUPABASE_SERVICE_ROLE_KEY'>,
): SupabaseClient {
  if (!config.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error(
      'SUPABASE_SERVICE_ROLE_KEY is required for background workers and account hard-deletion.',
    );
  }

  return createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
