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
 * Formats lock-screen-safe discreet notification copy.
 * When `discreet_notifications` is true, never includes explicit menstrual/health terms.
 */
export function buildReminderCopy(reminder: DueReminderRow): { title: string; body: string } {
  const days = reminder.reminder_days_before;
  const daysPhrase = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;

  if (reminder.custom_message && reminder.custom_message.trim().length > 0) {
    const rendered = reminder.custom_message
      .trim()
      .replace(/\{\{\s*days\s*\}\}/gi, String(days));
    return {
      title: 'Reminder',
      body: rendered,
    };
  }

  if (reminder.discreet_notifications) {
    return {
      title: 'Calendar Reminder',
      body: days === 0 ? 'Upcoming event is today.' : `Upcoming event ${daysPhrase}.`,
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
 * 1. Calls `get_due_period_reminders(now)` (evaluates local time per user timezone)
 * 2. Dispatches push notifications with bounded concurrency
 * 3. Batch-marks delivered reminders via `mark_reminders_sent` for idempotency
 */
export async function runReminderBatch(
  adminClient: SupabaseClient,
  provider: NotificationProvider,
  now: Date = new Date(),
  concurrency = 10,
): Promise<ReminderBatchReport> {
  const checkedAt = now.toISOString();

  const { data, error } = await adminClient.rpc('get_due_period_reminders', {
    p_utc_now: checkedAt,
  });

  if (error) {
    throw new Error(`Failed to fetch due reminders: ${error.message}`);
  }

  const dueReminders = (data ?? []) as DueReminderRow[];
  if (dueReminders.length === 0) {
    return { checkedAt, dueCount: 0, sentCount: 0, failedCount: 0 };
  }

  const succeededTokenIds: string[] = [];
  const succeededTargetDates: string[] = [];
  let failedCount = 0;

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
            failedCount++;
          }
        } catch {
          failedCount++;
        }
      }
    }),
  );

  // Batch-update last_notified_for_date in 1 single SQL call
  if (succeededTokenIds.length > 0) {
    const { error: markError } = await adminClient.rpc('mark_reminders_sent', {
      p_token_ids: succeededTokenIds,
      p_target_dates: succeededTargetDates,
    });
    if (markError) {
      throw new Error(`Failed to mark reminders sent: ${markError.message}`);
    }
  }

  return {
    checkedAt,
    dueCount: dueReminders.length,
    sentCount: succeededTokenIds.length,
    failedCount,
  };
}
