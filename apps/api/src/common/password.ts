import argon2 from 'argon2';

// OWASP's minimum argon2id setting. The library's default uses 64 MiB per hash, which a few
// parallel logins would turn into an out-of-memory kill on a 512 MB instance.
const OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, OPTIONS);
}

export function verifyPassword(hash: string, password: string): Promise<boolean> {
  return argon2.verify(hash, password);
}
