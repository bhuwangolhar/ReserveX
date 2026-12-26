import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './password';

describe('password hashing', () => {
  it('produces a salted argon2id hash with the chosen parameters', async () => {
    const [first, second] = await Promise.all([hashPassword('secret-1'), hashPassword('secret-1')]);
    // Version 19 of the algorithm; the parameters travel inside the hash.
    expect(first).toMatch(/^\$argon2id\$v=19\$m=19456,/);
    expect(first).toContain('t=2');
    expect(first).toContain('p=1');
    expect(first).not.toBe(second);
  });

  it('verifies only the right password', async () => {
    const hash = await hashPassword('secret-1');
    await expect(verifyPassword(hash, 'secret-1')).resolves.toBe(true);
    await expect(verifyPassword(hash, 'secret-2')).resolves.toBe(false);
  });
});
