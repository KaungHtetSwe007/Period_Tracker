import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { NotesCipher } from '../src/crypto/encryption.js';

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

    expect(enc1).not.toBe(enc2); // fresh random IV every write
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

    // Different user
    expect(() =>
      cipher.decrypt(encrypted, { userId: 'user-B', logDate: '2026-05-10' }),
    ).toThrow();

    // Different log_date
    expect(() =>
      cipher.decrypt(encrypted, { userId: 'user-A', logDate: '2026-05-11' }),
    ).toThrow();
  });

  it('rejects tampered ciphertext or authentication tag', () => {
    const cipher = new NotesCipher({
      activeKeyVersion: 'v1',
      activeKeyBase64: keyV1,
    });
    const ctx = { userId: 'user-A', logDate: '2026-05-10' };
    const encrypted = cipher.encrypt('Original note', ctx);
    const [ver, iv, tag, body] = encrypted.split(':');
    const tamperedBody = Buffer.from(body!, 'base64');
    tamperedBody[0] = (tamperedBody[0]! ^ 0xff) & 0xff;

    expect(() =>
      cipher.decrypt([ver, iv, tag, tamperedBody.toString('base64')].join(':'), ctx),
    ).toThrow();
  });

  it('supports zero-downtime key rotation across versions', () => {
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

    expect(cipherV2.decrypt(oldCiphertext, ctx)).toBe('Legacy encrypted note');
    const newCiphertext = cipherV2.encrypt('New encrypted note', ctx);
    expect(newCiphertext.startsWith('v2:')).toBe(true);
    expect(cipherV2.decrypt(newCiphertext, ctx)).toBe('New encrypted note');
  });
});
