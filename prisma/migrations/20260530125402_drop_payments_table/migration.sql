/*
  Warnings:

  - You are about to drop the `service_provider_payments` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "public"."service_provider_payments" DROP CONSTRAINT "service_provider_payments_serviceProviderId_fkey";

-- DropTable
DROP TABLE "public"."service_provider_payments";
