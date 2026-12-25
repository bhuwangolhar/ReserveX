-- Run once in the Neon SQL Editor, on database "reservex", as neondb_owner, BEFORE the first deploy.
-- "reservex" must be owned by neondb_owner (the first migration runs ALTER DATABASE).
-- Replace PASTE_APP_PASSWORD in the editor only. Never commit the real value.
CREATE ROLE reservex_app WITH LOGIN NOBYPASSRLS PASSWORD 'PASTE_APP_PASSWORD';
GRANT CONNECT ON DATABASE reservex TO reservex_app;
GRANT USAGE ON SCHEMA public TO reservex_app;

-- Tables and sequences the owner creates later (through migrations) are granted automatically.
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO reservex_app;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO reservex_app;

SELECT rolname, rolsuper, rolbypassrls,
       pg_has_role(rolname, 'neon_superuser', 'member') AS neon_superuser
FROM pg_roles
WHERE rolname IN ('reservex_app', 'neondb_owner');
