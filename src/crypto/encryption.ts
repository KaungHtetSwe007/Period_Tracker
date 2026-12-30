import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12; // 96-bit NIST-recommended IV for GCM
const AUTH_TAG_LENGTH_BYTES = 16; // 128-bit authentication tag
const KEY_LENGTH_BYTES = 32; // 256-bit key

export interface EncryptionContext {
  userId: string;
  logDate: string;
}

export interface NotesCipherOptions {
  activeKeyVersion: string;
  activeKeyBase64: string;
  previousKeysBase64?: Record<string, string>;
}

function decodeAes256Key(base64Key: string, label: string): Buffer {
  const buf = Buffer.from(base64Key, 'base64');
  if (buf.length !== KEY_LENGTH_BYTES) {
    throw new Error(
      `Encryption key "${label}" must decode to exactly ${KEY_LENGTH_BYTES} bytes (got ${buf.length}).`,
    );
  }
  return buf;
}

function buildAad(context: EncryptionContext): Buffer {
  return Buffer.from(`daily_logs:${context.userId}:${context.logDate}`, 'utf8');
}

/**
 * Field-level AES-256-GCM encryption for `daily_logs.notes_encrypted`.
 *
 * Security properties:
 * - Fresh 96-bit CSPRNG IV per encryption
 * - 128-bit authentication tag preventing silent tampering
 * - Additional Authenticated Data (AAD) binds ciphertext to (userId, logDate)
 *   so encrypted notes cannot be swapped across users or calendar dates
 * - Versioned envelope (`<version>:<iv>:<tag>:<ciphertext>`) for seamless key rotation
 */
export class NotesCipher {
  private readonly activeVersion: string;
  private readonly keysByVersion: Map<string, Buffer>;

  constructor(options: NotesCipherOptions) {
    this.activeVersion = options.activeKeyVersion;
    this.keysByVersion = new Map();
    this.keysByVersion.set(
      options.activeKeyVersion,
      decodeAes256Key(options.activeKeyBase64, options.activeKeyVersion),
    );

    if (options.previousKeysBase64) {
      for (const [version, b64] of Object.entries(options.previousKeysBase64)) {
        if (!this.keysByVersion.has(version)) {
          this.keysByVersion.set(version, decodeAes256Key(b64, version));
        }
      }
    }
  }

  encrypt(plaintext: string, context: EncryptionContext): string {
    const key = this.keysByVersion.get(this.activeVersion);
    if (!key) {
      throw new Error(`Active encryption key version "${this.activeVersion}" not loaded.`);
    }

    const iv = randomBytes(IV_LENGTH_BYTES);
    const cipher = createCipheriv(ALGORITHM, key, iv, {
      authTagLength: AUTH_TAG_LENGTH_BYTES,
    });
    cipher.setAAD(buildAad(context));

    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return [
      this.activeVersion,
      iv.toString('base64'),
      authTag.toString('base64'),
      ciphertext.toString('base64'),
    ].join(':');
  }

  decrypt(payload: string, context: EncryptionContext): string {
    const parts = payload.split(':');
    if (parts.length !== 4) {
      throw new Error('Malformed encrypted notes envelope.');
    }

    const [version, ivB64, tagB64, cipherB64] = parts as [string, string, string, string];
    const key = this.keysByVersion.get(version);
    if (!key) {
      throw new Error(`Unknown encryption key version "${version}".`);
    }

    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(tagB64, 'base64');
    const ciphertext = Buffer.from(cipherB64, 'base64');

    if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_LENGTH_BYTES) {
      throw new Error('Corrupted IV or authentication tag length.');
    }

    const decipher = createDecipheriv(ALGORITHM, key, iv, {
      authTagLength: AUTH_TAG_LENGTH_BYTES,
    });
    decipher.setAAD(buildAad(context));
    decipher.setAuthTag(authTag);

    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return plaintext.toString('utf8');
  }

  encryptNullable(plaintext: string | null, context: EncryptionContext): string | null {
    if (plaintext === null || plaintext.length === 0) return null;
    return this.encrypt(plaintext, context);
  }

  decryptNullable(payload: string | null, context: EncryptionContext): string | null {
    if (payload === null || payload.length === 0) return null;
    return this.decrypt(payload, context);
  }
}
