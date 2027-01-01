-- Run by restore-backup.ps1 -Hosted, in one transaction with the restored dump.
-- Unlike neon-reset.sql it sets no grants: the dump brings its own. Default privileges set here
-- would also hand the app role tables it must not read, such as _prisma_migrations.
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA public;
