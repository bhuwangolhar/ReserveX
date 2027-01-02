import { describe, expect, it } from 'vitest';
import { decryptBackup, encryptBackup } from './backup-crypto';

const PASSPHRASE = 'a-long-passphrase-for-tests';
const DUMP = Buffer.from('PGDMP pretend database dump with a secret-looking value');

describe('backup encryption', () => {
  it('returns the same bytes after a round trip', () => {
    const encrypted = encryptBackup(DUMP, PASSPHRASE);

    expect(encrypted.includes('secret-looking')).toBe(false);
    expect(decryptBackup(encrypted, PASSPHRASE).equals(DUMP)).toBe(true);
  });

  it('never produces the same output twice', () => {
    expect(encryptBackup(DUMP, PASSPHRASE).equals(encryptBackup(DUMP, PASSPHRASE))).toBe(false);
  });

  it('rejects a wrong passphrase, an altered file and a plain dump', () => {
    const encrypted = encryptBackup(DUMP, PASSPHRASE);
    const altered = Buffer.from(encrypted);
    altered[altered.length - 20]! ^= 1;

    expect(() => decryptBackup(encrypted, 'another-long-passphrase!!')).toThrow('Wrong passphrase');
    expect(() => decryptBackup(altered, PASSPHRASE)).toThrow('damaged');
    expect(() => decryptBackup(DUMP, PASSPHRASE)).toThrow('not an encrypted');
  });

  it('refuses a short passphrase', () => {
    expect(() => encryptBackup(DUMP, 'too-short')).toThrow('at least 20');
  });
});
