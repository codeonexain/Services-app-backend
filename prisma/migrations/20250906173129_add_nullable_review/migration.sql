-- DropForeignKey
ALTER TABLE "public"."reviews" DROP CONSTRAINT "reviews_consumerId_fkey";

-- AlterTable
ALTER TABLE "public"."reviews" ALTER COLUMN "consumerId" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "public"."reviews" ADD CONSTRAINT "reviews_consumerId_fkey" FOREIGN KEY ("consumerId") REFERENCES "public"."consumers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
