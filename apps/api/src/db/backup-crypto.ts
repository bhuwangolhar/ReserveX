// Encrypts database backups before they leave the machine that made them. Runs with plain `node`,
// so the nightly workflow and the restore script need no install: use `node:` imports only.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const MAGIC = Buffer.from('RXB1');
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + SALT_BYTES + IV_BYTES;
export const MIN_PASSPHRASE_LENGTH = 20;

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`The passphrase needs at least ${MIN_PASSPHRASE_LENGTH} characters`);
  }
  return scryptSync(passphrase, salt, 32, { N: 2 ** 15, maxmem: 64 * 1024 * 1024 });
}

/** AES-256-GCM: magic, salt, IV, ciphertext, authentication tag. */
export function encryptBackup(plain: Buffer, passphrase: string): Buffer {
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(passphrase, salt), iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, salt, iv, body, cipher.getAuthTag()]);
}

/** Throws on a wrong passphrase and on a damaged or altered file. */
export function decryptBackup(data: Buffer, passphrase: string): Buffer {
  if (data.length < HEADER_BYTES + TAG_BYTES || !data.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('This is not an encrypted ReserveX backup');
  }
  const salt = data.subarray(MAGIC.length, MAGIC.length + SALT_BYTES);
  const iv = data.subarray(MAGIC.length + SALT_BYTES, HEADER_BYTES);
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(passphrase, salt), iv, {
    authTagLength: TAG_BYTES,
  });
  decipher.setAuthTag(data.subarray(data.length - TAG_BYTES));
  try {
    const body = data.subarray(HEADER_BYTES, data.length - TAG_BYTES);
    return Buffer.concat([decipher.update(body), decipher.final()]);
  } catch {
    throw new Error('Wrong passphrase, or the backup is damaged');
  }
}

function runCli([mode, input, output]: string[]): void {
  if ((mode !== 'encrypt' && mode !== 'decrypt') || !input || !output) {
    throw new Error('Usage: node backup-crypto.ts encrypt|decrypt <input> <output>');
  }
  const convert = mode === 'encrypt' ? encryptBackup : decryptBackup;
  const result = convert(readFileSync(input), process.env.BACKUP_PASSPHRASE ?? '');
  writeFileSync(output, result, { mode: 0o600 });
}

if (import.meta.main) {
  try {
    runCli(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
