-- DropForeignKey
ALTER TABLE "public"."reviews" DROP CONSTRAINT "reviews_serviceProviderId_fkey";

-- AddForeignKey
ALTER TABLE "public"."reviews" ADD CONSTRAINT "reviews_serviceProviderId_fkey" FOREIGN KEY ("serviceProviderId") REFERENCES "public"."service_providers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
