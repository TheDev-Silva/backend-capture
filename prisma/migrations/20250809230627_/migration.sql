/*
  Warnings:

  - A unique constraint covering the columns `[passwordHash]` on the table `CaptureClient` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `passwordHash` to the `CaptureClient` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "CaptureClient" ADD COLUMN     "passwordHash" TEXT NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "CaptureClient_passwordHash_key" ON "CaptureClient"("passwordHash");
