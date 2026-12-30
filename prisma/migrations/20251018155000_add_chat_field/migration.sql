-- AlterTable
ALTER TABLE "CaptureClient" ADD COLUMN     "chatMessages" JSONB,
ADD COLUMN     "lastInteraction" TIMESTAMP(3);
