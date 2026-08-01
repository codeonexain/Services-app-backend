-- Email identity: add email, make contactNo optional, key OTP by email

-- Consumers
ALTER TABLE "consumers" ADD COLUMN IF NOT EXISTS "email" TEXT;
UPDATE "consumers" SET "email" = 'legacy.' || id::text || '@hojaega.local' WHERE "email" IS NULL;
ALTER TABLE "consumers" ALTER COLUMN "email" SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "consumers_email_key" ON "consumers"("email");
ALTER TABLE "consumers" ALTER COLUMN "contactNo" DROP NOT NULL;

-- Service providers
ALTER TABLE "service_providers" ADD COLUMN IF NOT EXISTS "email" TEXT;
UPDATE "service_providers" SET "email" = 'legacy.sp.' || id::text || '@hojaega.local' WHERE "email" IS NULL;
ALTER TABLE "service_providers" ALTER COLUMN "email" SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "service_providers_email_key" ON "service_providers"("email");
ALTER TABLE "service_providers" ALTER COLUMN "contactNo" DROP NOT NULL;

-- OTP codes: rename contactNo -> email (existing rows may hold phones; they expire soon)
DROP INDEX IF EXISTS "otp_codes_contactNo_purpose_expiresAt_idx";
ALTER TABLE "otp_codes" RENAME COLUMN "contactNo" TO "email";
CREATE INDEX "otp_codes_email_purpose_expiresAt_idx" ON "otp_codes"("email", "purpose", "expiresAt");

-- Login attempts: track email
ALTER TABLE "login_attempts" ADD COLUMN IF NOT EXISTS "email" TEXT;
