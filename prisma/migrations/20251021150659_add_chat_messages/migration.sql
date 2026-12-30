/*
  Warnings:

  - You are about to drop the column `chatMessages` on the `CaptureClient` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "CaptureClient" DROP COLUMN "chatMessages";

-- CreateTable
CREATE TABLE "ChatMessage" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "CaptureClient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
