/**
 * Notes Encryption Key Rotation Migration & Verification CLI
 *
 * Usage:
 *   1. Generate a new key: `npm run generate:key`
 *   2. Set in `.env`:
 *        NOTES_ENCRYPTION_KEY=<NEW_KEY>
 *        NOTES_ENCRYPTION_KEY_VERSION=v2
 *        NOTES_ENCRYPTION_PREVIOUS_KEYS=v1:<OLD_KEY>
 *   3. Run rotation: `npm run crypto:rotate`
 *   4. Verify 0 rows remain on previous versions before removing OLD_KEY:
 *        `npm run crypto:rotate:check`
 */

import 'dotenv/config';
import { loadConfig } from '../src/config/env.js';
import { NotesCipher } from '../src/crypto/encryption.js';
import { createAdminSupabaseClient } from '../src/db/supabase.js';

interface NoteRow {
  id: string;
  user_id: string;
  log_date: string;
  notes_encrypted: string;
}

async function main(): Promise<void> {
  const checkOnly = process.argv.includes('--check');
  const batchSize = 200;

  const config = loadConfig();
  const adminClient = createAdminSupabaseClient(config);
  const cipher = new NotesCipher({
    activeKeyVersion: config.NOTES_ENCRYPTION_KEY_VERSION,
    activeKeyBase64: config.NOTES_ENCRYPTION_KEY,
    previousKeysBase64: config.previousEncryptionKeys,
  });

  const activePrefix = `${cipher.getActiveVersion()}:%`;

  if (checkOnly) {
    const { count, error } = await adminClient
      .from('daily_logs')
      .select('id', { count: 'exact', head: true })
      .not('notes_encrypted', 'is', null)
      .not('notes_encrypted', 'like', activePrefix);

    if (error) {
      throw new Error(`Verification query failed: ${error.message}`);
    }

    const remaining = count ?? 0;
    console.info(
      `[KeyRotation:check] active_version=${cipher.getActiveVersion()} remaining_legacy_rows=${remaining}`,
    );

    if (remaining > 0) {
      console.error(
        `UNSAFE TO REMOVE PREVIOUS KEYS: ${remaining} daily_logs row(s) are still encrypted with an older key version. Run 'npm run crypto:rotate' first.`,
      );
      process.exit(1);
    }

    console.info('SAFE TO REMOVE PREVIOUS KEYS: 100% of encrypted notes use the active key version.');
    return;
  }

  let totalRotated = 0;
  let totalSkippedConcurrent = 0;
  let totalFailed = 0;
  let lastId = '00000000-0000-0000-0000-000000000000';

  for (;;) {
    const { data, error } = await adminClient
      .from('daily_logs')
      .select('id, user_id, log_date, notes_encrypted')
      .not('notes_encrypted', 'is', null)
      .not('notes_encrypted', 'like', activePrefix)
      .gt('id', lastId)
      .order('id', { ascending: true })
      .limit(batchSize);

    if (error) {
      throw new Error(`Batch fetch failed: ${error.message}`);
    }

    const rows = (data ?? []) as NoteRow[];
    if (rows.length === 0) break;

    for (const row of rows) {
      lastId = row.id;
      try {
        const result = cipher.reencrypt(row.notes_encrypted, {
          userId: row.user_id,
          logDate: row.log_date,
        });
        if (!result.rotated) continue;

        // Optimistic concurrency guard: only overwrite if ciphertext has not changed concurrently
        const { data: updated, error: updateErr } = await adminClient
          .from('daily_logs')
          .update({ notes_encrypted: result.payload })
          .eq('id', row.id)
          .eq('notes_encrypted', row.notes_encrypted)
          .select('id');

        if (updateErr) {
          totalFailed++;
          console.error(`[KeyRotation] Failed updating row ${row.id}: ${updateErr.message}`);
        } else if (!updated || updated.length === 0) {
          totalSkippedConcurrent++;
        } else {
          totalRotated++;
        }
      } catch (err) {
        totalFailed++;
        console.error(
          `[KeyRotation] Decrypt/encrypt error for row ${row.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (rows.length < batchSize) break;
  }

  console.info(
    `[KeyRotation] Complete: active_version=${cipher.getActiveVersion()} rotated=${totalRotated} skipped_concurrent=${totalSkippedConcurrent} failed=${totalFailed}`,
  );

  if (totalFailed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[KeyRotation] Fatal error:', err);
  process.exit(1);
});
