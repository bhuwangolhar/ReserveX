# Database conventions

## Naming

- Tables are plural snake_case; columns are snake_case. TypeScript uses camelCase, so every Prisma model has `@@map` and every field `@map`.
- Primary key: `id uuid default gen_random_uuid()`. Exceptions: `app_metadata` (keyed by `key`) and `show_seats` (keyed by `show_id, seat_id`).
- Foreign keys are `<singular>_id`. Booleans are `is_*` or `has_*`. Money is integer paise.
- Enums are `String` plus a `CHECK`.
- Name every constraint and index (`map:` in the schema): `pk_`, `fk_<table>_<col>`, `uq_<table>_<cols>`, `idx_<table>_<cols>`, `ck_<table>_<rule>`.
- `created_at` and `updated_at` are `timestamptz not null default transaction_timestamp()` (the same as `now()`), declared with `dbgenerated(...)`. Never use `@default(now())` or `@updatedAt`: they take the time from Node.
- Each table with `updated_at` gets a `set_updated_at()` trigger in its migration.

## Migrations

- Edit `apps/api/prisma/schema.prisma`, run `npm run db:generate -- --name add_something`, review and hand-edit the SQL, then `npm run db:migrate`.
- CHECK constraints, partial indexes, triggers and extensions are hand-written in the migration SQL.
- `db:generate` writes an empty migration when nothing changed. Delete it.
- `prisma migrate` leaves the hand-written partial index alone; CI's `migrate diff` step confirms there is no drift.
- Never edit an applied migration. Each has a hand-written script in `apps/api/prisma/down/`.
- Read every generated migration for unexpected `DROP` statements: Prisma may not know about hand-written objects.

## Access

- Only repositories query tables.
- Each table is written by one module. `catalog` is the read model: it may join other modules' tables and never writes.
- Changes to an event or its shows lock the event row first (`lockOwnedEvent`).
- Keyset pagination: the cursor holds the sort time at microsecond precision plus the id (`common/pagination.ts`).
- Transactions go through `unitOfWork`. Repositories accept the client or a transaction.
- Raw SQL only through tagged-template `$queryRaw` / `$executeRaw`. Never the `Unsafe` variants with user input.
- Raw results keep snake_case names, and `COUNT`/`bigint` arrive as `bigint`: map them to DTO-safe types in the repository.
- Log database errors only through `toLogSafeError`: Prisma errors contain query values.
- Every foreign key is indexed. Other indexes come from real query patterns.
- Use the database clock. The database time zone is UTC (set by the first migration); format IST only in the UI.
