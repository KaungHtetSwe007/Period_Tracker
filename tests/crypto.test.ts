import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { EncryptionError, NotesCipher } from '../src/crypto/encryption.js';

const keyV1 = randomBytes(32).toString('base64');
const keyV2 = randomBytes(32).toString('base64');

describe('AES-256-GCM Field-Level Notes Encryption', () => {
  it('encrypts and decrypts UTF-8 & Burmese personal notes with unique IVs', () => {
    const cipher = new NotesCipher({
      activeKeyVersion: 'v1',
      activeKeyBase64: keyV1,
    });
    const ctx = { userId: 'user-123', logDate: '2026-05-10' };
    const secretNote = 'Mild cramps after morning coffee — မနက်ပိုင်း ဗိုက်အောင့်တယ်';

    const enc1 = cipher.encrypt(secretNote, ctx);
    const enc2 = cipher.encrypt(secretNote, ctx);

    expect(enc1).not.toBe(enc2);
    expect(enc1.startsWith('v1:')).toBe(true);
    expect(enc1).not.toContain('cramps');
    expect(cipher.decrypt(enc1, ctx)).toBe(secretNote);
    expect(cipher.decrypt(enc2, ctx)).toBe(secretNote);
  });

  it('prevents cross-user and cross-date ciphertext swapping via AAD binding', () => {
    const cipher = new NotesCipher({
      activeKeyVersion: 'v1',
      activeKeyBase64: keyV1,
    });

    const encrypted = cipher.encrypt('Private medical note', {
      userId: 'user-A',
      logDate: '2026-05-10',
    });

    expect(() =>
      cipher.decrypt(encrypted, { userId: 'user-B', logDate: '2026-05-10' }),
    ).toThrow(EncryptionError);

    expect(() =>
      cipher.decrypt(encrypted, { userId: 'user-A', logDate: '2026-05-11' }),
    ).toThrow(EncryptionError);
  });

  it('rejects tampered ciphertext or authentication tag with DECRYPTION_FAILED', () => {
    const cipher = new NotesCipher({
      activeKeyVersion: 'v1',
      activeKeyBase64: keyV1,
    });
    const ctx = { userId: 'user-A', logDate: '2026-05-10' };
    const encrypted = cipher.encrypt('Original note', ctx);
    const [ver, iv, tag, body] = encrypted.split(':');
    const tamperedBody = Buffer.from(body!, 'base64');
    tamperedBody[0] = (tamperedBody[0]! ^ 0xff) & 0xff;

    try {
      cipher.decrypt([ver, iv, tag, tamperedBody.toString('base64')].join(':'), ctx);
      expect.unreachable('Expected decryption failure');
    } catch (err) {
      expect(err).toBeInstanceOf(EncryptionError);
      expect((err as EncryptionError).code).toBe('DECRYPTION_FAILED');
    }
  });

  it('supports zero-downtime key rotation, needsRotation(), and reencrypt()', () => {
    const cipherV1 = new NotesCipher({
      activeKeyVersion: 'v1',
      activeKeyBase64: keyV1,
    });
    const ctx = { userId: 'user-A', logDate: '2026-05-10' };
    const oldCiphertext = cipherV1.encrypt('Legacy encrypted note', ctx);

    const cipherV2 = new NotesCipher({
      activeKeyVersion: 'v2',
      activeKeyBase64: keyV2,
      previousKeysBase64: { v1: keyV1 },
    });

    expect(cipherV2.inspectKeyVersion(oldCiphertext)).toBe('v1');
    expect(cipherV2.needsRotation(oldCiphertext)).toBe(true);
    expect(cipherV2.decrypt(oldCiphertext, ctx)).toBe('Legacy encrypted note');

    const rotated = cipherV2.reencrypt(oldCiphertext, ctx);
    expect(rotated.rotated).toBe(true);
    expect(rotated.fromVersion).toBe('v1');
    expect(rotated.toVersion).toBe('v2');
    expect(rotated.payload.startsWith('v2:')).toBe(true);
    expect(cipherV2.needsRotation(rotated.payload)).toBe(false);
    expect(cipherV2.decrypt(rotated.payload, ctx)).toBe('Legacy encrypted note');

    // Re-running reencrypt on an already-v2 payload is a no-op
    const noop = cipherV2.reencrypt(rotated.payload, ctx);
    expect(noop.rotated).toBe(false);
    expect(noop.payload).toBe(rotated.payload);
  });

  it('rejects invalid base64, unknown key versions, malformed envelopes, and invalid key lengths', () => {
    const cipher = new NotesCipher({
      activeKeyVersion: 'v1',
      activeKeyBase64: keyV1,
    });
    const ctx = { userId: 'user-A', logDate: '2026-05-10' };

    // Malformed envelope
    expect(() => cipher.decrypt('not-an-envelope', ctx)).toThrowError(
      expect.objectContaining({ code: 'MALFORMED_ENVELOPE' }),
    );
    expect(() => cipher.decrypt('v1:a:b:c:extra', ctx)).toThrowError(
      expect.objectContaining({ code: 'MALFORMED_ENVELOPE' }),
    );

    // Unknown key version
    const valid = cipher.encrypt('hello', ctx);
    const [, iv, tag, body] = valid.split(':');
    expect(() => cipher.decrypt(`v99:${iv}:${tag}:${body}`, ctx)).toThrowError(
      expect.objectContaining({ code: 'UNKNOWN_KEY_VERSION' }),
    );

    // Invalid base64 characters (strict check catches non-base64 noise)
    expect(() => cipher.decrypt(`v1:!!!notbase64!:${tag}:${body}`, ctx)).toThrowError(
      expect.objectContaining({ code: 'INVALID_BASE64' }),
    );
    expect(() => cipher.decrypt(`v1:${iv}:bad*tag!:${body}`, ctx)).toThrowError(
      expect.objectContaining({ code: 'INVALID_BASE64' }),
    );
    expect(() => cipher.decrypt(`v1:${iv}:${tag}:bad!cipher`, ctx)).toThrowError(
      expect.objectContaining({ code: 'INVALID_BASE64' }),
    );

    // Corrupted IV / auth tag byte length
    const shortIv = randomBytes(4).toString('base64');
    expect(() => cipher.decrypt(`v1:${shortIv}:${tag}:${body}`, ctx)).toThrowError(
      expect.objectContaining({ code: 'CORRUPTED_ENVELOPE_LENGTH' }),
    );

    // Invalid key length at initialization
    expect(
      () =>
        new NotesCipher({
          activeKeyVersion: 'v1',
          activeKeyBase64: randomBytes(16).toString('base64'),
        }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_KEY' }));
  });
});
