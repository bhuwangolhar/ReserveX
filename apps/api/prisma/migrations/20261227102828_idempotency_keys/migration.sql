-- CreateTable
CREATE TABLE "idempotency_keys" (
    "user_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'in_progress',
    "response_status" INTEGER,
    "response_body" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT transaction_timestamp(),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pk_idempotency_keys" PRIMARY KEY ("user_id","key")
);

-- CreateIndex
CREATE INDEX "idx_idempotency_keys_expires_at" ON "idempotency_keys"("expires_at");

-- AddForeignKey
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "fk_idempotency_keys_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written: the status enum, and a completed key always has a response to replay.
ALTER TABLE "idempotency_keys"
    ADD CONSTRAINT "ck_idempotency_keys_status" CHECK ("status" IN ('in_progress', 'completed')),
    ADD CONSTRAINT "ck_idempotency_keys_completed_response"
    CHECK ("status" <> 'completed' OR "response_status" IS NOT NULL);
