import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12; // 96-bit NIST-recommended IV for GCM
const AUTH_TAG_LENGTH_BYTES = 16; // 128-bit authentication tag
const KEY_LENGTH_BYTES = 32; // 256-bit key
const STRICT_BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export type EncryptionErrorCode =
  | 'INVALID_KEY'
  | 'MALFORMED_ENVELOPE'
  | 'UNKNOWN_KEY_VERSION'
  | 'INVALID_BASE64'
  | 'CORRUPTED_ENVELOPE_LENGTH'
  | 'DECRYPTION_FAILED';

export class EncryptionError extends Error {
  readonly code: EncryptionErrorCode;

  constructor(code: EncryptionErrorCode, message: string) {
    super(message);
    this.name = 'EncryptionError';
    this.code = code;
  }
}

export interface EncryptionContext {
  userId: string;
  logDate: string;
}

export interface NotesCipherOptions {
  activeKeyVersion: string;
  activeKeyBase64: string;
  previousKeysBase64?: Record<string, string>;
}

function decodeStrictBase64(raw: string, label: string, allowEmpty = false): Buffer {
  if (!allowEmpty && raw.length === 0) {
    throw new EncryptionError('INVALID_BASE64', `Empty base64 field "${label}".`);
  }
  if (raw.length > 0 && (raw.length % 4 !== 0 || !STRICT_BASE64_RE.test(raw))) {
    throw new EncryptionError('INVALID_BASE64', `Invalid base64 encoding in "${label}".`);
  }
  return Buffer.from(raw, 'base64');
}

function decodeAes256Key(base64Key: string, label: string): Buffer {
  const trimmed = base64Key.trim();
  if (!trimmed || trimmed.length % 4 !== 0 || !STRICT_BASE64_RE.test(trimmed)) {
    throw new EncryptionError(
      'INVALID_KEY',
      `Encryption key "${label}" is not valid base64.`,
    );
  }
  const buf = Buffer.from(trimmed, 'base64');
  if (buf.length !== KEY_LENGTH_BYTES) {
    throw new EncryptionError(
      'INVALID_KEY',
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
 * - Strict base64 & length validation prior to decryption
 * - Versioned envelope (`<version>:<iv>:<tag>:<ciphertext>`) for zero-downtime key rotation
 */
export class NotesCipher {
  private readonly activeVersion: string;
  private readonly keysByVersion: Map<string, Buffer>;

  constructor(options: NotesCipherOptions) {
    if (!options.activeKeyVersion || options.activeKeyVersion.includes(':')) {
      throw new EncryptionError(
        'INVALID_KEY',
        `Invalid activeKeyVersion "${options.activeKeyVersion}".`,
      );
    }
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

  getActiveVersion(): string {
    return this.activeVersion;
  }

  inspectKeyVersion(payload: string): string | null {
    const parts = payload.split(':');
    if (parts.length !== 4 || !parts[0]) return null;
    return parts[0];
  }

  needsRotation(payload: string | null): boolean {
    if (!payload) return false;
    const version = this.inspectKeyVersion(payload);
    return version !== null && version !== this.activeVersion;
  }

  encrypt(plaintext: string, context: EncryptionContext): string {
    const key = this.keysByVersion.get(this.activeVersion);
    if (!key) {
      throw new EncryptionError(
        'UNKNOWN_KEY_VERSION',
        `Active encryption key version "${this.activeVersion}" not loaded.`,
      );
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
      throw new EncryptionError('MALFORMED_ENVELOPE', 'Malformed encrypted notes envelope.');
    }

    const [version, ivB64, tagB64, cipherB64] = parts as [string, string, string, string];
    const key = this.keysByVersion.get(version);
    if (!key) {
      throw new EncryptionError(
        'UNKNOWN_KEY_VERSION',
        `Unknown encryption key version "${version}".`,
      );
    }

    const iv = decodeStrictBase64(ivB64, 'iv');
    const authTag = decodeStrictBase64(tagB64, 'authTag');
    const ciphertext = decodeStrictBase64(cipherB64, 'ciphertext', true);

    if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_LENGTH_BYTES) {
      throw new EncryptionError(
        'CORRUPTED_ENVELOPE_LENGTH',
        'Corrupted IV or authentication tag length.',
      );
    }

    try {
      const decipher = createDecipheriv(ALGORITHM, key, iv, {
        authTagLength: AUTH_TAG_LENGTH_BYTES,
      });
      decipher.setAAD(buildAad(context));
      decipher.setAuthTag(authTag);

      const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      return plaintext.toString('utf8');
    } catch {
      throw new EncryptionError(
        'DECRYPTION_FAILED',
        'Failed to authenticate or decrypt notes payload.',
      );
    }
  }

  /**
   * Decrypts a payload using its stored version key and re-encrypts it under `activeKeyVersion`.
   * Returns `{ rotated: false, payload }` if already on the active version.
   */
  reencrypt(
    payload: string,
    context: EncryptionContext,
  ): { rotated: boolean; fromVersion: string; toVersion: string; payload: string } {
    const fromVersion = this.inspectKeyVersion(payload);
    if (!fromVersion) {
      throw new EncryptionError('MALFORMED_ENVELOPE', 'Malformed encrypted notes envelope.');
    }
    if (fromVersion === this.activeVersion) {
      return {
        rotated: false,
        fromVersion,
        toVersion: this.activeVersion,
        payload,
      };
    }
    const plaintext = this.decrypt(payload, context);
    const rotatedPayload = this.encrypt(plaintext, context);
    return {
      rotated: true,
      fromVersion,
      toVersion: this.activeVersion,
      payload: rotatedPayload,
    };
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
