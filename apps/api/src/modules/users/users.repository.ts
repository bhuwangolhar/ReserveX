import type { UserRole } from '@reservex/shared';
import type { DbExecutor } from '../../common/unit-of-work';

export interface NewUser {
  email: string;
  passwordHash: string;
  fullName: string;
  phone?: string | undefined;
  role: UserRole;
}

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  fullName: string;
  phone: string | null;
  role: UserRole;
}

const columns = {
  id: true,
  email: true,
  passwordHash: true,
  fullName: true,
  phone: true,
  role: true,
} as const;

/** The column is text; ck_users_role guarantees the values. */
const toRecord = <T extends { role: string }>(row: T) => ({ ...row, role: row.role as UserRole });

export function createUsersRepository(db: DbExecutor) {
  return {
    async findByEmail(email: string): Promise<UserRecord | undefined> {
      const row = await db.user.findUnique({ where: { email }, select: columns });
      return row ? toRecord(row) : undefined;
    },

    async findById(id: string): Promise<UserRecord | undefined> {
      const row = await db.user.findUnique({ where: { id }, select: columns });
      return row ? toRecord(row) : undefined;
    },

    /** Returns undefined when the email is taken. The unique constraint decides, so no race. */
    async insertIfNew(user: NewUser): Promise<UserRecord | undefined> {
      const [row] = await db.user.createManyAndReturn({
        data: [user],
        skipDuplicates: true,
        select: columns,
      });
      return row ? toRecord(row) : undefined;
    },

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
