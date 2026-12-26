import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { ERROR_CODES, type LoginInput, type RegisterInput, type User } from '@reservex/shared';
import { AppError, UnauthorizedError } from '../../common/errors/app-error';
import { hashPassword, verifyPassword } from '../../common/password';
import { createUnitOfWork, type DbExecutor } from '../../common/unit-of-work';
import type { Database } from '../../db/client';
import { createUsersRepository, type UserRecord } from '../users';
import { ACCESS_TOKEN_TTL_SECONDS, signAccessToken } from './access-token';
import { createRefreshTokensRepository } from './refresh-tokens.repository';

export interface Session {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  user: User;
}

export interface AuthServiceOptions {
  db: Database;
  jwtSecret: string;
  refreshTtlDays: number;
}

/** A fast hash is enough: the token is 256 random bits, so there is nothing to guess. */
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

const toUser = ({ id, email, fullName, phone, role }: UserRecord): User => ({
  id,
  email,
  fullName,
  phone,
  role,
});

export function createAuthService({ db, jwtSecret, refreshTtlDays }: AuthServiceOptions) {
  const unitOfWork = createUnitOfWork(db);
  const users = createUsersRepository(db);
  // Verified when the email is unknown, so both failures take about the same time.
  let dummyHash: Promise<string> | undefined;

  async function openSession(
    executor: DbExecutor,
    user: UserRecord,
    familyId: string = randomUUID(),
  ): Promise<Session> {
    const refreshToken = randomBytes(32).toString('base64url');
    await createRefreshTokensRepository(executor).insert({
      userId: user.id,
      familyId,
      tokenHash: hashToken(refreshToken),
      ttlDays: refreshTtlDays,
    });
    return {
      accessToken: signAccessToken({ userId: user.id, role: user.role }, jwtSecret),
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      refreshToken,
      user: toUser(user),
    };
  }

  return {
    async register({ password, ...input }: RegisterInput): Promise<Session> {
      const passwordHash = await hashPassword(password);
      return unitOfWork(async (tx) => {
        const user = await createUsersRepository(tx).insertIfNew({
          ...input,
          passwordHash,
          role: 'customer',
        });
        if (!user) {
          throw new AppError({
            statusCode: 409,
            code: ERROR_CODES.EMAIL_TAKEN,
            message: 'An account with this email already exists',
          });
        }
        return openSession(tx, user);
      });
    },

    async login({ email, password }: LoginInput): Promise<Session> {
      const user = await users.findByEmail(email);
      dummyHash ??= hashPassword(randomUUID());
      const valid = await verifyPassword(user?.passwordHash ?? (await dummyHash), password);
      if (!user || !valid) {
        throw new AppError({
          statusCode: 401,
          code: ERROR_CODES.INVALID_CREDENTIALS,
          message: 'Wrong email or password',
        });
      }
      await createRefreshTokensRepository(db).deleteExpired(user.id);
      return openSession(db, user);
    },

    /** Rotation: each refresh token works once. */
    async refresh(token: string): Promise<Session> {
      const tokenHash = hashToken(token);
      const session = await unitOfWork(async (tx) => {
        const tokens = createRefreshTokensRepository(tx);
        const owner = await tokens.consume(tokenHash);
        if (!owner) {
          // A used token shown again means two parties hold it, so end that sign-in.
          const seen = await tokens.findByHash(tokenHash);
          if (seen?.revokedAt) await tokens.revokeFamily(seen.familyId);
          return undefined; // Returning, not throwing: the revocation must commit.
        }
        const user = await createUsersRepository(tx).findById(owner.userId);
        return user && openSession(tx, user, owner.familyId);
      });
      if (!session) throw new UnauthorizedError('Session expired, sign in again');
      return session;
    },

    async logout(token: string): Promise<void> {
      const tokens = createRefreshTokensRepository(db);
      const seen = await tokens.findByHash(hashToken(token));
      if (seen) await tokens.revokeFamily(seen.familyId);
    },

    async me(userId: string): Promise<User> {
      const user = await users.findById(userId);
      if (!user) throw new UnauthorizedError();
      return toUser(user);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
