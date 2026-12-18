CREATE TYPE "FraudFlagEntityType" AS ENUM ('LISTING', 'USER', 'MESSAGE');
CREATE TYPE "FraudFlagType" AS ENUM ('DUPLICATE_PHOTO_SUSPECTED', 'SUSPICIOUSLY_LOW_PRICE', 'DUPLICATE_REGISTRATION', 'DEALER_VOLUME_HEURISTIC', 'SUSPECTED_OFFPLATFORM_CONTACT', 'UNUSUAL_LOCATION_CHANGE');
CREATE TYPE "FraudFlagStatus" AS ENUM ('OPEN', 'DISMISSED', 'CONFIRMED');

ALTER TABLE "users" ADD COLUMN "registration_ip" TEXT;
ALTER TABLE "listings" ADD COLUMN "created_from_ip" TEXT;

CREATE TABLE "fraud_flags" (
    "id" TEXT NOT NULL,
    "entity_type" "FraudFlagEntityType" NOT NULL,
    "entity_id" TEXT NOT NULL,
    "flag_type" "FraudFlagType" NOT NULL,
    "details" JSONB NOT NULL,
    "status" "FraudFlagStatus" NOT NULL DEFAULT 'OPEN',
    "reviewed_by" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fraud_flags_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "photo_hashes" (
    "id" TEXT NOT NULL,
    "media_id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "seller_id" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    CONSTRAINT "photo_hashes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "photo_hashes_media_id_fkey" FOREIGN KEY ("media_id") REFERENCES "media"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "users_registration_ip_idx" ON "users"("registration_ip");
CREATE INDEX "listings_created_from_ip_idx" ON "listings"("created_from_ip");
CREATE INDEX "vehicles_registration_idx" ON "vehicles"("registration");
CREATE INDEX "fraud_flags_entity_type_entity_id_idx" ON "fraud_flags"("entity_type", "entity_id");
CREATE INDEX "fraud_flags_status_idx" ON "fraud_flags"("status");
CREATE UNIQUE INDEX "photo_hashes_media_id_key" ON "photo_hashes"("media_id");
CREATE INDEX "photo_hashes_hash_idx" ON "photo_hashes"("hash");
CREATE INDEX "photo_hashes_listing_id_idx" ON "photo_hashes"("listing_id");
