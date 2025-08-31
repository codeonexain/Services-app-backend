/*
  Warnings:

  - A unique constraint covering the columns `[serviceProviderId,consumerId]` on the table `reviews` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateIndex
CREATE UNIQUE INDEX "reviews_serviceProviderId_consumerId_key" ON "public"."reviews"("serviceProviderId", "consumerId");
