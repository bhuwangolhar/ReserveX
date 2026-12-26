import type { UserRole } from '@reservex/shared';
import type { DbExecutor } from '../../common/unit-of-work';

export interface NewUser {
  email: string;
  passwordHash: string;
  fullName: string;
  role: UserRole;
}

export function createUsersRepository(db: DbExecutor) {
  return {
    upsertByEmail({ email, ...rest }: NewUser): Promise<{ id: string }> {
      return db.user.upsert({
        where: { email },
        create: { email, ...rest },
        update: rest,
        select: { id: true },
      });
    },
  };
}
