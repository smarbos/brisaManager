-- AlterEnum
ALTER TYPE "ReservationEventType" ADD VALUE 'WHATSAPP_SCHEDULED';
ALTER TYPE "ReservationEventType" ADD VALUE 'WHATSAPP_ABORTED';

-- AlterTable
ALTER TABLE "WhatsappMessage" ADD COLUMN "to" TEXT,
ADD COLUMN "contentSid" TEXT,
ADD COLUMN "contentVariables" TEXT,
ADD COLUMN "body" TEXT,
ADD COLUMN "staffRequested" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "sendAt" TIMESTAMP(3),
ADD COLUMN "sentAt" TIMESTAMP(3),
ADD COLUMN "abortedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "WhatsappMessage_status_sendAt_idx" ON "WhatsappMessage"("status", "sendAt");
