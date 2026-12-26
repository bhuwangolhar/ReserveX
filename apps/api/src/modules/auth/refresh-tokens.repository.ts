import type { DbExecutor } from '../../common/unit-of-work';

export interface NewRefreshToken {
  userId: string;
  familyId: string;
  tokenHash: string;
  ttlDays: number;
}

export interface TokenOwner {
  userId: string;
  familyId: string;
}

export function createRefreshTokensRepository(db: DbExecutor) {
  return {
    /** Expiry is computed and compared on the database clock. */
    async insert({ userId, familyId, tokenHash, ttlDays }: NewRefreshToken): Promise<void> {
      await db.$executeRaw`
        insert into refresh_tokens (user_id, family_id, token_hash, expires_at)
        values (${userId}::uuid, ${familyId}::uuid, ${tokenHash},
                now() + make_interval(days => ${ttlDays}::int))`;
    },

    /**
     * Revokes a live token and returns its owner. One conditional UPDATE, so of two concurrent
     * calls with the same token only one gets a row.
     */
    async consume(tokenHash: string): Promise<TokenOwner | undefined> {
      const [row] = await db.$queryRaw<{ user_id: string; family_id: string }[]>`
        update refresh_tokens set revoked_at = now()
        where token_hash = ${tokenHash} and revoked_at is null and expires_at > now()
        returning user_id, family_id`;
      return row && { userId: row.user_id, familyId: row.family_id };
    },

    async findByHash(tokenHash: string) {
      const row = await db.refreshToken.findUnique({
        where: { tokenHash },
        select: { familyId: true, revokedAt: true },
      });
      return row ?? undefined;
    },

    async revokeFamily(familyId: string): Promise<void> {
      await db.$executeRaw`
        update refresh_tokens set revoked_at = now()
        where family_id = ${familyId}::uuid and revoked_at is null`;
    },

    async deleteExpired(userId: string): Promise<void> {
      await db.$executeRaw`
        delete from refresh_tokens where user_id = ${userId}::uuid and expires_at <= now()`;
    },
  };
}
