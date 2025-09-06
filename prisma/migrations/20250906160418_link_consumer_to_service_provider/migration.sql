/*
  Warnings:

  - A unique constraint covering the columns `[consumerId]` on the table `service_providers` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "public"."service_providers" ADD COLUMN     "consumerId" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "service_providers_consumerId_key" ON "public"."service_providers"("consumerId");

-- AddForeignKey
ALTER TABLE "public"."service_providers" ADD CONSTRAINT "service_providers_consumerId_fkey" FOREIGN KEY ("consumerId") REFERENCES "public"."consumers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
