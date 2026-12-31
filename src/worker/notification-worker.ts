import type { SupabaseClient } from '@supabase/supabase-js';
import type { DueReminderRow } from '../types/domain.js';
import type { NotificationProvider, PushNotificationPayload } from './providers.js';

export interface ReminderBatchReport {
  checkedAt: string;
  dueCount: number;
  sentCount: number;
  failedCount: number;
}

/**
 * Formats lock-screen-safe notification copy.
 * PRIVACY RULE (P0): When `discreet_notifications` is true, ALWAYS prioritize
 * generic lock-screen copy and NEVER display `custom_message` (which may contain
 * sensitive health terms saved while discreet mode was off).
 */
export function buildReminderCopy(reminder: DueReminderRow): { title: string; body: string } {
  const days = reminder.reminder_days_before;
  const daysPhrase = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;

  if (reminder.discreet_notifications) {
    return {
      title: 'Calendar Reminder',
      body: days === 0 ? 'Upcoming event is today.' : `Upcoming event ${daysPhrase}.`,
    };
  }

  if (reminder.custom_message && reminder.custom_message.trim().length > 0) {
    const rendered = reminder.custom_message
      .trim()
      .replace(/\{\{\s*days\s*\}\}/gi, String(days));
    return {
      title: 'Reminder',
      body: rendered,
    };
  }

  return {
    title: 'Cycle Forecast',
    body:
      days === 0
        ? 'Your predicted cycle is expected to begin today.'
        : `Your predicted cycle is expected to begin ${daysPhrase}.`,
  };
}

/**
 * Runs a single reminder check cycle using the service_role Supabase client:
 * 1. Atomically claims due reminders via `claim_due_period_reminders` (`FOR UPDATE SKIP LOCKED` + lease)
 *    so multiple horizontally-scaled workers NEVER send duplicate push notifications.
 * 2. Dispatches push notifications with bounded concurrency.
 * 3. Batch-marks delivered reminders via `mark_reminders_sent` (sets `last_notified_for_date` & clears lease)
 *    and immediately releases failed token claims via `release_reminder_claims` for clean retry.
 */
export async function runReminderBatch(
  adminClient: SupabaseClient,
  provider: NotificationProvider,
  now: Date = new Date(),
  concurrency = 10,
  leaseSeconds = 300,
): Promise<ReminderBatchReport> {
  const checkedAt = now.toISOString();

  const { data, error } = await adminClient.rpc('claim_due_period_reminders', {
    p_utc_now: checkedAt,
    p_lease_seconds: leaseSeconds,
    p_batch_limit: 200,
  });

  if (error) {
    throw new Error(`Failed to claim due reminders: ${error.message}`);
  }

  const dueReminders = (data ?? []) as DueReminderRow[];
  if (dueReminders.length === 0) {
    return { checkedAt, dueCount: 0, sentCount: 0, failedCount: 0 };
  }

  const succeededTokenIds: string[] = [];
  const succeededTargetDates: string[] = [];
  const failedTokenIds: string[] = [];

  // Bounded concurrency worker pool for high throughput without overwhelming FCM/APNs
  let cursor = 0;
  const workerCount = Math.min(Math.max(1, concurrency), dueReminders.length);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < dueReminders.length) {
        const idx = cursor++;
        const reminder = dueReminders[idx]!;
        const { title, body } = buildReminderCopy(reminder);

        const payload: PushNotificationPayload = {
          token: reminder.token,
          platform: reminder.platform,
          title,
          body,
          data: {
            type: 'upcoming_reminder',
            target_date: reminder.next_period_start,
            days_before: String(reminder.reminder_days_before),
          },
        };

        try {
          const result = await provider.send(payload);
          if (result.success) {
            succeededTokenIds.push(reminder.push_token_id);
            succeededTargetDates.push(reminder.next_period_start);
          } else {
            failedTokenIds.push(reminder.push_token_id);
          }
        } catch {
          failedTokenIds.push(reminder.push_token_id);
        }
      }
    }),
  );

  // Batch-update last_notified_for_date & release lease for succeeded tokens
  if (succeededTokenIds.length > 0) {
    const { error: markError } = await adminClient.rpc('mark_reminders_sent', {
      p_token_ids: succeededTokenIds,
      p_target_dates: succeededTargetDates,
    });
    if (markError) {
      throw new Error(`Failed to mark reminders sent: ${markError.message}`);
    }
  }

  // Immediately release claims for failed sends so transient errors can retry on next tick
  if (failedTokenIds.length > 0) {
    await adminClient.rpc('release_reminder_claims', {
      p_token_ids: failedTokenIds,
    });
  }

  return {
    checkedAt,
    dueCount: dueReminders.length,
    sentCount: succeededTokenIds.length,
    failedCount: failedTokenIds.length,
  };
}
