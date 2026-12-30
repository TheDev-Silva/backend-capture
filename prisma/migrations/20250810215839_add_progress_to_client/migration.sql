/*
  Warnings:

  - The `planFeatures` column on the `CaptureClient` table would be dropped and recreated. This will lead to data loss if there is data in the column.

*/
-- AlterTable
ALTER TABLE "CaptureClient" ADD COLUMN     "currentProgress" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "progressMessages" TEXT[],
DROP COLUMN "planFeatures",
ADD COLUMN     "planFeatures" TEXT[];
