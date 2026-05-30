-- AlterTable
ALTER TABLE "public"."consumers" ADD COLUMN     "lastLoginAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "public"."service_providers" ADD COLUMN     "lastLoginAt" TIMESTAMP(3);
