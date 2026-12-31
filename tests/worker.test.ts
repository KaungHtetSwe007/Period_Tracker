import { describe, expect, it, vi } from 'vitest';
import type { DueReminderRow } from '../src/types/domain.js';
import { buildReminderCopy, runReminderBatch } from '../src/worker/notification-worker.js';
import type { NotificationProvider, PushNotificationPayload } from '../src/worker/providers.js';

const baseReminder: DueReminderRow = {
  push_token_id: 'tok-1',
  user_id: 'user-1',
  token: 'fcm-device-token-1234567890',
  platform: 'android',
  reminder_days_before: 2,
  custom_message: 'Your period starts in {{days}} days! Pack pads.',
  discreet_notifications: true,
  next_period_start: '2026-06-10',
  timezone: 'Asia/Yangon',
  user_local_date: '2026-06-08',
};

describe('Notification Worker — P0 Discreet Mode & P2 Atomic Multi-Worker Claims', () => {
  it('P0 regression: discreet_notifications=true ALWAYS suppresses custom_message', () => {
    const copy = buildReminderCopy({
      ...baseReminder,
      discreet_notifications: true,
      custom_message: 'Period starting in {{days}} days — cramps warning!',
    });

    expect(copy.title).toBe('Calendar Reminder');
    expect(copy.body).toBe('Upcoming event in 2 days.');
    expect(copy.body.toLowerCase()).not.toContain('period');
    expect(copy.body.toLowerCase()).not.toContain('cramps');
    expect(copy.title.toLowerCase()).not.toContain('period');
  });

  it('uses custom_message only when discreet_notifications=false', () => {
    const copy = buildReminderCopy({
      ...baseReminder,
      discreet_notifications: false,
      custom_message: 'Heads up: cycle starts in {{days}} days',
    });

    expect(copy.title).toBe('Reminder');
    expect(copy.body).toBe('Heads up: cycle starts in 2 days');
  });

  it('falls back to standard non-discreet copy when discreet=false and custom_message=null', () => {
    const copy = buildReminderCopy({
      ...baseReminder,
      discreet_notifications: false,
      custom_message: null,
      reminder_days_before: 0,
    });

    expect(copy.title).toBe('Cycle Forecast');
    expect(copy.body).toBe('Your predicted cycle is expected to begin today.');
  });

  it('prevents duplicate sends across two concurrent workers using atomic claims & releases failed claims', async () => {
    // Simulated atomic DB state matching Postgres FOR UPDATE SKIP LOCKED + lease
    const rows = [
      { ...baseReminder, push_token_id: 'tok-ok', token: 'token-ok-000001' },
      { ...baseReminder, push_token_id: 'tok-fail', token: 'token-fail-000002' },
    ];
    const claimed = new Set<string>();
    const markedSent = new Set<string>();
    const releasedClaims: string[] = [];

    const mockAdminClient = {
      rpc: vi.fn(async (fnName: string, params?: Record<string, unknown>) => {
        if (fnName === 'claim_due_period_reminders') {
          const batch = rows.filter(
            (r) => !claimed.has(r.push_token_id) && !markedSent.has(r.push_token_id),
          );
          for (const r of batch) claimed.add(r.push_token_id);
          return { data: batch, error: null };
        }
        if (fnName === 'mark_reminders_sent') {
          const ids = (params?.p_token_ids as string[]) ?? [];
          for (const id of ids) {
            markedSent.add(id);
            claimed.delete(id);
          }
          return { data: ids.length, error: null };
        }
        if (fnName === 'release_reminder_claims') {
          const ids = (params?.p_token_ids as string[]) ?? [];
          for (const id of ids) {
            claimed.delete(id);
            releasedClaims.push(id);
          }
          return { data: ids.length, error: null };
        }
        return { data: null, error: { message: `Unexpected RPC ${fnName}` } };
      }),
    };

    const delivered: PushNotificationPayload[] = [];
    const provider: NotificationProvider = {
      async send(payload) {
        if (payload.token.includes('fail')) {
          return { success: false, error: 'Transient 503' };
        }
        delivered.push(payload);
        return { success: true, providerMessageId: 'msg-1' };
      },
    };

    // Launch two workers concurrently on the same tick
    const [report1, report2] = await Promise.all([
      runReminderBatch(mockAdminClient as any, provider, new Date('2026-06-08T02:30:00Z')),
      runReminderBatch(mockAdminClient as any, provider, new Date('2026-06-08T02:30:00Z')),
    ]);

    // Exactly ONE worker claimed the 2 due rows; the second got 0 (zero duplicates!)
    expect(report1.dueCount + report2.dueCount).toBe(2);
    expect(report1.sentCount + report2.sentCount).toBe(1);
    expect(report1.failedCount + report2.failedCount).toBe(1);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]?.body).toBe('Upcoming event in 2 days.');
    expect(markedSent.has('tok-ok')).toBe(true);
    expect(releasedClaims).toEqual(['tok-fail']);
  });
});
