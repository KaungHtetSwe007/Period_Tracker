-- ============================================================================
-- Optional Supabase Cloud pg_cron + pg_net Hourly Reminder Trigger
-- Enable pg_cron & pg_net in Supabase Dashboard -> Database -> Extensions,
-- then store your worker webhook URL & secret in Supabase Vault before running.
-- ============================================================================

DO $$
BEGIN
  -- Attempt to enable pg_cron if installed on this PostgreSQL server (e.g. Supabase Cloud)
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Skipping pg_cron extension creation due to insufficient privileges (expected on local non-superuser DBs).';
END
$$;

-- Example Supabase Cloud schedule (uncomment after configuring Vault secrets):
--
-- SELECT cron.schedule(
--   'period-tracker-hourly-reminders',
--   '0 * * * *',
--   $$
--   SELECT net.http_post(
--     url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'reminder_worker_url'),
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'reminder_worker_secret')
--     ),
--     body := jsonb_build_object('triggered_at', NOW())
--   );
--   $$
-- );
