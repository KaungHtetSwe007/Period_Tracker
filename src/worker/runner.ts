import 'dotenv/config';
import { loadConfig } from '../config/env.js';
import { createAdminSupabaseClient } from '../db/supabase.js';
import { runReminderBatch } from './notification-worker.js';
import { createNotificationProvider } from './providers.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const adminClient = createAdminSupabaseClient(config);
  const provider = createNotificationProvider(config);
  const runOnce = process.argv.includes('--once');

  const executeTick = async () => {
    try {
      const report = await runReminderBatch(adminClient, provider);
      console.info(
        `[ReminderWorker] checked=${report.checkedAt} due=${report.dueCount} sent=${report.sentCount} failed=${report.failedCount}`,
      );
    } catch (err) {
      console.error('[ReminderWorker] batch error:', err instanceof Error ? err.message : err);
    }
  };

  await executeTick();

  if (runOnce) {
    return;
  }

  console.info(
    `[ReminderWorker] polling every ${config.NOTIFICATION_POLL_INTERVAL_MS} ms (Press Ctrl+C to stop)`,
  );
  const timer = setInterval(() => {
    void executeTick();
  }, config.NOTIFICATION_POLL_INTERVAL_MS);

  const shutdown = () => {
    clearInterval(timer);
    console.info('[ReminderWorker] stopped cleanly.');
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void main();
