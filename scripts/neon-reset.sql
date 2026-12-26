-- DELETES EVERY TABLE AND ROW in database "reservex". Demo data only: seed again afterwards.
-- Run in the Neon SQL Editor, on database "reservex", as neondb_owner.
-- Use it when boot migrations fail with P3005 (tables exist but Prisma has no history of them).
-- The role reservex_app must already exist (scripts/neon-init.sql creates it, once).
DROP SCHEMA IF EXISTS drizzle CASCADE;
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA public;

GRANT USAGE ON SCHEMA public TO reservex_app;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO reservex_app;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO reservex_app;
