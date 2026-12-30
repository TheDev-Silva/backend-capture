/*
  Warnings:

  - Added the required column `planFeatures` to the `CaptureClient` table without a default value. This is not possible if the table is not empty.
  - Added the required column `planName` to the `CaptureClient` table without a default value. This is not possible if the table is not empty.
  - Added the required column `planPrice` to the `CaptureClient` table without a default value. This is not possible if the table is not empty.
  - Added the required column `planSupportDays` to the `CaptureClient` table without a default value. This is not possible if the table is not empty.
  - Made the column `planId` on table `CaptureClient` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterTable
ALTER TABLE "CaptureClient" ADD COLUMN     "planFeatures" JSONB NOT NULL,
ADD COLUMN     "planName" TEXT NOT NULL,
ADD COLUMN     "planPrice" DOUBLE PRECISION NOT NULL,
ADD COLUMN     "planSupportDays" INTEGER NOT NULL,
ALTER COLUMN "planId" SET NOT NULL;
