-- CreateTable
CREATE TABLE "app_metadata" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),

    CONSTRAINT "pk_app_metadata" PRIMARY KEY ("key")
);

-- Hand-written below: Prisma cannot express database settings, CHECK constraints, triggers or grants.

-- @prisma/adapter-pg reads timestamptz wrongly when the session time zone is not UTC.
-- Set on the database so it also holds behind a connection pooler; applies to new connections.
DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'UTC');
END;
$$;

ALTER TABLE "app_metadata"
    ADD CONSTRAINT "ck_app_metadata_key_not_blank" CHECK (length(trim("key")) > 0);

-- Shared by every table that has updated_at.
CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_app_metadata_set_updated_at
BEFORE UPDATE ON "app_metadata"
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- On Neon the runtime role gets rights on every new table; it has no business with migration history.
DO $$
BEGIN
  -- The history table does not exist in the shadow database that `migrate dev` builds.
  IF to_regclass('_prisma_migrations') IS NOT NULL
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'reservex_app') THEN
    REVOKE ALL ON TABLE "_prisma_migrations" FROM reservex_app;
  END IF;
END;
$$;
