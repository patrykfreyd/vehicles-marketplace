-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('NEW_MATCH', 'PRICE_REDUCTION', 'HIGH_INTEREST', 'NEW_ALTERNATIVE', 'AVAILABILITY_SOLD', 'NEW_WATCHLIST_DIGEST', 'TRAFFIC_SPIKE', 'NO_ENQUIRY_REMINDER', 'COMPETITOR_PRICE_DROP', 'NEW_ENQUIRY');

-- CreateEnum
CREATE TYPE "NotificationCadence" AS ENUM ('DAILY', 'INSTANT');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('EMAIL', 'PUSH');

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "event_key" TEXT,
    "listing_id" TEXT,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "payload" JSONB,
    "in_app" BOOLEAN NOT NULL,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "user_id" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "in_app_enabled" BOOLEAN NOT NULL,
    "push_enabled" BOOLEAN NOT NULL,
    "email_enabled" BOOLEAN NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("user_id","type")
);

-- CreateTable
CREATE TABLE "notification_schedules" (
    "user_id" TEXT NOT NULL,
    "cadence" "NotificationCadence" NOT NULL DEFAULT 'DAILY',
    "time" TEXT NOT NULL DEFAULT '17:00',
    "time_zone" TEXT NOT NULL DEFAULT 'Europe/London',

    CONSTRAINT "notification_schedules_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "notification_digest_events" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "event_key" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "deliver_at" TIMESTAMP(3) NOT NULL,
    "processed_at" TIMESTAMP(3),

    CONSTRAINT "notification_digest_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" TEXT NOT NULL,
    "notification_id" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "device_token_id" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),
    "receipt_id" TEXT,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_search_matches" (
    "saved_search_id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "notified_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_search_matches_pkey" PRIMARY KEY ("saved_search_id","listing_id")
);

-- CreateTable
CREATE TABLE "device_tokens" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notifications_user_id_in_app_read_at_idx" ON "notifications"("user_id", "in_app", "read_at");

-- CreateIndex
CREATE INDEX "notifications_user_id_in_app_created_at_id_idx" ON "notifications"("user_id", "in_app", "created_at", "id");

-- CreateIndex
CREATE INDEX "notifications_type_listing_id_created_at_idx" ON "notifications"("type", "listing_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_user_id_type_event_key_key" ON "notifications"("user_id", "type", "event_key");

-- CreateIndex
CREATE INDEX "notification_digest_events_processed_at_deliver_at_idx" ON "notification_digest_events"("processed_at", "deliver_at");

-- CreateIndex
CREATE INDEX "notification_digest_events_user_id_processed_at_deliver_at_idx" ON "notification_digest_events"("user_id", "processed_at", "deliver_at");

-- CreateIndex
CREATE UNIQUE INDEX "notification_digest_events_user_id_type_event_key_key" ON "notification_digest_events"("user_id", "type", "event_key");

-- CreateIndex
CREATE INDEX "notification_deliveries_finished_at_next_attempt_at_idx" ON "notification_deliveries"("finished_at", "next_attempt_at");

-- CreateIndex
CREATE INDEX "notification_deliveries_notification_id_idx" ON "notification_deliveries"("notification_id");

-- CreateIndex
CREATE INDEX "notification_deliveries_device_token_id_idx" ON "notification_deliveries"("device_token_id");

-- CreateIndex
CREATE INDEX "saved_search_matches_listing_id_idx" ON "saved_search_matches"("listing_id");

-- CreateIndex
CREATE UNIQUE INDEX "device_tokens_token_key" ON "device_tokens"("token");

-- CreateIndex
CREATE INDEX "device_tokens_user_id_idx" ON "device_tokens"("user_id");

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_schedules" ADD CONSTRAINT "notification_schedules_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_digest_events" ADD CONSTRAINT "notification_digest_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_device_token_id_fkey" FOREIGN KEY ("device_token_id") REFERENCES "device_tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_search_matches" ADD CONSTRAINT "saved_search_matches_saved_search_id_fkey" FOREIGN KEY ("saved_search_id") REFERENCES "saved_searches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_search_matches" ADD CONSTRAINT "saved_search_matches_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_tokens" ADD CONSTRAINT "device_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
