-- CreateEnum
CREATE TYPE "OfferStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'COUNTERED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "ViewingStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'RESCHEDULED');

-- CreateEnum
CREATE TYPE "ViewingOutcome" AS ENUM ('VIEWED', 'NO_SHOW', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "MessageType" ADD VALUE 'OFFER';
ALTER TYPE "MessageType" ADD VALUE 'VIEWING_REQUEST';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'OFFER_RECEIVED';
ALTER TYPE "NotificationType" ADD VALUE 'OFFER_ACCEPTED';
ALTER TYPE "NotificationType" ADD VALUE 'OFFER_DECLINED';
ALTER TYPE "NotificationType" ADD VALUE 'OFFER_COUNTERED';
ALTER TYPE "NotificationType" ADD VALUE 'VIEWING_REQUESTED';
ALTER TYPE "NotificationType" ADD VALUE 'VIEWING_ACCEPTED';
ALTER TYPE "NotificationType" ADD VALUE 'VIEWING_ALTERNATIVE_SUGGESTED';
ALTER TYPE "NotificationType" ADD VALUE 'VIEWING_REMINDER';
ALTER TYPE "NotificationType" ADD VALUE 'VIEWING_FOLLOWUP';

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "offer_id" TEXT,
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "viewing_request_id" TEXT;

-- CreateTable
CREATE TABLE "offers" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "buyer_id" TEXT NOT NULL,
    "amount_pence" INTEGER NOT NULL,
    "counter_amount_pence" INTEGER,
    "status" "OfferStatus" NOT NULL DEFAULT 'PENDING',
    "responded_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "viewing_requests" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "buyer_id" TEXT NOT NULL,
    "proposed_at" TIMESTAMP(3) NOT NULL,
    "alternative_at" TIMESTAMP(3),
    "confirmed_at" TIMESTAMP(3),
    "status" "ViewingStatus" NOT NULL DEFAULT 'PENDING',
    "outcome" "ViewingOutcome",
    "responded_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "jobs_scheduled_at" TIMESTAMP(3),

    CONSTRAINT "viewing_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "offers_conversation_id_status_idx" ON "offers"("conversation_id", "status");

CREATE UNIQUE INDEX "offers_one_open_per_conversation_idx" ON "offers"("conversation_id")
WHERE "status" IN ('PENDING', 'COUNTERED');

-- CreateIndex
CREATE INDEX "viewing_requests_conversation_id_idx" ON "viewing_requests"("conversation_id");

CREATE INDEX "viewing_requests_status_jobs_scheduled_at_confirmed_at_idx"
ON "viewing_requests"("status", "jobs_scheduled_at", "confirmed_at");

-- CreateIndex
CREATE UNIQUE INDEX "messages_offer_id_key" ON "messages"("offer_id");

-- CreateIndex
CREATE UNIQUE INDEX "messages_viewing_request_id_key" ON "messages"("viewing_request_id");

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_viewing_request_id_fkey" FOREIGN KEY ("viewing_request_id") REFERENCES "viewing_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offers" ADD CONSTRAINT "offers_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "viewing_requests" ADD CONSTRAINT "viewing_requests_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
