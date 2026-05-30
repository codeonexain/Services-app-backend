/*
  Warnings:

  - You are about to drop the column `expiryWarningNotified` on the `service_providers` table. All the data in the column will be lost.
  - You are about to drop the column `is_payment` on the `service_providers` table. All the data in the column will be lost.
  - You are about to drop the column `subscriptionEndDate` on the `service_providers` table. All the data in the column will be lost.
  - You are about to drop the column `subscriptionStartDate` on the `service_providers` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "public"."service_providers" DROP COLUMN "expiryWarningNotified",
DROP COLUMN "is_payment",
DROP COLUMN "subscriptionEndDate",
DROP COLUMN "subscriptionStartDate";
